from __future__ import annotations

import gc
import io
import threading
import time
from typing import Any

import torch
import torch.nn.functional as F
from PIL import Image, ImageOps
from transformers import AutoModel, AutoProcessor

from .config import CONFIG


def _resolve_device() -> str:
    req = CONFIG.device.lower().strip()
    if req == "cpu":
        return "cpu"
    if req.startswith("cuda") and torch.cuda.is_available():
        return req
    return "cuda" if torch.cuda.is_available() else "cpu"


def _extract_feature_tensor(output: Any) -> torch.Tensor:
    if isinstance(output, torch.Tensor):
        return output
    if hasattr(output, "pooler_output") and output.pooler_output is not None:
        return output.pooler_output
    if hasattr(output, "last_hidden_state") and output.last_hidden_state is not None:
        return output.last_hidden_state[:, 0]
    raise RuntimeError(f"Unsupported embedding output type: {type(output)}")


class ModelManager:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._device = _resolve_device()
        self._dtype = torch.float16 if self._device.startswith("cuda") else torch.float32
        self._model: Any = None
        self._processor: Any = None
        self._dimensions: int | None = None
        self._last_used_at: float = 0.0
        self._idle_timer: threading.Timer | None = None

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
            if self._model is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._model is None or self._processor is None:
                if (
                    self._device.startswith("cuda")
                    and 0.0 < CONFIG.gpu_memory_fraction < 1.0
                    and torch.cuda.is_available()
                ):
                    try:
                        torch.cuda.set_per_process_memory_fraction(
                            CONFIG.gpu_memory_fraction, 0
                        )
                    except Exception:
                        pass
                processor = AutoProcessor.from_pretrained(CONFIG.clip_model)
                model = AutoModel.from_pretrained(
                    CONFIG.clip_model,
                    torch_dtype=self._dtype,
                )
                model.to(self._device)
                model.eval()
                self._processor = processor
                self._model = model
                # Infer output embedding dimensions from projection/config if available
                text_cfg = getattr(model.config, "text_config", None)
                vision_cfg = getattr(model.config, "vision_config", None)
                self._dimensions = (
                    getattr(model.config, "projection_dim", None)
                    or getattr(text_cfg, "projection_size", None)
                    or getattr(vision_cfg, "hidden_size", None)
                )
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = self._model is not None
            self._model = None
            self._processor = None
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            return was_loaded

    def status(self) -> dict[str, Any]:
        cuda_available = torch.cuda.is_available()
        gpu_name = torch.cuda.get_device_name(0) if cuda_available else None
        vram_allocated_mb: int | None = None
        vram_total_mb: int | None = None
        if cuda_available:
            vram_allocated_mb = round(torch.cuda.memory_allocated(0) / (1024 * 1024))
            vram_total_mb = round(
                torch.cuda.get_device_properties(0).total_memory / (1024 * 1024)
            )
        return {
            "status": "ok",
            "device": self._device,
            "gpuName": gpu_name,
            "vramAllocatedMb": vram_allocated_mb,
            "vramTotalMb": vram_total_mb,
            "model": CONFIG.clip_model,
            "modelLoaded": self._model is not None,
            "dimensions": self._dimensions,
            "idleUnloadSeconds": CONFIG.idle_unload_seconds,
        }

    def _run_pil_embeddings(
        self,
        pil_images: list[Image.Image],
        valid_indices: list[int],
        results: list[dict[str, Any]],
    ) -> tuple[list[dict[str, Any]], int | None]:
        if not pil_images:
            return results, self._dimensions

        with self._lock:
            self._ensure_loaded()
            inputs = self._processor(images=pil_images, return_tensors="pt")
            tensor_inputs = {
                k: v.to(
                    device=self._device,
                    dtype=self._dtype if v.is_floating_point() else v.dtype,
                )
                for k, v in inputs.items()
            }
            with torch.inference_mode():
                raw = self._model.get_image_features(**tensor_inputs)
                feats = _extract_feature_tensor(raw).float()
                feats = F.normalize(feats, p=2, dim=-1)
                vectors = feats.cpu().tolist()
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

        dims = len(vectors[0]) if vectors else self._dimensions
        if dims:
            self._dimensions = dims
        for batch_i, orig_idx in enumerate(valid_indices):
            results[orig_idx]["vector"] = vectors[batch_i]

        return results, dims

    def embed_image_bytes(
        self, payloads: list[bytes]
    ) -> tuple[list[dict[str, Any]], int | None]:
        results: list[dict[str, Any]] = []
        valid_indices: list[int] = []
        pil_images: list[Image.Image] = []

        for idx, raw_bytes in enumerate(payloads):
            try:
                with Image.open(io.BytesIO(raw_bytes)) as img:
                    converted = ImageOps.exif_transpose(img).convert("RGB")
                    pil_images.append(converted)
                    valid_indices.append(idx)
                results.append({"index": idx, "vector": None, "error": None})
            except Exception as exc:
                results.append({"index": idx, "vector": None, "error": str(exc)})

        return self._run_pil_embeddings(pil_images, valid_indices, results)

    def _get_logit_calibration(self) -> tuple[float | None, float | None]:
        if self._model is None:
            return None, None
        raw_scale = getattr(self._model, "logit_scale", None)
        raw_bias = getattr(self._model, "logit_bias", None)
        scale_val: float | None = None
        bias_val: float | None = None
        if raw_scale is not None:
            try:
                scale_val = float(raw_scale.detach().float().cpu().item())
            except Exception:
                scale_val = None
        if raw_bias is not None:
            try:
                bias_val = float(raw_bias.detach().float().cpu().item())
            except Exception:
                bias_val = None
        return scale_val, bias_val

    def _resolve_text_max_length(self) -> int:
        tokenizer = getattr(self._processor, "tokenizer", None)
        tok_max = getattr(tokenizer, "model_max_length", None)
        if isinstance(tok_max, int) and 0 < tok_max <= 256:
            return tok_max
        return 64

    def embed_texts(self, texts: list[str]) -> dict[str, Any]:
        clean_list = [t.strip() for t in texts if t and t.strip()]
        if not clean_list:
            raise ValueError("Text list cannot be empty")

        with self._lock:
            self._ensure_loaded()
            max_length = self._resolve_text_max_length()
            inputs = self._processor(
                text=clean_list,
                padding="max_length",
                max_length=max_length,
                truncation=True,
                return_tensors="pt",
            )
            tensor_inputs = {k: v.to(device=self._device) for k, v in inputs.items()}
            with torch.inference_mode():
                raw = self._model.get_text_features(**tensor_inputs)
                feats = _extract_feature_tensor(raw).float()
                feats = F.normalize(feats, p=2, dim=-1)
                vectors = feats.cpu().tolist()
            logit_scale, logit_bias = self._get_logit_calibration()
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

        dims = len(vectors[0]) if vectors else 0
        self._dimensions = dims
        return {
            "vectors": vectors,
            "dimensions": dims,
            "logitScale": logit_scale,
            "logitBias": logit_bias,
        }

    def embed_text(self, text: str) -> tuple[list[float], int]:
        res = self.embed_texts([text])
        return res["vectors"][0], res["dimensions"]


manager = ModelManager()
