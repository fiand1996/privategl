from __future__ import annotations

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .config import CONFIG
from .text_onnx_manager import text_onnx_manager

app = FastAPI(title="PrivateGL ML Lite Service (Text-Only)", version="0.1.0")


def _verify_secret(x_ml_secret: str | None = Header(default=None)) -> None:
    if CONFIG.shared_secret and x_ml_secret != CONFIG.shared_secret:
        raise HTTPException(status_code=401, detail="Invalid ML shared secret")


class EmbedTextRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)


class EmbedTextBatchRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=128)


@app.get("/health")
def health() -> dict:
    return text_onnx_manager.status()


@app.post("/embed/text", dependencies=[Depends(_verify_secret)])
async def embed_text(payload: EmbedTextRequest) -> dict:
    try:
        vector, dims, model_name = await run_in_threadpool(
            text_onnx_manager.embed_text, payload.text
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "vector": vector,
        "model": model_name,
        "dimensions": dims,
    }


@app.post("/embed/text-batch", dependencies=[Depends(_verify_secret)])
async def embed_text_batch(payload: EmbedTextBatchRequest) -> dict:
    try:
        return await run_in_threadpool(text_onnx_manager.embed_texts, payload.texts)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/unload", dependencies=[Depends(_verify_secret)])
def unload() -> dict:
    unloaded = text_onnx_manager.unload()
    return {"unloaded": unloaded}
