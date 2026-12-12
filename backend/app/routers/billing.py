import csv
import io
from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import extract, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..config import today_local
from ..database import get_db
from ..deps import audit, get_or_404, require
from ..models import Case, Client, Expense, Invoice, InvoiceItem, Payment, PaymentAllocation, User
from ..schemas import (
    AllocateIn, ExpenseIn, ExpenseOut, InvoiceDetailOut, InvoiceIn, InvoiceOut, Message, Page, PaymentIn, PaymentOut,
)
from ..services.exporter import invoice_pdf, receipt_pdf
from ..services.ledger import (
    OPEN_STATUSES, allocate_payment, invoice_balance, payment_allocated, recalc_invoice,
)
from ..utils import get_setting, get_settings, money, next_number, paginate

router = APIRouter(prefix="/api", tags=["billing"])


# --------------------------------------------------------------------------- serializers
def invoice_out(inv: Invoice) -> dict:
    data = InvoiceOut.model_validate(inv).model_dump()
    data["client_name"] = inv.client.name if inv.client else None
    data["case_number"] = inv.case.case_number if inv.case else None
    data["balance"] = float(invoice_balance(inv))
    data["is_overdue"] = bool(inv.status in OPEN_STATUSES and inv.due_date and inv.due_date < today_local())
    return data


def invoice_detail(inv: Invoice) -> dict:
    data = invoice_out(inv)
    data["items"] = [
        {"id": i.id, "description": i.description, "item_type": i.item_type, "quantity": float(i.quantity),
         "rate": float(i.rate), "amount": float(i.amount), "expense_id": i.expense_id} for i in inv.items]
    data["payments"] = [
        {"id": a.id, "payment_id": a.payment_id, "receipt_number": a.payment.receipt_number,
         "payment_date": a.payment.payment_date, "mode": a.payment.mode, "amount": float(a.amount)}
        for a in sorted(inv.allocations, key=lambda a: a.payment.payment_date)]
    return data


def payment_out(p: Payment) -> dict:
    data = PaymentOut.model_validate(p).model_dump()
    allocated = payment_allocated(p)
    data["allocated"] = float(allocated)
    data["unallocated"] = float(money(p.amount) - allocated)
    data["client_name"] = p.client.name if p.client else None
    data["case_number"] = p.case.case_number if p.case else None
    data["invoices"] = [a.invoice.invoice_number for a in p.allocations]
    return data


def expense_out(e: Expense, invoice_numbers: dict[int, str] | None = None) -> dict:
    data = ExpenseOut.model_validate(e).model_dump()
    data["case_number"] = e.case.case_number if e.case else None
    data["client_name"] = e.client.name if e.client else None
    data["invoice_number"] = (invoice_numbers or {}).get(e.invoice_id) if e.invoice_id else None
    return data


def _pdf(data: bytes, filename: str, download: bool) -> Response:
    disp = "attachment" if download else "inline"
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'{disp}; filename="{filename}"'})


# --------------------------------------------------------------------------- invoices
@router.get("/invoices", response_model=Page[InvoiceOut])
def list_invoices(status: str | None = None, client_id: int | None = None, case_id: int | None = None,
                  q: str | None = None, overdue: bool = False, page: int = 1, page_size: int = 25,
                  db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    stmt = select(Invoice).options(selectinload(Invoice.client), selectinload(Invoice.case))
    if status == "open":
        stmt = stmt.where(Invoice.status.in_(OPEN_STATUSES))
    elif status and status != "all":
        stmt = stmt.where(Invoice.status == status)
    if overdue:
        stmt = stmt.where(Invoice.status.in_(OPEN_STATUSES), Invoice.due_date < today_local())
    if client_id:
        stmt = stmt.where(Invoice.client_id == client_id)
    if case_id:
        stmt = stmt.where(Invoice.case_id == case_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Invoice.invoice_number.ilike(like),
                              Invoice.client_id.in_(select(Client.id).where(Client.name.ilike(like)))))
    stmt = stmt.order_by(Invoice.issue_date.desc(), Invoice.id.desc())
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": [invoice_out(i) for i in rows], "total": total, "page": page, "page_size": page_size}


