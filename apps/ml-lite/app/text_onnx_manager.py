from __future__ import annotations

import gc
import json
import os
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from transformers import AutoTokenizer

from .config import CONFIG

DEFAULT_LOCAL_ONNX_CANDIDATES = (
    "text_model_int8.onnx",
    "text_model_quantized.onnx",
    "text_model_q4.onnx",
    "text_model.onnx",
)

DEFAULT_HF_ONNX_CANDIDATES = (
    "onnx/text_model_quantized.onnx",
    "onnx/text_model_int8.onnx",
    "onnx/text_model_q4.onnx",
    "onnx/text_model.onnx",
    "text_model_quantized.onnx",
    "text_model_int8.onnx",
    "text_model.onnx",
)


def _resolve_intra_threads() -> int:
    if CONFIG.onnx_intra_threads > 0:
        return CONFIG.onnx_intra_threads
    cpu_count = os.cpu_count() or 2
    # Keep low-power CPUs responsive for concurrent HTTP requests
    return max(1, min(4, cpu_count // 2 or 1))


def _resolve_inter_threads() -> int:
    return max(1, CONFIG.onnx_inter_threads)


def _numpy_dtype_for_ort(ort_type: str) -> Any:
    if "int32" in ort_type:
        return np.int32
    if "float16" in ort_type:
        return np.float16
    if "float" in ort_type:
        return np.float32
    return np.int64


class TextOnnxManager:
    """Lightweight CPU-only ONNX text encoder for semantic search fallback."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._session: ort.InferenceSession | None = None
        self._tokenizer: Any = None
        self._dimensions: int | None = None
        self._max_length: int = 64
        self._model_name: str = CONFIG.clip_model
        self._loaded_onnx_name: str | None = None
        self._logit_scale: float | None = None
        self._logit_bias: float | None = None
        self._last_used_at: float = 0.0
        self._idle_timer: threading.Timer | None = None

    def _local_bundle_dir(self) -> Path:
        return Path(CONFIG.model_dir) / "text-onnx"

    def _read_metadata(self, directory: Path) -> None:
        meta_path = directory / "metadata.json"
        if not meta_path.exists():
            return
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            return
        if isinstance(meta.get("model"), str) and meta["model"].strip():
            self._model_name = meta["model"].strip()
        if isinstance(meta.get("dimensions"), int) and meta["dimensions"] > 0:
            self._dimensions = meta["dimensions"]
        if isinstance(meta.get("maxLength"), int) and 0 < meta["maxLength"] <= 256:
            self._max_length = meta["maxLength"]
        if isinstance(meta.get("logitScale"), (int, float)):
            self._logit_scale = float(meta["logitScale"])
        if isinstance(meta.get("logitBias"), (int, float)):
            self._logit_bias = float(meta["logitBias"])

    def _resolve_onnx_path(self) -> tuple[Path, Path | None]:
        """Resolve local ONNX file first, then download from Hugging Face Hub."""
        if CONFIG.text_onnx_path:
            explicit = Path(CONFIG.text_onnx_path)
            if not explicit.exists():
                raise FileNotFoundError(
                    f"Configured ML_TEXT_ONNX_PATH does not exist: {explicit}"
                )
            self._read_metadata(explicit.parent)
            return explicit, explicit.parent

        local_dir = self._local_bundle_dir()
        if local_dir.exists():
            self._read_metadata(local_dir)
            if CONFIG.text_onnx_file:
                local_explicit = local_dir / Path(CONFIG.text_onnx_file).name
                if local_explicit.exists():
                    return local_explicit, local_dir
            for candidate in DEFAULT_LOCAL_ONNX_CANDIDATES:
                candidate_path = local_dir / candidate
                if candidate_path.exists():
                    return candidate_path, local_dir

        repo_id = CONFIG.text_onnx_repo.strip()
        if not repo_id:
            raise FileNotFoundError(
                "No local text ONNX model found and ML_TEXT_ONNX_REPO is empty"
            )

        cache_dir = Path(CONFIG.model_dir) / "hf"
        cache_dir.mkdir(parents=True, exist_ok=True)

        candidates = (
            (CONFIG.text_onnx_file.strip(),)
            if CONFIG.text_onnx_file.strip()
            else DEFAULT_HF_ONNX_CANDIDATES
        )

        last_err: Exception | None = None
        for filename in candidates:
            try:
                downloaded = Path(
                    hf_hub_download(
                        repo_id=repo_id,
                        filename=filename,
                        cache_dir=str(cache_dir),
                    )
                )
                # Download optional external weights file if the exported ONNX graph uses external data
                for suffix in ("_data", ".data"):
                    try:
                        hf_hub_download(
                            repo_id=repo_id,
                            filename=f"{filename}{suffix}",
                            cache_dir=str(cache_dir),
                        )
                        break
                    except Exception:
                        pass
                return downloaded, None
            except Exception as exc:
                last_err = exc

        raise RuntimeError(
            f"Unable to download ONNX text model from {repo_id} "
            f"(tried {', '.join(candidates)}): {last_err}"
        )

    def _load_tokenizer(self, local_dir: Path | None) -> Any:
        if local_dir is not None and (
            (local_dir / "tokenizer_config.json").exists()
            or (local_dir / "tokenizer.json").exists()
            or (local_dir / "spiece.model").exists()
        ):
            return AutoTokenizer.from_pretrained(str(local_dir))
        return AutoTokenizer.from_pretrained(self._model_name)

    def _resolve_text_max_length(self, tokenizer: Any) -> int:
        tok_max = getattr(tokenizer, "model_max_length", None)
        if isinstance(tok_max, int) and 0 < tok_max <= 256:
            return tok_max
        return self._max_length

    def _schedule_idle_unload(self) -> None:
        if CONFIG.idle_unload_seconds <= 0:
            return
        if self._idle_timer is not None:
            self._idle_timer.cancel()
        timer = threading.Timer(CONFIG.idle_unload_seconds, self._check_idle_unload)
        timer.daemon = True
        timer.start()
        self._idle_timer = timer

    def _check_idle_unload(self) -> None:
        with self._lock:
            if self._session is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._session is None or self._tokenizer is None:
                onnx_path, local_dir = self._resolve_onnx_path()
                tokenizer = self._load_tokenizer(local_dir)

                sess_opts = ort.SessionOptions()
                sess_opts.graph_optimization_level = (
                    ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                )
                sess_opts.intra_op_num_threads = _resolve_intra_threads()
                sess_opts.inter_op_num_threads = _resolve_inter_threads()
                # Return freed arenas to the OS when idle unload is enabled to keep idle RAM minimal
                sess_opts.enable_cpu_mem_arena = CONFIG.idle_unload_seconds <= 0
                sess_opts.enable_mem_pattern = True

                session = ort.InferenceSession(
                    str(onnx_path),
                    sess_options=sess_opts,
                    providers=["CPUExecutionProvider"],
                )

                self._session = session
                self._tokenizer = tokenizer
                self._loaded_onnx_name = onnx_path.name
                self._max_length = self._resolve_text_max_length(tokenizer)

                if self._dimensions is None:
                    for out in session.get_outputs():
                        shape = out.shape
                        if isinstance(shape, (list, tuple)) and len(shape) >= 2:
                            last_dim = shape[-1]
                            if isinstance(last_dim, int) and last_dim > 0:
                                self._dimensions = last_dim
                                break

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = self._session is not None
            self._session = None
            self._tokenizer = None
            gc.collect()
            return was_loaded

    def _select_embedding_output(
        self, outputs: list[np.ndarray], output_names: list[str]
    ) -> np.ndarray:
        preferred = ("text_embeds", "pooler_output", "embeddings", "sentence_embedding")
        for target in preferred:
            for name, arr in zip(output_names, outputs):
                if name == target:
                    return arr
        for arr in outputs:
            if arr.ndim == 2:
                return arr
        arr = outputs[0]
        if arr.ndim == 3:
            # SigLIP pools from the final EOS/pad token when raw hidden states are returned
            return arr[:, -1, :]
        return arr

    def embed_texts(self, texts: list[str]) -> dict[str, Any]:
        clean_list = [t.strip() for t in texts if t and t.strip()]
        if not clean_list:
            raise ValueError("Text list cannot be empty")

        with self._lock:
            self._ensure_loaded()
            assert self._session is not None
            assert self._tokenizer is not None

            encoded = self._tokenizer(
                clean_list,
                padding="max_length",
                max_length=self._max_length,
                truncation=True,
                return_tensors="np",
            )

            feed: dict[str, np.ndarray] = {}
            for inp in self._session.get_inputs():
                name = inp.name
                dtype = _numpy_dtype_for_ort(inp.type)
                if name in encoded:
                    feed[name] = np.asarray(encoded[name], dtype=dtype)
                elif name == "attention_mask":
                    ids = encoded["input_ids"]
                    feed[name] = np.ones_like(ids, dtype=dtype)
                elif name == "position_ids":
                    batch_size, seq_len = encoded["input_ids"].shape
                    pos = np.arange(seq_len, dtype=dtype)[None, :]
                    feed[name] = np.broadcast_to(pos, (batch_size, seq_len)).copy()

            output_names = [o.name for o in self._session.get_outputs()]
            raw_outputs = self._session.run(output_names, feed)
            feats = np.asarray(
                self._select_embedding_output(raw_outputs, output_names),
                dtype=np.float32,
            )
            if feats.ndim == 1:
                feats = feats[None, :]
            norms = np.linalg.norm(feats, axis=-1, keepdims=True)
            feats = feats / np.maximum(norms, 1e-12)
            vectors = feats.tolist()

            if vectors and self._dimensions is None:
                self._dimensions = len(vectors[0])

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

        return {
            "vectors": vectors,
            "dimensions": self._dimensions or (len(vectors[0]) if vectors else 0),
            "model": self._model_name,
            "logitScale": self._logit_scale,
            "logitBias": self._logit_bias,
        }

    def embed_text(self, text: str) -> tuple[list[float], int, str]:
        res = self.embed_texts([text])
        return res["vectors"][0], res["dimensions"], res["model"]

    def status(self) -> dict[str, Any]:
        # Peek at local metadata without loading the ONNX model into RAM
        if self._session is None:
            if CONFIG.text_onnx_path:
                self._read_metadata(Path(CONFIG.text_onnx_path).parent)
            else:
                local_dir = self._local_bundle_dir()
                if local_dir.exists():
                    self._read_metadata(local_dir)

        return {
            "status": "ok",
            "mode": "text-only",
            "capabilities": ["embed_text"],
            "device": "cpu",
            "gpuName": None,
            "vramAllocatedMb": None,
            "vramTotalMb": None,
            "model": self._model_name,
            "modelLoaded": self._session is not None,
            "dimensions": self._dimensions,
            "idleUnloadSeconds": CONFIG.idle_unload_seconds,
            "textOnnxFile": self._loaded_onnx_name,
        }


text_onnx_manager = TextOnnxManager()
