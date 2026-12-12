from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import today_local
from ..database import get_db
from ..deps import audit, get_or_404, has_perm, require
from ..models import (
    Case, Client, ClientDocumentRequest, ClientMeeting, Invoice, Payment, User, case_clients,
)
from ..schemas import (
    ClientIn, ClientOut, DocRequestIn, DocRequestOut, MeetingIn, MeetingOut, Message, Page,
)
from ..services.ledger import client_ledger
from ..utils import money, paginate

router = APIRouter(prefix="/api", tags=["clients"])

CLOSED_STATUSES = ("disposed", "closed")


def client_out(c: Client) -> dict:
    data = ClientOut.model_validate(c).model_dump()
    data["case_count"] = len(c.cases)
    data["active_case_count"] = sum(1 for k in c.cases if k.status not in CLOSED_STATUSES)
    data["pending_documents"] = sum(1 for r in c.document_requests if r.status == "pending")
    return data


def meeting_out(m: ClientMeeting) -> dict:
    data = MeetingOut.model_validate(m).model_dump()
    data["case_number"] = m.case.case_number if m.case else None
    data["client_name"] = m.client.name if m.client else None
    return data


def request_out(r: ClientDocumentRequest) -> dict:
    data = DocRequestOut.model_validate(r).model_dump()
    data["client_name"] = r.client.name if r.client else None
    data["case_number"] = r.case.case_number if r.case else None
    data["is_overdue"] = bool(r.status == "pending" and r.due_date and r.due_date < today_local())
    return data


# --------------------------------------------------------------------------- clients
@router.get("/clients", response_model=Page[ClientOut])
def list_clients(q: str | None = None, page: int = 1, page_size: int = 25, db: Session = Depends(get_db),
                 _: User = Depends(require("clients.view"))):
    stmt = select(Client).options(selectinload(Client.cases), selectinload(Client.document_requests))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Client.name.ilike(like), Client.phone.ilike(like), Client.alt_phone.ilike(like),
                              Client.email.ilike(like), Client.city.ilike(like)))
    stmt = stmt.order_by(Client.name)
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": [client_out(c) for c in rows], "total": total, "page": page, "page_size": page_size}


@router.get("/clients/lookup")
def lookup_clients(q: str | None = None, db: Session = Depends(get_db), _: User = Depends(require("clients.view"))):
    stmt = select(Client.id, Client.name, Client.phone).order_by(Client.name).limit(50)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Client.name.ilike(like), Client.phone.ilike(like)))
    return [{"id": r.id, "name": r.name, "phone": r.phone} for r in db.execute(stmt)]


@router.post("/clients", response_model=ClientOut, status_code=201)
def create_client(body: ClientIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require("clients.edit"))):
    client = Client(**body.model_dump(), created_by_id=user.id)
    db.add(client)
    db.flush()
    audit(db, user, "create", "client", client.id, f"Client {client.name}", request)
    db.commit()
    db.refresh(client)
    return client_out(client)


@router.get("/clients/{client_id}")
def get_client(client_id: int, db: Session = Depends(get_db), user: User = Depends(require("clients.view"))):
    c = get_or_404(db, Client, client_id, "Client")
    from .cases import case_list_out  # local import to avoid cycle
    data = client_out(c)
    data["cases"] = [case_list_out(k) for k in sorted(c.cases, key=lambda k: k.updated_at, reverse=True)]
    data["meetings"] = [meeting_out(m) for m in c.meetings]
    data["document_requests"] = [request_out(r) for r in sorted(
        c.document_requests, key=lambda r: (r.status != "pending", r.due_date or today_local()))]
    data["ledger"] = client_ledger(db, c.id) if has_perm(user, "billing.view") else None
    return data


@router.put("/clients/{client_id}", response_model=ClientOut)
def update_client(client_id: int, body: ClientIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require("clients.edit"))):
    c = get_or_404(db, Client, client_id, "Client")
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    audit(db, user, "update", "client", c.id, f"Client {c.name}", request)
    db.commit()
    return client_out(c)


@router.delete("/clients/{client_id}", response_model=Message)
def delete_client(client_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require("clients.delete"))):
    c = get_or_404(db, Client, client_id, "Client")
    linked_cases = db.scalar(select(func.count()).select_from(case_clients).where(case_clients.c.client_id == c.id))
    billing = (db.scalar(select(func.count(Invoice.id)).where(Invoice.client_id == c.id)) or 0) + \
              (db.scalar(select(func.count(Payment.id)).where(Payment.client_id == c.id)) or 0)
    if linked_cases or billing:
        raise HTTPException(409, "Client has linked cases or billing records. Unlink them before deleting.")
    audit(db, user, "delete", "client", c.id, f"Client {c.name}", request)
    db.delete(c)
    db.commit()
    return {"message": "Client deleted"}


