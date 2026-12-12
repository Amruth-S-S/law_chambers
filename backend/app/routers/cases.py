from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import now_local, today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import (
    Case, CaseNote, CaseParty, Client, Document, Draft, Expense, Hearing, Invoice, Payment, Task, User,
    case_clients,
)
from ..schemas import CaseDetailOut, CaseIn, CaseListOut, Message, NoteIn, NoteOut, Page
from ..services.cases import build_title, refresh_next_hearing
from ..utils import paginate

router = APIRouter(prefix="/api", tags=["cases"])


def case_list_out(c: Case) -> dict:
    return CaseListOut.model_validate(c).model_dump()


def case_detail_out(db: Session, c: Case) -> dict:
    data = CaseDetailOut.model_validate(c).model_dump()

    def count(model, *conds):
        return db.scalar(select(func.count(model.id)).where(*conds)) or 0

    data["counts"] = {
        "hearings": count(Hearing, Hearing.case_id == c.id),
        "notes": count(CaseNote, CaseNote.case_id == c.id),
        "documents": count(Document, Document.case_id == c.id),
        "open_tasks": count(Task, Task.case_id == c.id, Task.status != "done"),
        "drafts": count(Draft, Draft.case_id == c.id),
        "invoices": count(Invoice, Invoice.case_id == c.id),
    }
    return data


def _load_clients(db: Session, ids: list[int]) -> list[Client]:
    if not ids:
        return []
    clients = db.scalars(select(Client).where(Client.id.in_(set(ids)))).all()
    if len(clients) != len(set(ids)):
        raise HTTPException(400, "One or more selected clients do not exist")
    return list(clients)


def _check_duplicate(db: Session, court: str, number: str, exclude_id: int | None = None):
    stmt = select(Case.id).where(func.lower(Case.court_name) == court.lower(),
                                 func.lower(Case.case_number) == number.lower())
    if exclude_id:
        stmt = stmt.where(Case.id != exclude_id)
    if db.scalar(stmt):
        raise HTTPException(409, f"Case {number} already exists in {court}")


def _apply(case: Case, body: CaseIn, db: Session) -> None:
    fields = body.model_dump(exclude={"client_ids", "parties", "next_hearing_date", "next_hearing_purpose"})
    for k, v in fields.items():
        setattr(case, k, v)
    if body.assigned_to_id is not None:
        get_or_404(db, User, body.assigned_to_id, "Assigned user")
    case.clients = _load_clients(db, body.client_ids)
    case.parties = [CaseParty(position=i, **p.model_dump()) for i, p in enumerate(body.parties)]
    if not body.title:
        case.title = build_title(case)


@router.get("/cases", response_model=Page[CaseListOut])
def list_cases(q: str | None = None, status: str | None = None, court: str | None = None,
               case_type: str | None = None, client_id: int | None = None, assigned_to_id: int | None = None,
               sort: str = "next_hearing", page: int = 1, page_size: int = 25,
               db: Session = Depends(get_db), _: User = Depends(require("cases.view"))):
    stmt = select(Case).options(selectinload(Case.clients), selectinload(Case.assigned_to))
    if q:
        like = f"%{q.strip()}%"
        party_ids = select(CaseParty.case_id).where(CaseParty.name.ilike(like))
        client_ids = select(case_clients.c.case_id).join(Client, Client.id == case_clients.c.client_id).where(
            Client.name.ilike(like))
        stmt = stmt.where(or_(Case.case_number.ilike(like), Case.title.ilike(like), Case.cnr_number.ilike(like),
                              Case.court_name.ilike(like), Case.id.in_(party_ids), Case.id.in_(client_ids)))
    if status == "open":
        stmt = stmt.where(Case.status.notin_(("disposed", "closed")))
    elif status and status != "all":
        stmt = stmt.where(Case.status == status)
    if court:
        stmt = stmt.where(Case.court_name == court)
    if case_type:
        stmt = stmt.where(Case.case_type == case_type)
    if client_id:
        stmt = stmt.where(Case.id.in_(select(case_clients.c.case_id).where(case_clients.c.client_id == client_id)))
    if assigned_to_id:
        stmt = stmt.where(Case.assigned_to_id == assigned_to_id)
    if sort == "updated":
        stmt = stmt.order_by(Case.updated_at.desc())
    elif sort == "case_number":
        stmt = stmt.order_by(Case.case_number)
    else:  # upcoming hearing first, cases without a date last
        stmt = stmt.order_by(Case.next_hearing_date.is_(None), Case.next_hearing_date, Case.updated_at.desc())
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": [case_list_out(c) for c in rows], "total": total, "page": page, "page_size": page_size}


@router.get("/cases/filters")
def case_filters(db: Session = Depends(get_db), _: User = Depends(require("cases.view"))):
    def values(col):
        return db.scalars(select(col).where(col.is_not(None)).distinct().order_by(col)).all()

    courts, types, stages = values(Case.court_name), values(Case.case_type), values(Case.stage)
    return {"courts": courts, "case_types": types, "stages": stages}


@router.get("/cases/lookup")
def lookup_cases(q: str | None = None, client_id: int | None = None, db: Session = Depends(get_db),
                 _: User = Depends(require("cases.view"))):
    stmt = select(Case).options(selectinload(Case.clients)).order_by(Case.updated_at.desc()).limit(50)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Case.case_number.ilike(like), Case.title.ilike(like)))
    if client_id:
        stmt = stmt.where(Case.id.in_(select(case_clients.c.case_id).where(case_clients.c.client_id == client_id)))
    return [{"id": c.id, "case_number": c.case_number, "title": c.title, "court_name": c.court_name,
             "client_ids": [k.id for k in c.clients]} for c in db.scalars(stmt)]


