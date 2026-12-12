"""Masters: user-managed dropdown lists.

Each master is backed by rows in `master_items`. Records (cases, payments, ...) keep storing plain
strings, so a master only controls which choices the forms offer.

kind "text": the stored value is the label itself (court names, case types). Renaming an item
             also renames it in every record that uses it.
kind "code": the stored value is a short code (e.g. "bank_transfer") and the label is display text.
             The code is fixed once created; the label can be edited freely.
"""
import re
from dataclasses import dataclass, field

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import (
    AppSetting, Appointment, Case, CaseParty, ClientMeeting, Document, DraftTemplate, Expense, Hearing, MasterItem, Payment, Task,
    User,
)


@dataclass(frozen=True)
class MasterDef:
    key: str
    label: str
    description: str
    kind: str  # "text" | "code"
    columns: tuple = field(default_factory=tuple)  # InstrumentedAttributes that store this master's values
    defaults: tuple = field(default_factory=tuple)  # (value, label) pairs seeded on first run

    @property
    def max_len(self) -> int:
        return min(c.type.length for c in self.columns)


def _codes(*pairs: str) -> tuple:
    out = []
    for p in pairs:
        value, _, label = p.partition("=")
        out.append((value, label or value.replace("_", " ").capitalize()))
    return tuple(out)


def _texts(*names: str) -> tuple:
    return tuple((n, n) for n in names)


MASTERS: dict[str, MasterDef] = {m.key: m for m in [
    MasterDef("courts", "Courts", "Courts and tribunals where your cases are filed", "text",
              (Case.court_name,)),
    MasterDef("case_types", "Case types", "Nature of the proceeding, e.g. Original Suit, Writ Petition", "text",
              (Case.case_type,),
              _texts("Original Suit", "Regular Appeal", "Miscellaneous Appeal", "Writ Petition", "Criminal Petition",
                     "Criminal Appeal", "Bail Application", "Criminal Complaint (S.138 NI Act)", "Matrimonial Case",
                     "Execution Petition", "Motor Accident Claim", "Consumer Complaint", "Arbitration",
                     "Civil Revision Petition", "Second Appeal")),
    MasterDef("case_stages", "Case stages", "Where a case currently stands", "text",
              (Case.stage,),
              _texts("Appearance", "Notice", "Admission", "Written statement", "Issues", "Evidence", "Arguments",
                     "Judgment")),
    MasterDef("hearing_purposes", "Hearing purposes", "What a hearing date is fixed for", "text",
              (Hearing.purpose,),
              _texts("Appearance", "Objections", "Evidence", "Cross-examination", "Arguments", "Orders",
                     "Judgment")),
    MasterDef("advocates", "Advocates", "Advocates a client can meet; used in appointments", "text",
              (Appointment.advocate,)),
    MasterDef("party_types", "Party sides", "Sides a party can appear on, e.g. Petitioner, Respondent", "code",
              (CaseParty.party_type, Case.client_role),
              _codes("petitioner", "respondent", "plaintiff", "defendant", "appellant", "complainant", "accused",
                     "applicant", "opponent", "other")),
    MasterDef("document_categories", "Document types", "Types used to file uploaded documents", "code",
              (Document.category,),
              _codes("petition", "affidavit", "application", "order", "judgment", "evidence", "vakalatnama",
                     "notice", "correspondence", "id_proof=ID proof", "other")),
    MasterDef("template_categories", "Template types", "Types of drafting templates", "code",
              (DraftTemplate.category,),
              _codes("petition", "application", "affidavit", "vakalatnama", "notice", "memo", "agreement", "other")),
    MasterDef("task_categories", "Task types", "Kinds of tasks and deadlines", "code",
              (Task.category,),
              _codes("task", "deadline", "filing", "follow_up=Follow up", "payment")),
    MasterDef("meeting_modes", "Meeting modes", "How a client meeting took place", "code",
              (ClientMeeting.mode, Appointment.mode),
              _codes("in_person=In person", "phone", "video=Video call")),
    MasterDef("payment_modes", "Payment modes", "How fees are received", "code",
              (Payment.mode,),
              _codes("cash", "upi=UPI", "bank_transfer=Bank transfer", "cheque", "card", "other")),
    MasterDef("expense_categories", "Expense categories", "Heads for case expenses", "code",
              (Expense.category,),
              _codes("court_fee=Court fee", "stamp_paper=Stamp paper", "filing", "travel", "clerkage", "photocopy",
                     "notary", "courier", "other")),
]}

_SEEDED_KEY = "masters.seeded"


def slugify(label: str, max_len: int) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")
    return slug[:max_len].rstrip("_") or "item"


def usage_count(db: Session, m: MasterDef, value: str) -> int:
    return sum(db.scalar(select(func.count()).where(col == value)) or 0 for col in m.columns)


def rename_value(db: Session, m: MasterDef, old: str, new: str) -> None:
    """Text masters store the label in records: carry a rename through to them."""
    for col in m.columns:
        db.execute(update(col.class_).where(col == old).values({col.key: new}))


def values_of(db: Session, key: str) -> set[str]:
    return set(db.scalars(select(MasterItem.value).where(MasterItem.master == key)))


def seed_masters(db: Session) -> None:
    """Fill each master once, with its defaults plus any values already used in records.

    Tracked in app_settings so a list the user empties on purpose is not refilled on restart.
    """
    row = db.get(AppSetting, _SEEDED_KEY)
    done = set(filter(None, (row.value or "").split(","))) if row else set()
    for m in MASTERS.values():
        if m.key in done:
            continue
        pairs = list(m.defaults)
        if m.key == "advocates":  # start with the advocates who already have logins
            pairs += [(n, n) for n in db.scalars(select(User.name).where(
                User.role == "advocate", User.is_active.is_(True)).order_by(User.name))]
        known = {v for v, _ in pairs}
        for col in m.columns:
            for v in db.scalars(select(col).where(col.is_not(None), col != "").distinct()):
                if v not in known:
                    known.add(v)
                    pairs.append((v, v if m.kind == "text" else v.replace("_", " ").capitalize()))
        existing = values_of(db, m.key)
        for i, (value, label) in enumerate(pairs):
            if value not in existing:
                db.add(MasterItem(master=m.key, value=value, label=label, sort_order=(i + 1) * 10))
        done.add(m.key)
    if row is None:
        db.add(AppSetting(key=_SEEDED_KEY, value=",".join(sorted(done))))
    else:
        row.value = ",".join(sorted(done))
