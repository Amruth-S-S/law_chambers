import re
from datetime import date, datetime
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator

T = TypeVar("T")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _check_email(v: str) -> str:
    v = v.strip()
    if len(v) > 190 or not _EMAIL_RE.match(v):
        raise ValueError("Enter a valid e-mail address")
    return v


# Lenient e-mail type: accepts internal domains (e.g. name@office.local) that strict validators reject
EmailStr = Annotated[str, AfterValidator(_check_email)]

CaseStatus = Literal["active", "pending", "stayed", "disposed", "closed", "transferred"]
Priority = Literal["low", "normal", "high", "urgent"]
# Values below come from user-managed masters (services/masters.py), so they are plain codes.
MasterCode = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_]+$")]
PartyType = MasterCode
HearingStatus = Literal["scheduled", "held", "adjourned", "cancelled"]
TaskStatus = Literal["pending", "in_progress", "done"]
TaskCategory = MasterCode
MeetingMode = MasterCode
DocRequestStatus = Literal["pending", "received", "waived"]
DocCategory = MasterCode
TemplateCategory = MasterCode
DraftStatus = Literal["draft", "in_review", "changes_requested", "approved", "filed"]
InvoiceStatus = Literal["draft", "issued", "partially_paid", "paid", "cancelled"]
PaymentMode = MasterCode
ExpenseCategory = MasterCode
Role = Literal["admin", "advocate", "clerk"]


class In(BaseModel):
    """Base for request bodies: trims strings and turns blank strings into null."""
    model_config = ConfigDict(str_strip_whitespace=True)

    @model_validator(mode="before")
    @classmethod
    def _blank_to_none(cls, data):
        if isinstance(data, dict):
            return {k: (None if isinstance(v, str) and v.strip() == "" else v) for k, v in data.items()}
        return data


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class Ref(ORM):
    id: int
    name: str


class Message(BaseModel):
    message: str


# --------------------------------------------------------------------------- auth & users
class LoginIn(In):
    email: EmailStr
    password: str


class ChangePasswordIn(In):
    current_password: str
    new_password: str


class UserBrief(ORM):
    id: int
    name: str
    role: str


class UserOut(ORM):
    id: int
    name: str
    email: str
    phone: str | None = None
    role: str
    enrollment_no: str | None = None
    is_active: bool
    must_change_password: bool
    last_login_at: datetime | None = None
    created_at: datetime


class MeOut(BaseModel):
    user: UserOut
    permissions: list[str]
    menus: list[str] = []


class UserCreate(In):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = None
    role: Role = "advocate"
    enrollment_no: str | None = None
    password: str


class UserUpdate(In):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = None
    role: Role
    enrollment_no: str | None = None
    is_active: bool = True


class ResetPasswordIn(In):
    new_password: str


# --------------------------------------------------------------------------- clients
class ClientIn(In):
    name: str = Field(min_length=2, max_length=200)
    client_type: Literal["individual", "organisation"] = "individual"
    contact_person: str | None = None
    phone: str | None = Field(default=None, max_length=30)
    alt_phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pincode: str | None = None
    occupation: str | None = None
    gstin: str | None = None
    notes: str | None = None


class ClientOut(ORM):
    id: int
    name: str
    client_type: str
    contact_person: str | None = None
    phone: str | None = None
    alt_phone: str | None = None
    email: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    pincode: str | None = None
    occupation: str | None = None
    gstin: str | None = None
    notes: str | None = None
    created_at: datetime
    case_count: int = 0
    active_case_count: int = 0
    pending_documents: int = 0


class MeetingIn(In):
    case_id: int | None = None
    meeting_at: datetime
    mode: MeetingMode = "in_person"
    subject: str = Field(min_length=2, max_length=200)
    notes: str | None = None
    follow_up_date: date | None = None
    consultation_fee: float | None = Field(default=None, ge=0)


class MeetingOut(ORM):
    id: int
    client_id: int
    case_id: int | None = None
    meeting_at: datetime
    mode: str
    subject: str
    notes: str | None = None
    follow_up_date: date | None = None
    consultation_fee: float | None = None
    created_by: UserBrief | None = None
    case_number: str | None = None
    client_name: str | None = None


class DocRequestIn(In):
    case_id: int | None = None
    document_name: str = Field(min_length=2, max_length=200)
    description: str | None = None
    due_date: date | None = None
    status: DocRequestStatus = "pending"
    received_on: date | None = None


class DocRequestOut(ORM):
    id: int
    client_id: int
    case_id: int | None = None
    document_name: str
    description: str | None = None
    due_date: date | None = None
    status: str
    received_on: date | None = None
    document_id: int | None = None
    client_name: str | None = None
    case_number: str | None = None
    is_overdue: bool = False


# --------------------------------------------------------------------------- cases
class PartyIn(In):
    party_type: PartyType
    name: str = Field(min_length=1, max_length=250)
    address: str | None = None
    phone: str | None = None
    advocate_name: str | None = None
    is_our_client: bool = False


