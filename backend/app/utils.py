from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import AppSetting, Counter

TWO = Decimal("0.01")

DEFAULT_SETTINGS: dict[str, str] = {
    "firm_name": "Law Chambers",
    "advocate_name": "",
    "enrollment_no": "",
    "address": "",
    "city": "",
    "phone": "",
    "email": "",
    "gstin": "",
    "pan": "",
    "bank_details": "",
    "invoice_prefix": "INV",
    "receipt_prefix": "RCPT",
    "default_tax_percent": "0",
    "invoice_terms": "Payment due within 15 days. Kindly quote the invoice number while making payment.",
    "invoice_due_days": "15",
}


def money(value) -> Decimal:
    if value is None:
        return Decimal("0.00")
    return Decimal(str(value)).quantize(TWO, rounding=ROUND_HALF_UP)


def paginate(db: Session, stmt, page: int, page_size: int):
    page = max(page, 1)
    page_size = min(max(page_size, 1), 200)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)).unique().all()
    return rows, total, page, page_size


# --------------------------------------------------------------------------- settings
def get_settings(db: Session) -> dict[str, str]:
    data = dict(DEFAULT_SETTINGS)
    for row in db.scalars(select(AppSetting)):
        if row.key.startswith("_"):
            continue
        data[row.key] = row.value or ""
    return data


def get_setting(db: Session, key: str, default: str | None = None) -> str | None:
    row = db.get(AppSetting, key)
    if row is None:
        return DEFAULT_SETTINGS.get(key, default)
    return row.value


def set_setting(db: Session, key: str, value: str | None) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value))
    else:
        row.value = value


# --------------------------------------------------------------------------- numbering
def financial_year(d: date) -> str:
    """Indian financial year label, e.g. 2026-27 for dates Apr 2026 .. Mar 2027."""
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start}-{str(start + 1)[-2:]}"


def next_number(db: Session, prefix: str, d: date) -> str:
    """Thread/process safe sequence per prefix per financial year: INV/2026-27/0001."""
    fy = financial_year(d)
    key = f"{prefix}/{fy}"
    row = db.execute(select(Counter).where(Counter.key == key).with_for_update()).scalar_one_or_none()
    if row is None:
        row = Counter(key=key, value=0)
        db.add(row)
        db.flush()
    row.value += 1
    return f"{prefix}/{fy}/{row.value:04d}"


# --------------------------------------------------------------------------- amount in words
_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
         "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n: int) -> str:
    if n < 20:
        return _ONES[n]
    return (_TENS[n // 10] + (" " + _ONES[n % 10] if n % 10 else "")).strip()


def _three(n: int) -> str:
    h, r = divmod(n, 100)
    parts = []
    if h:
        parts.append(_ONES[h] + " Hundred")
    if r:
        parts.append(_two(r))
    return " ".join(parts)


def number_to_words_indian(n: int) -> str:
    if n == 0:
        return "Zero"
    parts = []
    crore, n = divmod(n, 10_000_000)
    lakh, n = divmod(n, 100_000)
    thousand, n = divmod(n, 1000)
    if crore:
        parts.append(number_to_words_indian(crore) + " Crore")
    if lakh:
        parts.append(_two(lakh) + " Lakh")
    if thousand:
        parts.append(_two(thousand) + " Thousand")
    if n:
        parts.append(_three(n))
    return " ".join(parts)


def amount_in_words(amount) -> str:
    amt = money(amount)
    rupees = int(amt)
    paise = int((amt - rupees) * 100)
    words = f"Rupees {number_to_words_indian(rupees)}"
    if paise:
        words += f" and {_two(paise)} Paise"
    return words + " Only"


def fmt_inr(amount) -> str:
    """1234567.5 -> 12,34,567.50 (Indian digit grouping)."""
    amt = money(amount)
    sign = "-" if amt < 0 else ""
    amt = abs(amt)
    whole, frac = f"{amt:.2f}".split(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups) + "," + tail
    return f"{sign}{whole}.{frac}"


def fmt_date(d: date | None) -> str:
    return d.strftime("%d-%m-%Y") if d else ""
