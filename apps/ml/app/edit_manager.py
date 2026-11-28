from __future__ import annotations

import base64
import gc
import io
import threading
import time
from pathlib import Path

import numpy as np
from huggingface_hub import hf_hub_download
from PIL import Image, ImageOps

from .config import CONFIG
from .onnx_utils import create_onnx_session, ort


class EditManager:
    """Lazy-loaded ONNX Runtime sessions for Remove Background and Upscale."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._rmbg_session: ort.InferenceSession | None = None
        self._rmbg_provider: str | None = None
        self._upscale_session: ort.InferenceSession | None = None
        self._upscale_provider: str | None = None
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
            if self._rmbg_session is None and self._upscale_session is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _ensure_rmbg_loaded(self) -> ort.InferenceSession:
        with self._lock:
            if self._rmbg_session is None:
                model_path = hf_hub_download(
                    repo_id=CONFIG.rmbg_repo,
                    filename=CONFIG.rmbg_file,
                )
                sess, provider = create_onnx_session(model_path)
                self._rmbg_session = sess
                self._rmbg_provider = provider
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()
            return self._rmbg_session

    def _ensure_upscale_loaded(self) -> ort.InferenceSession:
        with self._lock:
            if self._upscale_session is None:
                model_path = hf_hub_download(
                    repo_id=CONFIG.upscale_repo,
                    filename=CONFIG.upscale_file,
                )
                sess, provider = create_onnx_session(model_path)
                self._upscale_session = sess
                self._upscale_provider = provider
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()
            return self._upscale_session

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = (
                self._rmbg_session is not None or self._upscale_session is not None
            )
            self._rmbg_session = None
            self._rmbg_provider = None
            self._upscale_session = None
            self._upscale_provider = None
        if was_loaded:
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        return was_loaded

    def status(self) -> dict[str, object]:
        return {
            "editModels": {
                "removeBackground": {
                    "repo": CONFIG.rmbg_repo,
                    "loaded": self._rmbg_session is not None,
                    "provider": self._rmbg_provider,
                },
                "upscale": {
                    "repo": CONFIG.upscale_repo,
                    "loaded": self._upscale_session is not None,
                    "provider": self._upscale_provider,
                },
            }
        }

    def remove_background(self, raw_bytes: bytes) -> dict[str, object]:
        if not raw_bytes:
            raise ValueError("Empty image payload")

        with Image.open(io.BytesIO(raw_bytes)) as opened:
            img = ImageOps.exif_transpose(opened)
            orig_w, orig_h = img.size
            if orig_w <= 0 or orig_h <= 0:
                raise ValueError("Invalid image dimensions")
            rgb_img = img.convert("RGB")
            rgba_img = img.convert("RGBA")

        sess = self._ensure_rmbg_loaded()
        input_meta = sess.get_inputs()[0]
        input_shape = input_meta.shape
        target_h = input_shape[2] if len(input_shape) >= 4 and isinstance(input_shape[2], int) else 1024
        target_w = input_shape[3] if len(input_shape) >= 4 and isinstance(input_shape[3], int) else 1024

        resized = rgb_img.resize((target_w, target_h), Image.Resampling.BILINEAR)
        arr = np.asarray(resized, dtype=np.float32) / 255.0
        arr = arr - 0.5
        tensor = np.transpose(arr, (2, 0, 1))[None, ...]

        outputs = sess.run(None, {input_meta.name: tensor})
        raw_mask = np.squeeze(outputs[0]).astype(np.float32)
        if raw_mask.ndim != 2:
            raise RuntimeError(f"Unexpected RMBG output shape: {outputs[0].shape}")

        mask_min = float(raw_mask.min())
        mask_max = float(raw_mask.max())
        norm_mask = (raw_mask - mask_min) / max(1e-8, mask_max - mask_min)
        alpha_small = Image.fromarray((norm_mask * 255.0).clip(0, 255).astype(np.uint8))
        alpha_full = alpha_small.resize((orig_w, orig_h), Image.Resampling.BILINEAR)
        rgba_img.putalpha(alpha_full)

        buf = io.BytesIO()
        rgba_img.save(buf, format="PNG")
        return {
            "imageBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
            "width": orig_w,
            "height": orig_h,
            "model": CONFIG.rmbg_repo,
        }

    def upscale(self, raw_bytes: bytes) -> dict[str, object]:
        if not raw_bytes:
            raise ValueError("Empty image payload")

        with Image.open(io.BytesIO(raw_bytes)) as opened:
            img = ImageOps.exif_transpose(opened)
            orig_w, orig_h = img.size
            if orig_w <= 0 or orig_h <= 0:
                raise ValueError("Invalid image dimensions")
            if max(orig_w, orig_h) > CONFIG.upscale_max_input_dim:
                raise ValueError(
                    f"Image exceeds max upscale input dimension ({CONFIG.upscale_max_input_dim}px)"
                )
            alpha_channel = img.getchannel("A") if "A" in img.getbands() else None
            rgb_img = img.convert("RGB")

        sess = self._ensure_upscale_loaded()
        input_meta = sess.get_inputs()[0]
        input_shape = input_meta.shape
        static_h = input_shape[2] if len(input_shape) >= 4 and isinstance(input_shape[2], int) else None
        static_w = input_shape[3] if len(input_shape) >= 4 and isinstance(input_shape[3], int) else None

        tile_h = static_h if static_h else 256
        tile_w = static_w if static_w else 256
        overlap = min(16, max(4, tile_h // 8), max(4, tile_w // 8))

        arr = np.asarray(rgb_img, dtype=np.float32) / 255.0  # H x W x 3

        # Run a quick probe or process tiles lazily while inferring output scale from first tile
        out_canvas: np.ndarray | None = None
        scale = 2

        y = 0
        while y < orig_h:
            in_y0 = max(0, y - overlap)
            in_y1 = min(orig_h, y + tile_h - overlap)
            if in_y1 - in_y0 > tile_h:
                in_y1 = in_y0 + tile_h

            x = 0
            while x < orig_w:
                in_x0 = max(0, x - overlap)
                in_x1 = min(orig_w, x + tile_w - overlap)
                if in_x1 - in_x0 > tile_w:
                    in_x1 = in_x0 + tile_w

                patch = arr[in_y0:in_y1, in_x0:in_x1, :]
                patch_h, patch_w = patch.shape[:2]

                # Pad to exact tile dimensions (required for fixed-shape ONNX & uniform edge behavior)
                pad_bottom = tile_h - patch_h
                pad_right = tile_w - patch_w
                if pad_bottom > 0 or pad_right > 0:
                    patch = np.pad(
                        patch,
                        ((0, pad_bottom), (0, pad_right), (0, 0)),
                        mode="edge",
                    )

                tensor = np.transpose(patch, (2, 0, 1))[None, ...].astype(np.float32)
                out_tile = sess.run(None, {input_meta.name: tensor})[0][0]  # 3 x outH x outW

                if out_canvas is None:
                    scale = max(1, out_tile.shape[1] // tile_h)
                    out_canvas = np.zeros(
                        (orig_h * scale, orig_w * scale, 3), dtype=np.uint8
                    )

                # Valid unpadded output slice matching in_y0:in_y1, in_x0:in_x1
                valid_tile = out_tile[:, : patch_h * scale, : patch_w * scale]
                valid_hwc = (
                    (np.transpose(valid_tile, (1, 2, 0)) * 255.0)
                    .clip(0, 255)
                    .astype(np.uint8)
                )

                # Trim overlap margins when stitching
                keep_y0 = y - in_y0
                keep_x0 = x - in_x0
                step_y_end = min(orig_h, y + (tile_h - 2 * overlap if y > 0 else tile_h - overlap))
                step_x_end = min(orig_w, x + (tile_w - 2 * overlap if x > 0 else tile_w - overlap))
                if orig_h <= tile_h:
                    step_y_end = orig_h
                if orig_w <= tile_w:
                    step_x_end = orig_w

                keep_h = step_y_end - y
                keep_w = step_x_end - x

                out_canvas[
                    y * scale : (y + keep_h) * scale,
                    x * scale : (x + keep_w) * scale,
                ] = valid_hwc[
                    keep_y0 * scale : (keep_y0 + keep_h) * scale,
                    keep_x0 * scale : (keep_x0 + keep_w) * scale,
                ]

                if step_x_end >= orig_w:
                    break
                x = step_x_end

            if step_y_end >= orig_h:
                break
            y = step_y_end

        assert out_canvas is not None
        out_h, out_w = out_canvas.shape[:2]
        result_img = Image.fromarray(out_canvas, mode="RGB")
        if alpha_channel is not None:
            resized_alpha = alpha_channel.resize(
                (out_w, out_h), Image.Resampling.LANCZOS
            )
            result_img = result_img.convert("RGBA")
            result_img.putalpha(resized_alpha)

        buf = io.BytesIO()
        result_img.save(buf, format="PNG")
        return {
            "imageBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
            "width": out_w,
            "height": out_h,
            "scale": scale,
            "model": CONFIG.upscale_repo,
        }


edit_manager = EditManager()
