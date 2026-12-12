import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..config import now_local, today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Case, Client, Document, DocumentVersion, Draft, DraftTemplate, User
from ..schemas import (
    DraftCreate, DraftDetailOut, DraftOut, DraftReviewIn, DraftUpdate, FieldsRequest, Message, TemplateIn,
    TemplateOut,
)
from ..services.drafting import KNOWN_FIELDS, known_values, placeholders, render
from ..services.exporter import draft_docx, draft_pdf
from ..services.storage import save_bytes
from ..services.masters import values_of

router = APIRouter(prefix="/api", tags=["drafting"])


def template_out(t: DraftTemplate) -> dict:
    data = TemplateOut.model_validate(t).model_dump()
    data["placeholders"] = placeholders(t.body)
    return data


def draft_out(d: Draft, detail: bool = False) -> dict:
    data = DraftOut.model_validate(d).model_dump()
    if detail:
        data["content"] = d.content
        try:
            data["field_values"] = json.loads(d.field_values or "{}")
        except ValueError:
            data["field_values"] = {}
    data["template_name"] = d.template.name if d.template else None
    data["case_number"] = d.case.case_number if d.case else None
    data["client_name"] = d.client.name if d.client else None
    return data


# --------------------------------------------------------------------------- templates
@router.get("/templates/fields")
def template_fields(_: User = Depends(require("templates.view"))):
    return [{"name": k, "description": v} for k, v in KNOWN_FIELDS.items()]


@router.get("/templates", response_model=list[TemplateOut])
def list_templates(q: str | None = None, category: str | None = None, approved_only: bool = False,
                   db: Session = Depends(get_db), _: User = Depends(require("templates.view"))):
    stmt = select(DraftTemplate).where(DraftTemplate.is_active.is_(True))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(DraftTemplate.name.ilike(like), DraftTemplate.description.ilike(like)))
    if category and category != "all":
        stmt = stmt.where(DraftTemplate.category == category)
    if approved_only:
        stmt = stmt.where(DraftTemplate.is_approved.is_(True))
    return [template_out(t) for t in db.scalars(stmt.order_by(DraftTemplate.category, DraftTemplate.name))]


@router.get("/templates/{template_id}", response_model=TemplateOut)
def get_template(template_id: int, db: Session = Depends(get_db), _: User = Depends(require("templates.view"))):
    return template_out(get_or_404(db, DraftTemplate, template_id, "Template"))


@router.post("/templates", response_model=TemplateOut, status_code=201)
def create_template(body: TemplateIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("templates.edit"))):
    t = DraftTemplate(**body.model_dump(), created_by_id=user.id, is_approved=False)
    db.add(t)
    db.flush()
    audit(db, user, "create", "template", t.id, t.name, request)
    db.commit()
    db.refresh(t)
    return template_out(t)


@router.put("/templates/{template_id}", response_model=TemplateOut)
def update_template(template_id: int, body: TemplateIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("templates.edit"))):
    t = get_or_404(db, DraftTemplate, template_id, "Template")
    body_changed = t.body != body.body
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    if body_changed and t.is_approved:
        # any wording change needs a fresh approval
        t.is_approved, t.approved_by_id, t.approved_at = False, None, None
    audit(db, user, "update", "template", t.id, t.name + (" (approval reset)" if body_changed else ""), request)
    db.commit()
    db.refresh(t)
    return template_out(t)


@router.post("/templates/{template_id}/approve", response_model=TemplateOut)
def approve_template(template_id: int, request: Request, approve: bool = True, db: Session = Depends(get_db),
                     user: User = Depends(require("templates.approve"))):
    t = get_or_404(db, DraftTemplate, template_id, "Template")
    t.is_approved = approve
    t.approved_by_id = user.id if approve else None
    t.approved_at = now_local() if approve else None
    audit(db, user, "approve" if approve else "unapprove", "template", t.id, t.name, request)
    db.commit()
    db.refresh(t)
    return template_out(t)


@router.delete("/templates/{template_id}", response_model=Message)
def delete_template(template_id: int, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("templates.edit"))):
    t = get_or_404(db, DraftTemplate, template_id, "Template")
    t.is_active = False  # soft delete keeps existing drafts' history intact
    audit(db, user, "delete", "template", t.id, t.name, request)
    db.commit()
    return {"message": "Template removed"}


