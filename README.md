# Case Diary — Advocate Practice Manager

A complete practice-management application for advocates and law chambers in India.

- **Frontend:** Next.js 16 (App Router, TypeScript, Tailwind CSS 4)
- **Backend:** Python FastAPI + SQLAlchemy 2
- **Database:** MySQL 8 (MariaDB 10.6+ also works)

Everything runs on your own server. Documents, backups and data never leave it.

---

## What's included

| Your requirement | Where it is in the app |
|---|---|
| **1. Case management** — court cases, case numbers, parties, courts, status, next hearing, notes | **Cases**: register / edit / search cases (number, year, type, court, hall, judge, CNR, filing date, stage, priority, handled-by). Unlimited parties per side with their advocates. Notes & updates timeline (status and stage changes are logged automatically). |
| **2. Client management** — contacts, multiple cases, meetings, pending documents | **Clients**: individuals and organisations, a client can be linked to many cases (and a case to many clients). Meetings & consultations with notes, fee and follow-up date. "Awaited documents" list per client and across all clients — mark received and upload in one step. |
| **3. Hearings & reminders** — daily schedule, automatic reminders, deadline alerts, court-wise list | **Today** dashboard (diary page) and **Hearings** calendar. Record outcome → next date is scheduled and the case updated automatically. **Pending updates** list catches past hearings with no next date. Printable **court-wise cause list PDF**. Automatic in-app reminders (today/tomorrow hearings, deadlines, awaited documents, overdue invoices, drafts to review) and an optional daily e-mail digest. |
| **4. Document management** — petitions, affidavits, orders, judgments, by case, search, versions | **Documents**: upload by case and/or client, categories, tags, document date. **Full-text search inside PDF and Word files.** Version history with "make current", inline view and download. 25 MB per file (configurable). |
| **5. Billing & accounts** — invoices, advances, outstanding, case-wise expenses, monthly reports | **Billing**: invoices with GST, discount, Indian FY numbering (INV/2026-27/0001), PDF invoices with amount in words. Payments with receipts, **advances** held and later applied to invoices. Case-wise **expenses** (recoverable or firm cost) that can be pulled into invoices. **Reports**: monthly income for the financial year (chart + table + CSV), collections by mode, top clients, outstanding by client. |
| **6. Legal drafting assistant** — templates, fill case/client details, Word/PDF export, advocate review | **Drafting**: templates with `{{placeholders}}` filled from the case, client and chamber settings; any other placeholder becomes a form field. Draft editor with preview. Workflow: Draft → Awaiting review → Approved / Changes requested → Filed. **Only advocates can approve**; exports carry a "DRAFT – PENDING ADVOCATE REVIEW" mark until approved. Export to **Word (.docx)** and **PDF**, or save the approved PDF straight into the case's documents. Six starter templates (Vakalatnama, Affidavit, Interlocutory Application, Adjournment Application, Legal Notice, Memo of Appearance) — they must be approved before first use. |
| **7. Secure login, backups, permissions** | Bcrypt passwords, httpOnly session cookie, CSRF protection, lockout after 5 failed logins, forced password change for new accounts, three roles (admin / advocate / clerk), full **activity log**, one-click and **automatic daily backups** (database + all files) with restore script. |

### Roles

| Permission | Admin | Advocate | Clerk |
|---|:-:|:-:|:-:|
| Cases, clients, hearings, tasks, documents (view & edit) | ✓ | ✓ | ✓ |
| Delete cases, clients, documents, payments | ✓ | ✓ | — |
| Approve drafts and templates | ✓ | ✓ | — |
| Billing (view, invoices, payments, expenses) | ✓ | ✓ | ✓ (no delete) |
| Income reports | ✓ | ✓ | — |
| Chamber settings, users, backups, activity log | ✓ | — | — |

The matrix lives in `backend/app/security.py` (`ROLE_PERMISSIONS`) if you want to change it.

---

## Quick start with Docker

```bash
cp .env.example .env          # set passwords, SECRET_KEY and the first admin account
docker compose up -d --build
```

Open **http://localhost:3000** and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. You'll be asked to set your own password. Then open **Settings → Chamber details** and fill in your name, enrolment number, address and bank details (they appear on invoices and in drafts).

Optional sample data: `docker compose exec backend python -m scripts.seed_demo`

---

## Manual setup (without Docker)

### 1. MySQL

Local XAMPP MySQL/MariaDB (user `root`, no password) — run in phpMyAdmin → SQL:

```sql
CREATE DATABASE advocate_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

The default connection is `DATABASE_URL=mysql+pymysql://root@localhost:3306/advocate_db?charset=utf8mb4` (no username/password needed).

Tables are created automatically when the backend starts. `backend/schema.sql` has the same DDL if your DBA prefers to create them by hand.

### 2. Backend (Python 3.11+)

