from __future__ import annotations

import gc
import io
import threading
import time
from typing import Any

import numpy as np
import torch
from huggingface_hub import hf_hub_download
from PIL import Image, ImageOps

from .config import CONFIG
from .onnx_utils import create_onnx_session, ort

DEFAULT_GPU_REPO = "Web-World-Wide/ram-plus-onnx"
DEFAULT_CPU_REPO = "anakhiu/ram-plus-onnx-int8"

_IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32).reshape(3, 1, 1)
_IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32).reshape(3, 1, 1)


def _format_tag_label(raw: str) -> str:
    clean = " ".join(raw.replace("_", " ").split()).strip()
    if not clean:
        return ""
    words: list[str] = []
    for word in clean.split(" "):
        # Preserve existing uppercase acronyms/tokens like "3D", "CG", "LED", "TV"
        if any(ch.isupper() for ch in word):
            words.append(word)
        else:
            words.append(word[:1].upper() + word[1:])
    return " ".join(words)


class PhotoTaggerManager:
    """
    RAM++ (Recognize Anything Plus) ONNX multi-label photo tagger.
    Uses official 4,585-tag vocabulary + per-tag calibrated thresholds,
    lazy-loaded on first use and automatically unloaded after idle timeout.
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._session: ort.InferenceSession | None = None
        self._active_provider: str | None = None
        self._resolved_repo: str | None = None
        self._target_size: int = 384
        self._input_dtype: np.dtype[Any] = np.dtype(np.float32)
        self._fixed_batch_one: bool = False
        self._tags: list[str] = []
        self._thresholds: np.ndarray = np.empty(0, dtype=np.float32)
        self._last_used_at: float = 0.0
        self._idle_timer: threading.Timer | None = None

    def _resolve_repo_bundle(self) -> tuple[str, str, str, str]:
        if CONFIG.photo_tagger_repo:
            repo = CONFIG.photo_tagger_repo
        else:
            available = ort.get_available_providers()
            use_gpu_repo = (
                CONFIG.device.lower() != "cpu"
                and "CUDAExecutionProvider" in available
            )
            repo = DEFAULT_GPU_REPO if use_gpu_repo else DEFAULT_CPU_REPO

        if repo == DEFAULT_CPU_REPO:
            default_onnx = "ram_plus_int8.onnx"
            default_tags = "ram_tag_list.txt"
            default_thresholds = "ram_tag_list_threshold.txt"
        else:
            default_onnx = "ram_plus.onnx"
            default_tags = "ram_plus_tags.txt"
            default_thresholds = "ram_plus_thresholds.txt"

        return (
            repo,
            CONFIG.photo_tagger_file or default_onnx,
            CONFIG.photo_tagger_tags_file or default_tags,
            CONFIG.photo_tagger_thresholds_file or default_thresholds,
        )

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

    def _load_vocabulary(self, tags_path: str, thresholds_path: str) -> None:
        with open(tags_path, "r", encoding="utf-8") as fp:
            raw_tags = [line.strip() for line in fp.read().splitlines() if line.strip()]
        with open(thresholds_path, "r", encoding="utf-8") as fp:
            raw_thresholds = [
                float(line.strip())
                for line in fp.read().splitlines()
                if line.strip()
            ]

        count = min(len(raw_tags), len(raw_thresholds))
        self._tags = [_format_tag_label(t) for t in raw_tags[:count]]
        self._thresholds = np.array(raw_thresholds[:count], dtype=np.float32)

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._session is None:
                repo, onnx_file, tags_file, thresholds_file = self._resolve_repo_bundle()
                model_path = hf_hub_download(repo_id=repo, filename=onnx_file)
                tags_path = hf_hub_download(repo_id=repo, filename=tags_file)
                thresholds_path = hf_hub_download(
                    repo_id=repo, filename=thresholds_file
                )
                self._load_vocabulary(tags_path, thresholds_path)

                sess, active_provider = create_onnx_session(model_path)
                inp = sess.get_inputs()[0]
                input_shape = inp.shape

                # RAM++ expects NCHW [B, 3, H, W]
                if len(input_shape) >= 4 and isinstance(input_shape[2], int):
                    self._target_size = input_shape[2]
                else:
                    self._target_size = 384

                self._fixed_batch_one = (
                    len(input_shape) >= 1 and input_shape[0] == 1
                )
                self._input_dtype = (
                    np.dtype(np.float16)
                    if inp.type == "tensor(float16)"
                    else np.dtype(np.float32)
                )

                self._session = sess
                self._active_provider = active_provider
                self._resolved_repo = repo

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = self._session is not None
            self._session = None
            self._active_provider = None
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            return was_loaded

    def status(self) -> dict[str, Any]:
        repo = self._resolved_repo or self._resolve_repo_bundle()[0]
        return {
            "photoTaggerModelLoaded": self._session is not None,
            "photoTaggerModel": repo,
            "photoTaggerProvider": self._active_provider,
        }

    def _prepare_image_array(self, raw_bytes: bytes) -> np.ndarray:
        size = self._target_size
        with Image.open(io.BytesIO(raw_bytes)) as img:
            rgb = ImageOps.exif_transpose(img).convert("RGB")
            # Official RAM++ transform: direct square resize (no crop / no letterbox)
            if rgb.size != (size, size):
                rgb = rgb.resize((size, size), Image.Resampling.BICUBIC)
            arr = np.asarray(rgb, dtype=np.float32) / 255.0
            # HWC -> CHW + ImageNet normalization
            chw = np.transpose(arr, (2, 0, 1))
            chw = (chw - _IMAGENET_MEAN) / _IMAGENET_STD
            return chw

    def _run_inference(self, batch_arrays: list[np.ndarray]) -> np.ndarray:
        assert self._session is not None
        input_name = self._session.get_inputs()[0].name
        output_name = self._session.get_outputs()[0].name

        if self._fixed_batch_one or len(batch_arrays) == 1:
            outputs: list[np.ndarray] = []
            for arr in batch_arrays:
                single = np.expand_dims(arr, axis=0).astype(self._input_dtype, copy=False)
                out = self._session.run([output_name], {input_name: single})[0]
                outputs.append(np.asarray(out[0], dtype=np.float32))
            return np.stack(outputs, axis=0)

        batch_tensor = np.stack(batch_arrays, axis=0).astype(
            self._input_dtype, copy=False
        )
        try:
            preds = self._session.run([output_name], {input_name: batch_tensor})[0]
            return np.asarray(preds, dtype=np.float32)
        except Exception:
            # Fallback to batch=1 if the ONNX graph has an implicit fixed batch constraint
            self._fixed_batch_one = True
            return self._run_inference(batch_arrays)

    def tag_image_bytes(
        self,
        payloads: list[bytes],
        threshold_offset: float | None = None,
        max_tags: int | None = None,
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        valid_indices: list[int] = []
        batch_arrays: list[np.ndarray] = []

        eff_offset = (
            CONFIG.photo_tagger_threshold_offset
            if threshold_offset is None
            else threshold_offset
        )
        eff_max_tags = max(
            1,
            CONFIG.photo_tagger_max_tags if max_tags is None else max_tags,
        )

        with self._lock:
            self._ensure_loaded()
            assert self._session is not None

            for idx, raw_bytes in enumerate(payloads):
                if not raw_bytes:
                    results.append({"index": idx, "tags": [], "error": "Empty payload"})
                    continue
                try:
                    batch_arrays.append(self._prepare_image_array(raw_bytes))
                    valid_indices.append(idx)
                    results.append({"index": idx, "tags": [], "error": None})
                except Exception as exc:
                    results.append({"index": idx, "tags": [], "error": str(exc)})

            if not batch_arrays:
                return results

            preds = self._run_inference(batch_arrays)

            # Apply sigmoid once if output contains raw logits outside [0, 1]
            if float(preds.min()) < 0.0 or float(preds.max()) > 1.0:
                clipped = np.clip(preds, -50.0, 50.0)
                preds = 1.0 / (1.0 + np.exp(-clipped))

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

        vocab_len = len(self._tags)
        thresholds = self._thresholds

        for batch_i, orig_idx in enumerate(valid_indices):
            probs = preds[batch_i, :vocab_len]
            hits: list[tuple[str, float]] = []

            for tag_idx in range(vocab_len):
                base_thr = float(thresholds[tag_idx])
                # Official RAM++ kill-switch: tags with threshold >= 1.0 are intentionally disabled
                if base_thr >= 1.0:
                    continue
                eff_thr = min(0.99, max(0.05, base_thr + eff_offset))
                score = float(probs[tag_idx])
                if score >= eff_thr:
                    label = self._tags[tag_idx]
                    if label:
                        hits.append((label, score))

            hits.sort(key=lambda item: item[1], reverse=True)
            deduped: list[str] = []
            seen: set[str] = set()
            for label, _score in hits:
                key = label.lower()
                if key in seen:
                    continue
                seen.add(key)
                deduped.append(label)
                if len(deduped) >= eff_max_tags:
                    break

            results[orig_idx]["tags"] = deduped

        return results


photo_tagger_manager = PhotoTaggerManager()
