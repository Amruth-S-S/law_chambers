from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, model_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import now_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Appointment, AppointmentRemark, Case, Client, User
from ..schemas import In, MeetingMode, Message
from ..utils import paginate

router = APIRouter(prefix="/api/appointments", tags=["appointments"])


class AppointmentIn(In):
    title: str = Field(min_length=1, max_length=200)
    person_name: str | None = Field(default=None, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    client_id: int | None = None
    case_id: int | None = None
    case_number: str | None = Field(default=None, max_length=100)
    advocate: str | None = Field(default=None, max_length=150)
    appointment_at: datetime
    mode: MeetingMode = "in_person"
    location: str | None = Field(default=None, max_length=200)
    notes: str | None = None
    assigned_to_id: int | None = None

    @model_validator(mode="after")
    def _who(self):
        if not self.client_id and not self.person_name:
            raise ValueError("Choose a client or enter the visitor's name")
        return self


class RemarkIn(In):
    name: str | None = Field(default=None, max_length=150)
    remark_at: datetime | None = None
    text: str = Field(min_length=1)


class RemarksIn(In):
    remarks: list[RemarkIn] = Field(default_factory=list, max_length=200)


def remark_out(r: AppointmentRemark) -> dict:
    return {"id": r.id, "name": r.name, "remark_at": r.remark_at.isoformat(timespec="minutes"), "text": r.text}


def appt_out(a: Appointment) -> dict:
    last = a.remarks[-1] if a.remarks else None
    return {
        "id": a.id, "title": a.title, "person_name": a.person_name, "phone": a.phone,
        "client": {"id": a.client.id, "name": a.client.name} if a.client else None,
        "case": {"id": a.case.id, "case_number": a.case.case_number, "title": a.case.title} if a.case else None,
        "case_number": a.case_number or (a.case.case_number if a.case else None), "advocate": a.advocate,
        "appointment_at": a.appointment_at.isoformat(timespec="minutes"), "mode": a.mode, "location": a.location,
        "notes": a.notes, "status": a.status,
        "completed_at": a.completed_at.isoformat(timespec="minutes") if a.completed_at else None,
        "assigned_to": {"id": a.assigned_to.id, "name": a.assigned_to.name} if a.assigned_to else None,
        "remark_count": len(a.remarks), "last_remark": last.text if last else None,
    }


def _validate(db: Session, body: AppointmentIn):
    if body.client_id:
        get_or_404(db, Client, body.client_id, "Client")
    if body.case_id:
        get_or_404(db, Case, body.case_id, "Case")
    if body.assigned_to_id:
        get_or_404(db, User, body.assigned_to_id, "User")


@router.get("")
def list_appointments(status: str = "scheduled", q: str | None = None, page: int = 1, page_size: int = 25,
                      db: Session = Depends(get_db), _: User = Depends(require("appointments.view"))):
    stmt = select(Appointment).options(selectinload(Appointment.remarks), selectinload(Appointment.client),
                                       selectinload(Appointment.case), selectinload(Appointment.assigned_to))
    stmt = stmt.where(Appointment.status == ("completed" if status == "completed" else "scheduled"))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.outerjoin(Client, Appointment.client_id == Client.id).where(or_(
            Appointment.title.ilike(like), Appointment.person_name.ilike(like), Appointment.phone.ilike(like),
            Appointment.case_number.ilike(like), Appointment.advocate.ilike(like),
            Client.name.ilike(like), Client.phone.ilike(like)))
    if status == "completed":
        stmt = stmt.order_by(Appointment.completed_at.desc(), Appointment.id.desc())
    else:
        stmt = stmt.order_by(Appointment.appointment_at, Appointment.id)
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": [appt_out(a) for a in rows], "total": total, "page": page, "page_size": page_size}


@router.post("", status_code=201)
def create_appointment(body: AppointmentIn, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require("appointments.edit"))):
    _validate(db, body)
    a = Appointment(**body.model_dump(), created_by_id=user.id)
    db.add(a)
    db.flush()
    audit(db, user, "create", "appointment", a.id, f"{a.title} on {a.appointment_at:%d-%m-%Y %H:%M}", request)
    db.commit()
    db.refresh(a)
    return appt_out(a)


@router.put("/{appt_id}")
def update_appointment(appt_id: int, body: AppointmentIn, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require("appointments.edit"))):
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    _validate(db, body)
    for k, v in body.model_dump().items():
        setattr(a, k, v)
    audit(db, user, "update", "appointment", a.id, a.title, request)
    db.commit()
    db.refresh(a)
    return appt_out(a)


@router.delete("/{appt_id}", response_model=Message)
def delete_appointment(appt_id: int, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require("appointments.edit"))):
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    audit(db, user, "delete", "appointment", a.id, a.title, request)
    db.delete(a)
    db.commit()
    return {"message": "Deleted"}


@router.post("/{appt_id}/complete")
def complete_appointment(appt_id: int, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require("appointments.edit"))):
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    if a.status == "completed":
        raise HTTPException(400, "This appointment is already completed")
    a.status, a.completed_at = "completed", now_local()
    audit(db, user, "complete", "appointment", a.id, a.title, request)
    db.commit()
    db.refresh(a)
    return appt_out(a)


@router.post("/{appt_id}/reopen")
def reopen_appointment(appt_id: int, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require("appointments.edit"))):
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    a.status, a.completed_at = "scheduled", None
    audit(db, user, "reopen", "appointment", a.id, a.title, request)
    db.commit()
    db.refresh(a)
    return appt_out(a)


@router.get("/{appt_id}/remarks")
def list_remarks(appt_id: int, db: Session = Depends(get_db), _: User = Depends(require("appointments.view"))):
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    return [remark_out(r) for r in a.remarks]


@router.put("/{appt_id}/remarks")
def save_remarks(appt_id: int, body: RemarksIn, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("appointments.edit"))):
    """Replace the appointment's remarks with the list sent (add, edit and remove in one save)."""
    a = get_or_404(db, Appointment, appt_id, "Appointment")
    a.remarks.clear()
    db.flush()
    for r in body.remarks:
        a.remarks.append(AppointmentRemark(name=r.name or user.name, remark_at=r.remark_at or now_local(),
                                           text=r.text, created_by_id=user.id))
    audit(db, user, "remarks", "appointment", a.id, f"{len(body.remarks)} remark(s) on {a.title}", request)
    db.commit()
    db.refresh(a)
    return [remark_out(r) for r in sorted(a.remarks, key=lambda r: r.remark_at)]