class PartyOut(ORM):
    id: int
    party_type: str
    name: str
    address: str | None = None
    phone: str | None = None
    advocate_name: str | None = None
    is_our_client: bool


class CaseIn(In):
    case_number: str = Field(min_length=1, max_length=100)
    case_year: int | None = Field(default=None, ge=1900, le=2200)
    case_type: str | None = Field(default=None, max_length=80)
    title: str | None = Field(default=None, max_length=300)
    court_name: str = Field(min_length=2, max_length=200)
    court_location: str | None = None
    court_hall: str | None = None
    judge: str | None = None
    cnr_number: str | None = Field(default=None, max_length=30)
    filing_date: date | None = None
    client_role: PartyType | None = None
    status: CaseStatus = "active"
    stage: str | None = None
    priority: Priority = "normal"
    opposing_counsel: str | None = None
    description: str | None = None
    disposal_date: date | None = None
    disposal_nature: str | None = None
    assigned_to_id: int | None = None
    client_ids: list[int] = []
    parties: list[PartyIn] = []
    # only used on create: schedules the first hearing
    next_hearing_date: date | None = None
    next_hearing_purpose: str | None = None


class CaseListOut(ORM):
    id: int
    case_number: str
    case_year: int | None = None
    case_type: str | None = None
    title: str
    court_name: str
    court_hall: str | None = None
    status: str
    stage: str | None = None
    priority: str
    next_hearing_date: date | None = None
    clients: list[Ref] = []
    assigned_to: UserBrief | None = None
    updated_at: datetime


class CaseDetailOut(CaseListOut):
    court_location: str | None = None
    judge: str | None = None
    cnr_number: str | None = None
    filing_date: date | None = None
    client_role: str | None = None
    opposing_counsel: str | None = None
    description: str | None = None
    disposal_date: date | None = None
    disposal_nature: str | None = None
    parties: list[PartyOut] = []
    created_at: datetime
    counts: dict[str, int] = {}


class NoteIn(In):
    note: str = Field(min_length=1)
    note_type: Literal["note", "update", "status"] = "note"


class NoteOut(ORM):
    id: int
    case_id: int
    note_type: str
    note: str
    created_at: datetime
    created_by: UserBrief | None = None


# --------------------------------------------------------------------------- hearings
class HearingIn(In):
    case_id: int
    hearing_date: date
    hearing_time: str | None = None
    purpose: str | None = None


class HearingUpdate(In):
    hearing_date: date | None = None
    hearing_time: str | None = None
    purpose: str | None = None
    status: HearingStatus | None = None
    outcome: str | None = None


class HearingRecordIn(In):
    status: Literal["held", "adjourned", "cancelled"] = "held"
    outcome: str | None = None
    next_hearing_date: date | None = None
    next_purpose: str | None = None
    case_stage: str | None = None
    case_status: CaseStatus | None = None


class HearingCaseInfo(ORM):
    id: int
    case_number: str
    title: str
    court_name: str
    court_hall: str | None = None
    judge: str | None = None
    stage: str | None = None
    status: str
    clients: list[Ref] = []


class HearingOut(ORM):
    id: int
    case_id: int
    hearing_date: date
    hearing_time: str | None = None
    purpose: str | None = None
    status: str
    outcome: str | None = None
    case: HearingCaseInfo


# --------------------------------------------------------------------------- tasks
class TaskIn(In):
    title: str = Field(min_length=2, max_length=250)
    description: str | None = None
    category: TaskCategory = "task"
    case_id: int | None = None
    client_id: int | None = None
    due_date: date | None = None
    priority: Priority = "normal"
    status: TaskStatus = "pending"
    assigned_to_id: int | None = None


class TaskOut(ORM):
    id: int
    title: str
    description: str | None = None
    category: str
    case_id: int | None = None
    client_id: int | None = None
    due_date: date | None = None
    priority: str
    status: str
    assigned_to: UserBrief | None = None
    completed_at: datetime | None = None
    created_at: datetime
    case_number: str | None = None
    client_name: str | None = None
    is_overdue: bool = False


# --------------------------------------------------------------------------- documents
class DocumentUpdate(In):
    title: str = Field(min_length=1, max_length=250)
    category: DocCategory = "other"
    description: str | None = None
    tags: str | None = None
    document_date: date | None = None
    case_id: int | None = None
    client_id: int | None = None


class VersionOut(ORM):
    id: int
    version_no: int
    original_filename: str
    mime_type: str | None = None
    size_bytes: int
    change_note: str | None = None
    uploaded_at: datetime
    uploaded_by: UserBrief | None = None


class DocumentOut(ORM):
    id: int
    title: str
    category: str
    description: str | None = None
    tags: str | None = None
    document_date: date | None = None
    current_version: int
    case_id: int | None = None
    client_id: int | None = None
    case_number: str | None = None
    case_title: str | None = None
    client_name: str | None = None
    created_at: datetime
    updated_at: datetime
    latest: VersionOut | None = None
    match_snippet: str | None = None


class DocumentDetailOut(DocumentOut):
    versions: list[VersionOut] = []


