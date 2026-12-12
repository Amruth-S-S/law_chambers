from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import now_local, settings
from ..database import get_db
from ..deps import audit, get_current_user
from ..models import User
from ..schemas import ChangePasswordIn, LoginIn, MeOut, Message, UserOut
from ..security import (
    create_access_token, hash_password, permissions_for, validate_password_strength, verify_password, menus_for,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

MAX_FAILED = 5
LOCK_MINUTES = 15


def _me(user: User) -> dict:
    return {"user": UserOut.model_validate(user), "permissions": sorted(permissions_for(user.role)),
            "menus": menus_for(user)}


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        settings.COOKIE_NAME, token,
        max_age=settings.ACCESS_TOKEN_MINUTES * 60,
        httponly=True, secure=settings.COOKIE_SECURE, samesite="lax", path="/",
    )


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    now = now_local()
    if user and user.locked_until and user.locked_until > now:
        mins = int((user.locked_until - now).total_seconds() // 60) + 1
        raise HTTPException(429, f"Account locked after repeated failed logins. Try again in {mins} minute(s).")
    if not user or not verify_password(body.password, user.password_hash):
        if user:
            user.failed_attempts = (user.failed_attempts or 0) + 1
            if user.failed_attempts >= MAX_FAILED:
                user.locked_until = now + timedelta(minutes=LOCK_MINUTES)
                user.failed_attempts = 0
            audit(db, user, "login_failed", "user", user.id, f"Failed login for {user.email}", request)
            db.commit()
        raise HTTPException(401, "Invalid email or password")
    if not user.is_active:
        raise HTTPException(403, "This account has been deactivated")

    user.failed_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    audit(db, user, "login", "user", user.id, f"{user.email} logged in", request)
    db.commit()
    token = create_access_token(user.id, user.token_version)
    _set_cookie(response, token)
    return {**_me(user), "access_token": token, "token_type": "bearer"}


@router.post("/logout", response_model=Message)
def logout(response: Response):
    response.delete_cookie(settings.COOKIE_NAME, path="/")
    return {"message": "Logged out"}


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(get_current_user)):
    return _me(user)


@router.post("/change-password")
def change_password(body: ChangePasswordIn, request: Request, response: Response,
                    user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    problem = validate_password_strength(body.new_password)
    if problem:
        raise HTTPException(400, problem)
    if body.new_password == body.current_password:
        raise HTTPException(400, "New password must be different from the current one")
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.token_version = (user.token_version or 0) + 1  # sign out other sessions
    audit(db, user, "password_change", "user", user.id, "Password changed", request)
    db.commit()
    _set_cookie(response, create_access_token(user.id, user.token_version))
    return _me(user)
