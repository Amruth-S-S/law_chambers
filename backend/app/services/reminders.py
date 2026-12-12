"""Reminder engine: creates in-app notifications (and an optional daily e-mail digest).

Safe to run repeatedly - every notification has a unique (user, ref_key), so nothing is duplicated.
"""
import logging
from datetime import timedelta
from html import escape

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from ..config import now_local, settings, today_local
from ..models import ClientDocumentRequest, Draft, Hearing, Invoice, Notification, Task, User
from ..security import permissions_for
from ..utils import fmt_date, fmt_inr, get_setting, set_setting
from .emailer import email_enabled, send_email
from .ledger import OPEN_STATUSES

log = logging.getLogger(__name__)


def generate_notifications(db: Session) -> int:
    today = today_local()
    tomorrow = today + timedelta(days=1)
    users = db.scalars(select(User).where(User.is_active.is_(True))).all()

    def with_perm(perm: str) -> list[int]:
        return [u.id for u in users if perm in permissions_for(u.role)]

    candidates: list[dict] = []

    def notify(user_ids, kind, title, message, link, ref_key, due_date=None):
        for uid in set(user_ids):
            candidates.append(dict(user_id=uid, kind=kind, title=title[:250], message=message, link=link,
                                   ref_key=ref_key[:150], due_date=due_date))

    # 1. hearings today & tomorrow
    hearings = db.scalars(select(Hearing).options(joinedload(Hearing.case)).where(
        Hearing.status == "scheduled", Hearing.hearing_date.in_((today, tomorrow)))).all()
    for h in hearings:
        c = h.case
        when = "today" if h.hearing_date == today else "tomorrow"
        place = c.court_name + (f", Hall {c.court_hall}" if c.court_hall else "")
        recipients = with_perm("hearings.view")
        notify(recipients, "hearing", f"Hearing {when}: {c.case_number}",
               f"{c.title} - {place}." + (f" Purpose: {h.purpose}." if h.purpose else ""),
               f"/cases/{c.id}", f"hearing:{h.id}:{h.hearing_date}:{when}", h.hearing_date)

    # 2. past hearings without outcome / next date
    stale = db.scalars(select(Hearing).options(joinedload(Hearing.case)).where(
        Hearing.status == "scheduled", Hearing.hearing_date < today,
        Hearing.hearing_date >= today - timedelta(days=30))).all()
    for h in stale:
        c = h.case
        recipients = [c.assigned_to_id] if c.assigned_to_id else with_perm("hearings.edit")
        notify(recipients, "hearing", f"Update hearing outcome: {c.case_number}",
               f"Hearing of {fmt_date(h.hearing_date)} in {c.title} has no outcome or next date recorded.",
               f"/cases/{c.id}?tab=hearings", f"hearing-update:{h.id}:{h.hearing_date}", h.hearing_date)

    # 3. task deadlines
    horizon = today + timedelta(days=settings.DEADLINE_ALERT_DAYS)
    tasks = db.scalars(select(Task).where(Task.status != "done", Task.due_date.is_not(None),
                                          Task.due_date <= horizon)).all()
    for t in tasks:
        state = "overdue" if t.due_date < today else ("today" if t.due_date == today else "due")
        recipients = [t.assigned_to_id] if t.assigned_to_id else with_perm("tasks.view")
        label = {"overdue": "Overdue", "today": "Due today", "due": f"Due {fmt_date(t.due_date)}"}[state]
        notify(recipients, "deadline", f"{label}: {t.title}", t.description or None,
               f"/cases/{t.case_id}?tab=tasks" if t.case_id else "/tasks",
               f"task:{t.id}:{t.due_date}:{state}", t.due_date)

    # 4. pending client documents
    reqs = db.scalars(select(ClientDocumentRequest).options(joinedload(ClientDocumentRequest.client)).where(
        ClientDocumentRequest.status == "pending", ClientDocumentRequest.due_date.is_not(None),
        ClientDocumentRequest.due_date <= horizon)).all()
    for r in reqs:
        state = "overdue" if r.due_date < today else "due"
        notify(with_perm("clients.view"), "client_doc",
               f"{'Overdue' if state == 'overdue' else 'Awaited'} from client: {r.document_name}",
               f"{r.client.name} - expected by {fmt_date(r.due_date)}.", f"/clients/{r.client_id}",
               f"docreq:{r.id}:{r.due_date}:{state}", r.due_date)

    # 5. overdue invoices
    invoices = db.scalars(select(Invoice).options(joinedload(Invoice.client)).where(
        Invoice.status.in_(OPEN_STATUSES), Invoice.due_date < today)).all()
    for inv in invoices:
        bal = float(inv.total) - float(inv.amount_paid)
        notify(with_perm("billing.view"), "invoice", f"Invoice overdue: {inv.invoice_number}",
               f"{inv.client.name} - balance Rs. {fmt_inr(bal)} was due on {fmt_date(inv.due_date)}.",
               f"/billing/invoices/{inv.id}", f"invoice-overdue:{inv.id}:{inv.due_date}", inv.due_date)

    # 6. drafts awaiting advocate review
    drafts = db.scalars(select(Draft).where(Draft.status == "in_review")).all()
    for d in drafts:
        notify(with_perm("drafts.approve"), "draft", f"Draft awaiting your review: {d.title}",
               "Please review before it is filed.", f"/drafting/drafts/{d.id}",
               f"draft-review:{d.id}:{d.submitted_at}")

    if not candidates:
        return 0
    keys = {c["ref_key"] for c in candidates}
    existing = set()
    key_list = list(keys)
    for i in range(0, len(key_list), 500):
        existing |= set(db.execute(select(Notification.user_id, Notification.ref_key).where(
            Notification.ref_key.in_(key_list[i:i + 500]))).all())
    created = 0
    for c in candidates:
        if (c["user_id"], c["ref_key"]) in existing:
            continue
        existing.add((c["user_id"], c["ref_key"]))
        db.add(Notification(**c))
        created += 1
    # housekeeping: forget read notifications after 60 days
    db.execute(delete(Notification).where(Notification.is_read.is_(True),
                                          Notification.created_at < now_local() - timedelta(days=60)))
    db.commit()
    return created


