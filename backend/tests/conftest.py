"""Test setup: runs against a separate MySQL database (TEST_DATABASE_URL) which is wiped first.

    TEST_DATABASE_URL=mysql+pymysql://user:pass@127.0.0.1:3306/advocate_test pytest -q
"""
import os
import shutil
import tempfile

import pytest

TEST_DB = os.environ.get("TEST_DATABASE_URL",
                         "mysql+pymysql://advocate:advocate_pass@127.0.0.1:3306/advocate_test?charset=utf8mb4")
_tmp = tempfile.mkdtemp(prefix="advocate-test-")
os.environ.update({
    "DATABASE_URL": TEST_DB,
    "SECRET_KEY": "test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz",
    "STORAGE_DIR": os.path.join(_tmp, "storage"),
    "BACKUP_DIR": os.path.join(_tmp, "backups"),
    "ENABLE_SCHEDULER": "false",
    "ADMIN_EMAIL": "admin@test.local",
    "ADMIN_PASSWORD": "Admin@12345",
    "SMTP_HOST": "",
})

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    Base.metadata.drop_all(bind=engine)
    with TestClient(app) as c:  # lifespan creates tables + admin + templates
        c.headers["X-Requested-With"] = "fetch"
        yield c
    shutil.rmtree(_tmp, ignore_errors=True)
