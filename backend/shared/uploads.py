"""Validated image uploads stored on a shared volume (served by nginx at /uploads)."""
import os
import uuid

from fastapi import HTTPException, UploadFile

from .config import settings

ALLOWED_IMAGE_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}
MAGIC = {".png": b"\x89PNG", ".jpg": b"\xff\xd8\xff", ".webp": b"RIFF"}
MAX_IMAGE_BYTES = 2 * 1024 * 1024


async def save_image(upload: UploadFile, folder: str) -> str:
    ext = ALLOWED_IMAGE_TYPES.get(upload.content_type or "")
    if not ext:
        raise HTTPException(422, "Image must be PNG, JPEG or WebP")
    data = await upload.read()
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Image must be 2 MB or smaller")
    if not data.startswith(MAGIC[ext]):
        raise HTTPException(422, "File content does not match its image type")
    path = os.path.join(settings.upload_dir, folder)
    os.makedirs(path, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(path, name), "wb") as f:
        f.write(data)
    return f"/uploads/{folder}/{name}"
