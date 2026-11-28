from __future__ import annotations

import gc
import io
import threading
import time
from typing import Any

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from rapidocr_onnxruntime import RapidOCR

from .config import CONFIG


class OcrManager:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._engine: RapidOCR | None = None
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
            if self._engine is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._engine is None:
                use_cuda = (
                    CONFIG.device.lower() != "cpu"
                    and "CUDAExecutionProvider" in ort.get_available_providers()
                )
                if use_cuda:
                    try:
                        self._engine = RapidOCR(
                            det_use_cuda=True,
                            cls_use_cuda=True,
                            rec_use_cuda=True,
                        )
                    except Exception:
                        self._engine = RapidOCR()
                else:
                    self._engine = RapidOCR()
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = self._engine is not None
            self._engine = None
            gc.collect()
            return was_loaded

    def status(self) -> dict[str, Any]:
        return {
            "ocrModelLoaded": self._engine is not None,
            "ocrModel": "rapidocr-ppocrv4",
        }

    def extract_image_bytes(
        self, payloads: list[bytes], min_score: float = 0.45
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        decoded: list[tuple[int, np.ndarray]] = []

        for idx, raw_bytes in enumerate(payloads):
            if not raw_bytes:
                results.append({"index": idx, "text": "", "error": "Empty payload"})
                continue
            try:
                with Image.open(io.BytesIO(raw_bytes)) as img:
                    transposed = ImageOps.exif_transpose(img).convert("RGB")
                    if max(transposed.size) > 2000:
                        transposed.thumbnail((2000, 2000), Image.Resampling.LANCZOS)
                    rgb = np.array(transposed)
                decoded.append((idx, rgb))
                results.append({"index": idx, "text": "", "error": None})
            except Exception as exc:
                results.append({"index": idx, "text": "", "error": str(exc)})

        if not decoded:
            return results

        with self._lock:
            self._ensure_loaded()
            assert self._engine is not None

            for idx, rgb in decoded:
                try:
                    ocr_res, _ = self._engine(rgb)
                    lines: list[str] = []
                    if ocr_res:
                        for item in ocr_res:
                            if len(item) >= 3:
                                text_val = str(item[1]).strip()
                                score = float(item[2])
                                if text_val and score >= min_score:
                                    lines.append(text_val)
                    joined = "\n".join(lines).strip()
                    if len(joined) > 8000:
                        joined = joined[:8000]
                    results[idx]["text"] = joined
                except Exception as exc:
                    results[idx]["text"] = ""
                    results[idx]["error"] = str(exc)

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()
        return results


ocr_manager = OcrManager()
