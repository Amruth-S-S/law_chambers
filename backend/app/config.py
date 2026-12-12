import os
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Which settings file to read:
#   APP_ENV=production (set by passenger_wsgi.py on the cPanel server) -> .env.production
#   anything else (local `uvicorn` on your PC)                         -> .env
APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
ENV_FILE = BASE_DIR / (".env.production" if APP_ENV == "production" else ".env")
if APP_ENV == "production" and not ENV_FILE.exists():
    ENV_FILE = BASE_DIR / ".env"  # fall back so a server with only a .env keeps working
load_dotenv(ENV_FILE)


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _path(value: str | None, default: str) -> Path:
    p = Path(value or default)
    if not p.is_absolute():
        p = (BASE_DIR / p).resolve()
    return p


class Settings:
    APP_NAME: str = os.getenv("APP_NAME", "Advocate Practice Manager")
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "mysql+pymysql://root@localhost:3306/advocate_db?charset=utf8mb4",
    )
    SECRET_KEY: str = os.getenv("SECRET_KEY", "dev-secret-change-me")
    ACCESS_TOKEN_MINUTES: int = int(os.getenv("ACCESS_TOKEN_MINUTES", "720"))
    COOKIE_NAME: str = "adv_session"
    COOKIE_SECURE: bool = _bool(os.getenv("COOKIE_SECURE"), False)
    CORS_ORIGINS: list[str] = [
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()
    ]
    TIMEZONE: str = os.getenv("TIMEZONE", "Asia/Kolkata")

    ADMIN_NAME: str = os.getenv("ADMIN_NAME", "Administrator")
    ADMIN_EMAIL: str = os.getenv("ADMIN_EMAIL", "admin@example.com")
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "Admin@12345")

    STORAGE_DIR: Path = _path(os.getenv("STORAGE_DIR"), "./storage")
    BACKUP_DIR: Path = _path(os.getenv("BACKUP_DIR"), "./backups")
    MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "25"))
    ALLOWED_EXTENSIONS: set[str] = {
        ".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt",
        ".jpg", ".jpeg", ".png", ".gif", ".webp", ".tif", ".tiff",
        ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".zip", ".mp3", ".m4a", ".mp4",
    }

    REMINDER_INTERVAL_MINUTES: int = int(os.getenv("REMINDER_INTERVAL_MINUTES", "30"))
    DEADLINE_ALERT_DAYS: int = int(os.getenv("DEADLINE_ALERT_DAYS", "3"))
    DAILY_DIGEST_HOUR: int = int(os.getenv("DAILY_DIGEST_HOUR", "7"))

    AUTO_BACKUP_ENABLED: bool = _bool(os.getenv("AUTO_BACKUP_ENABLED"), True)
    AUTO_BACKUP_HOUR: int = int(os.getenv("AUTO_BACKUP_HOUR", "1"))
    BACKUP_KEEP: int = int(os.getenv("BACKUP_KEEP", "14"))
    MYSQLDUMP_PATH: str = os.getenv("MYSQLDUMP_PATH", "mysqldump")
    ENABLE_SCHEDULER: bool = _bool(os.getenv("ENABLE_SCHEDULER"), True)

    SMTP_HOST: str = os.getenv("SMTP_HOST", "")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587") or 587)
    SMTP_USER: str = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM: str = os.getenv("SMTP_FROM", "")
    SMTP_TLS: bool = _bool(os.getenv("SMTP_TLS"), True)

    PDF_FONT_PATH: str = os.getenv("PDF_FONT_PATH", "")


settings = Settings()
TZ = ZoneInfo(settings.TIMEZONE)


def now_local() -> datetime:
    """Naive datetime in the configured local time zone (stored as-is in MySQL)."""
    return datetime.now(TZ).replace(tzinfo=None, microsecond=0)


def today_local() -> date:
    return datetime.now(TZ).date()
