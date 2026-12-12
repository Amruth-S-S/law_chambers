"""Background jobs (reminders, e-mail digest, automatic backups).

Run by the in-process scheduler in main.py, or from cron via scripts/run_jobs.py.
A MySQL named lock makes sure only one worker runs the jobs at a time.
"""
import asyncio
import logging
from contextlib import contextmanager

from sqlalchemy import text

from ..config import now_local, settings, today_local
from ..database import SessionLocal, engine
from ..utils import get_setting, set_setting
from .backup import create_backup, prune_backups
from .reminders import generate_notifications, send_daily_digest

log = logging.getLogger(__name__)
LOCK_NAME = "advocate_app_jobs"


@contextmanager
def _job_lock():
    """Named lock held on a dedicated connection for the whole run (MySQL/MariaDB only)."""
    if engine.dialect.name not in ("mysql", "mariadb"):
        yield True
        return
    conn = engine.connect()
    try:
        got = bool(conn.execute(text("SELECT GET_LOCK(:n, 0)"), {"n": LOCK_NAME}).scalar())
        try:
            yield got
        finally:
            if got:
                conn.execute(text("SELECT RELEASE_LOCK(:n)"), {"n": LOCK_NAME})
    finally:
        conn.close()


def run_jobs(force_backup: bool = False) -> dict:
    result = {"notifications": 0, "digest_emails": 0, "backup": None}
    db = SessionLocal()
    try:
        with _job_lock() as got:
            if not got:
                return {**result, "skipped": "another worker is running jobs"}
            result["notifications"] = generate_notifications(db)
            result["digest_emails"] = send_daily_digest(db)
            today = today_local().isoformat()
            due = settings.AUTO_BACKUP_ENABLED and now_local().hour >= settings.AUTO_BACKUP_HOUR \
                and get_setting(db, "_last_auto_backup") != today
            if force_backup or due:
                path = create_backup(db, "auto")
                set_setting(db, "_last_auto_backup", today)
                db.commit()
                prune_backups()
                result["backup"] = path.name
    except Exception:
        log.exception("Background jobs failed")
        db.rollback()
    finally:
        db.close()
    return result


async def scheduler_loop() -> None:
    await asyncio.sleep(5)
    while True:
        res = await asyncio.to_thread(run_jobs)
        log.info("Jobs run: %s", res)
        await asyncio.sleep(max(settings.REMINDER_INTERVAL_MINUTES, 1) * 60)
