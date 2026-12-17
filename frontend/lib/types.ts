export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface Ref {
  id: number;
  name: string;
}
export interface UserBrief {
  id: number;
  name: string;
  role: string;
}
export interface User extends UserBrief {
  email: string;
  phone?: string | null;
  enrollment_no?: string | null;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at?: string | null;
  created_at: string;
}
export interface Me {
  user: User;
  permissions: string[];
  /** Sidebar menu keys this user may open (Settings -> Menu access). */
  menus: string[];
}

export interface Client {
  id: number;
  name: string;
  /** client_types master code; "individual" = a person, anything else = an organisation */
  client_type: string;
  contact_person?: string | null;
  phone?: string | null;
  alt_phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  occupation?: string | null;
  gstin?: string | null;
  pan?: string | null;
  aadhaar?: string | null;
  notes?: string | null;
  created_at: string;
  case_count: number;
  active_case_count: number;
  pending_documents: number;
}
export interface Ledger {
  total_invoiced: number;
  total_received: number;
  outstanding: number;
  overdue: number;
  advance_available: number;
  net_due: number;
  unbilled_expenses: number;
  last_payment_date?: string | null;
}
export interface ClientDetail extends Client {
  cases: CaseListItem[];
  meetings: Meeting[];
  document_requests: DocRequest[];
  ledger: Ledger | null;
}
export interface Meeting {
  id: number;
  client_id: number;
  case_id?: number | null;
  meeting_at: string;
  mode: string;
  subject: string;
  notes?: string | null;
  follow_up_date?: string | null;
  consultation_fee?: number | null;
  created_by?: UserBrief | null;
  case_number?: string | null;
  client_name?: string | null;
}
export interface DocRequest {
  id: number;
  client_id: number;
  case_id?: number | null;
  document_name: string;
  description?: string | null;
  due_date?: string | null;
  status: "pending" | "received" | "waived";
  received_on?: string | null;
  document_id?: number | null;
  client_name?: string | null;
  case_number?: string | null;
  is_overdue: boolean;
}

