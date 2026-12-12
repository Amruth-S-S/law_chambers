from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from ..config import today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Case, CaseNote, Hearing, HearingNote, User
from ..schemas import HearingIn, HearingOut, HearingRecordIn, HearingUpdate, In, Message
from ..services.cases import PETITIONER_SIDE, RESPONDENT_SIDE, refresh_next_hearing, side_names
from ..services.exporter import cause_list_pdf
from ..utils import fmt_date, get_settings, paginate

router = APIRouter(prefix="/api/hearings", tags=["hearings"])


def _base():
    return select(Hearing).join(Hearing.case).options(
        joinedload(Hearing.case).selectinload(Case.clients))


@router.get("", response_model=list[HearingOut])
def list_hearings(start: date | None = None, end: date | None = None, case_id: int | None = None,
                  status: str | None = None, court: str | None = None,
                  db: Session = Depends(get_db), _: User = Depends(require("hearings.view"))):
    stmt = _base()
    if case_id:
        stmt = stmt.where(Hearing.case_id == case_id)
    else:
        start = start or today_local()
        end = end or (start + timedelta(days=31))
        if (end - start).days > 400:
            raise HTTPException(400, "Date range too large (max 400 days)")
    if start:
        stmt = stmt.where(Hearing.hearing_date >= start)
    if end:
        stmt = stmt.where(Hearing.hearing_date <= end)
    if status and status != "all":
        stmt = stmt.where(Hearing.status == status)
    if court:
        stmt = stmt.where(Case.court_name == court)
    order = (Hearing.hearing_date.desc(),) if case_id else (Hearing.hearing_date, Case.court_name, Case.court_hall)
    return db.scalars(stmt.order_by(*order, Hearing.id)).unique().all()


COMPLETED = ("held", "adjourned", "cancelled")


class HearingNoteIn(In):
    note: str = Field(min_length=1, max_length=20000)


def _note_out(n: HearingNote) -> dict:
    return {"id": n.id, "note": n.note, "author_name": n.author_name, "created_by_id": n.created_by_id,
            "created_at": n.created_at.isoformat(timespec="minutes")}


@router.get("/list")
def hearing_list(state: str = "upcoming", q: str | None = None, page: int = 1, page_size: int = 25,
                 db: Session = Depends(get_db), _: User = Depends(require("hearings.view"))):
    """Hearing list (still scheduled) or completed hearings (outcome recorded), paged."""
    stmt = _base()
    if state == "completed":
        stmt = stmt.where(Hearing.status.in_(COMPLETED)).order_by(Hearing.hearing_date.desc(), Hearing.id.desc())
    else:
        stmt = stmt.where(Hearing.status == "scheduled").order_by(Hearing.hearing_date, Case.court_name, Hearing.id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Case.case_number.ilike(like), Case.title.ilike(like), Case.court_name.ilike(like),
                              Case.cnr_number.ilike(like), Hearing.purpose.ilike(like)))
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    counts = dict(db.execute(select(HearingNote.hearing_id, func.count()).where(
        HearingNote.hearing_id.in_([h.id for h in rows] or [0])).group_by(HearingNote.hearing_id)).all())
    items = []
    for h in rows:
        data = HearingOut.model_validate(h).model_dump(mode="json")
        data["case"]["cnr_number"] = h.case.cnr_number
        data["case"]["next_hearing_date"] = h.case.next_hearing_date.isoformat() if h.case.next_hearing_date else None
        data["note_count"] = counts.get(h.id, 0)
        data["is_overdue"] = h.status == "scheduled" and h.hearing_date < today_local()
        items.append(data)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/{hearing_id}/progress")
