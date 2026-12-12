-- Advocate Practice Manager - MySQL 8 / MariaDB 10.6+ schema
-- CREATE DATABASE advocate_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE app_settings (
	`key` VARCHAR(100) NOT NULL, 
	value TEXT, 
	PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE counters (
	`key` VARCHAR(100) NOT NULL, 
	value INTEGER NOT NULL, 
	PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE users (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	name VARCHAR(150) NOT NULL, 
	email VARCHAR(190) NOT NULL, 
	phone VARCHAR(30), 
	`role` VARCHAR(20) NOT NULL, 
	enrollment_no VARCHAR(60), 
	password_hash VARCHAR(200) NOT NULL, 
	is_active BOOL NOT NULL, 
	must_change_password BOOL NOT NULL, 
	failed_attempts INTEGER NOT NULL, 
	locked_until DATETIME, 
	last_login_at DATETIME, 
	token_version INTEGER NOT NULL, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE UNIQUE INDEX ix_users_email ON users (email);

CREATE TABLE audit_logs (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	user_id INTEGER, 
	action VARCHAR(40) NOT NULL, 
	entity VARCHAR(50), 
	entity_id VARCHAR(50), 
	summary VARCHAR(500), 
	ip_address VARCHAR(64), 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX ix_audit_logs_user_id ON audit_logs (user_id);

CREATE TABLE cases (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_number VARCHAR(100) NOT NULL, 
	case_year INTEGER, 
	case_type VARCHAR(80), 
	title VARCHAR(300) NOT NULL, 
	court_name VARCHAR(200) NOT NULL, 
	court_location VARCHAR(150), 
	court_hall VARCHAR(50), 
	judge VARCHAR(150), 
	cnr_number VARCHAR(30), 
	filing_date DATE, 
	client_role VARCHAR(30), 
	status VARCHAR(30) NOT NULL, 
	stage VARCHAR(120), 
	priority VARCHAR(20) NOT NULL, 
	opposing_counsel VARCHAR(200), 
	description TEXT, 
	disposal_date DATE, 
	disposal_nature VARCHAR(200), 
	next_hearing_date DATE, 
	assigned_to_id INTEGER, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_case_court_number UNIQUE (court_name, case_number), 
	FOREIGN KEY(assigned_to_id) REFERENCES users (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_cases_assigned_to_id ON cases (assigned_to_id);
CREATE INDEX ix_cases_case_number ON cases (case_number);
CREATE INDEX ix_cases_case_type ON cases (case_type);
CREATE INDEX ix_cases_cnr_number ON cases (cnr_number);
CREATE INDEX ix_cases_court_name ON cases (court_name);
CREATE INDEX ix_cases_next_hearing_date ON cases (next_hearing_date);
CREATE INDEX ix_cases_status ON cases (status);

CREATE TABLE clients (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	name VARCHAR(200) NOT NULL, 
	client_type VARCHAR(20) NOT NULL, 
	contact_person VARCHAR(150), 
	phone VARCHAR(30), 
	alt_phone VARCHAR(30), 
	email VARCHAR(190), 
	address TEXT, 
	city VARCHAR(100), 
	state VARCHAR(100), 
	pincode VARCHAR(15), 
	occupation VARCHAR(150), 
	gstin VARCHAR(20), 
	notes TEXT, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_clients_name ON clients (name);
CREATE INDEX ix_clients_phone ON clients (phone);

CREATE TABLE draft_templates (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	name VARCHAR(200) NOT NULL, 
	category VARCHAR(40) NOT NULL, 
	description TEXT, 
	body MEDIUMTEXT NOT NULL, 
	is_approved BOOL NOT NULL, 
	approved_by_id INTEGER, 
	approved_at DATETIME, 
	is_active BOOL NOT NULL, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(approved_by_id) REFERENCES users (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_draft_templates_category ON draft_templates (category);

CREATE TABLE notifications (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	user_id INTEGER NOT NULL, 
	kind VARCHAR(30) NOT NULL, 
	title VARCHAR(250) NOT NULL, 
	message TEXT, 
	link VARCHAR(300), 
	ref_key VARCHAR(150) NOT NULL, 
	due_date DATE, 
	is_read BOOL NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_notification_user_ref UNIQUE (user_id, ref_key), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_notifications_created_at ON notifications (created_at);
CREATE INDEX ix_notifications_is_read ON notifications (is_read);
CREATE INDEX ix_notifications_user_id ON notifications (user_id);

CREATE TABLE case_clients (
	case_id INTEGER NOT NULL, 
	client_id INTEGER NOT NULL, 
	PRIMARY KEY (case_id, client_id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE CASCADE, 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE case_notes (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_id INTEGER NOT NULL, 
	note_type VARCHAR(20) NOT NULL, 
	note TEXT NOT NULL, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE CASCADE, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_case_notes_case_id ON case_notes (case_id);
CREATE INDEX ix_case_notes_created_at ON case_notes (created_at);

CREATE TABLE case_parties (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_id INTEGER NOT NULL, 
	party_type VARCHAR(30) NOT NULL, 
	name VARCHAR(250) NOT NULL, 
	address TEXT, 
	phone VARCHAR(30), 
	advocate_name VARCHAR(200), 
	is_our_client BOOL NOT NULL, 
	position INTEGER NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_case_parties_case_id ON case_parties (case_id);
CREATE INDEX ix_case_parties_name ON case_parties (name);

CREATE TABLE client_meetings (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	client_id INTEGER NOT NULL, 
	case_id INTEGER, 
	meeting_at DATETIME NOT NULL, 
	mode VARCHAR(20) NOT NULL, 
	subject VARCHAR(200) NOT NULL, 
	notes TEXT, 
	follow_up_date DATE, 
	consultation_fee NUMERIC(12, 2), 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE CASCADE, 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_client_meetings_case_id ON client_meetings (case_id);
CREATE INDEX ix_client_meetings_client_id ON client_meetings (client_id);
CREATE INDEX ix_client_meetings_meeting_at ON client_meetings (meeting_at);

CREATE TABLE documents (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_id INTEGER, 
	client_id INTEGER, 
	title VARCHAR(250) NOT NULL, 
	category VARCHAR(40) NOT NULL, 
	description TEXT, 
	tags VARCHAR(300), 
	document_date DATE, 
	current_version INTEGER NOT NULL, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_documents_case_id ON documents (case_id);
CREATE INDEX ix_documents_category ON documents (category);
CREATE INDEX ix_documents_client_id ON documents (client_id);
CREATE INDEX ix_documents_title ON documents (title);

CREATE TABLE drafts (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	title VARCHAR(250) NOT NULL, 
	template_id INTEGER, 
	case_id INTEGER, 
	client_id INTEGER, 
	content MEDIUMTEXT NOT NULL, 
	field_values TEXT, 
	status VARCHAR(30) NOT NULL, 
	review_comments TEXT, 
	submitted_at DATETIME, 
	reviewed_by_id INTEGER, 
	reviewed_at DATETIME, 
	filed_on DATE, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(template_id) REFERENCES draft_templates (id) ON DELETE SET NULL, 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE SET NULL, 
	FOREIGN KEY(reviewed_by_id) REFERENCES users (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_drafts_case_id ON drafts (case_id);
CREATE INDEX ix_drafts_client_id ON drafts (client_id);
CREATE INDEX ix_drafts_status ON drafts (status);

CREATE TABLE hearings (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_id INTEGER NOT NULL, 
	hearing_date DATE NOT NULL, 
	hearing_time VARCHAR(20), 
	purpose VARCHAR(200), 
	status VARCHAR(20) NOT NULL, 
	outcome TEXT, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE CASCADE, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_hearing_date_status ON hearings (hearing_date, status);
CREATE INDEX ix_hearings_case_id ON hearings (case_id);
CREATE INDEX ix_hearings_hearing_date ON hearings (hearing_date);

CREATE TABLE invoices (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	invoice_number VARCHAR(40) NOT NULL, 
	client_id INTEGER NOT NULL, 
	case_id INTEGER, 
	issue_date DATE NOT NULL, 
	due_date DATE, 
	subtotal NUMERIC(12, 2) NOT NULL, 
	discount NUMERIC(12, 2) NOT NULL, 
	tax_percent NUMERIC(5, 2) NOT NULL, 
	tax_amount NUMERIC(12, 2) NOT NULL, 
	total NUMERIC(12, 2) NOT NULL, 
	amount_paid NUMERIC(12, 2) NOT NULL, 
	status VARCHAR(20) NOT NULL, 
	notes TEXT, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (invoice_number), 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE RESTRICT, 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_invoices_case_id ON invoices (case_id);
CREATE INDEX ix_invoices_client_id ON invoices (client_id);
CREATE INDEX ix_invoices_issue_date ON invoices (issue_date);
CREATE INDEX ix_invoices_status ON invoices (status);

CREATE TABLE payments (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	receipt_number VARCHAR(40) NOT NULL, 
	client_id INTEGER NOT NULL, 
	case_id INTEGER, 
	payment_date DATE NOT NULL, 
	amount NUMERIC(12, 2) NOT NULL, 
	mode VARCHAR(20) NOT NULL, 
	reference VARCHAR(120), 
	is_advance BOOL NOT NULL, 
	notes TEXT, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (receipt_number), 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE RESTRICT, 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_payments_case_id ON payments (case_id);
CREATE INDEX ix_payments_client_id ON payments (client_id);
CREATE INDEX ix_payments_payment_date ON payments (payment_date);

CREATE TABLE tasks (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	title VARCHAR(250) NOT NULL, 
	description TEXT, 
	category VARCHAR(30) NOT NULL, 
	case_id INTEGER, 
	client_id INTEGER, 
	due_date DATE, 
	priority VARCHAR(20) NOT NULL, 
	status VARCHAR(20) NOT NULL, 
	assigned_to_id INTEGER, 
	created_by_id INTEGER, 
	completed_at DATETIME, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE CASCADE, 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE SET NULL, 
	FOREIGN KEY(assigned_to_id) REFERENCES users (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_tasks_assigned_to_id ON tasks (assigned_to_id);
CREATE INDEX ix_tasks_case_id ON tasks (case_id);
CREATE INDEX ix_tasks_client_id ON tasks (client_id);
CREATE INDEX ix_tasks_due_date ON tasks (due_date);
CREATE INDEX ix_tasks_status ON tasks (status);

CREATE TABLE client_document_requests (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	client_id INTEGER NOT NULL, 
	case_id INTEGER, 
	document_name VARCHAR(200) NOT NULL, 
	description TEXT, 
	due_date DATE, 
	status VARCHAR(20) NOT NULL, 
	received_on DATE, 
	document_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE CASCADE, 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(document_id) REFERENCES documents (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_client_document_requests_case_id ON client_document_requests (case_id);
CREATE INDEX ix_client_document_requests_client_id ON client_document_requests (client_id);
CREATE INDEX ix_client_document_requests_due_date ON client_document_requests (due_date);
CREATE INDEX ix_client_document_requests_status ON client_document_requests (status);

CREATE TABLE document_versions (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	document_id INTEGER NOT NULL, 
	version_no INTEGER NOT NULL, 
	original_filename VARCHAR(255) NOT NULL, 
	stored_path VARCHAR(500) NOT NULL, 
	mime_type VARCHAR(120), 
	size_bytes BIGINT NOT NULL, 
	sha256 VARCHAR(64), 
	change_note VARCHAR(300), 
	content_text LONGTEXT, 
	uploaded_by_id INTEGER, 
	uploaded_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_doc_version UNIQUE (document_id, version_no), 
	FOREIGN KEY(document_id) REFERENCES documents (id) ON DELETE CASCADE, 
	FOREIGN KEY(uploaded_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_document_versions_document_id ON document_versions (document_id);

CREATE TABLE expenses (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	case_id INTEGER, 
	client_id INTEGER, 
	expense_date DATE NOT NULL, 
	category VARCHAR(40) NOT NULL, 
	description VARCHAR(300) NOT NULL, 
	amount NUMERIC(12, 2) NOT NULL, 
	billable BOOL NOT NULL, 
	invoice_id INTEGER, 
	created_by_id INTEGER, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(case_id) REFERENCES cases (id) ON DELETE SET NULL, 
	FOREIGN KEY(client_id) REFERENCES clients (id) ON DELETE SET NULL, 
	FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE SET NULL, 
	FOREIGN KEY(created_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_expenses_case_id ON expenses (case_id);
CREATE INDEX ix_expenses_client_id ON expenses (client_id);
CREATE INDEX ix_expenses_expense_date ON expenses (expense_date);

CREATE TABLE payment_allocations (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	payment_id INTEGER NOT NULL, 
	invoice_id INTEGER NOT NULL, 
	amount NUMERIC(12, 2) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_payment_invoice UNIQUE (payment_id, invoice_id), 
	FOREIGN KEY(payment_id) REFERENCES payments (id) ON DELETE CASCADE, 
	FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_payment_allocations_invoice_id ON payment_allocations (invoice_id);
CREATE INDEX ix_payment_allocations_payment_id ON payment_allocations (payment_id);

CREATE TABLE invoice_items (
	id INTEGER NOT NULL AUTO_INCREMENT, 
	invoice_id INTEGER NOT NULL, 
	item_type VARCHAR(20) NOT NULL, 
	description VARCHAR(300) NOT NULL, 
	quantity NUMERIC(10, 2) NOT NULL, 
	rate NUMERIC(12, 2) NOT NULL, 
	amount NUMERIC(12, 2) NOT NULL, 
	expense_id INTEGER, 
	position INTEGER NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE, 
	FOREIGN KEY(expense_id) REFERENCES expenses (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX ix_invoice_items_invoice_id ON invoice_items (invoice_id);