export interface Party {
  id?: number;
  party_type: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  advocate_name?: string | null;
  is_our_client: boolean;
}
export interface CaseListItem {
  id: number;
  case_number: string;
  case_year?: number | null;
  case_type?: string | null;
  title: string;
  court_name: string;
  court_hall?: string | null;
  status: string;
  stage?: string | null;
  priority: string;
  next_hearing_date?: string | null;
  clients: Ref[];
  assigned_to?: UserBrief | null;
  updated_at: string;
}
export interface CaseDetail extends CaseListItem {
  court_location?: string | null;
  judge?: string | null;
  cnr_number?: string | null;
  filing_date?: string | null;
  efiling_date?: string | null;
  client_role?: string | null;
  opposing_counsel?: string | null;
  description?: string | null;
  disposal_date?: string | null;
  disposal_nature?: string | null;
  parties: Party[];
  created_at: string;
  counts: Record<string, number>;
}
export interface Note {
  id: number;
  case_id: number;
  note_type: string;
  note: string;
  created_at: string;
  created_by?: UserBrief | null;
}
export interface Hearing {
  id: number;
  case_id: number;
  hearing_date: string;
  hearing_time?: string | null;
  purpose?: string | null;
  judge?: string | null;
  advocate?: Ref | null;
  status: string;
  outcome?: string | null;
  case: {
    id: number;
    case_number: string;
    title: string;
    court_name: string;
    court_hall?: string | null;
    judge?: string | null;
    stage?: string | null;
    status: string;
    clients: Ref[];
  };
}
export interface CauseList {
  date: string;
  total: number;
  courts: { court_name: string; hearings: Hearing[] }[];
}
export interface Task {
  id: number;
  title: string;
  description?: string | null;
  category: string;
  case_id?: number | null;
  client_id?: number | null;
  due_date?: string | null;
  priority: string;
  status: string;
  assigned_to?: UserBrief | null;
  completed_at?: string | null;
  created_at: string;
  case_number?: string | null;
  client_name?: string | null;
  is_overdue: boolean;
}
export interface DocVersion {
  id: number;
  version_no: number;
  original_filename: string;
  mime_type?: string | null;
  size_bytes: number;
  change_note?: string | null;
  uploaded_at: string;
  uploaded_by?: UserBrief | null;
}
export interface DocumentItem {
  id: number;
  title: string;
  category: string;
  description?: string | null;
  tags?: string | null;
  document_date?: string | null;
  current_version: number;
  case_id?: number | null;
  client_id?: number | null;
  case_number?: string | null;
  case_title?: string | null;
  client_name?: string | null;
  created_at: string;
  updated_at: string;
  latest?: DocVersion | null;
  match_snippet?: string | null;
  versions?: DocVersion[];
}
export interface Template {
  id: number;
  name: string;
  category: string;
  description?: string | null;
  body: string;
  is_approved: boolean;
  approved_at?: string | null;
  approved_by?: UserBrief | null;
  updated_at: string;
  placeholders: string[];
}
export interface TemplateField {
  name: string;
  label: string;
  known: boolean;
  value: string;
}
export interface Draft {
  id: number;
  title: string;
  template_id?: number | null;
  template_name?: string | null;
  case_id?: number | null;
  client_id?: number | null;
  case_number?: string | null;
  client_name?: string | null;
  status: string;
  review_comments?: string | null;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: UserBrief | null;
  created_by?: UserBrief | null;
  filed_on?: string | null;
  created_at: string;
  updated_at: string;
  content?: string;
  field_values?: Record<string, string>;
}
export interface InvoiceItem {
  id?: number;
  description: string;
  item_type: "fee" | "expense";
  quantity: number;
  rate: number;
  amount?: number;
  expense_id?: number | null;
}
export interface Invoice {
  id: number;
  invoice_number: string;
  client_id: number;
  case_id?: number | null;
  client_name?: string | null;
  case_number?: string | null;
  issue_date: string;
  due_date?: string | null;
  subtotal: number;
  discount: number;
  tax_percent: number;
  tax_amount: number;
  total: number;
  amount_paid: number;
  balance: number;
  status: string;
  is_overdue: boolean;
  notes?: string | null;
  created_at: string;
  items?: InvoiceItem[];
  payments?: { id: number; payment_id: number; receipt_number: string; payment_date: string; mode: string; amount: number }[];
}
export interface Payment {
  id: number;
  receipt_number: string;
  client_id: number;
  case_id?: number | null;
  client_name?: string | null;
  case_number?: string | null;
  payment_date: string;
  amount: number;
  allocated: number;
  unallocated: number;
  mode: string;
  reference?: string | null;
  is_advance: boolean;
  notes?: string | null;
  invoices: string[];
}
export interface Expense {
  id: number;
  case_id?: number | null;
  client_id?: number | null;
  case_number?: string | null;
  client_name?: string | null;
  expense_date: string;
  category: string;
  description: string;
  amount: number;
  billable: boolean;
  invoice_id?: number | null;
  invoice_number?: string | null;
}
export interface Notification {
  id: number;
  kind: string;
  title: string;
  message?: string | null;
  link?: string | null;
  due_date?: string | null;
  is_read: boolean;
  created_at: string;
}
export type Settings = Record<string, string>;

export interface Dashboard {
  today: string;
  user: UserBrief;
  stats: Record<string, number>;
  billing: { outstanding: number; overdue_invoices: number; collected_this_month: number } | null;
  todays_hearings: Hearing[];
  tomorrows_hearings: Hearing[];
  tasks: Task[];
  pending_documents: DocRequest[];
  drafts_for_review: Draft[];
  recent_cases: { id: number; case_number: string; title: string; court_name: string; status: string; next_hearing_date?: string | null }[];
}

export interface CaseLookup {
  id: number;
  case_number: string;
  title: string;
  court_name: string;
  client_ids: number[];
}
export interface ClientLookup {
  id: number;
  name: string;
  phone?: string | null;
}

export const CASE_STATUSES = ["active", "pending", "stayed", "disposed", "closed", "transferred"];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
