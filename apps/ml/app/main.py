from __future__ import annotations

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .config import CONFIG
from .edit_manager import edit_manager
from .face_manager import FACE_MODEL_NAME, face_manager
from .illustration_tagger_manager import illustration_tagger_manager
from .model_manager import manager
from .ocr_manager import ocr_manager
from .photo_tagger_manager import photo_tagger_manager

app = FastAPI(title="PrivateGL ML Service", version="0.1.0")

MAX_BATCH_IMAGES = 32


def _verify_secret(x_ml_secret: str | None = Header(default=None)) -> None:
    if CONFIG.shared_secret and x_ml_secret != CONFIG.shared_secret:
        raise HTTPException(status_code=401, detail="Invalid ML shared secret")


class EmbedTextRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)


class EmbedTextBatchRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=128)


async def _read_upload_batch(files: list[UploadFile]) -> list[bytes]:
    if not files or len(files) > MAX_BATCH_IMAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Expected between 1 and {MAX_BATCH_IMAGES} image files",
        )
    return [await item.read() for item in files]


@app.get("/health")
def health() -> dict:
    return {
        **manager.status(),
        **face_manager.status(),
        **ocr_manager.status(),
        **illustration_tagger_manager.status(),
        **photo_tagger_manager.status(),
        **edit_manager.status(),
    }


@app.post("/embed/images", dependencies=[Depends(_verify_secret)])
async def embed_images(files: list[UploadFile] = File(...)) -> dict:
    raw_list = await _read_upload_batch(files)
    results, dims = await run_in_threadpool(manager.embed_image_bytes, raw_list)
    return {
        "embeddings": results,
        "model": CONFIG.clip_model,
        "dimensions": dims or 0,
    }


@app.post("/embed/text", dependencies=[Depends(_verify_secret)])
def embed_text(payload: EmbedTextRequest) -> dict:
    try:
        vector, dims = manager.embed_text(payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "vector": vector,
        "model": CONFIG.clip_model,
        "dimensions": dims,
    }


@app.post("/embed/text-batch", dependencies=[Depends(_verify_secret)])
def embed_text_batch(payload: EmbedTextBatchRequest) -> dict:
    try:
        data = manager.embed_texts(payload.texts)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        **data,
        "model": CONFIG.clip_model,
    }


@app.post("/faces/detect", dependencies=[Depends(_verify_secret)])
async def detect_faces(files: list[UploadFile] = File(...)) -> dict:
    raw_list = await _read_upload_batch(files)
    results = await run_in_threadpool(face_manager.detect_image_bytes, raw_list)
    return {
        "results": results,
        "model": FACE_MODEL_NAME,
    }


@app.post("/ocr/extract", dependencies=[Depends(_verify_secret)])
async def extract_ocr(files: list[UploadFile] = File(...)) -> dict:
    raw_list = await _read_upload_batch(files)
    results = await run_in_threadpool(ocr_manager.extract_image_bytes, raw_list)
    return {
        "results": results,
        "model": "rapidocr-ppocrv4",
    }


@app.post("/illustration/tag", dependencies=[Depends(_verify_secret)])
async def tag_illustration(files: list[UploadFile] = File(...)) -> dict:
    raw_list = await _read_upload_batch(files)
    results = await run_in_threadpool(
        illustration_tagger_manager.tag_image_bytes, raw_list
    )
    return {
        "results": results,
        "model": CONFIG.illustration_tagger_repo,
    }


@app.post("/photo/tag", dependencies=[Depends(_verify_secret)])
async def tag_photo(files: list[UploadFile] = File(...)) -> dict:
    raw_list = await _read_upload_batch(files)
    results = await run_in_threadpool(
        photo_tagger_manager.tag_image_bytes, raw_list
    )
    return {
        "results": results,
        "model": photo_tagger_manager.status()["photoTaggerModel"],
    }


@app.post("/edit/remove-bg", dependencies=[Depends(_verify_secret)])
async def edit_remove_bg(file: UploadFile = File(...)) -> dict:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image upload")
    try:
        return await run_in_threadpool(edit_manager.remove_background, raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/edit/upscale", dependencies=[Depends(_verify_secret)])
async def edit_upscale(file: UploadFile = File(...)) -> dict:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty image upload")
    try:
        return await run_in_threadpool(edit_manager.upscale, raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/unload", dependencies=[Depends(_verify_secret)])
def unload() -> dict:
    clip_unloaded = manager.unload()
    faces_unloaded = face_manager.unload()
    ocr_unloaded = ocr_manager.unload()
    illustration_unloaded = illustration_tagger_manager.unload()
    photo_tagger_unloaded = photo_tagger_manager.unload()
    edit_unloaded = edit_manager.unload()
    return {
        "unloaded": (
            clip_unloaded
            or faces_unloaded
            or ocr_unloaded
            or illustration_unloaded
            or photo_tagger_unloaded
            or edit_unloaded
        )
    }
