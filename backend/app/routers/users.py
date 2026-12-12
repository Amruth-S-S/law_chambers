import json

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, get_current_user, get_or_404, require
from ..models import AuditLog, User
from ..schemas import AuditOut, Message, Page, ResetPasswordIn, UserBrief, UserCreate, UserOut, UserUpdate
from ..security import MENU_KEYS, MENUS, ROLE_PERMISSIONS, hash_password, menus_for, validate_password_strength
from ..utils import paginate

router = APIRouter(prefix="/api", tags=["users"])


@router.get("/users/lookup", response_model=list[UserBrief])
def lookup(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Active users, for 'assign to' dropdowns."""
    return db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.name)).all()


@router.get("/users/roles")
def roles(_: User = Depends(get_current_user)):
    return {role: sorted(perms) for role, perms in ROLE_PERMISSIONS.items()}


class MenuAccessIn(BaseModel):
    menus: list[str]


@router.get("/users/menu-access")
def menu_access(db: Session = Depends(get_db), _: User = Depends(require("users.manage"))):
    """Menus available to grant, and what each user can currently see."""
    users = db.scalars(select(User).order_by(User.is_active.desc(), User.name)).all()
    return {
        "menus": [{"key": k, "label": label} for k, label in MENUS],
        "users": [{"id": u.id, "name": u.name, "email": u.email, "role": u.role, "is_active": u.is_active,
                   "menus": menus_for(u), "restricted": bool(u.menu_access) and u.role != "admin"} for u in users],
    }


@router.put("/users/{user_id}/menus")
def set_menu_access(user_id: int, body: MenuAccessIn, request: Request, db: Session = Depends(get_db),
                    admin: User = Depends(require("users.manage"))):
    u = get_or_404(db, User, user_id, "User")
    if u.role == "admin":
        raise HTTPException(400, "Admins always see every menu")
    chosen = [k for k in MENU_KEYS if k in set(body.menus)]
    if not chosen:
        raise HTTPException(400, "Give access to at least one menu")
    u.menu_access = None if len(chosen) == len(MENU_KEYS) else json.dumps(chosen)
    audit(db, admin, "menu_access", "user", u.id, f"{u.name}: {', '.join(chosen)}", request)
    db.commit()
    return {"id": u.id, "menus": menus_for(u), "restricted": bool(u.menu_access)}


@router.get("/users", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db), _: User = Depends(require("users.manage"))):
    return db.scalars(select(User).order_by(User.is_active.desc(), User.name)).all()


def _email_taken(db: Session, email: str, exclude_id: int | None = None) -> bool:
    stmt = select(User.id).where(func.lower(User.email) == email.lower())
    if exclude_id:
        stmt = stmt.where(User.id != exclude_id)
    return db.scalar(stmt) is not None


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, db: Session = Depends(get_db),
                actor: User = Depends(require("users.manage"))):
    if _email_taken(db, body.email):
        raise HTTPException(409, "A user with this email already exists")
    problem = validate_password_strength(body.password)
    if problem:
        raise HTTPException(400, problem)
    user = User(name=body.name, email=body.email.lower(), phone=body.phone, role=body.role,
                enrollment_no=body.enrollment_no, password_hash=hash_password(body.password),
                must_change_password=True)
    db.add(user)
    db.flush()
    audit(db, actor, "create", "user", user.id, f"Created user {user.email} ({user.role})", request)
    db.commit()
    return user


@router.put("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, request: Request, db: Session = Depends(get_db),
                actor: User = Depends(require("users.manage"))):
    user = get_or_404(db, User, user_id, "User")
    if _email_taken(db, body.email, user.id):
        raise HTTPException(409, "A user with this email already exists")
    if user.id == actor.id and (body.role != "admin" or not body.is_active):
        raise HTTPException(400, "You cannot remove your own admin access or deactivate yourself")
    was_active = user.is_active
    for field in ("name", "phone", "role", "enrollment_no", "is_active"):
        setattr(user, field, getattr(body, field))
    user.email = body.email.lower()
    if was_active and not user.is_active:
        user.token_version += 1
    audit(db, actor, "update", "user", user.id, f"Updated user {user.email}", request)
    db.commit()
    return user


@router.post("/users/{user_id}/reset-password", response_model=Message)
def reset_password(user_id: int, body: ResetPasswordIn, request: Request, db: Session = Depends(get_db),
                   actor: User = Depends(require("users.manage"))):
    user = get_or_404(db, User, user_id, "User")
    problem = validate_password_strength(body.new_password)
    if problem:
        raise HTTPException(400, problem)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = True
    user.failed_attempts = 0
    user.locked_until = None
    user.token_version += 1
    audit(db, actor, "reset_password", "user", user.id, f"Reset password for {user.email}", request)
    db.commit()
    return {"message": "Password reset. The user must change it at next login."}


@router.get("/audit", response_model=Page[AuditOut])
def audit_log(page: int = 1, page_size: int = 50, entity: str | None = None, action: str | None = None,
              user_id: int | None = None, db: Session = Depends(get_db),
              _: User = Depends(require("audit.view"))):
    stmt = select(AuditLog).order_by(AuditLog.id.desc())
    if entity:
        stmt = stmt.where(AuditLog.entity == entity)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if user_id:
        stmt = stmt.where(AuditLog.user_id == user_id)
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": rows, "total": total, "page": page, "page_size": page_size}
