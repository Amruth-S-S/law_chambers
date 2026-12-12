from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from .config import settings

ALGORITHM = "HS256"

# --------------------------------------------------------------------------- roles & permissions
ALL_PERMISSIONS = [
    "cases.view", "cases.edit", "cases.delete",
    "clients.view", "clients.edit", "clients.delete",
    "hearings.view", "hearings.edit",
    "tasks.view", "tasks.edit",
    "appointments.view", "appointments.edit",
    "documents.view", "documents.edit", "documents.delete",
    "drafts.view", "drafts.edit", "drafts.approve",
    "templates.view", "templates.edit", "templates.approve",
    "billing.view", "billing.edit", "billing.delete",
    "reports.view", "masters.manage",
    "settings.edit", "users.manage", "backups.manage", "audit.view",
]

ROLE_PERMISSIONS: dict[str, set[str]] = {
    # Full control of the practice
    "admin": set(ALL_PERMISSIONS),
    # Advocates: all legal & billing work, can approve drafts/templates; no user/backup admin
    "advocate": set(ALL_PERMISSIONS) - {"settings.edit", "users.manage", "backups.manage", "audit.view"},
    # Clerks / office staff: day-to-day data entry, no deletions, approvals or reports
    "clerk": {
        "cases.view", "cases.edit",
        "clients.view", "clients.edit",
        "hearings.view", "hearings.edit",
        "tasks.view", "tasks.edit",
        "appointments.view", "appointments.edit",
        "documents.view", "documents.edit",
        "drafts.view", "drafts.edit",
        "templates.view",
        "billing.view", "billing.edit",
    },
}
ROLES = list(ROLE_PERMISSIONS.keys())

# Sidebar menus an admin can grant per user (Settings -> Menu access). Settings itself is always reachable.
MENUS = [
    ("today", "Today"), ("masters", "Masters"), ("cases", "Cases"), ("clients", "Clients"),
    ("hearings", "Hearings"), ("hearing_list", "Hearing list"), ("completed_hearings", "Completed hearings"),
    ("appointments", "Appointments"), ("completed_appointments", "Completed appointments"),
    ("tasks", "Tasks"), ("documents", "Documents"), ("drafting", "Drafting"), ("billing", "Billing"),
    ("reports", "Reports"),
]
MENU_KEYS = [k for k, _ in MENUS]


def menus_for(user) -> list[str]:
    """Menu keys the user may see. Admins always get every menu so nobody can lock the office out."""
    import json
    if user.role == "admin" or not user.menu_access:
        return list(MENU_KEYS)
    try:
        chosen = set(json.loads(user.menu_access))
    except (ValueError, TypeError):
        return list(MENU_KEYS)
    return [k for k in MENU_KEYS if k in chosen]


def permissions_for(role: str) -> set[str]:
    return ROLE_PERMISSIONS.get(role, set())


# --------------------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt(rounds=12)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], hashed.encode())
    except ValueError:
        return False


def validate_password_strength(password: str) -> str | None:
    if len(password) < 8:
        return "Password must be at least 8 characters long"
    if not any(c.isdigit() for c in password) or not any(c.isalpha() for c in password):
        return "Password must contain letters and numbers"
    return None


# --------------------------------------------------------------------------- tokens
def create_access_token(user_id: int, token_version: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "tv": token_version,
        "iat": now,
        "exp": now + timedelta(minutes=settings.ACCESS_TOKEN_MINUTES),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
