from datetime import date

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import now_local, today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Case, Client, Task, User
from ..schemas import Message, TaskIn, TaskOut

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def task_out(t: Task) -> dict:
    data = TaskOut.model_validate(t).model_dump()
    data["case_number"] = t.case.case_number if t.case else None
    data["client_name"] = t.client.name if t.client else None
    data["is_overdue"] = bool(t.status != "done" and t.due_date and t.due_date < today_local())
    return data


@router.get("", response_model=list[TaskOut])
def list_tasks(status: str | None = "open", case_id: int | None = None, client_id: int | None = None,
               assigned_to_id: int | None = None, due_before: date | None = None, mine: bool = False,
               db: Session = Depends(get_db), user: User = Depends(require("tasks.view"))):
    stmt = select(Task)
    if status == "open":
        stmt = stmt.where(Task.status != "done")
    elif status and status != "all":
        stmt = stmt.where(Task.status == status)
    if case_id:
        stmt = stmt.where(Task.case_id == case_id)
    if client_id:
        stmt = stmt.where(Task.client_id == client_id)
    if mine:
        stmt = stmt.where(Task.assigned_to_id == user.id)
    elif assigned_to_id:
        stmt = stmt.where(Task.assigned_to_id == assigned_to_id)
    if due_before:
        stmt = stmt.where(Task.due_date <= due_before)
    stmt = stmt.order_by(Task.status == "done", Task.due_date.is_(None), Task.due_date, Task.id.desc()).limit(500)
    return [task_out(t) for t in db.scalars(stmt)]


def _validate(db: Session, body: TaskIn):
    if body.case_id:
        get_or_404(db, Case, body.case_id, "Case")
    if body.client_id:
        get_or_404(db, Client, body.client_id, "Client")
    if body.assigned_to_id:
        get_or_404(db, User, body.assigned_to_id, "User")


@router.post("", response_model=TaskOut, status_code=201)
def create_task(body: TaskIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("tasks.edit"))):
    _validate(db, body)
    t = Task(**body.model_dump(), created_by_id=user.id)
    if t.status == "done":
        t.completed_at = now_local()
    db.add(t)
    db.flush()
    audit(db, user, "create", "task", t.id, t.title, request)
    db.commit()
    db.refresh(t)
    return task_out(t)


@router.put("/{task_id}", response_model=TaskOut)
def update_task(task_id: int, body: TaskIn, db: Session = Depends(get_db),
                _: User = Depends(require("tasks.edit"))):
    t = get_or_404(db, Task, task_id, "Task")
    _validate(db, body)
    was_done = t.status == "done"
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    if t.status == "done" and not was_done:
        t.completed_at = now_local()
    elif t.status != "done":
        t.completed_at = None
    db.commit()
    db.refresh(t)
    return task_out(t)


@router.post("/{task_id}/toggle", response_model=TaskOut)
def toggle_task(task_id: int, db: Session = Depends(get_db), _: User = Depends(require("tasks.edit"))):
    t = get_or_404(db, Task, task_id, "Task")
    if t.status == "done":
        t.status, t.completed_at = "pending", None
    else:
        t.status, t.completed_at = "done", now_local()
    db.commit()
    db.refresh(t)
    return task_out(t)


@router.delete("/{task_id}", response_model=Message)
def delete_task(task_id: int, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require("tasks.edit"))):
    t = get_or_404(db, Task, task_id, "Task")
    audit(db, user, "delete", "task", t.id, t.title, request)
    db.delete(t)
    db.commit()
    return {"message": "Task deleted"}
