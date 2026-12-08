import os
from dataclasses import dataclass
from pathlib import Path


def _load_local_env() -> None:
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_local_env()


@dataclass(frozen=True)
class MlLiteConfig:
    host: str = os.environ.get("ML_HOST", "127.0.0.1")
    port: int = int(os.environ.get("ML_PORT", "8001"))
    clip_model: str = os.environ.get(
        "ML_CLIP_MODEL", "google/siglip-base-patch16-256-multilingual"
    )
    model_dir: str = os.environ.get(
        "ML_MODEL_DIR",
        str(Path(__file__).resolve().parent.parent / "models"),
    )
    text_onnx_repo: str = os.environ.get(
        "ML_TEXT_ONNX_REPO",
        "pulsejet/siglip-base-patch16-256-multilingual-onnx",
    )
    text_onnx_file: str = os.environ.get("ML_TEXT_ONNX_FILE", "")
    text_onnx_path: str = os.environ.get("ML_TEXT_ONNX_PATH", "")
    onnx_intra_threads: int = int(os.environ.get("ML_ONNX_INTRA_THREADS", "0"))
    onnx_inter_threads: int = int(os.environ.get("ML_ONNX_INTER_THREADS", "1"))
    idle_unload_seconds: int = int(os.environ.get("ML_IDLE_UNLOAD_SECONDS", "300"))
    shared_secret: str = os.environ.get("ML_SHARED_SECRET", "")


CONFIG = MlLiteConfig()
