"""Billing helpers: invoice totals, payment allocation and client ledgers."""
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import today_local
from ..models import Expense, Invoice, Payment, PaymentAllocation
from ..utils import money

OPEN_STATUSES = ("issued", "partially_paid")


def invoice_balance(inv: Invoice) -> Decimal:
    return money(money(inv.total) - money(inv.amount_paid))


def recalc_invoice(inv: Invoice) -> None:
    subtotal = Decimal("0")
    for item in inv.items:
        item.amount = money(Decimal(str(item.quantity)) * Decimal(str(item.rate)))
        subtotal += item.amount
    inv.subtotal = money(subtotal)
    taxable = max(inv.subtotal - money(inv.discount), Decimal("0"))
    inv.tax_amount = money(taxable * Decimal(str(inv.tax_percent or 0)) / 100)
    inv.total = money(taxable + inv.tax_amount)
    inv.amount_paid = money(sum((money(a.amount) for a in inv.allocations), Decimal("0")))
    if inv.status in ("draft", "cancelled"):
        return
    if inv.total > 0 and inv.amount_paid >= inv.total:
        inv.status = "paid"
    elif inv.amount_paid > 0:
        inv.status = "partially_paid"
    else:
        inv.status = "issued"


def payment_allocated(p: Payment) -> Decimal:
    return money(sum((money(a.amount) for a in p.allocations), Decimal("0")))


def allocate_payment(db: Session, payment: Payment, invoice: Invoice, amount=None) -> Decimal:
    """Apply (part of) a payment to an invoice. Returns the amount applied."""
    if invoice.client_id != payment.client_id:
        raise HTTPException(400, "Invoice belongs to a different client")
    if invoice.status in ("draft", "cancelled"):
        raise HTTPException(400, "Payments can only be applied to issued invoices")
    available = money(payment.amount) - payment_allocated(payment)
    balance = invoice_balance(invoice)
    want = money(amount) if amount is not None else available
    applied = min(want, available, balance)
    if applied <= 0:
        if balance <= 0:
            raise HTTPException(400, "Invoice is already fully paid")
        raise HTTPException(400, "Nothing left on this payment to apply")
    existing = next((a for a in payment.allocations if a.invoice_id == invoice.id), None)
    if existing:
        existing.amount = money(existing.amount) + applied
    else:
        alloc = PaymentAllocation(payment=payment, invoice=invoice, amount=applied)
        db.add(alloc)
    db.flush()
    db.refresh(invoice)
    recalc_invoice(invoice)
    return applied


def client_ledger(db: Session, client_id: int) -> dict:
    invoiced = db.scalar(select(func.coalesce(func.sum(Invoice.total), 0)).where(
        Invoice.client_id == client_id, Invoice.status.notin_(("draft", "cancelled")))) or 0
    outstanding = db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.client_id == client_id, Invoice.status.in_(OPEN_STATUSES))) or 0
    received = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.client_id == client_id)) or 0
    allocated = db.scalar(select(func.coalesce(func.sum(PaymentAllocation.amount), 0)).join(Payment).where(
        Payment.client_id == client_id)) or 0
    unbilled = db.scalar(select(func.coalesce(func.sum(Expense.amount), 0)).where(
        Expense.client_id == client_id, Expense.billable.is_(True), Expense.invoice_id.is_(None))) or 0
    overdue = db.scalar(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.client_id == client_id, Invoice.status.in_(OPEN_STATUSES),
        Invoice.due_date < today_local())) or 0
    last_payment = db.scalar(select(func.max(Payment.payment_date)).where(Payment.client_id == client_id))
    advance = money(received) - money(allocated)
    return {
        "total_invoiced": float(money(invoiced)),
        "total_received": float(money(received)),
        "outstanding": float(money(outstanding)),
        "overdue": float(money(overdue)),
        "advance_available": float(advance),
        "net_due": float(money(outstanding) - advance),
        "unbilled_expenses": float(money(unbilled)),
        "last_payment_date": last_payment.isoformat() if last_payment else None,
    }
