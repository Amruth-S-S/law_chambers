"""Backups: one zip with the database (mysqldump, or a JSON export as fallback) and all uploaded files."""
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from .. import models  # noqa: F401  (registers all tables on Base.metadata)
from ..config import TZ, now_local, settings
from ..database import Base

log = logging.getLogger(__name__)
NAME_RE = re.compile(r"^backup_\d{8}_\d{6}_[a-z]+\.zip$")


def _mysqldump(target: Path) -> bool:
    url = make_url(settings.DATABASE_URL)
    if not url.drivername.startswith(("mysql", "mariadb")):
        return False
    exe = shutil.which(settings.MYSQLDUMP_PATH) or (settings.MYSQLDUMP_PATH if Path(settings.MYSQLDUMP_PATH).exists()
                                                    else None)
    if not exe:
        return False
    cmd = [exe, "--single-transaction", "--quick", "--routines", "--triggers", "--default-character-set=utf8mb4",
           "-h", url.host or "127.0.0.1", "-P", str(url.port or 3306), "-u", url.username or "root",
           url.database]
    env = {**os.environ, "MYSQL_PWD": url.password or ""}
    try:
        with target.open("wb") as out:
            proc = subprocess.run(cmd, stdout=out, stderr=subprocess.PIPE, env=env, timeout=1800)
        if proc.returncode != 0:
            log.warning("mysqldump failed: %s", proc.stderr.decode(errors="ignore")[:500])
            return False
        return target.stat().st_size > 0
    except Exception as exc:
        log.warning("mysqldump error: %s", exc)
        return False


def _json_default(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, bytes):
        return v.decode(errors="ignore")
    raise TypeError(type(v))


def _json_dump(db: Session, target: Path) -> dict:
    counts = {}
    with target.open("w", encoding="utf-8") as fh:
        fh.write("{")
        for i, table in enumerate(Base.metadata.sorted_tables):
            rows = [dict(r) for r in db.execute(select(table)).mappings()]
            counts[table.name] = len(rows)
            fh.write(("," if i else "") + json.dumps(table.name) + ":")
            json.dump(rows, fh, default=_json_default, ensure_ascii=False)
        fh.write("}")
    return counts


def create_backup(db: Session, label: str = "manual") -> Path:
    settings.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = now_local().strftime("%Y%m%d_%H%M%S")
    label = re.sub(r"[^a-z]", "", label.lower()) or "manual"
    final = settings.BACKUP_DIR / f"backup_{stamp}_{label}.zip"
    with tempfile.TemporaryDirectory() as tmp:
        tmpdir = Path(tmp)
        manifest = {"created_at": now_local().isoformat(), "app": settings.APP_NAME, "label": label}
        sql = tmpdir / "database.sql"
        if _mysqldump(sql):
            manifest["database"] = "database.sql (mysqldump)"
        else:
            sql.unlink(missing_ok=True)
            manifest["database"] = "data.json (JSON export)"
            manifest["row_counts"] = _json_dump(db, tmpdir / "data.json")
        partial = final.with_suffix(".partial")
        file_count = 0
        with zipfile.ZipFile(partial, "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
            for f in tmpdir.iterdir():
                zf.write(f, f.name)
            storage = settings.STORAGE_DIR
            if storage.exists():
                for path in storage.rglob("*"):
                    if path.is_file():
                        zf.write(path, "storage/" + path.relative_to(storage).as_posix())
                        file_count += 1
            manifest["files"] = file_count
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        partial.rename(final)
    log.info("Backup created: %s", final.name)
    return final


def list_backups() -> list[dict]:
    if not settings.BACKUP_DIR.exists():
        return []
    out = []
    for p in sorted(settings.BACKUP_DIR.glob("backup_*.zip"), reverse=True):
        st = p.stat()
        out.append({"name": p.name, "size_bytes": st.st_size,
                    "created_at": datetime.fromtimestamp(st.st_mtime, TZ).replace(tzinfo=None, microsecond=0).isoformat()})
    return out


def backup_path(name: str) -> Path:
    if not NAME_RE.match(name):
        raise ValueError("Invalid backup name")
    path = settings.BACKUP_DIR / name
    if not path.exists():
        raise FileNotFoundError(name)
    return path


def prune_backups(keep: int | None = None) -> int:
    keep = keep if keep is not None else settings.BACKUP_KEEP
    autos = sorted(settings.BACKUP_DIR.glob("backup_*_auto.zip"), reverse=True) if settings.BACKUP_DIR.exists() else []
    removed = 0
    for p in autos[keep:]:
        p.unlink(missing_ok=True)
        removed += 1
    return removed
