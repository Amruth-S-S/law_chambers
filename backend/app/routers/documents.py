from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Case, Client, ClientDocumentRequest, Document, DocumentVersion, User
from ..schemas import DocCategory, DocumentDetailOut, DocumentOut, DocumentUpdate, Message, Page, VersionOut
from ..services.storage import abs_path, delete_dir, save_upload
from ..services.textextract import extract_text
from ..utils import paginate

router = APIRouter(prefix="/api/documents", tags=["documents"])
VALID_CATEGORIES = set(DocCategory.__args__)


def _latest(d: Document) -> DocumentVersion | None:
    return next((v for v in d.versions if v.version_no == d.current_version), d.versions[0] if d.versions else None)


def document_out(d: Document, snippet: str | None = None) -> dict:
    data = DocumentOut.model_validate(d).model_dump()
    latest = _latest(d)
    data["latest"] = VersionOut.model_validate(latest).model_dump() if latest else None
    data["case_number"] = d.case.case_number if d.case else None
    data["case_title"] = d.case.title if d.case else None
    data["client_name"] = d.client.name if d.client else None
    data["match_snippet"] = snippet
    return data


def _snippet(db: Session, doc: Document, q: str) -> str | None:
    text = db.scalar(select(DocumentVersion.content_text).where(
        DocumentVersion.document_id == doc.id, DocumentVersion.version_no == doc.current_version))
    if not text:
        return None
    idx = text.lower().find(q.lower())
    if idx < 0:
        return None
    start = max(idx - 80, 0)
    end = min(idx + len(q) + 80, len(text))
    return ("…" if start else "") + text[start:end] + ("…" if end < len(text) else "")


@router.get("", response_model=Page[DocumentOut])
def search_documents(q: str | None = None, case_id: int | None = None, client_id: int | None = None,
                     category: str | None = None, page: int = 1, page_size: int = 25,
                     db: Session = Depends(get_db), _: User = Depends(require("documents.view"))):
    stmt = select(Document).options(selectinload(Document.versions).defer(DocumentVersion.content_text),
                                    selectinload(Document.case), selectinload(Document.client))
    if q:
        like = f"%{q.strip()}%"
        version_hits = select(DocumentVersion.document_id).where(
            or_(DocumentVersion.original_filename.ilike(like), DocumentVersion.content_text.ilike(like)))
        case_hits = select(Case.id).where(or_(Case.case_number.ilike(like), Case.title.ilike(like)))
        client_hits = select(Client.id).where(Client.name.ilike(like))
        stmt = stmt.where(or_(Document.title.ilike(like), Document.description.ilike(like),
                              Document.tags.ilike(like), Document.id.in_(version_hits),
                              Document.case_id.in_(case_hits), Document.client_id.in_(client_hits)))
    if case_id:
        stmt = stmt.where(Document.case_id == case_id)
    if client_id:
        stmt = stmt.where(Document.client_id == client_id)
    if category and category != "all":
        stmt = stmt.where(Document.category == category)
    stmt = stmt.order_by(Document.updated_at.desc(), Document.id.desc())
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    items = [document_out(d, _snippet(db, d, q.strip()) if q else None) for d in rows]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("", response_model=DocumentDetailOut, status_code=201)
def upload_document(request: Request,
                    file: UploadFile = File(...),
                    title: str | None = Form(None),
                    category: str = Form("other"),
                    case_id: int | None = Form(None),
                    client_id: int | None = Form(None),
                    description: str | None = Form(None),
                    tags: str | None = Form(None),
                    document_date: date | None = Form(None),
                    request_id: int | None = Form(None),
                    db: Session = Depends(get_db), user: User = Depends(require("documents.edit"))):
    if category not in VALID_CATEGORIES:
        raise HTTPException(400, "Invalid category")
    if not case_id and not client_id:
        raise HTTPException(400, "Select a case or a client for this document")
    case = get_or_404(db, Case, case_id, "Case") if case_id else None
    if client_id:
        get_or_404(db, Client, client_id, "Client")
    elif case and len(case.clients) == 1:
        client_id = case.clients[0].id

    doc = Document(title=(title or "").strip() or (file.filename or "Document").rsplit(".", 1)[0][:250],
                   category=category, case_id=case_id, client_id=client_id, description=description or None,
                   tags=tags or None, document_date=document_date, current_version=1, created_by_id=user.id)
    db.add(doc)
    db.flush()
    try:
        meta = save_upload(file, f"documents/{doc.id}", "v1")
    except Exception:
        db.rollback()
        raise
    db.add(DocumentVersion(document_id=doc.id, version_no=1, original_filename=meta["original"],
                           stored_path=meta["relative"], mime_type=meta["mime"], size_bytes=meta["size"],
                           sha256=meta["sha256"], change_note="Initial upload", uploaded_by_id=user.id,
                           content_text=extract_text(meta["path"], meta["ext"])))
    if request_id:
        req = db.get(ClientDocumentRequest, request_id)
        if req:
            req.status, req.received_on, req.document_id = "received", today_local(), doc.id
    audit(db, user, "create", "document", doc.id, f"Uploaded {doc.title} ({meta['original']})", request)
    db.commit()
    db.refresh(doc)
    return {**document_out(doc), "versions": [VersionOut.model_validate(v).model_dump() for v in doc.versions]}


