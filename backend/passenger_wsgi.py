"""Entry point for cPanel "Setup Python App" (Phusion Passenger).

Passenger speaks WSGI, FastAPI is ASGI: a2wsgi bridges the two. The bridge does not run FastAPI's
lifespan (startup) hook, so the database setup it would do is run here once per process, and the
background scheduler is replaced by a cron job (see scripts/run_jobs.py and DEPLOY_CPANEL.md).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("APP_ENV", "production")  # read .env.production (see app/config.py)

from a2wsgi import ASGIMiddleware  # noqa: E402

from app.main import app  # noqa: E402
from app.services.seed import init_db  # noqa: E402

init_db()  # create missing tables/columns, first admin, masters

application = ASGIMiddleware(app)