@router.post("/templates/{template_id}/fields")
def template_field_values(template_id: int, body: FieldsRequest, db: Session = Depends(get_db),
                          _: User = Depends(require("drafts.edit"))):
    """Placeholders of a template with values pre-filled from the case / client."""
    t = get_or_404(db, DraftTemplate, template_id, "Template")
    case = get_or_404(db, Case, body.case_id, "Case") if body.case_id else None
    client = get_or_404(db, Client, body.client_id, "Client") if body.client_id else None
    values = known_values(db, case, client)
    return [{"name": name, "label": KNOWN_FIELDS.get(name, name.replace("_", " ").capitalize()),
             "known": name in KNOWN_FIELDS, "value": values.get(name, "")} for name in placeholders(t.body)]


# --------------------------------------------------------------------------- drafts
@router.get("/drafts", response_model=list[DraftOut])
def list_drafts(status: str | None = None, case_id: int | None = None, client_id: int | None = None,
                q: str | None = None, db: Session = Depends(get_db), _: User = Depends(require("drafts.view"))):
    stmt = select(Draft)
    if status and status != "all":
        stmt = stmt.where(Draft.status == status)
    if case_id:
        stmt = stmt.where(Draft.case_id == case_id)
    if client_id:
        stmt = stmt.where(Draft.client_id == client_id)
    if q:
        stmt = stmt.where(Draft.title.ilike(f"%{q.strip()}%"))
    return [draft_out(d) for d in db.scalars(stmt.order_by(Draft.updated_at.desc()).limit(300))]


