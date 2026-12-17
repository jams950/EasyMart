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


ALLOWED_VIDEO_TYPES = {"video/mp4": ".mp4", "video/webm": ".webm"}
MAX_VIDEO_BYTES = 25 * 1024 * 1024


async def save_video(upload: UploadFile, folder: str) -> str:
    """Short product clips. MP4 is checked for its 'ftyp' box, WebM for its EBML header."""
    ext = ALLOWED_VIDEO_TYPES.get(upload.content_type or "")
    if not ext:
        raise HTTPException(422, "Video must be MP4 or WebM")
    data = await upload.read()
    if len(data) > MAX_VIDEO_BYTES:
        raise HTTPException(413, "Video must be 25 MB or smaller")
    ok = data[4:8] == b"ftyp" if ext == ".mp4" else data.startswith(b"\x1a\x45\xdf\xa3")
    if not ok:
        raise HTTPException(422, "File content does not match its video type")
    path = os.path.join(settings.upload_dir, folder)
    os.makedirs(path, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(path, name), "wb") as f:
        f.write(data)
    return f"/uploads/{folder}/{name}"
