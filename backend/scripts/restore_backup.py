"""Restore a backup zip created by the app (Settings > Backups or the nightly auto-backup).

    python -m scripts.restore_backup backups/backup_20261013_010000_auto.zip --yes

What it does:
  1. database.sql  -> loaded with the `mysql` command-line client into DATABASE_URL's database
     data.json     -> rows inserted with SQLAlchemy (target tables are emptied first)
  2. storage/...   -> uploaded files copied back into STORAGE_DIR

Stop the backend before restoring. The current data is overwritten.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import Date, DateTime, delete, insert, text
from sqlalchemy.engine import make_url

from app import models  # noqa: F401  (registers all tables on Base.metadata)
from app.config import settings
from app.database import Base, engine


def _restore_sql(sql_file: Path) -> None:
    url = make_url(settings.DATABASE_URL)
    exe = shutil.which("mysql") or shutil.which("mariadb")
    if not exe:
        sys.exit("The `mysql` client is required to restore database.sql")
    cmd = [exe, "-h", url.host or "127.0.0.1", "-P", str(url.port or 3306), "-u", url.username or "root",
           "--default-character-set=utf8mb4", url.database]
    with sql_file.open("rb") as fh:
        proc = subprocess.run(cmd, stdin=fh, env={**os.environ, "MYSQL_PWD": url.password or ""})
    if proc.returncode != 0:
        sys.exit("mysql restore failed")


def _restore_json(json_file: Path) -> None:
    data = json.loads(json_file.read_text(encoding="utf-8"))
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        if engine.dialect.name in ("mysql", "mariadb"):
            conn.execute(text("SET FOREIGN_KEY_CHECKS=0"))
        for table in reversed(Base.metadata.sorted_tables):
            conn.execute(delete(table))
        for table in Base.metadata.sorted_tables:
            rows = data.get(table.name, [])
            for row in rows:
                for col in table.columns:
                    v = row.get(col.name)
                    if v is not None and isinstance(col.type, DateTime):
                        row[col.name] = datetime.fromisoformat(v)
                    elif v is not None and isinstance(col.type, Date):
                        row[col.name] = date.fromisoformat(v)
            if rows:
                conn.execute(insert(table), rows)
        if engine.dialect.name in ("mysql", "mariadb"):
            conn.execute(text("SET FOREIGN_KEY_CHECKS=1"))


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    if "--yes" not in sys.argv:
        sys.exit("This overwrites the current database and files. Re-run with --yes to confirm.")
    zpath = Path(args[0])
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(zpath) as zf:
        for member in zf.namelist():
            if member.startswith("/") or ".." in Path(member).parts:
                sys.exit(f"Unsafe path in archive: {member}")
        zf.extractall(tmp)
        tmpdir = Path(tmp)
        if (tmpdir / "database.sql").exists():
            _restore_sql(tmpdir / "database.sql")
        elif (tmpdir / "data.json").exists():
            _restore_json(tmpdir / "data.json")
        else:
            sys.exit("No database found in backup")
        src = tmpdir / "storage"
        if src.exists():
            settings.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
            shutil.copytree(src, settings.STORAGE_DIR, dirs_exist_ok=True)
    print("Restore complete. Start the backend again.")


if __name__ == "__main__":
    main()
