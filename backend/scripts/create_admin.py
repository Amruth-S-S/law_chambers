"""Create an admin user, or reset an existing user's password and make them admin.

    python -m scripts.create_admin admin@yourfirm.in "New@Password1" "Adv. Name"
"""
import sys

from sqlalchemy import func, select

from app.database import SessionLocal
from app.models import User
from app.security import hash_password, validate_password_strength
from app.services.seed import init_db


def main() -> None:
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    email, password = sys.argv[1].strip().lower(), sys.argv[2]
    name = sys.argv[3] if len(sys.argv) > 3 else "Administrator"
    problem = validate_password_strength(password)
    if problem:
        sys.exit(problem)
    init_db()
    db = SessionLocal()
    try:
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if user:
            user.password_hash = hash_password(password)
            user.role, user.is_active, user.failed_attempts, user.locked_until = "admin", True, 0, None
            user.token_version += 1
            print(f"Updated {email}: password reset, role admin, unlocked.")
        else:
            db.add(User(name=name, email=email, role="admin", password_hash=hash_password(password)))
            print(f"Created admin {email}.")
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    main()
