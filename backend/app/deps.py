from typing import Callable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import AuditLog, User
from .security import decode_access_token, permissions_for


def _extract_token(request: Request) -> tuple[str | None, bool]:
    """Returns (token, from_cookie)."""
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip(), False
    cookie = request.cookies.get(settings.COOKIE_NAME)
    return cookie, True


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token, from_cookie = _extract_token(request)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    # CSRF protection for cookie sessions: state-changing requests must carry a custom header,
    # which browsers never add to cross-site form posts.
    if from_cookie and request.method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("x-requested-with") != "fetch":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing X-Requested-With header")
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, please log in again")
    user = db.get(User, int(payload.get("sub", 0)))
    if not user or not user.is_active or payload.get("tv") != user.token_version:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session is no longer valid")
    request.state.user = user
    return user


def require(*perms: str) -> Callable:
    """Dependency factory: user must hold every permission listed."""

    def checker(user: User = Depends(get_current_user)) -> User:
        allowed = permissions_for(user.role)
        missing = [p for p in perms if p not in allowed]
        if missing:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"You do not have permission ({', '.join(missing)})")
        return user

    return checker


def has_perm(user: User, perm: str) -> bool:
    return perm in permissions_for(user.role)


def client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else None


def audit(db: Session, user: User | None, action: str, entity: str | None = None,
          entity_id=None, summary: str | None = None, request: Request | None = None) -> None:
    """Add an audit entry to the current transaction (committed with the caller's commit)."""
    db.add(AuditLog(
        user_id=user.id if user else None,
        action=action,
        entity=entity,
        entity_id=str(entity_id) if entity_id is not None else None,
        summary=(summary or "")[:500] or None,
        ip_address=client_ip(request),
    ))


def get_or_404(db: Session, model, obj_id: int, label: str | None = None):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{label or model.__name__} not found")
    return obj
