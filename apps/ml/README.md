# PrivateGL — Optional Machine Learning Service

Local, completely optional GPU/CPU microservice (`FastAPI`) providing Machine Learning capabilities for PrivateGL over HTTP (binary image uploads via `multipart/form-data`, so API and ML can run on the same host, in separate containers, or on different machines over LAN):

- **Multilingual Semantic Search**: `google/siglip-base-patch16-256-multilingual` (`/embed/images`, `/embed/text`, `/embed/text-batch`).
- **General Photo Auto-Tagging (RAM++)**: `RAM++` ONNX multi-label photo tagger via `/photo/tag` (4,585 tags with official per-tag thresholds; auto-selects FP16 `Web-World-Wide/ram-plus-onnx` on CUDA or INT8 `anakhiu/ram-plus-onnx-int8` on CPU).
- **Face Detection & Embeddings**: InsightFace `buffalo_l` ONNX (`det_10g` + `w600k_r50`) via `/faces/detect`.
- **OCR Text Extraction**: `RapidOCR` PP-OCRv4 ONNX via `/ocr/extract` (indexed into SQLite `media_fts`).
- **Illustration & Art Tagging**: `SmilingWolf/wd-vit-tagger-v3` ONNX via `/illustration/tag` (separates general tags, `rating:*` labels, and character detections for **People**).
- **Local Image Processing**: `RMBG-1.4` background removal (`/edit/remove-bg`) and `Real-ESRGAN` 2x upscaling (`/edit/upscale`).

If this service is stopped or not installed, the core PrivateGL API & Web UI continue running normally without errors (the BullMQ `ml-processing-queue` automatically pauses when unreachable).

---

## Setup (Linux / macOS / Windows)

All dependencies ship as prebuilt wheels — **no Visual C++ Build Tools or C++ compiler required**.

```bash
cd apps/ml
# Linux / macOS:
python3 -m venv .venv
source .venv/bin/activate

# Windows PowerShell:
# python -m venv .venv
# .venv\Scripts\Activate.ps1

# Upgrade pip first
python -m pip install --upgrade pip

# 1. Install PyTorch
#    - NVIDIA GPU (GTX 10xx/16xx, RTX 20xx/30xx/40xx — CUDA 12.4; use cu128 for RTX 50xx):
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
#    - CPU-only systems:
# pip install torch torchvision

# 2. Install ML service dependencies (Transformers, ONNX Runtime, RapidOCR)
#    - NVIDIA GPU:
pip install -r requirements.txt
#    - CPU-only systems (replace onnxruntime-gpu with CPU onnxruntime):
# sed 's/^onnxruntime-gpu/onnxruntime/' requirements.txt | pip install -r /dev/stdin

# 3. Copy optional config
cp .env.example .env
```

> **Note**: InsightFace (`buffalo_l`, ~280 MB), RAM++ ONNX (~925 MB FP16 / ~873 MB INT8), WD-Tagger v3 (`model.onnx` + `selected_tags.csv`), and SigLIP weights are lazy-downloaded into `./models/` or Hugging Face cache on first use.

---

## Run in Development

### Same machine (`127.0.0.1`)

```bash
cd apps/ml
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Remote / Separate Host or Container

Set `ML_HOST=0.0.0.0` (and optionally `ML_SHARED_SECRET=<secret>`) in `apps/ml/.env`, then run:

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Point `ML_SERVICE_URL=http://<host-ip>:8000` (and matching `ML_SHARED_SECRET`) in `apps/api/.env` or Docker environment variables.

> **Monorepo Root Shortcuts** *(optional when running alongside Node/pnpm)*: From the repository root you can also run `pnpm ml:install`, `pnpm ml:pip -- install <pkg>`, `pnpm ml:check`, and `pnpm ml:dev -- --host 0.0.0.0` (automatically resolves `apps/ml/.venv` on Windows, macOS, and Linux).

---

## Key Environment Variables

| Variable                      | Default                                                                           | Description                                                                       |
| :---------------------------- | :-------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| `ML_HOST`                     | `127.0.0.1`                                                                       | Bind host (`0.0.0.0` for LAN or container access)                                 |
| `ML_PORT`                     | `8000`                                                                            | HTTP server port                                                                  |
| `ML_CLIP_MODEL`               | `google/siglip-base-patch16-256-multilingual`                                     | Semantic search embedding model (for `SigLIP 2`, use `transformers>=4.49.0`)      |
| `ML_PHOTO_TAGGER_REPO`        | _(auto: `Web-World-Wide/ram-plus-onnx` on CUDA, `anakhiu/ram-plus-onnx-int8` on CPU)_ | Hugging Face repo for RAM++ ONNX photo tagger                                 |
| `ML_PHOTO_TAGGER_MAX_TAGS`    | `12`                                                                              | Maximum RAM++ auto-tags returned per photo                                        |
| `ML_PHOTO_TAGGER_THRESHOLD_OFFSET` | `0.0`                                                                        | Offset applied to official per-tag thresholds (e.g. `0.05` stricter, `-0.05` more recall) |
| `ML_FACE_PACK_URL`            | `https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip` | Download URL for the InsightFace ONNX model pack                                  |
| `ML_ILLUSTRATION_TAGGER_REPO` | `SmilingWolf/wd-vit-tagger-v3`                                                    | Hugging Face repo for illustration ONNX tagger                                    |
| `ML_MODEL_DIR`                | `./models`                                                                        | Cache directory for downloaded ONNX models                                        |
| `ML_DEVICE`                   | `auto`                                                                            | `auto`, `cuda`, or `cpu`                                                          |
| `ML_GPU_MEMORY_FRACTION`      | `0`                                                                               | Optional VRAM cap (`0.1`–`0.95`, e.g. `0.7` for 70% VRAM; `0` = unlimited)        |
| `ML_IDLE_UNLOAD_SECONDS`      | `300`                                                                             | Unload models from VRAM after idle timeout (`0` disables)                         |
| `ML_SHARED_SECRET`            | _(empty)_                                                                         | Optional shared secret checked via `X-ML-Secret` header                           |

> **Switching Embedding Models**: If you change `ML_CLIP_MODEL`, open **Space Libraries** in the Web UI and click **Process Pending** — items still indexed under the previous model are automatically detected and queued for re-indexing.
