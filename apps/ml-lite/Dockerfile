# ==========================================
# PrivateGL — Lightweight Text-Only ML Fallback Service (ONNX CPU, No PyTorch)
# Designed for low-resource CPU-only Semantic Search (linux/amd64 & linux/arm64)
# Build from root or apps/ml-lite:
#   docker build -t privategl-ml-lite ./apps/ml-lite
# ==========================================
FROM python:3.11-slim AS runner

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    ML_HOST=0.0.0.0 \
    ML_PORT=8001 \
    ML_MODEL_DIR=/app/models \
    HF_HOME=/app/models/hf \
    ML_IDLE_UNLOAD_SECONDS=300

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./requirements.txt
RUN python -m pip install --upgrade pip && \
    pip install -r requirements.txt

COPY app ./app

RUN mkdir -p /app/models/hf /app/models/text-onnx

EXPOSE 8001

VOLUME ["/app/models"]

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:${ML_PORT:-8001}/health || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --host ${ML_HOST:-0.0.0.0} --port ${ML_PORT:-8001}"]
