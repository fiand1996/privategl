from __future__ import annotations

import gc
import io
import threading
import time
import urllib.request
import zipfile
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps

from .config import CONFIG
from .onnx_utils import create_onnx_session, ort

ARCFACE_DST = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)

FACE_MODEL_NAME = "insightface-buffalo_l"


def _nms(dets: np.ndarray, thresh: float) -> list[int]:
    x1 = dets[:, 0]
    y1 = dets[:, 1]
    x2 = dets[:, 2]
    y2 = dets[:, 3]
    scores = dets[:, 4]

    areas = (x2 - x1 + 1.0) * (y2 - y1 + 1.0)
    order = scores.argsort()[::-1]

    keep: list[int] = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])

        w = np.maximum(0.0, xx2 - xx1 + 1.0)
        h = np.maximum(0.0, yy2 - yy1 + 1.0)
        inter = w * h
        ovr = inter / (areas[i] + areas[order[1:]] - inter + 1e-6)
        inds = np.where(ovr <= thresh)[0]
        order = order[inds + 1]
    return keep


class FaceManager:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._det_session: ort.InferenceSession | None = None
        self._rec_session: ort.InferenceSession | None = None
        self._active_provider: str | None = None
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
            if self._det_session is None and self._rec_session is None:
                return
            elapsed = time.monotonic() - self._last_used_at
            if elapsed >= CONFIG.idle_unload_seconds:
                self.unload()
            else:
                self._schedule_idle_unload()

    def _ensure_models_downloaded(self) -> tuple[Path, Path]:
        pack_dir = Path(CONFIG.model_dir) / "buffalo_l"
        det_path = pack_dir / "det_10g.onnx"
        rec_path = pack_dir / "w600k_r50.onnx"
        if det_path.exists() and rec_path.exists():
            return det_path, rec_path

        pack_dir.mkdir(parents=True, exist_ok=True)
        zip_tmp = pack_dir / "buffalo_l.zip.part"
        req = urllib.request.Request(
            CONFIG.face_pack_url,
            headers={"User-Agent": "PrivateGL-ML/0.1"},
        )
        with urllib.request.urlopen(req, timeout=180) as resp, open(zip_tmp, "wb") as out:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)

        with zipfile.ZipFile(zip_tmp, "r") as zf:
            for member in zf.namelist():
                base = Path(member).name
                if base in ("det_10g.onnx", "w600k_r50.onnx"):
                    target = pack_dir / base
                    with zf.open(member) as src, open(target, "wb") as dst:
                        dst.write(src.read())

        try:
            zip_tmp.unlink(missing_ok=True)
        except OSError:
            pass

        if not det_path.exists() or not rec_path.exists():
            raise RuntimeError("Failed to extract det_10g.onnx and w600k_r50.onnx from buffalo_l pack")

        return det_path, rec_path

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._det_session is None or self._rec_session is None:
                det_path, rec_path = self._ensure_models_downloaded()
                self._det_session, det_provider = create_onnx_session(det_path)
                self._rec_session, _ = create_onnx_session(rec_path)
                self._active_provider = det_provider
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()

    def unload(self) -> bool:
        with self._lock:
            if self._idle_timer is not None:
                self._idle_timer.cancel()
                self._idle_timer = None
            was_loaded = self._det_session is not None or self._rec_session is not None
            self._det_session = None
            self._rec_session = None
            self._active_provider = None
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            return was_loaded

    def status(self) -> dict[str, Any]:
        return {
            "facesModelLoaded": self._det_session is not None and self._rec_session is not None,
            "facesProvider": self._active_provider,
            "facesModel": FACE_MODEL_NAME,
        }

    def _detect_single_bgr(
        self, img_bgr: np.ndarray, score_thresh: float = 0.58, nms_thresh: float = 0.4
    ) -> list[dict[str, Any]]:
        assert self._det_session is not None
        assert self._rec_session is not None

        orig_h, orig_w = img_bgr.shape[:2]
        if orig_h < 32 or orig_w < 32:
            return []

        input_size = 640
        im_ratio = float(orig_h) / orig_w
        if im_ratio > 1.0:
            new_h = input_size
            new_w = max(1, int(new_h / im_ratio))
        else:
            new_w = input_size
            new_h = max(1, int(new_w * im_ratio))

        det_scale = float(new_h) / orig_h
        resized = cv2.resize(img_bgr, (new_w, new_h))
        det_img = np.zeros((input_size, input_size, 3), dtype=np.uint8)
        det_img[:new_h, :new_w, :] = resized

        blob = cv2.dnn.blobFromImage(
            det_img,
            1.0 / 128.0,
            (input_size, input_size),
            (127.5, 127.5, 127.5),
            swapRB=True,
        )

        det_input_name = self._det_session.get_inputs()[0].name
        outputs = self._det_session.run(None, {det_input_name: blob})

        fmc = 3
        strides = [8, 16, 32]
        num_anchors = 2

        scores_list: list[np.ndarray] = []
        bboxes_list: list[np.ndarray] = []
        kps_list: list[np.ndarray] = []

        for idx, stride in enumerate(strides):
            scores = outputs[idx].reshape(-1)
            bbox_preds = outputs[idx + fmc].reshape(-1, 4) * stride
            kps_preds = outputs[idx + fmc * 2].reshape(-1, 10) * stride

            height = input_size // stride
            width = input_size // stride
            anchor_centers = np.stack(np.mgrid[:height, :width][::-1], axis=-1).astype(
                np.float32
            )
            anchor_centers = (anchor_centers * stride).reshape((-1, 2))
            anchor_centers = np.stack([anchor_centers] * num_anchors, axis=1).reshape(
                (-1, 2)
            )

            pos_inds = np.where(scores >= score_thresh)[0]
            if pos_inds.size == 0:
                continue

            ac = anchor_centers[pos_inds]
            bp = bbox_preds[pos_inds]
            kp = kps_preds[pos_inds]

            x1 = ac[:, 0] - bp[:, 0]
            y1 = ac[:, 1] - bp[:, 1]
            x2 = ac[:, 0] + bp[:, 2]
            y2 = ac[:, 1] + bp[:, 3]
            bboxes = np.stack([x1, y1, x2, y2], axis=-1)

            kps = np.empty((pos_inds.size, 5, 2), dtype=np.float32)
            for p_i in range(5):
                kps[:, p_i, 0] = ac[:, 0] + kp[:, p_i * 2]
                kps[:, p_i, 1] = ac[:, 1] + kp[:, p_i * 2 + 1]

            scores_list.append(scores[pos_inds])
            bboxes_list.append(bboxes)
            kps_list.append(kps)

        if not scores_list:
            return []

        all_scores = np.hstack(scores_list)
        all_bboxes = np.vstack(bboxes_list) / det_scale
        all_kps = np.vstack(kps_list) / det_scale

        pre_det = np.hstack((all_bboxes, all_scores[:, None])).astype(np.float32)
        order = pre_det[:, 4].argsort()[::-1]
        pre_det = pre_det[order]
        all_kps = all_kps[order]

        keep = _nms(pre_det, nms_thresh)
        if not keep:
            return []

        pre_det = pre_det[keep]
        all_kps = all_kps[keep]

        # Align & crop candidate faces, filtering out tiny crowd noise faces
        aligned_blobs: list[np.ndarray] = []
        valid_meta: list[tuple[dict[str, float], float]] = []

        for det_row, kps in zip(pre_det, all_kps):
            x1, y1, x2, y2, conf = [float(v) for v in det_row]
            x1_c = max(0.0, min(float(orig_w), x1))
            y1_c = max(0.0, min(float(orig_h), y1))
            x2_c = max(0.0, min(float(orig_w), x2))
            y2_c = max(0.0, min(float(orig_h), y2))
            bw = x2_c - x1_c
            bh = y2_c - y1_c

            if bw < 22.0 or bh < 22.0:
                continue
            if (bw / orig_w) < 0.025 and (bh / orig_h) < 0.025:
                continue

            tform, _ = cv2.estimateAffinePartial2D(
                kps.astype(np.float32), ARCFACE_DST, method=cv2.LMEDS
            )
            if tform is None:
                continue

            aligned = cv2.warpAffine(img_bgr, tform, (112, 112), borderValue=0.0)
            face_blob = cv2.dnn.blobFromImage(
                aligned,
                1.0 / 127.5,
                (112, 112),
                (127.5, 127.5, 127.5),
                swapRB=True,
            )
            aligned_blobs.append(face_blob[0])
            valid_meta.append(
                (
                    {
                        "x": round(x1_c / orig_w, 5),
                        "y": round(y1_c / orig_h, 5),
                        "width": round(bw / orig_w, 5),
                        "height": round(bh / orig_h, 5),
                    },
                    round(conf, 4),
                )
            )

        if not aligned_blobs:
            return []

        rec_input_name = self._rec_session.get_inputs()[0].name
        batch_input = np.stack(aligned_blobs, axis=0).astype(np.float32)
        embs = self._rec_session.run(None, {rec_input_name: batch_input})[0]

        norms = np.linalg.norm(embs, axis=1, keepdims=True)
        norms = np.maximum(norms, 1e-12)
        embs = embs / norms

        faces: list[dict[str, Any]] = []
        for (bbox, conf), vec in zip(valid_meta, embs):
            faces.append(
                {
                    "boundingBox": bbox,
                    "confidence": conf,
                    "embedding": vec.astype(np.float32).tolist(),
                }
            )
        return faces

    def detect_image_bytes(self, payloads: list[bytes]) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        decoded: list[tuple[int, np.ndarray]] = []

        for idx, raw_bytes in enumerate(payloads):
            if not raw_bytes:
                results.append({"index": idx, "faces": [], "error": "Empty payload"})
                continue
            try:
                with Image.open(io.BytesIO(raw_bytes)) as img:
                    rgb = np.array(ImageOps.exif_transpose(img).convert("RGB"))
                    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
                decoded.append((idx, bgr))
                results.append({"index": idx, "faces": [], "error": None})
            except Exception as exc:
                results.append({"index": idx, "faces": [], "error": str(exc)})

        if not decoded:
            return results

        with self._lock:
            self._ensure_loaded()
            for idx, bgr in decoded:
                try:
                    results[idx]["faces"] = self._detect_single_bgr(bgr)
                except Exception as exc:
                    results[idx]["faces"] = []
                    results[idx]["error"] = str(exc)
            self._last_used_at = time.monotonic()
            self._schedule_idle_unload()
        return results


face_manager = FaceManager()