# --------------------------------------------------------------------------- drafting
class TemplateIn(In):
    name: str = Field(min_length=2, max_length=200)
    category: TemplateCategory = "other"
    description: str | None = None
    body: str = Field(min_length=1)


class TemplateOut(ORM):
    id: int
    name: str
    category: str
    description: str | None = None
    body: str
    is_approved: bool
    approved_at: datetime | None = None
    approved_by: UserBrief | None = None
    updated_at: datetime
    placeholders: list[str] = []


class FieldsRequest(In):
    case_id: int | None = None
    client_id: int | None = None


class DraftCreate(In):
    title: str = Field(min_length=2, max_length=250)
    template_id: int | None = None
    case_id: int | None = None
    client_id: int | None = None
    field_values: dict[str, str] = {}
    content: str | None = None  # for blank drafts


class DraftUpdate(In):
    title: str = Field(min_length=2, max_length=250)
    content: str
    case_id: int | None = None
    client_id: int | None = None


class DraftReviewIn(In):
    action: Literal["approve", "request_changes"]
    comments: str | None = None


class DraftOut(ORM):
    id: int
    title: str
    template_id: int | None = None
    template_name: str | None = None
    case_id: int | None = None
    client_id: int | None = None
    case_number: str | None = None
    client_name: str | None = None
    status: str
    review_comments: str | None = None
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    reviewed_by: UserBrief | None = None
    created_by: UserBrief | None = None
    filed_on: date | None = None
    created_at: datetime
    updated_at: datetime


class DraftDetailOut(DraftOut):
    content: str
    field_values: dict[str, str] = {}


# --------------------------------------------------------------------------- billing
class InvoiceItemIn(In):
    description: str = Field(min_length=1, max_length=300)
    item_type: Literal["fee", "expense"] = "fee"
    quantity: float = Field(default=1, gt=0)
    rate: float = Field(ge=0)
    expense_id: int | None = None


class InvoiceIn(In):
    client_id: int
    case_id: int | None = None
    issue_date: date
    due_date: date | None = None
    discount: float = Field(default=0, ge=0)
    tax_percent: float = Field(default=0, ge=0, le=100)
    notes: str | None = None
    items: list[InvoiceItemIn] = Field(min_length=1)
    issue: bool = False  # issue immediately instead of saving as draft


class InvoiceItemOut(ORM):
    id: int
    description: str
    item_type: str
    quantity: float
    rate: float
    amount: float
    expense_id: int | None = None


class AllocationOut(BaseModel):
    id: int
    payment_id: int
    receipt_number: str
    payment_date: date
    mode: str
    amount: float


class InvoiceOut(ORM):
    id: int
    invoice_number: str
    client_id: int
    case_id: int | None = None
    client_name: str | None = None
    case_number: str | None = None
    issue_date: date
    due_date: date | None = None
    subtotal: float
    discount: float
    tax_percent: float
    tax_amount: float
    total: float
    amount_paid: float
    balance: float = 0
    status: str
    is_overdue: bool = False
    notes: str | None = None
    created_at: datetime


class InvoiceDetailOut(InvoiceOut):
    items: list[InvoiceItemOut] = []
    payments: list[AllocationOut] = []


class PaymentIn(In):
    client_id: int
    case_id: int | None = None
    invoice_id: int | None = None
    payment_date: date
    amount: float = Field(gt=0)
    mode: PaymentMode = "cash"
    reference: str | None = None
    notes: str | None = None


class AllocateIn(In):
    invoice_id: int
    amount: float | None = Field(default=None, gt=0)


class PaymentOut(ORM):
    id: int
    receipt_number: str
    client_id: int
    case_id: int | None = None
    client_name: str | None = None
    case_number: str | None = None
    payment_date: date
    amount: float
    allocated: float = 0
    unallocated: float = 0
    mode: str
    reference: str | None = None
    is_advance: bool
    notes: str | None = None
    invoices: list[str] = []


class ExpenseIn(In):
    case_id: int | None = None
    client_id: int | None = None
    expense_date: date
    category: ExpenseCategory = "other"
    description: str = Field(min_length=2, max_length=300)
    amount: float = Field(gt=0)
    billable: bool = True


class ExpenseOut(ORM):
    id: int
    case_id: int | None = None
    client_id: int | None = None
    case_number: str | None = None
    client_name: str | None = None
    expense_date: date
    category: str
    description: str
    amount: float
    billable: bool
    invoice_id: int | None = None
    invoice_number: str | None = None


# --------------------------------------------------------------------------- misc
class NotificationOut(ORM):
    id: int
    kind: str
    title: str
    message: str | None = None
    link: str | None = None
    due_date: date | None = None
    is_read: bool
    created_at: datetime


class AuditOut(ORM):
    id: int
    action: str
    entity: str | None = None
    entity_id: str | None = None
    summary: str | None = None
    ip_address: str | None = None
    created_at: datetime
    user: UserBrief | None = None


class SettingsIn(BaseModel):
    values: dict[str, str | None]

    @field_validator("values")
    @classmethod
    def _limit(cls, v):
        if len(v) > 60:
            raise ValueError("Too many settings")
        return v