@router.post("/cases", response_model=CaseDetailOut, status_code=201)
def create_case(body: CaseIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("cases.edit"))):
    _check_duplicate(db, body.court_name, body.case_number)
    case = Case(created_by_id=user.id, title="")
    _apply(case, body, db)
    db.add(case)
    db.flush()
    if body.next_hearing_date:
        db.add(Hearing(case_id=case.id, hearing_date=body.next_hearing_date,
                       purpose=body.next_hearing_purpose or case.stage, created_by_id=user.id))
        refresh_next_hearing(db, case)
    db.add(CaseNote(case_id=case.id, note_type="status", note="Case registered.", created_by_id=user.id))
    audit(db, user, "create", "case", case.id, f"Case {case.case_number} - {case.title}", request)
    db.commit()
    db.refresh(case)
    return case_detail_out(db, case)


@router.get("/cases/{case_id}", response_model=CaseDetailOut)
def get_case(case_id: int, db: Session = Depends(get_db), _: User = Depends(require("cases.view"))):
    return case_detail_out(db, get_or_404(db, Case, case_id, "Case"))


@router.put("/cases/{case_id}", response_model=CaseDetailOut)
def update_case(case_id: int, body: CaseIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("cases.edit"))):
    case = get_or_404(db, Case, case_id, "Case")
    _check_duplicate(db, body.court_name, body.case_number, case.id)
    old_status, old_stage = case.status, case.stage
    _apply(case, body, db)
    changes = []
    if old_status != case.status:
        changes.append(f"Status changed from {old_status} to {case.status}")
    if (old_stage or "") != (case.stage or ""):
        changes.append(f"Stage changed to {case.stage or '-'}")
    if changes:
        db.add(CaseNote(case_id=case.id, note_type="status", note=". ".join(changes) + ".", created_by_id=user.id))
    refresh_next_hearing(db, case)
    audit(db, user, "update", "case", case.id, f"Case {case.case_number}", request)
    db.commit()
    db.refresh(case)
    return case_detail_out(db, case)


@router.delete("/cases/{case_id}", response_model=Message)
def delete_case(case_id: int, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("cases.delete"))):
    case = get_or_404(db, Case, case_id, "Case")
    docs = db.scalar(select(func.count(Document.id)).where(Document.case_id == case.id)) or 0
    billing = sum(db.scalar(select(func.count(m.id)).where(m.case_id == case.id)) or 0
                  for m in (Invoice, Payment, Expense))
    if docs or billing:
        raise HTTPException(409, "This case has documents or billing records. Mark it closed instead, "
                                 "or remove those records first.")
    audit(db, user, "delete", "case", case.id, f"Case {case.case_number} - {case.title}", request)
    db.delete(case)
    db.commit()
    return {"message": "Case deleted"}


# --------------------------------------------------------------------------- notes / updates
@router.get("/cases/{case_id}/notes", response_model=list[NoteOut])
def list_notes(case_id: int, db: Session = Depends(get_db), _: User = Depends(require("cases.view"))):
    get_or_404(db, Case, case_id, "Case")
    return db.scalars(select(CaseNote).where(CaseNote.case_id == case_id)
                      .order_by(CaseNote.created_at.desc(), CaseNote.id.desc())).all()


@router.post("/cases/{case_id}/notes", response_model=NoteOut, status_code=201)
def add_note(case_id: int, body: NoteIn, db: Session = Depends(get_db),
             user: User = Depends(require("cases.edit"))):
    case = get_or_404(db, Case, case_id, "Case")
    note = CaseNote(case_id=case.id, note=body.note, note_type=body.note_type, created_by_id=user.id)
    db.add(note)
    case.updated_at = now_local()
    db.commit()
    db.refresh(note)
    return note


@router.delete("/notes/{note_id}", response_model=Message)
def delete_note(note_id: int, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("cases.edit"))):
    note = get_or_404(db, CaseNote, note_id, "Note")
    if note.created_by_id != user.id and user.role != "admin":
        raise HTTPException(403, "Only the author or an admin can delete this note")
    audit(db, user, "delete", "case_note", note.id, note.note[:200], request)
    db.delete(note)
    db.commit()
    return {"message": "Note deleted"}


@router.get("/cases/{case_id}/summary")
def case_summary(case_id: int, db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    """Fee & expense position for one case."""
    get_or_404(db, Case, case_id, "Case")
    invoiced = db.scalar(select(func.coalesce(func.sum(Invoice.total), 0)).where(
        Invoice.case_id == case_id, Invoice.status.notin_(("draft", "cancelled")))) or 0
    outstanding = db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.case_id == case_id, Invoice.status.in_(("issued", "partially_paid")))) or 0
    received = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.case_id == case_id)) or 0
    expenses = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(Expense.case_id == case_id)) or 0
    unbilled = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(
        Expense.case_id == case_id, Expense.billable.is_(True), Expense.invoice_id.is_(None))) or 0
    return {"invoiced": float(invoiced), "outstanding": float(outstanding), "received": float(received),
            "expenses": float(expenses), "unbilled_expenses": float(unbilled), "today": today_local().isoformat()}