def hearing_progress(hearing_id: int, db: Session = Depends(get_db), _: User = Depends(require("hearings.view"))):
    """Everything the progress-notes window shows: case card, next hearing and the notes."""
    h = get_or_404(db, Hearing, hearing_id, "Hearing")
    c = h.case
    nxt = db.scalar(select(Hearing).where(Hearing.case_id == c.id, Hearing.status == "scheduled",
                                          Hearing.hearing_date >= max(h.hearing_date, today_local()),
                                          Hearing.id != h.id).order_by(Hearing.hearing_date).limit(1))
    if nxt is None and h.status == "scheduled":
        nxt = h
    return {
        "hearing": {"id": h.id, "hearing_date": h.hearing_date.isoformat(), "hearing_time": h.hearing_time,
                    "purpose": h.purpose, "status": h.status, "outcome": h.outcome},
        "case": {"id": c.id, "case_number": c.case_number, "title": c.title, "court_name": c.court_name,
                 "court_location": c.court_location, "court_hall": c.court_hall, "judge": c.judge,
                 "cnr_number": c.cnr_number, "stage": c.stage, "status": c.status,
                 "petitioners": side_names(c, PETITIONER_SIDE), "respondents": side_names(c, RESPONDENT_SIDE)},
        "next_hearing": {"id": nxt.id, "hearing_date": nxt.hearing_date.isoformat(), "hearing_time": nxt.hearing_time,
                         "purpose": nxt.purpose} if nxt else None,
        "notes": [_note_out(n) for n in h.notes],
    }


@router.post("/{hearing_id}/notes", status_code=201)
def add_hearing_note(hearing_id: int, body: HearingNoteIn, request: Request, db: Session = Depends(get_db),
                     user: User = Depends(require("hearings.edit"))):
    h = get_or_404(db, Hearing, hearing_id, "Hearing")
    n = HearingNote(hearing_id=h.id, note=body.note, author_name=user.name, created_by_id=user.id)
    db.add(n)
    db.flush()
    audit(db, user, "note", "hearing", h.id, f"{h.case.case_number}: progress note", request)
    db.commit()
    return _note_out(n)


@router.delete("/notes/{note_id}", response_model=Message)
def delete_hearing_note(note_id: int, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require("hearings.edit"))):
    n = get_or_404(db, HearingNote, note_id, "Note")
    if n.created_by_id != user.id and user.role != "admin":
        raise HTTPException(403, "Only the person who wrote this note (or an admin) can delete it")
    audit(db, user, "delete", "hearing_note", n.id, f"Progress note on hearing {n.hearing_id}", request)
    db.delete(n)
    db.commit()
    return {"message": "Note deleted"}


@router.get("/pending-updates", response_model=list[HearingOut])
def pending_updates(db: Session = Depends(get_db), _: User = Depends(require("hearings.view"))):
    """Past hearings still marked 'scheduled' - outcome / next date not recorded yet."""
    stmt = _base().where(Hearing.status == "scheduled", Hearing.hearing_date < today_local())
    return db.scalars(stmt.order_by(Hearing.hearing_date.desc()).limit(200)).unique().all()


def _cause_list(db: Session, day: date) -> dict:
    stmt = _base().where(Hearing.hearing_date == day, Hearing.status != "cancelled") \
        .order_by(Case.court_name, Case.court_hall, Hearing.hearing_time, Case.case_number)
    hearings = db.scalars(stmt).unique().all()
    courts: dict[str, list] = {}
    for h in hearings:
        courts.setdefault(h.case.court_name, []).append(h)
    return {
        "date": day.isoformat(),
        "total": len(hearings),
        "courts": [{"court_name": name, "hearings": [HearingOut.model_validate(h).model_dump() for h in items]}
                   for name, items in courts.items()],
    }


@router.get("/cause-list")
def cause_list(day: date | None = None, db: Session = Depends(get_db),
               _: User = Depends(require("hearings.view"))):
    return _cause_list(db, day or today_local())


@router.get("/cause-list/pdf")
def cause_list_download(day: date | None = None, db: Session = Depends(get_db),
                        _: User = Depends(require("hearings.view"))):
    day = day or today_local()
    pdf = cause_list_pdf(_cause_list(db, day), get_settings(db))
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="cause-list-{day.isoformat()}.pdf"'})