@router.get("/{doc_id}", response_model=DocumentDetailOut)
def get_document(doc_id: int, db: Session = Depends(get_db), _: User = Depends(require("documents.view"))):
    doc = get_or_404(db, Document, doc_id, "Document")
    return {**document_out(doc), "versions": [VersionOut.model_validate(v).model_dump() for v in doc.versions]}


@router.put("/{doc_id}", response_model=DocumentDetailOut)
def update_document(doc_id: int, body: DocumentUpdate, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("documents.edit"))):
    doc = get_or_404(db, Document, doc_id, "Document")
    if not body.case_id and not body.client_id:
        raise HTTPException(400, "Select a case or a client for this document")
    if body.case_id:
        get_or_404(db, Case, body.case_id, "Case")
    if body.client_id:
        get_or_404(db, Client, body.client_id, "Client")
    for k, v in body.model_dump().items():
        setattr(doc, k, v)
    audit(db, user, "update", "document", doc.id, doc.title, request)
    db.commit()
    db.refresh(doc)
    return {**document_out(doc), "versions": [VersionOut.model_validate(v).model_dump() for v in doc.versions]}


@router.post("/{doc_id}/versions", response_model=DocumentDetailOut, status_code=201)
def upload_version(doc_id: int, request: Request, file: UploadFile = File(...),
                   change_note: str | None = Form(None), db: Session = Depends(get_db),
                   user: User = Depends(require("documents.edit"))):
    doc = get_or_404(db, Document, doc_id, "Document")
    version = max((v.version_no for v in doc.versions), default=0) + 1
    meta = save_upload(file, f"documents/{doc.id}", f"v{version}")
    db.add(DocumentVersion(document_id=doc.id, version_no=version, original_filename=meta["original"],
                           stored_path=meta["relative"], mime_type=meta["mime"], size_bytes=meta["size"],
                           sha256=meta["sha256"], change_note=(change_note or "")[:300] or None,
                           uploaded_by_id=user.id, content_text=extract_text(meta["path"], meta["ext"])))
    doc.current_version = version
    audit(db, user, "update", "document", doc.id, f"New version v{version} of {doc.title}", request)
    db.commit()
    db.refresh(doc)
    return {**document_out(doc), "versions": [VersionOut.model_validate(v).model_dump() for v in doc.versions]}


@router.post("/{doc_id}/versions/{version_no}/restore", response_model=DocumentDetailOut)
def restore_version(doc_id: int, version_no: int, db: Session = Depends(get_db),
                    _: User = Depends(require("documents.edit"))):
    """Make an older version the current one (history is kept)."""
    doc = get_or_404(db, Document, doc_id, "Document")
    if not any(v.version_no == version_no for v in doc.versions):
        raise HTTPException(404, "Version not found")
    doc.current_version = version_no
    db.commit()
    db.refresh(doc)
    return {**document_out(doc), "versions": [VersionOut.model_validate(v).model_dump() for v in doc.versions]}


@router.get("/{doc_id}/download")
def download(doc_id: int, request: Request, version: int | None = None, inline: bool = False,
             db: Session = Depends(get_db), user: User = Depends(require("documents.view"))):
    doc = get_or_404(db, Document, doc_id, "Document")
    wanted = version or doc.current_version
    v = next((x for x in doc.versions if x.version_no == wanted), None)
    if v is None:
        raise HTTPException(404, "Version not found")
    path = abs_path(v.stored_path)
    if not path.exists():
        raise HTTPException(410, "The stored file is missing on the server")
    audit(db, user, "download", "document", doc.id, f"{doc.title} v{v.version_no}", request)
    db.commit()
    return FileResponse(path, media_type=v.mime_type or "application/octet-stream", filename=v.original_filename,
                        content_disposition_type="inline" if inline else "attachment")


@router.delete("/{doc_id}", response_model=Message)
def delete_document(doc_id: int, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require("documents.delete"))):
    doc = get_or_404(db, Document, doc_id, "Document")
    audit(db, user, "delete", "document", doc.id, f"Deleted {doc.title} ({len(doc.versions)} versions)", request)
    db.delete(doc)
    db.commit()
    delete_dir(f"documents/{doc_id}")
    return {"message": "Document deleted"}
