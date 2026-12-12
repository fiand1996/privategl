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
class MlConfig:
    host: str = os.environ.get("ML_HOST", "127.0.0.1")
    port: int = int(os.environ.get("ML_PORT", "8000"))
    clip_model: str = os.environ.get(
        "ML_CLIP_MODEL", "google/siglip-base-patch16-256-multilingual"
    )
    face_pack_url: str = os.environ.get(
        "ML_FACE_PACK_URL",
        "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip",
    )
    illustration_tagger_repo: str = os.environ.get(
        "ML_ILLUSTRATION_TAGGER_REPO", "SmilingWolf/wd-vit-tagger-v3"
    )
    photo_tagger_repo: str = os.environ.get("ML_PHOTO_TAGGER_REPO", "")
    photo_tagger_file: str = os.environ.get("ML_PHOTO_TAGGER_FILE", "")
    photo_tagger_tags_file: str = os.environ.get("ML_PHOTO_TAGGER_TAGS_FILE", "")
    photo_tagger_thresholds_file: str = os.environ.get(
        "ML_PHOTO_TAGGER_THRESHOLDS_FILE", ""
    )
    photo_tagger_threshold_offset: float = float(
        os.environ.get("ML_PHOTO_TAGGER_THRESHOLD_OFFSET", "0.0")
    )
    photo_tagger_max_tags: int = int(os.environ.get("ML_PHOTO_TAGGER_MAX_TAGS", "12"))
    rmbg_repo: str = os.environ.get("ML_RMBG_REPO", "briaai/RMBG-1.4")
    rmbg_file: str = os.environ.get("ML_RMBG_FILE", "onnx/model.onnx")
    upscale_repo: str = os.environ.get(
        "ML_UPSCALE_REPO", "SceneWorks/real-esrgan-onnx"
    )
    upscale_file: str = os.environ.get("ML_UPSCALE_FILE", "real_esrgan_x2.onnx")
    upscale_max_input_dim: int = int(
        os.environ.get("ML_UPSCALE_MAX_INPUT_DIM", "3072")
    )
    model_dir: str = os.environ.get(
        "ML_MODEL_DIR",
        str(Path(__file__).resolve().parent.parent / "models"),
    )
    device: str = os.environ.get("ML_DEVICE", "auto")
    gpu_memory_fraction: float = float(os.environ.get("ML_GPU_MEMORY_FRACTION", "0"))
    idle_unload_seconds: int = int(os.environ.get("ML_IDLE_UNLOAD_SECONDS", "300"))
    shared_secret: str = os.environ.get("ML_SHARED_SECRET", "")


CONFIG = MlConfig()