def send_daily_digest(db: Session, force: bool = False) -> int:
    """E-mail each active user today's & tomorrow's hearings plus their overdue tasks (once per day)."""
    if not email_enabled():
        return 0
    today = today_local()
    now = now_local()
    if not force and (now.hour < settings.DAILY_DIGEST_HOUR or get_setting(db, "_last_digest") == today.isoformat()):
        return 0
    tomorrow = today + timedelta(days=1)
    hearings = db.scalars(select(Hearing).options(joinedload(Hearing.case)).where(
        Hearing.status == "scheduled", Hearing.hearing_date.in_((today, tomorrow)))
        .order_by(Hearing.hearing_date)).all()
    firm = get_setting(db, "firm_name") or settings.APP_NAME
    sent = 0
    for u in db.scalars(select(User).where(User.is_active.is_(True))).all():
        tasks = db.scalars(select(Task).where(Task.status != "done", Task.due_date <= today,
                                              (Task.assigned_to_id == u.id) | Task.assigned_to_id.is_(None))).all()
        if not hearings and not tasks:
            continue
        lines, html = [], [f"<h2>{escape(firm)} - {today.strftime('%d %b %Y')}</h2>"]
        for label, day in (("Today", today), ("Tomorrow", tomorrow)):
            day_h = [h for h in hearings if h.hearing_date == day]
            lines.append(f"\n{label}'s hearings ({len(day_h)}):")
            html.append(f"<h3>{label}'s hearings ({len(day_h)})</h3><ul>")
            for h in day_h:
                c = h.case
                row = f"{c.case_number} - {c.title} - {c.court_name}" + (f" (Hall {c.court_hall})" if c.court_hall
                                                                        else "") + (f" - {h.purpose}" if h.purpose else "")
                lines.append("  - " + row)
                html.append(f"<li>{escape(row)}</li>")
            html.append("</ul>")
        if tasks:
            lines.append(f"\nTasks due / overdue ({len(tasks)}):")
            html.append(f"<h3>Tasks due / overdue ({len(tasks)})</h3><ul>")
            for t in tasks:
                row = f"{t.title} (due {fmt_date(t.due_date)})"
                lines.append("  - " + row)
                html.append(f"<li>{escape(row)}</li>")
            html.append("</ul>")
        if send_email(u.email, f"{firm}: hearings & tasks for {today.strftime('%d %b')}",
                      "\n".join(lines), "".join(html)):
            sent += 1
    set_setting(db, "_last_digest", today.isoformat())
    db.commit()
    return sent