@router.get("/clients/{client_id}/ledger")
def get_ledger(client_id: int, db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    get_or_404(db, Client, client_id, "Client")
    return client_ledger(db, client_id)


# --------------------------------------------------------------------------- meetings / consultations
def _check_case(db: Session, case_id: int | None):
    if case_id is not None:
        get_or_404(db, Case, case_id, "Case")


@router.get("/meetings", response_model=list[MeetingOut])
def list_meetings(client_id: int | None = None, case_id: int | None = None, limit: int = 100,
                  db: Session = Depends(get_db), _: User = Depends(require("clients.view"))):
    stmt = select(ClientMeeting).order_by(ClientMeeting.meeting_at.desc()).limit(min(limit, 500))
    if client_id:
        stmt = stmt.where(ClientMeeting.client_id == client_id)
    if case_id:
        stmt = stmt.where(ClientMeeting.case_id == case_id)
    return [meeting_out(m) for m in db.scalars(stmt)]


@router.post("/clients/{client_id}/meetings", response_model=MeetingOut, status_code=201)
def add_meeting(client_id: int, body: MeetingIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("clients.edit"))):
    get_or_404(db, Client, client_id, "Client")
    _check_case(db, body.case_id)
    m = ClientMeeting(client_id=client_id, created_by_id=user.id, **body.model_dump())
    if body.consultation_fee is not None:
        m.consultation_fee = money(body.consultation_fee)
    db.add(m)
    db.flush()
    audit(db, user, "create", "meeting", m.id, f"Meeting: {m.subject}", request)
    db.commit()
    db.refresh(m)
    return meeting_out(m)


@router.put("/meetings/{meeting_id}", response_model=MeetingOut)
def update_meeting(meeting_id: int, body: MeetingIn, db: Session = Depends(get_db),
                   _: User = Depends(require("clients.edit"))):
    m = get_or_404(db, ClientMeeting, meeting_id, "Meeting")
    _check_case(db, body.case_id)
    for k, v in body.model_dump().items():
        setattr(m, k, v)
    db.commit()
    return meeting_out(m)


@router.delete("/meetings/{meeting_id}", response_model=Message)
def delete_meeting(meeting_id: int, db: Session = Depends(get_db), _: User = Depends(require("clients.edit"))):
    m = get_or_404(db, ClientMeeting, meeting_id, "Meeting")
    db.delete(m)
    db.commit()
    return {"message": "Meeting deleted"}


# --------------------------------------------------------------------------- pending client documents
@router.get("/document-requests", response_model=list[DocRequestOut])
def list_requests(status: str | None = "pending", client_id: int | None = None, case_id: int | None = None,
                  db: Session = Depends(get_db), _: User = Depends(require("clients.view"))):
    stmt = select(ClientDocumentRequest).order_by(ClientDocumentRequest.due_date.is_(None),
                                                  ClientDocumentRequest.due_date)
    if status and status != "all":
        stmt = stmt.where(ClientDocumentRequest.status == status)
    if client_id:
        stmt = stmt.where(ClientDocumentRequest.client_id == client_id)
    if case_id:
        stmt = stmt.where(ClientDocumentRequest.case_id == case_id)
    return [request_out(r) for r in db.scalars(stmt.limit(500))]


@router.post("/clients/{client_id}/document-requests", response_model=DocRequestOut, status_code=201)
def add_request(client_id: int, body: DocRequestIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("clients.edit"))):
    get_or_404(db, Client, client_id, "Client")
    _check_case(db, body.case_id)
    r = ClientDocumentRequest(client_id=client_id, **body.model_dump())
    db.add(r)
    db.flush()
    audit(db, user, "create", "document_request", r.id, f"Requested: {r.document_name}", request)
    db.commit()
    db.refresh(r)
    return request_out(r)


@router.put("/document-requests/{request_id}", response_model=DocRequestOut)
def update_request(request_id: int, body: DocRequestIn, db: Session = Depends(get_db),
                   _: User = Depends(require("clients.edit"))):
    r = get_or_404(db, ClientDocumentRequest, request_id, "Document request")
    _check_case(db, body.case_id)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    if r.status == "received" and not r.received_on:
        r.received_on = today_local()
    if r.status == "pending":
        r.received_on = None
    db.commit()
    return request_out(r)


@router.delete("/document-requests/{request_id}", response_model=Message)
def delete_request(request_id: int, db: Session = Depends(get_db), _: User = Depends(require("clients.edit"))):
    r = get_or_404(db, ClientDocumentRequest, request_id, "Document request")
    db.delete(r)
    db.commit()
    return {"message": "Deleted"}
