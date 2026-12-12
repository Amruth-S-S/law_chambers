"""File storage for uploaded documents (local disk, outside the web root)."""
import hashlib
import mimetypes
import re
import shutil
from pathlib import Path

from fastapi import HTTPException, UploadFile

from ..config import settings

CHUNK = 1024 * 1024
_SAFE = re.compile(r"[^A-Za-z0-9._ -]+")


def safe_filename(name: str | None) -> str:
    base = Path(name or "file").name
    base = _SAFE.sub("_", base).strip(" ._") or "file"
    stem, ext = Path(base).stem[:100], Path(base).suffix[:10].lower()
    return f"{stem}{ext}"


def check_extension(filename: str) -> str:
    ext = Path(filename or "").suffix.lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(400, f"File type '{ext or 'unknown'}' is not allowed")
    return ext


def abs_path(relative: str) -> Path:
    root = settings.STORAGE_DIR.resolve()
    path = (root / relative).resolve()
    if root not in path.parents:
        raise HTTPException(400, "Invalid file path")
    return path


def save_bytes(data: bytes, relative: str) -> dict:
    path = abs_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return {"size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def save_upload(upload: UploadFile, relative_dir: str, prefix: str) -> dict:
    """Stream an upload to disk enforcing MAX_UPLOAD_MB. Returns stored metadata."""
    original = upload.filename or "file"
    ext = check_extension(original)
    stored_name = f"{prefix}_{safe_filename(original)}"
    relative = f"{relative_dir}/{stored_name}"
    path = abs_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    size = 0
    digest = hashlib.sha256()
    try:
        with path.open("wb") as out:
            while True:
                chunk = upload.file.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"File is larger than {settings.MAX_UPLOAD_MB} MB")
                digest.update(chunk)
                out.write(chunk)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    if size == 0:
        path.unlink(missing_ok=True)
        raise HTTPException(400, "The uploaded file is empty")
    mime = upload.content_type
    if not mime or mime == "application/octet-stream":
        mime = mimetypes.guess_type(original)[0] or "application/octet-stream"
    return {"relative": relative, "size": size, "sha256": digest.hexdigest(), "mime": mime,
            "original": Path(original).name[:255], "ext": ext, "path": path}


def delete_dir(relative_dir: str) -> None:
    path = abs_path(relative_dir)
    if path.exists():
        shutil.rmtree(path, ignore_errors=True)