```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # set DATABASE_URL, SECRET_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

API docs: http://127.0.0.1:8000/api/docs

Optional sample data (5 clients, 6 cases, hearings, invoices…): `python -m scripts.seed_demo`

### 3. Frontend (Node 20+)

```bash
cd frontend
npm install
cp .env.example .env        # BACKEND_URL=http://127.0.0.1:8000
npm run build
npm start                   # http://localhost:3000
```

For development use `npm run dev` instead of build + start.

> `BACKEND_URL` is read **at build time** (it becomes the `/api` proxy target). Rebuild the frontend if the backend address changes.

---

## How it fits together

```
 Browser ──► Next.js :3000 ──/api/*──► FastAPI :8000 ──► MySQL
               (pages)       proxy       │
                                         ├── storage/   uploaded documents (outside the web root)
                                         └── backups/   daily zip backups
```

The browser only talks to Next.js; `/api/*` is proxied to FastAPI. The login cookie is therefore first-party, `httpOnly` and `SameSite=Lax`, and no CORS setup is needed. Mutating requests must carry `X-Requested-With: fetch` (the frontend adds it), which blocks cross-site form attacks. API clients can also use `Authorization: Bearer <token>` from `/api/auth/login`.

### Background jobs

With `ENABLE_SCHEDULER=true` (default) the backend runs, every 30 minutes:

- reminder generation (idempotent — each reminder is created once per user),
- the daily e-mail digest at `DAILY_DIGEST_HOUR` (only if `SMTP_HOST` is set),
- the automatic backup once a day after `AUTO_BACKUP_HOUR`, keeping the last `BACKUP_KEEP`.

A MySQL named lock makes sure only one worker runs them when you start several uvicorn workers. If you prefer cron, set `ENABLE_SCHEDULER=false` and run:

```cron
*/30 * * * *  cd /srv/advocate/backend && .venv/bin/python -m scripts.run_jobs
```

### Backups and restore

**Settings → Backups and system** lists backups and lets you create or download one. Each zip contains `database.sql` (via `mysqldump`; a `data.json` export is used if `mysqldump` is unavailable), every uploaded document, and a manifest. Keep a copy off the server.

Restore (stop the backend first; this overwrites the current data):

```bash
cd backend
python -m scripts.restore_backup backups/backup_20261013_010000_auto.zip --yes
```

Locked out? `python -m scripts.create_admin you@chamber.in "New@Password1" "Adv. Your Name"` resets (or creates) an admin account.

---

## Drafting templates

Write templates as plain text. Formatting rules (same in the preview, Word and PDF):

| Write | Result |
|---|---|
| `# BEFORE THE …` | centred bold heading |
| `## Case No. …` | bold heading, left |
| `>> Advocate for the Petitioner` | right-aligned line (signature blocks) |
| `**text**` | bold |
| `---` | page break |
| blank line | new paragraph (single line breaks are kept) |

Placeholders filled automatically: `{{today}}`, `{{today_long}}`, `{{firm_name}}`, `{{advocate_name}}`, `{{advocate_enrollment}}`, `{{firm_address}}`, `{{firm_phone}}`, `{{firm_email}}`, `{{client_name}}`, `{{client_address}}`, `{{client_phone}}`, `{{client_email}}`, `{{client_occupation}}`, `{{case_number}}`, `{{case_year}}`, `{{case_type}}`, `{{case_title}}`, `{{court_name}}`, `{{court_location}}`, `{{court_hall}}`, `{{judge}}`, `{{cnr_number}}`, `{{filing_date}}`, `{{next_hearing_date}}`, `{{case_stage}}`, `{{client_role}}`, `{{petitioner_names}}`, `{{respondent_names}}`, `{{petitioner_label}}`, `{{respondent_label}}`, `{{opposing_counsel}}`.

Any other name, such as `{{relief_sought}}`, becomes a field the user fills in when generating the draft. Empty fields appear as `[RELIEF SOUGHT]` and are highlighted until filled. Editing an approved template's wording withdraws its approval.

For Hindi, Kannada, Tamil or other scripts in PDFs, set `PDF_FONT_PATH` to a TTF that covers the script (e.g. a Noto font). Word exports need nothing extra.

---

## Production checklist

- Put Nginx (or Caddy) in front of Next.js with HTTPS, then set `COOKIE_SECURE=true` in the backend `.env`.
  ```nginx
  server {
      listen 443 ssl;  server_name diary.yourchamber.in;
      client_max_body_size 30m;
      location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host;
                   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
                   proxy_set_header X-Forwarded-Proto $scheme; }
  }
  ```
- Use a long random `SECRET_KEY` and a dedicated MySQL user.
- Run the backend with systemd or supervisor, e.g. `uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2 --proxy-headers`, and the frontend with systemd or `pm2 start npm --name diary -- start`.
- Keep `backend/storage/` and `backend/backups/` on a disk that is itself backed up.
- Raise `MAX_UPLOAD_MB` in the backend `.env` and `proxyClientMaxBodySize` in `frontend/next.config.ts` together if you need bigger files.

---

## Tests

The backend suite runs every module end to end (auth, permissions, lockout, CSRF, cases, hearings, documents with full-text search and versions, drafting workflow and exports, invoices/GST/advances, reports, reminders, backups, audit) against a **separate** MySQL database that it wipes first:

```bash
cd backend
TEST_DATABASE_URL="mysql+pymysql://user:pass@127.0.0.1:3306/advocate_test?charset=utf8mb4" pytest -q
```

Frontend type-check: `cd frontend && npm run typecheck`.

---

## Project layout

```
backend/
  app/
    main.py            FastAPI app, middleware, scheduler start-up
    config.py          .env settings, local time zone helpers
    models.py          all MySQL tables
    schemas.py         request / response validation
    security.py        passwords, tokens, role → permission matrix
    deps.py            current user, permission checks, audit helper
    routers/           auth, users, clients, cases, hearings, tasks, documents, drafting, billing, dashboard, system
    services/          exporter (Word/PDF), drafting, ledger, reminders, jobs, backup, storage, text extraction, seed
  scripts/             seed_demo, run_jobs, create_admin, restore_backup, export_schema
  tests/               end-to-end API tests
frontend/
  app/(app)/           Today, cases, clients, hearings, tasks, documents, drafting, billing, reports, settings, reminders
  app/login/           sign-in page
  components/          UI kit, forms, modals, pickers
  lib/                 API client, types, formatting
docker-compose.yml     MySQL + backend + frontend
```

## Not included (good next steps)

- SMS / WhatsApp reminders (add a sender next to `services/emailer.py`; reminders are already generated per user).
- Automatic case-status sync from eCourts (the CNR number is stored for this).
- A client-facing portal.
