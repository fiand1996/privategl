from __future__ import annotations

import csv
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


class IllustrationTaggerManager:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._session: ort.InferenceSession | None = None
        self._active_provider: str | None = None
        self._target_size: int = 448
        self._general_tags: list[tuple[int, str]] = []
        self._character_tags: list[tuple[int, str]] = []
        self._rating_tags: list[tuple[int, str]] = []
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
            if self._session is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _load_tags_csv(self, csv_path: str) -> None:
        general: list[tuple[int, str]] = []
        character: list[tuple[int, str]] = []
        rating: list[tuple[int, str]] = []
        with open(csv_path, "r", encoding="utf-8", newline="") as fp:
            reader = csv.DictReader(fp)
            for idx, row in enumerate(reader):
                raw_name = (row.get("name") or "").strip()
                if not raw_name:
                    continue
                clean_name = raw_name.replace("_", " ")
                cat = int(row.get("category") or 0)
                if cat == 0:
                    general.append((idx, clean_name))
                elif cat == 4:
                    character.append((idx, clean_name))
                elif cat == 9:
                    rating.append((idx, clean_name))
        self._general_tags = general
        self._character_tags = character
        self._rating_tags = rating

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._session is None:
                model_path = hf_hub_download(
                    repo_id=CONFIG.illustration_tagger_repo,
                    filename="model.onnx",
                )
                tags_csv_path = hf_hub_download(
                    repo_id=CONFIG.illustration_tagger_repo,
                    filename="selected_tags.csv",
                )
                self._load_tags_csv(tags_csv_path)

                sess, active_provider = create_onnx_session(model_path)

                input_shape = sess.get_inputs()[0].shape
                if len(input_shape) >= 3 and isinstance(input_shape[1], int):
                    self._target_size = input_shape[1]

                self._session = sess
                self._active_provider = active_provider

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
        return {
            "illustrationTaggerModelLoaded": self._session is not None,
            "illustrationTaggerModel": CONFIG.illustration_tagger_repo,
            "illustrationTaggerProvider": self._active_provider,
        }

    def _prepare_image_array(self, raw_bytes: bytes) -> np.ndarray:
        size = self._target_size
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img).convert("RGBA")
            canvas_rgb = Image.new("RGBA", img.size, (255, 255, 255, 255))
            canvas_rgb.alpha_composite(img)
            rgb = canvas_rgb.convert("RGB")

            max_dim = max(rgb.size)
            pad_x = (max_dim - rgb.size[0]) // 2
            pad_y = (max_dim - rgb.size[1]) // 2
            padded = Image.new("RGB", (max_dim, max_dim), (255, 255, 255))
            padded.paste(rgb, (pad_x, pad_y))
            if max_dim != size:
                padded = padded.resize((size, size), Image.Resampling.BICUBIC)

            arr = np.asarray(padded, dtype=np.float32)
            # SmilingWolf WD-Tagger v3 expects BGR float32 [0..255] NHWC
            return arr[:, :, ::-1]

    def tag_image_bytes(
        self,
        payloads: list[bytes],
        general_threshold: float = 0.42,
        character_threshold: float = 0.72,
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        valid_indices: list[int] = []
        batch_arrays: list[np.ndarray] = []

        with self._lock:
            self._ensure_loaded()
            assert self._session is not None

            for idx, raw_bytes in enumerate(payloads):
                if not raw_bytes:
                    results.append(
                        {"index": idx, "tags": [], "characters": [], "rating": None, "error": "Empty payload"}
                    )
                    continue
                try:
                    batch_arrays.append(self._prepare_image_array(raw_bytes))
                    valid_indices.append(idx)
                    results.append({"index": idx, "tags": [], "characters": [], "rating": None, "error": None})
                except Exception as exc:
                    results.append(
                        {"index": idx, "tags": [], "characters": [], "rating": None, "error": str(exc)}
                    )

            if not batch_arrays:
                return results

            input_name = self._session.get_inputs()[0].name
            output_name = self._session.get_outputs()[0].name
            batch_tensor = np.stack(batch_arrays, axis=0).astype(np.float32)
            preds = self._session.run([output_name], {input_name: batch_tensor})[0]

            # Apply sigmoid only if model outputs raw logits outside [0, 1]
            if float(preds.min()) < 0.0 or float(preds.max()) > 1.0:
                preds = 1.0 / (1.0 + np.exp(-preds))

            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

        for batch_i, orig_idx in enumerate(valid_indices):
            probs = preds[batch_i]
            char_hits: list[tuple[str, float]] = []
            gen_hits: list[tuple[str, float]] = []
            rating_hits: list[tuple[str, float]] = []

            for tag_idx, tag_name in self._character_tags:
                score = float(probs[tag_idx])
                if score >= character_threshold:
                    char_hits.append((tag_name, score))

            for tag_idx, tag_name in self._general_tags:
                score = float(probs[tag_idx])
                if score >= general_threshold:
                    gen_hits.append((tag_name, score))

            for tag_idx, tag_name in self._rating_tags:
                rating_hits.append((tag_name, float(probs[tag_idx])))

            char_hits.sort(key=lambda x: x[1], reverse=True)
            gen_hits.sort(key=lambda x: x[1], reverse=True)
            rating_hits.sort(key=lambda x: x[1], reverse=True)

            best_rating = rating_hits[0][0] if rating_hits else None
            tag_list: list[str] = []
            if best_rating:
                tag_list.append(f"rating:{best_rating}")
            for name, _score in gen_hits[:18]:
                if name not in tag_list:
                    tag_list.append(name)

            characters = [
                {"name": name, "confidence": round(score, 4)}
                for name, score in char_hits[:5]
            ]

            results[orig_idx]["tags"] = tag_list
            results[orig_idx]["characters"] = characters
            results[orig_idx]["rating"] = best_rating

        return results


illustration_tagger_manager = IllustrationTaggerManager()
