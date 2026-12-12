# PrivateGL — Lightweight Text-Only ML Fallback Service (`apps/ml-lite`)

Lightweight, **PyTorch-free** ONNX Runtime (CPU) microservice designed to keep **Semantic Search** available 24/7 on low-resource CPU hosts (`linux/amd64` and `linux/arm64`) even when your primary GPU `apps/ml` service is powered off.

## How It Fits With `apps/ml`

1. **Batch Indexing & Heavy AI** (SigLIP image embeddings, RAM++ photo auto-tagging, WD-Tagger, InsightFace, RapidOCR, Remove BG, Upscale): run `apps/ml` on your GPU host (`ML_SERVICE_URL`).
2. **24/7 Semantic Text Search**: run `apps/ml-lite` on your always-on CPU server (`ML_TEXT_FALLBACK_URL`).
3. Whenever `ML_SERVICE_URL` is offline, PrivateGL automatically routes `/embed/text` to `ML_TEXT_FALLBACK_URL` after verifying model compatibility against the Space's indexed embeddings.

## Run With Docker

```bash
docker compose --profile ml-lite up -d
# or build locally:
docker build -t privategl-ml-lite ./apps/ml-lite
```

## Run Locally Without Docker

```bash
cd apps/ml-lite
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

Then configure `apps/api/.env`:

```env
ML_SERVICE_URL=http://<gpu-host>:8000
ML_TEXT_FALLBACK_URL=http://<ml-lite-host>:8001
```

## Local / Offline ONNX Models

By default, `apps/ml-lite` downloads ONNX text weights from `ML_TEXT_ONNX_REPO` (matching `ML_CLIP_MODEL`). To run fully offline or supply your own ONNX text model, place the model (`text_model_int8.onnx` / `text_model.onnx`) and optional tokenizer files inside `ML_MODEL_DIR/text-onnx/` or point `ML_TEXT_ONNX_PATH` directly to the `.onnx` file.