def _set_items(db: Session, inv: Invoice, body: InvoiceIn) -> None:
    # release expenses previously billed on this invoice
    for e in db.scalars(select(Expense).where(Expense.invoice_id == inv.id)) if inv.id else []:
        e.invoice_id = None
    inv.items = []
    db.flush()
    for pos, it in enumerate(body.items):
        item = InvoiceItem(description=it.description, item_type=it.item_type, quantity=money(it.quantity),
                           rate=money(it.rate), expense_id=it.expense_id, position=pos)
        inv.items.append(item)
        if it.expense_id:
            exp = db.get(Expense, it.expense_id)
            if exp is None:
                raise HTTPException(400, f"Expense #{it.expense_id} not found")
            if exp.invoice_id and exp.invoice_id != inv.id:
                raise HTTPException(400, f"Expense '{exp.description}' is already billed on another invoice")
            exp.invoice_id = inv.id


@router.post("/invoices", response_model=InvoiceDetailOut, status_code=201)
def create_invoice(body: InvoiceIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.edit"))):
    get_or_404(db, Client, body.client_id, "Client")
    if body.case_id:
        get_or_404(db, Case, body.case_id, "Case")
    prefix = get_setting(db, "invoice_prefix") or "INV"
    due_days = int(get_setting(db, "invoice_due_days") or 15)
    inv = Invoice(invoice_number=next_number(db, prefix, body.issue_date), client_id=body.client_id,
                  case_id=body.case_id, issue_date=body.issue_date,
                  due_date=body.due_date or body.issue_date + timedelta(days=due_days),
                  discount=money(body.discount), tax_percent=Decimal(str(body.tax_percent)), notes=body.notes,
                  status="issued" if body.issue else "draft", created_by_id=user.id)
    db.add(inv)
    db.flush()
    _set_items(db, inv, body)
    recalc_invoice(inv)
    if inv.total <= 0:
        raise HTTPException(400, "Invoice total must be greater than zero")
    audit(db, user, "create", "invoice", inv.id, f"{inv.invoice_number} Rs. {inv.total}", request)
    db.commit()
    db.refresh(inv)
    return invoice_detail(inv)


@router.get("/invoices/{invoice_id}", response_model=InvoiceDetailOut)
def get_invoice(invoice_id: int, db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    return invoice_detail(get_or_404(db, Invoice, invoice_id, "Invoice"))


@router.put("/invoices/{invoice_id}", response_model=InvoiceDetailOut)
def update_invoice(invoice_id: int, body: InvoiceIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.edit"))):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    if inv.status in ("paid", "cancelled"):
        raise HTTPException(400, f"A {inv.status} invoice cannot be edited")
    if inv.client_id != body.client_id and inv.allocations:
        raise HTTPException(400, "Cannot change the client of an invoice that has payments")
    get_or_404(db, Client, body.client_id, "Client")
    inv.client_id, inv.case_id = body.client_id, body.case_id
    inv.issue_date, inv.due_date = body.issue_date, body.due_date or inv.due_date
    inv.discount, inv.tax_percent, inv.notes = money(body.discount), Decimal(str(body.tax_percent)), body.notes
    if body.issue and inv.status == "draft":
        inv.status = "issued"
    _set_items(db, inv, body)
    recalc_invoice(inv)
    if inv.total <= 0:
        raise HTTPException(400, "Invoice total must be greater than zero")
    if inv.amount_paid > inv.total:
        raise HTTPException(400, "Invoice total cannot be less than the amount already paid")
    audit(db, user, "update", "invoice", inv.id, f"{inv.invoice_number} Rs. {inv.total}", request)
    db.commit()
    db.refresh(inv)
    return invoice_detail(inv)


@router.post("/invoices/{invoice_id}/issue", response_model=InvoiceDetailOut)
def issue_invoice(invoice_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require("billing.edit"))):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    if inv.status != "draft":
        raise HTTPException(400, "Only draft invoices can be issued")
    inv.status = "issued"
    recalc_invoice(inv)
    audit(db, user, "issue", "invoice", inv.id, inv.invoice_number, request)
    db.commit()
    db.refresh(inv)
    return invoice_detail(inv)


@router.post("/invoices/{invoice_id}/cancel", response_model=InvoiceDetailOut)
def cancel_invoice(invoice_id: int, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.delete"))):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    if inv.allocations:
        raise HTTPException(400, "Remove the payments applied to this invoice before cancelling it")
    inv.status = "cancelled"
    for e in db.scalars(select(Expense).where(Expense.invoice_id == inv.id)):
        e.invoice_id = None
    audit(db, user, "cancel", "invoice", inv.id, inv.invoice_number, request)
    db.commit()
    db.refresh(inv)
    return invoice_detail(inv)


@router.delete("/invoices/{invoice_id}", response_model=Message)
def delete_invoice(invoice_id: int, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.delete"))):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    if inv.status != "draft":
        raise HTTPException(400, "Only draft invoices can be deleted. Cancel issued invoices instead.")
    for e in db.scalars(select(Expense).where(Expense.invoice_id == inv.id)):
        e.invoice_id = None
    audit(db, user, "delete", "invoice", inv.id, inv.invoice_number, request)
    db.delete(inv)
    db.commit()
    return {"message": "Invoice deleted"}


@router.get("/invoices/{invoice_id}/pdf")
def download_invoice(invoice_id: int, download: bool = False, db: Session = Depends(get_db),
                     _: User = Depends(require("billing.view"))):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    return _pdf(invoice_pdf(inv, get_settings(db)), f"{inv.invoice_number.replace('/', '-')}.pdf", download)


# --------------------------------------------------------------------------- payments
@router.get("/payments", response_model=Page[PaymentOut])
def list_payments(client_id: int | None = None, case_id: int | None = None, invoice_id: int | None = None,
                  start: date | None = None, end: date | None = None, advances_only: bool = False,
                  page: int = 1, page_size: int = 25, db: Session = Depends(get_db),
                  _: User = Depends(require("billing.view"))):
    stmt = select(Payment).options(selectinload(Payment.allocations).selectinload(PaymentAllocation.invoice),
                                   selectinload(Payment.client), selectinload(Payment.case))
    if client_id:
        stmt = stmt.where(Payment.client_id == client_id)
    if case_id:
        stmt = stmt.where(Payment.case_id == case_id)
    if invoice_id:
        stmt = stmt.where(Payment.id.in_(select(PaymentAllocation.payment_id).where(
            PaymentAllocation.invoice_id == invoice_id)))
    if start:
        stmt = stmt.where(Payment.payment_date >= start)
    if end:
        stmt = stmt.where(Payment.payment_date <= end)
    if advances_only:
        allocated = select(func.coalesce(func.sum(PaymentAllocation.amount), 0)).where(
            PaymentAllocation.payment_id == Payment.id).scalar_subquery()
        stmt = stmt.where(Payment.amount > allocated)
    stmt = stmt.order_by(Payment.payment_date.desc(), Payment.id.desc())
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    return {"items": [payment_out(p) for p in rows], "total": total, "page": page, "page_size": page_size}


@router.post("/payments", response_model=PaymentOut, status_code=201)
def create_payment(body: PaymentIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.edit"))):
    get_or_404(db, Client, body.client_id, "Client")
    inv = get_or_404(db, Invoice, body.invoice_id, "Invoice") if body.invoice_id else None
    case_id = body.case_id or (inv.case_id if inv else None)
    prefix = get_setting(db, "receipt_prefix") or "RCPT"
    p = Payment(receipt_number=next_number(db, prefix, body.payment_date), client_id=body.client_id,
                case_id=case_id, payment_date=body.payment_date, amount=money(body.amount), mode=body.mode,
                reference=body.reference, notes=body.notes, is_advance=inv is None, created_by_id=user.id)
    db.add(p)
    db.flush()
    if inv:
        applied = allocate_payment(db, p, inv)
        if applied < p.amount:
            p.is_advance = True  # excess stays as client advance
    audit(db, user, "create", "payment", p.id, f"{p.receipt_number} Rs. {p.amount} ({p.mode})", request)
    db.commit()
    db.refresh(p)
    return payment_out(p)


@router.get("/payments/{payment_id}", response_model=PaymentOut)
def get_payment(payment_id: int, db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    return payment_out(get_or_404(db, Payment, payment_id, "Payment"))


@router.post("/payments/{payment_id}/allocate", response_model=PaymentOut)
def allocate(payment_id: int, body: AllocateIn, request: Request, db: Session = Depends(get_db),
             user: User = Depends(require("billing.edit"))):
    """Apply an advance (unallocated part of a payment) to an invoice."""
    p = get_or_404(db, Payment, payment_id, "Payment")
    inv = get_or_404(db, Invoice, body.invoice_id, "Invoice")
    applied = allocate_payment(db, p, inv, body.amount)
    audit(db, user, "allocate", "payment", p.id, f"Rs. {applied} of {p.receipt_number} to {inv.invoice_number}",
          request)
    db.commit()
    db.refresh(p)
    return payment_out(p)


@router.delete("/payments/{payment_id}", response_model=Message)
def delete_payment(payment_id: int, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.delete"))):
    p = get_or_404(db, Payment, payment_id, "Payment")
    invoices = [a.invoice for a in p.allocations]
    audit(db, user, "delete", "payment", p.id, f"{p.receipt_number} Rs. {p.amount}", request)
    db.delete(p)
    db.flush()
    for inv in invoices:
        db.refresh(inv)
        recalc_invoice(inv)
    db.commit()
    return {"message": "Payment deleted"}


@router.get("/payments/{payment_id}/receipt")
def payment_receipt(payment_id: int, download: bool = False, db: Session = Depends(get_db),
                    _: User = Depends(require("billing.view"))):
    p = get_or_404(db, Payment, payment_id, "Payment")
    return _pdf(receipt_pdf(p, get_settings(db)), f"{p.receipt_number.replace('/', '-')}.pdf", download)


# --------------------------------------------------------------------------- expenses
@router.get("/expenses", response_model=Page[ExpenseOut])
def list_expenses(case_id: int | None = None, client_id: int | None = None, start: date | None = None,
                  end: date | None = None, unbilled: bool = False, category: str | None = None,
                  page: int = 1, page_size: int = 50, db: Session = Depends(get_db),
                  _: User = Depends(require("billing.view"))):
    stmt = select(Expense).options(selectinload(Expense.case), selectinload(Expense.client))
    if case_id:
        stmt = stmt.where(Expense.case_id == case_id)
    if client_id:
        stmt = stmt.where(Expense.client_id == client_id)
    if start:
        stmt = stmt.where(Expense.expense_date >= start)
    if end:
        stmt = stmt.where(Expense.expense_date <= end)
    if unbilled:
        stmt = stmt.where(Expense.billable.is_(True), Expense.invoice_id.is_(None))
    if category and category != "all":
        stmt = stmt.where(Expense.category == category)
    stmt = stmt.order_by(Expense.expense_date.desc(), Expense.id.desc())
    rows, total, page, page_size = paginate(db, stmt, page, page_size)
    inv_ids = {e.invoice_id for e in rows if e.invoice_id}
    numbers = dict(db.execute(select(Invoice.id, Invoice.invoice_number).where(Invoice.id.in_(inv_ids))).all()) \
        if inv_ids else {}
    return {"items": [expense_out(e, numbers) for e in rows], "total": total, "page": page, "page_size": page_size}


def _expense_links(db: Session, body: ExpenseIn) -> int | None:
    client_id = body.client_id
    if body.case_id:
        case = get_or_404(db, Case, body.case_id, "Case")
        if client_id is None and len(case.clients) == 1:
            client_id = case.clients[0].id
    if client_id:
        get_or_404(db, Client, client_id, "Client")
    return client_id


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
def create_expense(body: ExpenseIn, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.edit"))):
    client_id = _expense_links(db, body)
    e = Expense(**body.model_dump(exclude={"client_id", "amount"}), client_id=client_id, amount=money(body.amount),
                created_by_id=user.id)
    db.add(e)
    db.flush()
    audit(db, user, "create", "expense", e.id, f"{e.description} Rs. {e.amount}", request)
    db.commit()
    db.refresh(e)
    return expense_out(e)


@router.put("/expenses/{expense_id}", response_model=ExpenseOut)
def update_expense(expense_id: int, body: ExpenseIn, db: Session = Depends(get_db),
                   _: User = Depends(require("billing.edit"))):
    e = get_or_404(db, Expense, expense_id, "Expense")
    if e.invoice_id:
        raise HTTPException(400, "This expense is already billed on an invoice")
    client_id = _expense_links(db, body)
    for k, v in body.model_dump(exclude={"client_id", "amount"}).items():
        setattr(e, k, v)
    e.client_id, e.amount = client_id, money(body.amount)
    db.commit()
    db.refresh(e)
    return expense_out(e)


@router.delete("/expenses/{expense_id}", response_model=Message)
def delete_expense(expense_id: int, request: Request, db: Session = Depends(get_db),
                   user: User = Depends(require("billing.delete"))):
    e = get_or_404(db, Expense, expense_id, "Expense")
    if e.invoice_id:
        raise HTTPException(400, "This expense is billed on an invoice; remove it from the invoice first")
    audit(db, user, "delete", "expense", e.id, f"{e.description} Rs. {e.amount}", request)
    db.delete(e)
    db.commit()
    return {"message": "Expense deleted"}


# --------------------------------------------------------------------------- summary & reports
@router.get("/billing/summary")
def billing_summary(db: Session = Depends(get_db), _: User = Depends(require("billing.view"))):
    today = today_local()
    month_start = today.replace(day=1)
    outstanding = db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.status.in_(OPEN_STATUSES))) or 0
    overdue = db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.status.in_(OPEN_STATUSES), Invoice.due_date < today)) or 0
    collected = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.payment_date >= month_start)) or 0
    received_total = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0))) or 0
    allocated_total = db.scalar(select(func.coalesce(func.sum(PaymentAllocation.amount), 0))) or 0
    expenses_month = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(
        Expense.expense_date >= month_start)) or 0
    unbilled = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(
        Expense.billable.is_(True), Expense.invoice_id.is_(None))) or 0
    drafts = db.scalar(select(func.count(Invoice.id)).where(Invoice.status == "draft")) or 0
    return {
        "outstanding": float(outstanding), "overdue": float(overdue), "collected_this_month": float(collected),
        "advances_held": float(money(received_total) - money(allocated_total)),
        "expenses_this_month": float(expenses_month), "unbilled_expenses": float(unbilled),
        "draft_invoices": drafts,
    }