@router.post("/drafts", response_model=DraftDetailOut, status_code=201)
def create_draft(body: DraftCreate, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.edit"))):
    case = get_or_404(db, Case, body.case_id, "Case") if body.case_id else None
    client = get_or_404(db, Client, body.client_id, "Client") if body.client_id else None
    if client is None and case is not None and len(case.clients) == 1:
        client = case.clients[0]
    values: dict[str, str] = {}
    if body.template_id:
        t = get_or_404(db, DraftTemplate, body.template_id, "Template")
        if not t.is_approved or not t.is_active:
            raise HTTPException(400, "Only approved templates can be used. Ask an advocate to approve it first.")
        values = {**known_values(db, case, client), **{k: v for k, v in body.field_values.items() if v}}
        content = render(t.body, values)
    else:
        content = body.content or ""
    d = Draft(title=body.title, template_id=body.template_id, case_id=case.id if case else None,
              client_id=client.id if client else None, content=content,
              field_values=json.dumps(body.field_values) if body.field_values else None,
              status="draft", created_by_id=user.id)
    db.add(d)
    db.flush()
    audit(db, user, "create", "draft", d.id, d.title, request)
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


@router.get("/drafts/{draft_id}", response_model=DraftDetailOut)
def get_draft(draft_id: int, db: Session = Depends(get_db), _: User = Depends(require("drafts.view"))):
    return draft_out(get_or_404(db, Draft, draft_id, "Draft"), detail=True)


@router.put("/drafts/{draft_id}", response_model=DraftDetailOut)
def update_draft(draft_id: int, body: DraftUpdate, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.edit"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status == "filed":
        raise HTTPException(400, "This draft has been filed and is locked")
    if body.case_id:
        get_or_404(db, Case, body.case_id, "Case")
    if body.client_id:
        get_or_404(db, Client, body.client_id, "Client")
    content_changed = d.content != body.content
    d.title, d.content, d.case_id, d.client_id = body.title, body.content, body.case_id, body.client_id
    if content_changed and d.status in ("approved", "in_review"):
        # edits after submission/approval require a fresh review
        d.status, d.reviewed_by_id, d.reviewed_at = "draft", None, None
    audit(db, user, "update", "draft", d.id, d.title, request)
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


@router.post("/drafts/{draft_id}/submit", response_model=DraftDetailOut)
def submit_draft(draft_id: int, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.edit"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status not in ("draft", "changes_requested"):
        raise HTTPException(400, f"Draft is '{d.status}' and cannot be submitted")
    d.status, d.submitted_at = "in_review", now_local()
    audit(db, user, "submit", "draft", d.id, d.title, request)
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


@router.post("/drafts/{draft_id}/review", response_model=DraftDetailOut)
def review_draft(draft_id: int, body: DraftReviewIn, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.approve"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status not in ("in_review", "draft", "changes_requested"):
        raise HTTPException(400, f"Draft is '{d.status}' and cannot be reviewed")
    if body.action == "request_changes" and not body.comments:
        raise HTTPException(400, "Please add a comment describing the changes needed")
    d.status = "approved" if body.action == "approve" else "changes_requested"
    d.review_comments = body.comments
    d.reviewed_by_id, d.reviewed_at = user.id, now_local()
    audit(db, user, body.action, "draft", d.id, d.title, request)
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


@router.post("/drafts/{draft_id}/mark-filed", response_model=DraftDetailOut)
def mark_filed(draft_id: int, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require("drafts.edit"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status != "approved":
        raise HTTPException(400, "Only drafts approved by an advocate can be marked as filed")
    d.status, d.filed_on = "filed", today_local()
    audit(db, user, "filed", "draft", d.id, d.title, request)
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


@router.post("/drafts/{draft_id}/reopen", response_model=DraftDetailOut)
def reopen_draft(draft_id: int, db: Session = Depends(get_db), _: User = Depends(require("drafts.approve"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    d.status, d.filed_on = "draft", None
    db.commit()
    db.refresh(d)
    return draft_out(d, detail=True)


def _export(d: Draft, fmt: str) -> tuple[bytes, str, str]:
    approved = d.status in ("approved", "filed")
    name = re.sub(r"[^A-Za-z0-9 ._-]+", "-", d.title).strip(" .-")[:120] or "draft"
    if fmt == "docx":
        return (draft_docx(d.title, d.content, approved), f"{name}.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    if fmt == "pdf":
        return draft_pdf(d.title, d.content, approved), f"{name}.pdf", "application/pdf"
    raise HTTPException(400, "Format must be docx or pdf")


@router.get("/drafts/{draft_id}/export")
def export_draft(draft_id: int, request: Request, format: str = "docx", db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.view"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    data, filename, mime = _export(d, format)
    audit(db, user, "export", "draft", d.id, f"{d.title} as {format}", request)
    db.commit()
    return Response(data, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.post("/drafts/{draft_id}/save-to-documents")
def save_to_documents(draft_id: int, request: Request, format: str = "pdf", db: Session = Depends(get_db),
                      user: User = Depends(require("drafts.edit", "documents.edit"))):
    """Store the approved draft in the case's documents (new document or new version)."""
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status not in ("approved", "filed"):
        raise HTTPException(400, "Only approved drafts can be saved to case documents")
    if not d.case_id and not d.client_id:
        raise HTTPException(400, "Link the draft to a case or client first")
    data, filename, mime = _export(d, format)
    doc = db.scalar(select(Document).where(Document.title == d.title, Document.case_id == d.case_id,
                                           Document.client_id == d.client_id))
    category = d.template.category if d.template and d.template.category in values_of(
        db, "document_categories") else "other"
    if doc is None:
        doc = Document(title=d.title, category=category, case_id=d.case_id, client_id=d.client_id,
                       description=f"Generated from draft #{d.id}", current_version=0, created_by_id=user.id)
        db.add(doc)
        db.flush()
    version = max((v.version_no for v in doc.versions), default=0) + 1
    meta = save_bytes(data, f"documents/{doc.id}/v{version}_{filename}")
    db.add(DocumentVersion(document_id=doc.id, version_no=version, original_filename=filename,
                           stored_path=f"documents/{doc.id}/v{version}_{filename}", mime_type=mime,
                           size_bytes=meta["size"], sha256=meta["sha256"],
                           change_note=f"From draft #{d.id} ({d.status})", uploaded_by_id=user.id,
                           content_text=" ".join(d.content.split())[:2_000_000]))
    doc.current_version = version
    audit(db, user, "create", "document", doc.id, f"Saved draft '{d.title}' v{version}", request)
    db.commit()
    return {"document_id": doc.id, "version": version, "message": f"Saved to documents as version {version}"}


@router.delete("/drafts/{draft_id}", response_model=Message)
def delete_draft(draft_id: int, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require("drafts.edit"))):
    d = get_or_404(db, Draft, draft_id, "Draft")
    if d.status == "filed" and user.role != "admin":
        raise HTTPException(400, "Filed drafts can only be deleted by an admin")
    audit(db, user, "delete", "draft", d.id, d.title, request)
    db.delete(d)
    db.commit()
    return {"message": "Draft deleted"}
