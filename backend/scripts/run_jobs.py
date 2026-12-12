"""Run reminders / e-mail digest / auto-backup once. Use from cron when ENABLE_SCHEDULER=false.

    */30 * * * *  cd /path/to/backend && /path/to/venv/bin/python -m scripts.run_jobs
    python -m scripts.run_jobs --backup      # force a backup now
"""
import sys

from app.services.jobs import run_jobs
from app.services.seed import init_db

if __name__ == "__main__":
    init_db()
    print(run_jobs(force_backup="--backup" in sys.argv))