def _fy_bounds(fy: int | None) -> tuple[int, date, date]:
    today = today_local()
    fy = fy or (today.year if today.month >= 4 else today.year - 1)
    return fy, date(fy, 4, 1), date(fy + 1, 3, 31)


def _monthly(db: Session, fy: int | None) -> dict:
    fy, start, end = _fy_bounds(fy)

    def by_month(col_date, amount, *conds):
        rows = db.execute(select(extract("year", col_date), extract("month", col_date), func.sum(amount))
                          .where(col_date >= start, col_date <= end, *conds)
                          .group_by(extract("year", col_date), extract("month", col_date))).all()
        return {(int(y), int(m)): float(v or 0) for y, m, v in rows}

    invoiced = by_month(Invoice.issue_date, Invoice.total, Invoice.status.notin_(("draft", "cancelled")))
    collected = by_month(Payment.payment_date, Payment.amount)
    expenses = by_month(Expense.expense_date, Expense.amount)
    modes = db.execute(select(Payment.mode, func.sum(Payment.amount)).where(
        Payment.payment_date >= start, Payment.payment_date <= end).group_by(Payment.mode)).all()
    top = db.execute(select(Client.id, Client.name, func.sum(Payment.amount).label("amt"))
                     .join(Payment, Payment.client_id == Client.id)
                     .where(Payment.payment_date >= start, Payment.payment_date <= end)
                     .group_by(Client.id, Client.name).order_by(func.sum(Payment.amount).desc()).limit(10)).all()
    months = []
    for i in range(12):
        y, m = (fy, 4 + i) if i < 9 else (fy + 1, i - 8)
        key = (y, m)
        months.append({
            "year": y, "month": m, "label": date(y, m, 1).strftime("%b %Y"),
            "invoiced": invoiced.get(key, 0.0), "collected": collected.get(key, 0.0),
            "expenses": expenses.get(key, 0.0),
            "net": round(collected.get(key, 0.0) - expenses.get(key, 0.0), 2),
        })
    totals = {k: round(sum(r[k] for r in months), 2) for k in ("invoiced", "collected", "expenses", "net")}
    return {"financial_year": f"{fy}-{str(fy + 1)[-2:]}", "fy_start": fy, "months": months, "totals": totals,
            "by_mode": [{"mode": md, "amount": float(a or 0)} for md, a in modes],
            "top_clients": [{"client_id": cid, "name": n, "amount": float(a or 0)} for cid, n, a in top]}


