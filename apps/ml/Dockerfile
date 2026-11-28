# ==========================================
# PrivateGL — Optional ML Service (Python FastAPI)
# Supports both NVIDIA GPU (default: ML_VARIANT=cuda) and CPU (ML_VARIANT=cpu)
# Build from root or apps/ml:
#   docker build -t privategl-ml ./apps/ml
#   docker build --build-arg ML_VARIANT=cpu -t privategl-ml:cpu ./apps/ml
# ==========================================
FROM python:3.11-slim AS runner

ARG ML_VARIANT=cuda
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    ML_HOST=0.0.0.0 \
    ML_PORT=8000 \
    ML_DEVICE=auto \
    ML_MODEL_DIR=/app/models \
    HF_HOME=/app/models/hf \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility

WORKDIR /app

# Runtime libs for OpenCV, ONNX Runtime, RapidOCR, and container healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./requirements.txt

RUN python -m pip install --upgrade pip && \
    if [ "$ML_VARIANT" = "cpu" ]; then \
      pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu && \
      sed 's/^onnxruntime-gpu/onnxruntime/' requirements.txt > /tmp/requirements-cpu.txt && \
      pip install -r /tmp/requirements-cpu.txt && \
      rm -f /tmp/requirements-cpu.txt; \
    else \
      pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124 && \
      pip install -r requirements.txt && \
      pip uninstall -y onnxruntime || true && \
      pip install --force-reinstall --no-deps "onnxruntime-gpu>=1.19.0,<1.27.0"; \
    fi

# Let onnxruntime-gpu locate CUDA/cuDNN shared libraries shipped by PyTorch cu124 wheels
ENV LD_LIBRARY_PATH="/usr/local/lib/python3.11/site-packages/nvidia/cudnn/lib:/usr/local/lib/python3.11/site-packages/nvidia/cublas/lib:/usr/local/lib/python3.11/site-packages/nvidia/cuda_runtime/lib:/usr/local/lib/python3.11/site-packages/nvidia/cufft/lib:/usr/local/lib/python3.11/site-packages/nvidia/curand/lib:/usr/local/lib/python3.11/site-packages/nvidia/cusolver/lib:/usr/local/lib/python3.11/site-packages/nvidia/cusparse/lib:${LD_LIBRARY_PATH}"

COPY app ./app

RUN mkdir -p /app/models/hf

EXPOSE 8000

VOLUME ["/app/models"]

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:${ML_PORT:-8000}/health || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --host ${ML_HOST:-0.0.0.0} --port ${ML_PORT:-8000}"]
