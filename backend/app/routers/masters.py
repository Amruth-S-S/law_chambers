from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, get_current_user, require
from ..models import MasterItem, User
from ..schemas import In, Message
from ..services.masters import MASTERS, MasterDef, rename_value, slugify, usage_count

router = APIRouter(prefix="/api/masters", tags=["masters"])


class MasterItemIn(In):
    label: str = Field(min_length=1, max_length=200)
    value: str | None = Field(default=None, max_length=200)  # code masters only; generated from label if blank
    sort_order: int = 0
    is_active: bool = True


def _master(key: str) -> MasterDef:
    m = MASTERS.get(key)
    if not m:
        raise HTTPException(404, "Unknown master")
    return m


def _item(db: Session, m: MasterDef, item_id: int) -> MasterItem:
    item = db.get(MasterItem, item_id)
    if not item or item.master != m.key:
        raise HTTPException(404, "Item not found")
    return item


def _out(item: MasterItem, used: int | None = None) -> dict:
    data = {"id": item.id, "value": item.value, "label": item.label, "sort_order": item.sort_order,
            "is_active": item.is_active}
    if used is not None:
        data["used_count"] = used
    return data


def _check_unique(db: Session, m: MasterDef, value: str, label: str, exclude_id: int | None = None):
    stmt = select(MasterItem.id).where(
        MasterItem.master == m.key,
        (MasterItem.value == value) | (func.lower(MasterItem.label) == label.lower()))
    if exclude_id:
        stmt = stmt.where(MasterItem.id != exclude_id)
    if db.scalar(stmt.limit(1)):
        raise HTTPException(409, f'"{label}" already exists in {m.label}')


@router.get("")
def list_masters(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    counts = dict(db.execute(select(MasterItem.master, func.count()).group_by(MasterItem.master)).all())
    return [{"key": m.key, "label": m.label, "description": m.description, "kind": m.kind,
             "max_length": m.max_len, "count": counts.get(m.key, 0)} for m in MASTERS.values()]


@router.get("/options")
def all_options(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Active items of every master, for filling dropdowns: {master: [{value, label}]}."""
    out: dict[str, list] = {k: [] for k in MASTERS}
    stmt = select(MasterItem).where(MasterItem.is_active.is_(True)).order_by(
        MasterItem.sort_order, MasterItem.label)
    for item in db.scalars(stmt):
        if item.master in out:
            out[item.master].append({"value": item.value, "label": item.label})
    return out


@router.get("/{key}")
def list_items(key: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    m = _master(key)
    items = db.scalars(select(MasterItem).where(MasterItem.master == m.key)
                       .order_by(MasterItem.sort_order, MasterItem.label)).all()
    return [_out(i, usage_count(db, m, i.value)) for i in items]


@router.post("/{key}", status_code=201)
def create_item(key: str, body: MasterItemIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("masters.manage"))):
    m = _master(key)
    if len(body.label) > m.max_len and m.kind == "text":
        raise HTTPException(400, f"Name can be at most {m.max_len} characters")
    if m.kind == "text":
        value = body.label
    else:
        value = slugify(body.value or body.label, m.max_len)
    _check_unique(db, m, value, body.label)
    item = MasterItem(master=m.key, value=value, label=body.label, sort_order=body.sort_order,
                      is_active=body.is_active)
    db.add(item)
    db.flush()
    audit(db, user, "create", "master", item.id, f"{m.label}: {item.label}", request)
    db.commit()
    return _out(item, 0)


@router.put("/{key}/{item_id}")
def update_item(key: str, item_id: int, body: MasterItemIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("masters.manage"))):
    m = _master(key)
    item = _item(db, m, item_id)
    new_value = item.value
    if m.kind == "text":
        if len(body.label) > m.max_len:
            raise HTTPException(400, f"Name can be at most {m.max_len} characters")
        new_value = body.label
    _check_unique(db, m, new_value, body.label, exclude_id=item.id)
    if new_value != item.value:
        rename_value(db, m, item.value, new_value)
        item.value = new_value
    item.label, item.sort_order, item.is_active = body.label, body.sort_order, body.is_active
    audit(db, user, "update", "master", item.id, f"{m.label}: {item.label}", request)
    db.commit()
    return _out(item, usage_count(db, m, item.value))


@router.delete("/{key}/{item_id}", response_model=Message)
def delete_item(key: str, item_id: int, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("masters.manage"))):
    m = _master(key)
    item = _item(db, m, item_id)
    used = usage_count(db, m, item.value)
    if used:
        raise HTTPException(409, f'"{item.label}" is used in {used} record(s). Mark it inactive instead, '
                                 "so it stops appearing in dropdowns.")
    audit(db, user, "delete", "master", item.id, f"{m.label}: {item.label}", request)
    db.delete(item)
    db.commit()
    return {"message": "Deleted"}
