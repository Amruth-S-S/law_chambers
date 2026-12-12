from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from ..config import today_local
from ..database import get_db
from ..deps import get_current_user, has_perm
from ..models import (
    Case, Client, ClientDocumentRequest, Draft, Hearing, Invoice, Notification, Payment, Task, User,
)
from ..schemas import HearingOut
from ..services.ledger import OPEN_STATUSES
from .clients import request_out
from .drafting import draft_out
from .tasks import task_out

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    today = today_local()
    tomorrow = today + timedelta(days=1)
    week_end = today + timedelta(days=7)

    def hearings_on(start, end=None, status="scheduled"):
        stmt = select(Hearing).join(Hearing.case).options(joinedload(Hearing.case).selectinload(Case.clients))
        stmt = stmt.where(Hearing.hearing_date >= start, Hearing.hearing_date <= (end or start))
        if status:
            stmt = stmt.where(Hearing.status == status)
        stmt = stmt.order_by(Hearing.hearing_date, Case.court_name, Case.court_hall, Hearing.hearing_time)
        return [HearingOut.model_validate(h).model_dump() for h in db.scalars(stmt).unique()]

    todays = hearings_on(today, status=None)
    todays = [h for h in todays if h["status"] != "cancelled"]
    tomorrow_list = hearings_on(tomorrow)
    week_count = db.scalar(select(func.count(Hearing.id)).where(
        Hearing.status == "scheduled", Hearing.hearing_date > today, Hearing.hearing_date <= week_end)) or 0
    pending_updates = db.scalar(select(func.count(Hearing.id)).where(
        Hearing.status == "scheduled", Hearing.hearing_date < today)) or 0

    open_tasks = db.scalars(select(Task).where(Task.status != "done", Task.due_date.is_not(None),
                                               Task.due_date <= week_end)
                            .order_by(Task.due_date, Task.id).limit(15)).all()
    overdue_tasks = db.scalar(select(func.count(Task.id)).where(Task.status != "done", Task.due_date < today)) or 0
    pending_task_total = db.scalar(select(func.count(Task.id)).where(Task.status != "done")) or 0

    pending_docs = db.scalars(select(ClientDocumentRequest).where(ClientDocumentRequest.status == "pending")
                              .order_by(ClientDocumentRequest.due_date.is_(None), ClientDocumentRequest.due_date)
                              .limit(10)).all()
    pending_docs_total = db.scalar(select(func.count(ClientDocumentRequest.id)).where(
        ClientDocumentRequest.status == "pending")) or 0

    drafts_review = db.scalars(select(Draft).where(Draft.status == "in_review")
                               .order_by(Draft.submitted_at).limit(10)).all()
    drafts_changes = db.scalar(select(func.count(Draft.id)).where(Draft.status == "changes_requested")) or 0

    stats = {
        "active_cases": db.scalar(select(func.count(Case.id)).where(Case.status.notin_(("disposed", "closed")))) or 0,
        "clients": db.scalar(select(func.count(Client.id))) or 0,
        "hearings_today": len(todays),
        "hearings_tomorrow": len(tomorrow_list),
        "hearings_this_week": week_count,
        "hearings_pending_update": pending_updates,
        "cases_without_next_date": db.scalar(select(func.count(Case.id)).where(
            Case.status.in_(("active", "pending")), Case.next_hearing_date.is_(None))) or 0,
        "pending_tasks": pending_task_total,
        "overdue_tasks": overdue_tasks,
        "pending_client_documents": pending_docs_total,
        "drafts_in_review": len(drafts_review),
        "drafts_changes_requested": drafts_changes,
        "unread_notifications": db.scalar(select(func.count(Notification.id)).where(
            Notification.user_id == user.id, Notification.is_read.is_(False))) or 0,
    }
    billing = None
    if has_perm(user, "billing.view"):
        month_start = today.replace(day=1)
        billing = {
            "outstanding": float(db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0))
                                           .where(Invoice.status.in_(OPEN_STATUSES))) or 0),
            "overdue_invoices": db.scalar(select(func.count(Invoice.id)).where(
                Invoice.status.in_(OPEN_STATUSES), Invoice.due_date < today)) or 0,
            "collected_this_month": float(db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.payment_date >= month_start)) or 0),
        }

    recent_cases = db.scalars(select(Case).options(selectinload(Case.clients)).order_by(Case.updated_at.desc())
                              .limit(6)).all()
    return {
        "today": today.isoformat(),
        "user": {"id": user.id, "name": user.name, "role": user.role},
        "stats": stats,
        "billing": billing,
        "todays_hearings": todays,
        "tomorrows_hearings": tomorrow_list,
        "tasks": [task_out(t) for t in open_tasks],
        "pending_documents": [request_out(r) for r in pending_docs],
        "drafts_for_review": [draft_out(d) for d in drafts_review],
        "recent_cases": [{"id": c.id, "case_number": c.case_number, "title": c.title, "court_name": c.court_name,
                          "status": c.status, "next_hearing_date": c.next_hearing_date} for c in recent_cases],
    }
