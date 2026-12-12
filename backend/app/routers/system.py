"""Notifications, firm settings, backups and system status."""
import shutil

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import audit, get_current_user, require
from ..models import Notification, User
from ..schemas import Message, NotificationOut, SettingsIn
from ..services.backup import backup_path, create_backup, list_backups, prune_backups
from ..services.emailer import email_enabled, send_email
from ..services.jobs import run_jobs
from ..utils import DEFAULT_SETTINGS, get_setting, get_settings, set_setting

router = APIRouter(prefix="/api", tags=["system"])


# --------------------------------------------------------------------------- notifications
@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(unread: bool = False, limit: int = 50, db: Session = Depends(get_db),
                       user: User = Depends(get_current_user)):
    stmt = select(Notification).where(Notification.user_id == user.id)
    if unread:
        stmt = stmt.where(Notification.is_read.is_(False))
    return db.scalars(stmt.order_by(Notification.is_read, Notification.created_at.desc())
                      .limit(min(limit, 200))).all()


@router.get("/notifications/count")
def notification_count(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.scalar(select(func.count(Notification.id)).where(Notification.user_id == user.id,
                                                            Notification.is_read.is_(False)))
    return {"unread": n or 0}


@router.post("/notifications/{notification_id}/read", response_model=Message)
def mark_read(notification_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.execute(update(Notification).where(Notification.id == notification_id, Notification.user_id == user.id)
               .values(is_read=True))
    db.commit()
    return {"message": "ok"}


@router.post("/notifications/read-all", response_model=Message)
def mark_all_read(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.is_read.is_(False))
               .values(is_read=True))
    db.commit()
    return {"message": "All notifications marked as read"}


@router.post("/notifications/run-now")
def run_reminders_now(_: User = Depends(require("settings.edit"))):
    return run_jobs()


# --------------------------------------------------------------------------- firm settings
@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return get_settings(db)


@router.put("/settings")
def write_settings(body: SettingsIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("settings.edit"))):
    for key, value in body.values.items():
        if key not in DEFAULT_SETTINGS:
            raise HTTPException(400, f"Unknown setting '{key}'")
        set_setting(db, key, (value or "").strip()[:2000])
    audit(db, user, "update", "settings", None, "Firm settings updated", request)
    db.commit()
    return get_settings(db)


@router.get("/system/status")
def system_status(db: Session = Depends(get_db), _: User = Depends(require("settings.edit"))):
    try:
        db_version = db.execute(text("SELECT VERSION()")).scalar()
    except Exception:
        db_version = "unknown"
    storage = settings.STORAGE_DIR
    used = sum(p.stat().st_size for p in storage.rglob("*") if p.is_file()) if storage.exists() else 0
    disk = shutil.disk_usage(storage if storage.exists() else settings.STORAGE_DIR.parent)
    return {
        "app": settings.APP_NAME, "database": db_version, "timezone": settings.TIMEZONE,
        "storage_used_bytes": used, "disk_free_bytes": disk.free,
        "scheduler_enabled": settings.ENABLE_SCHEDULER, "email_enabled": email_enabled(),
        "auto_backup": settings.AUTO_BACKUP_ENABLED, "auto_backup_hour": settings.AUTO_BACKUP_HOUR,
        "backup_keep": settings.BACKUP_KEEP, "last_auto_backup": get_setting(db, "_last_auto_backup"),
        "last_digest": get_setting(db, "_last_digest"), "max_upload_mb": settings.MAX_UPLOAD_MB,
    }


@router.post("/system/test-email", response_model=Message)
def test_email(user: User = Depends(require("settings.edit"))):
    if not email_enabled():
        raise HTTPException(400, "E-mail is not configured (set SMTP_* values in the backend .env)")
    if not send_email(user.email, "Test e-mail from " + settings.APP_NAME, "E-mail delivery works."):
        raise HTTPException(502, "Sending failed - check the SMTP settings and server log")
    return {"message": f"Test e-mail sent to {user.email}"}


# --------------------------------------------------------------------------- backups
@router.get("/backups")
def get_backups(_: User = Depends(require("backups.manage"))):
    return list_backups()


@router.post("/backups")
def make_backup(request: Request, db: Session = Depends(get_db), user: User = Depends(require("backups.manage"))):
    path = create_backup(db, "manual")
    audit(db, user, "backup", "system", None, f"Backup {path.name}", request)
    db.commit()
    prune_backups()
    return {"name": path.name, "size_bytes": path.stat().st_size}


@router.get("/backups/{name}/download")
def download_backup(name: str, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("backups.manage"))):
    try:
        path = backup_path(name)
    except (ValueError, FileNotFoundError):
        raise HTTPException(404, "Backup not found")
    audit(db, user, "download", "backup", None, name, request)
    db.commit()
    return FileResponse(path, media_type="application/zip", filename=name)


@router.delete("/backups/{name}", response_model=Message)
def delete_backup(name: str, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require("backups.manage"))):
    try:
        path = backup_path(name)
    except (ValueError, FileNotFoundError):
        raise HTTPException(404, "Backup not found")
    path.unlink()
    audit(db, user, "delete", "backup", None, name, request)
    db.commit()
    return {"message": "Backup deleted"}
