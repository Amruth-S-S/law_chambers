# Hosting the backend on cPanel

This runs the FastAPI backend through cPanel's **Setup Python App** (Phusion Passenger).
`backend/passenger_wsgi.py` is the entry point; it wraps the FastAPI app with `a2wsgi` and creates the
database tables on start-up. Reminders, e-mail digests and backups run from a **cron job**.

Replace these placeholders throughout:

| Placeholder | Example |
|---|---|
| `CPUSER` | your cPanel username |
| `api.example.com` | the subdomain for the backend |
| `app.example.com` | where the frontend is hosted |

---

## 0. Check what your hosting supports

- cPanel shows **Setup Python App** under *Software*. If it is missing, ask your host to enable it
  (CloudLinux Python Selector) or use a VPS instead.
- **Python 3.10 or newer** must be offered (choose 3.11 or 3.12). The code does not run on 3.9 or older.
- **Terminal** (under *Advanced*) or SSH access makes the steps below much easier.

## 1. Create the subdomain and SSL

1. *Domains* → **Create a new domain** → `api.example.com`.
   Set its document root to `api.example.com` (any empty folder). **Do not** point it at the backend folder.
2. *SSL/TLS Status* → run **AutoSSL** so `https://api.example.com` has a certificate.

## 2. Create the MySQL database

*MySQL® Databases*:

1. Create a database, e.g. `advocate` → cPanel names it `CPUSER_advocate`.
2. Create a user, e.g. `advapp` → `CPUSER_advapp`, with a strong password.
3. **Add User To Database** → tick **ALL PRIVILEGES**.

Your connection string (used in step 5):

```
DATABASE_URL=mysql+pymysql://CPUSER_advapp:PASSWORD@localhost:3306/CPUSER_advocate?charset=utf8mb4
```

If the password contains `@ : / ? # %`, URL-encode it (e.g. `@` → `%40`), or pick a password without them.

## 3. Upload the code (outside public_html)

In **Terminal**:

```bash
cd ~
git clone https://github.com/Amruth-S-S/law_chambers.git
```

For a private repository, use a GitHub Personal Access Token as the password, or use
*Git™ Version Control* → **Create** with the clone URL. Either way the backend ends up in
`/home/CPUSER/law_chambers/backend`.

> Keep the code **outside** `public_html`, so `.env`, uploaded documents and backups can never be
> downloaded from the web.

## 4. Create the Python app

*Setup Python App* → **Create Application**:

| Field | Value |
|---|---|
| Python version | 3.11 or 3.12 |
| Application root | `law_chambers/backend` |
| Application URL | `api.example.com` |
| Application startup file | `passenger_wsgi.py` |
| Application Entry point | `application` |
| Passenger log file | `/home/CPUSER/law_chambers/backend/logs/passenger.log` |

Click **Create**. At the top of the page cPanel shows a command like:

```bash
source /home/CPUSER/virtualenv/law_chambers/backend/3.11/bin/activate && cd /home/CPUSER/law_chambers/backend
```

Run it in Terminal, then install the packages:

```bash
mkdir -p logs
pip install --upgrade pip
pip install -r requirements.txt
```

## 5. Create the `.env.production` file

The server reads **`backend/.env.production`** (`passenger_wsgi.py` sets `APP_ENV=production`), while your
PC keeps using `backend/.env`. Both files stay out of git. If you already prepared
`backend/.env.production` on your PC, upload it to `/home/CPUSER/law_chambers/backend` with File Manager
and skip to the `chmod` below. Otherwise create it on the server:

```bash
cp .env.example .env.production
python -c "import secrets; print(secrets.token_urlsafe(48))"   # copy the output for SECRET_KEY
nano .env.production
```

Set at least these values:

```ini
DATABASE_URL=mysql+pymysql://CPUSER_advapp:PASSWORD@localhost:3306/CPUSER_advocate?charset=utf8mb4
SECRET_KEY=<the random value you just generated>
COOKIE_SECURE=true
CORS_ORIGINS=https://app.example.com
TIMEZONE=Asia/Kolkata

ADMIN_NAME=Administrator
ADMIN_EMAIL=you@yourfirm.com
ADMIN_PASSWORD=<a strong first password>

STORAGE_DIR=./storage
BACKUP_DIR=./backups
MYSQLDUMP_PATH=/usr/bin/mysqldump

# cron runs the jobs instead (step 7)
ENABLE_SCHEDULER=false
```

Optional: fill the `SMTP_*` values (cPanel *Email Accounts* → *Connect Devices* shows the server,
port and username) to send the daily hearing digest.

Save (`Ctrl+O`, `Enter`, `Ctrl+X`), then protect the file:

```bash
chmod 600 .env.production
```

## 6. Start and test

*Setup Python App* → your app → **Restart**. Then open:

- `https://api.example.com/api/health` → should show `{"status":"ok", ...}`
- `https://api.example.com/api/docs` → the API documentation page

The first start creates all tables, the masters and the first admin account (from `ADMIN_EMAIL` /
`ADMIN_PASSWORD`). Log in once and change that password.

## 7. Cron job for reminders and backups

*Cron Jobs* → **Add New Cron Job** → *Common Settings*: **Twice an hour** (`*/30 * * * *`). Command:

```bash
cd /home/CPUSER/law_chambers/backend && APP_ENV=production /home/CPUSER/virtualenv/law_chambers/backend/3.11/bin/python -m scripts.run_jobs >> logs/jobs.log 2>&1
```

(Use the same Python version number as in step 4. `APP_ENV=production` makes the job read
`.env.production`, like the website does.) This sends hearing and deadline reminders, the
morning digest, and makes the daily backup at `AUTO_BACKUP_HOUR`.

## 8. Point the frontend at the backend

The frontend proxies `/api/*` to `BACKEND_URL`, which is read **when the frontend is built**.
Next.js picks the file by command, so no switching is needed:

| File | Used by | Value |
|---|---|---|
| `frontend/.env.development` | `npm run dev` on your PC | `http://127.0.0.1:8000` |
| `frontend/.env.production` | `npm run build` / `npm start` on the live site | `https://api.example.com` |

Set your real API address in `frontend/.env.production`.

Rebuild and restart the frontend (`npm run build`, then `npm start`, or redeploy on your host).
Users only ever open the frontend address; they never need the API address.

---

## Updating to a new version

```bash
source /home/CPUSER/virtualenv/law_chambers/backend/3.11/bin/activate
cd /home/CPUSER/law_chambers
git pull
cd backend
pip install -r requirements.txt
touch tmp/restart.txt        # or press Restart in Setup Python App
```

New tables and columns are added automatically on restart.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Incomplete response" / 503 / blank page | Read `logs/passenger.log` and `stderr.log` in the backend folder; the last lines show the Python error. |
| `TypeError: unsupported operand type(s) for \|` | Python is older than 3.10. Recreate the app with 3.11 or 3.12. |
| `ModuleNotFoundError` | Packages were installed outside the app's virtualenv. Run the `source …/activate` command from step 4, then `pip install -r requirements.txt`. |
| `Access denied for user` | Use the full prefixed names (`CPUSER_advapp`, `CPUSER_advocate`) and check the user was added to the database with ALL PRIVILEGES. |
| Login works but you are logged out immediately | `COOKIE_SECURE=true` needs the frontend on **https**. |
| Large uploads fail | Ask the host to raise the request body limit (Apache `LimitRequestBody` / LiteSpeed) to match `MAX_UPLOAD_MB`. |
| Backups contain no database dump | Check the path with `which mysqldump` and set `MYSQLDUMP_PATH` to it. |
| Changes in `.env.production` have no effect | Restart the app after every change. Check you edited `.env.production` (the server ignores `.env` when that file exists). |