@router.get("/reports/monthly")
def monthly_report(fy: int | None = None, db: Session = Depends(get_db), _: User = Depends(require("reports.view"))):
    return _monthly(db, fy)


@router.get("/reports/monthly.csv")
def monthly_report_csv(fy: int | None = None, db: Session = Depends(get_db),
                       _: User = Depends(require("reports.view"))):
    data = _monthly(db, fy)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Month", "Invoiced", "Collected", "Expenses", "Net (Collected - Expenses)"])
    for r in data["months"]:
        w.writerow([r["label"], f"{r['invoiced']:.2f}", f"{r['collected']:.2f}", f"{r['expenses']:.2f}",
                    f"{r['net']:.2f}"])
    t = data["totals"]
    w.writerow(["Total", f"{t['invoiced']:.2f}", f"{t['collected']:.2f}", f"{t['expenses']:.2f}", f"{t['net']:.2f}"])
    return Response(buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="income-{data["financial_year"]}.csv"'})


@router.get("/reports/outstanding")
def outstanding_report(db: Session = Depends(get_db), _: User = Depends(require("reports.view"))):
    rows = db.execute(
        select(Client.id, Client.name, Client.phone, func.count(Invoice.id),
               func.sum(Invoice.total - Invoice.amount_paid), func.min(Invoice.due_date))
        .join(Invoice, Invoice.client_id == Client.id)
        .where(Invoice.status.in_(OPEN_STATUSES))
        .group_by(Client.id, Client.name, Client.phone)
        .order_by(func.sum(Invoice.total - Invoice.amount_paid).desc())).all()
    today = today_local()
    return [{"client_id": cid, "name": n, "phone": ph, "open_invoices": cnt, "balance": float(bal or 0),
             "oldest_due": due.isoformat() if due else None,
             "days_overdue": (today - due).days if due and due < today else 0}
            for cid, n, ph, cnt, bal, due in rows]
