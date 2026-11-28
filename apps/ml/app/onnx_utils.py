from __future__ import annotations

import os
import sys
from pathlib import Path

import torch

# Help Windows onnxruntime-gpu locate PyTorch's bundled CUDA/cuDNN DLLs cleanly
if sys.platform == "win32":
    torch_lib_dir = Path(torch.__file__).resolve().parent / "lib"
    if torch_lib_dir.exists():
        try:
            os.add_dll_directory(str(torch_lib_dir))
        except OSError:
            pass

import onnxruntime as ort  # noqa: E402

if hasattr(ort, "preload_dlls"):
    try:
        ort.preload_dlls(cuda=True, cudnn=True)
    except Exception:
        pass

from .config import CONFIG  # noqa: E402


def resolve_cuda_mem_limit_bytes() -> int | None:
    frac = CONFIG.gpu_memory_fraction
    if frac <= 0.0 or frac >= 1.0:
        return None
    if not torch.cuda.is_available():
        return None
    try:
        total_bytes = int(torch.cuda.get_device_properties(0).total_memory)
        return max(256 * 1024 * 1024, int(total_bytes * frac))
    except Exception:
        return None


def create_onnx_session(model_path: str | Path) -> tuple[ort.InferenceSession, str]:
    available = ort.get_available_providers()
    providers: list[str | tuple[str, dict[str, int]]] = []
    if CONFIG.device.lower() != "cpu" and "CUDAExecutionProvider" in available:
        mem_limit = resolve_cuda_mem_limit_bytes()
        if mem_limit is not None:
            providers.append(("CUDAExecutionProvider", {"gpu_mem_limit": mem_limit}))
        else:
            providers.append("CUDAExecutionProvider")
    providers.append("CPUExecutionProvider")

    sess_opts = ort.SessionOptions()
    sess_opts.log_severity_level = 3
    try:
        sess = ort.InferenceSession(
            str(model_path), sess_options=sess_opts, providers=providers
        )
    except Exception:
        sess = ort.InferenceSession(
            str(model_path),
            sess_options=sess_opts,
            providers=["CPUExecutionProvider"],
        )
    active_provider = (sess.get_providers() or ["CPUExecutionProvider"])[0]
    return sess, active_provider