@router.post("", response_model=HearingOut, status_code=201)
def create_hearing(body: HearingIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("hearings.edit"))):
    case = get_or_404(db, Case, body.case_id, "Case")
    exists = db.scalar(select(Hearing.id).where(Hearing.case_id == case.id, Hearing.hearing_date == body.hearing_date,
                                                Hearing.status == "scheduled"))
    if exists:
        raise HTTPException(409, f"A hearing is already scheduled on {fmt_date(body.hearing_date)} for this case")
    h = Hearing(**body.model_dump(), created_by_id=user.id)
    db.add(h)
    refresh_next_hearing(db, case)
    audit(db, user, "create", "hearing", None, f"{case.case_number}: hearing on {fmt_date(h.hearing_date)}", request)
    db.commit()
    db.refresh(h)
    return h


@router.put("/{hearing_id}", response_model=HearingOut)
def update_hearing(hearing_id: int, body: HearingUpdate, db: Session = Depends(get_db),
                   _: User = Depends(require("hearings.edit"))):
    h = get_or_404(db, Hearing, hearing_id, "Hearing")
    for k, v in body.model_dump(exclude_unset=True).items():
        if k in ("hearing_date", "status") and v is None:
            continue
        setattr(h, k, v)
    refresh_next_hearing(db, h.case)
    db.commit()
    db.refresh(h)
    return h


@router.post("/{hearing_id}/record", response_model=HearingOut)
def record_outcome(hearing_id: int, body: HearingRecordIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("hearings.edit"))):
    """Record what happened at a hearing and (optionally) schedule the next date."""
    h = get_or_404(db, Hearing, hearing_id, "Hearing")
    case = h.case
    if body.next_hearing_date and body.next_hearing_date <= h.hearing_date:
        raise HTTPException(400, "Next hearing date must be after this hearing's date")
    h.status = body.status
    h.outcome = body.outcome

    parts = [f"Hearing on {fmt_date(h.hearing_date)}" + (f" ({h.purpose})" if h.purpose else "")
             + f" - {body.status}."]
    if body.outcome:
        parts.append(body.outcome.rstrip(".") + ".")
    if body.case_stage is not None and body.case_stage != case.stage:
        case.stage = body.case_stage
        parts.append(f"Stage: {case.stage}.")
    if body.case_status and body.case_status != case.status:
        case.status = body.case_status
        if body.case_status == "disposed" and not case.disposal_date:
            case.disposal_date = h.hearing_date
        parts.append(f"Case status: {case.status}.")
    if body.next_hearing_date:
        dup = db.scalar(select(Hearing).where(Hearing.case_id == case.id,
                                              Hearing.hearing_date == body.next_hearing_date,
                                              Hearing.status == "scheduled"))
        if dup is None:
            db.add(Hearing(case_id=case.id, hearing_date=body.next_hearing_date,
                           purpose=body.next_purpose or case.stage, created_by_id=user.id))
        parts.append(f"Next date: {fmt_date(body.next_hearing_date)}"
                     + (f" for {body.next_purpose}" if body.next_purpose else "") + ".")
    db.add(CaseNote(case_id=case.id, note_type="hearing", note=" ".join(parts), created_by_id=user.id))
    refresh_next_hearing(db, case)
    audit(db, user, "update", "hearing", h.id, f"{case.case_number}: {' '.join(parts)}", request)
    db.commit()
    db.refresh(h)
    return h


@router.delete("/{hearing_id}", response_model=Message)
def delete_hearing(hearing_id: int, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("hearings.edit"))):
    h = get_or_404(db, Hearing, hearing_id, "Hearing")
    case = h.case
    audit(db, user, "delete", "hearing", h.id, f"{case.case_number}: hearing {fmt_date(h.hearing_date)}", request)
    db.delete(h)
    refresh_next_hearing(db, case)
    db.commit()
    return {"message": "Hearing deleted"}
