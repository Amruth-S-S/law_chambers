"""End-to-end API flow covering every module. Tests run in file order and share state."""
import io
import zipfile
from datetime import date, timedelta

from app.config import today_local

S: dict = {}
TODAY = today_local()


def ok(resp, code=200):
    assert resp.status_code == code, f"{resp.status_code}: {resp.text}"
    return resp.json() if resp.headers.get("content-type", "").startswith("application/json") else resp


def login(client, email, password):
    client.cookies.clear()
    return client.post("/api/auth/login", json={"email": email, "password": password})


# --------------------------------------------------------------------------- auth & users
def test_admin_login_and_password_change(client):
    data = ok(login(client, "admin@test.local", "Admin@12345"))
    assert data["user"]["must_change_password"] is True
    assert "users.manage" in data["permissions"]
    ok(client.post("/api/auth/change-password", json={"current_password": "Admin@12345",
                                                       "new_password": "weak"}), 400)
    me = ok(client.post("/api/auth/change-password", json={"current_password": "Admin@12345",
                                                            "new_password": "NewAdmin@2026"}))
    assert me["user"]["must_change_password"] is False
    assert ok(client.get("/api/auth/me"))["user"]["email"] == "admin@test.local"


def test_csrf_header_required_for_cookie_sessions(client):
    r = client.post("/api/clients", json={"name": "No Header"}, headers={"X-Requested-With": ""})
    assert r.status_code == 403


def test_settings_and_users(client):
    s = ok(client.put("/api/settings", json={"values": {
        "firm_name": "Rao & Associates", "advocate_name": "Adv. K. Rao", "enrollment_no": "KAR/1234/2010",
        "address": "12, Court Road", "city": "Bengaluru", "phone": "+91 98450 00000",
        "email": "office@raoassociates.in", "bank_details": "HDFC Bank, A/c 0000, IFSC HDFC0000001"}}))
    assert s["firm_name"] == "Rao & Associates"
    ok(client.put("/api/settings", json={"values": {"hacker": "x"}}), 400)
    adv = ok(client.post("/api/users", json={"name": "Priya Sharma", "email": "priya@test.local",
                                             "role": "advocate", "password": "Priya@2026"}), 201)
    clerk = ok(client.post("/api/users", json={"name": "Ravi Clerk", "email": "ravi@test.local",
                                               "role": "clerk", "password": "Ravi@2026x"}), 201)
    ok(client.post("/api/users", json={"name": "Dup", "email": "PRIYA@test.local", "role": "clerk",
                                       "password": "Abcdef123"}), 409)
    S.update(advocate_id=adv["id"], clerk_id=clerk["id"])
    assert len(ok(client.get("/api/users/lookup"))) == 3


def test_login_lockout(client):
    for _ in range(5):
        assert login(client, "ravi@test.local", "wrong-pass1").status_code == 401
    assert login(client, "ravi@test.local", "Ravi@2026x").status_code == 429
    ok(login(client, "admin@test.local", "NewAdmin@2026"))
    ok(client.post(f"/api/users/{S['clerk_id']}/reset-password", json={"new_password": "Ravi@2027x"}))


# --------------------------------------------------------------------------- clients & cases
def test_clients(client):
    c1 = ok(client.post("/api/clients", json={"name": "Suresh Kumar", "phone": "9876543210",
                                              "email": "suresh@example.com", "address": "45, MG Road",
                                              "city": "Bengaluru", "occupation": "Businessman"}), 201)
    c2 = ok(client.post("/api/clients", json={"name": "Lakshmi Textiles Pvt Ltd", "client_type": "organisation",
                                              "contact_person": "Anand", "phone": "080-2222333",
                                              "email": ""}), 201)
    S.update(client1=c1["id"], client2=c2["id"])
    res = ok(client.get("/api/clients", params={"q": "9876"}))
    assert res["total"] == 1 and res["items"][0]["name"] == "Suresh Kumar"


def test_cases(client):
    body = {
        "case_number": "OS 1234/2025", "case_year": 2025, "case_type": "Original Suit",
        "court_name": "City Civil Court, Bengaluru", "court_hall": "CCH-10", "judge": "LXV Addl. City Civil Judge",
        "cnr_number": "KABC010012342025", "filing_date": "2025-06-10", "client_role": "plaintiff",
        "status": "active", "stage": "Evidence", "priority": "high", "assigned_to_id": S["advocate_id"],
        "client_ids": [S["client1"]],
        "parties": [{"party_type": "plaintiff", "name": "Suresh Kumar", "is_our_client": True},
                    {"party_type": "defendant", "name": "Mahesh Gowda", "advocate_name": "Sri. B. Patil"},
                    {"party_type": "defendant", "name": "Ramesh Gowda"}],
        "next_hearing_date": TODAY.isoformat(), "next_hearing_purpose": "Plaintiff evidence",
    }
    case = ok(client.post("/api/cases", json=body), 201)
    assert case["title"] == "Suresh Kumar vs Mahesh Gowda & Ors."
    assert case["next_hearing_date"] == TODAY.isoformat()
    assert case["counts"]["hearings"] == 1
    S["case1"] = case["id"]
    ok(client.post("/api/cases", json=body), 409)  # duplicate number in same court

    c2 = ok(client.post("/api/cases", json={
        "case_number": "WP 5678/2026", "court_name": "High Court of Karnataka", "case_type": "Writ Petition",
        "client_role": "petitioner", "client_ids": [S["client2"]],
        "parties": [{"party_type": "petitioner", "name": "Lakshmi Textiles Pvt Ltd"},
                    {"party_type": "respondent", "name": "State of Karnataka"}],
        "next_hearing_date": (TODAY + timedelta(days=1)).isoformat()}), 201)
    S["case2"] = c2["id"]

    found = ok(client.get("/api/cases", params={"q": "Ramesh"}))  # search by party name
    assert found["total"] == 1 and found["items"][0]["id"] == S["case1"]
    assert ok(client.get("/api/cases", params={"client_id": S["client2"]}))["total"] == 1
    filters = ok(client.get("/api/cases/filters"))
    assert "High Court of Karnataka" in filters["courts"]

    upd = dict(body, stage="Arguments", status="active")
    upd.pop("next_hearing_date")
    case = ok(client.put(f"/api/cases/{S['case1']}", json=upd))
    assert case["stage"] == "Arguments"
    notes = ok(client.get(f"/api/cases/{S['case1']}/notes"))
    assert any("Stage changed" in n["note"] for n in notes)
    ok(client.post(f"/api/cases/{S['case1']}/notes", json={"note": "Client called about witness."}), 201)


def test_hearings(client):
    cl = ok(client.get("/api/hearings/cause-list"))
    assert cl["total"] == 1 and cl["courts"][0]["court_name"] == "City Civil Court, Bengaluru"
    pdf = client.get("/api/hearings/cause-list/pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"

    h = ok(client.get("/api/hearings", params={"case_id": S["case1"]}))[0]
    nxt = TODAY + timedelta(days=14)
    ok(client.post(f"/api/hearings/{h['id']}/record", json={"status": "adjourned", "outcome": "PW1 absent",
                                                            "next_hearing_date": TODAY.isoformat()}), 400)
    rec = ok(client.post(f"/api/hearings/{h['id']}/record", json={
        "status": "adjourned", "outcome": "PW1 absent", "next_hearing_date": nxt.isoformat(),
        "next_purpose": "Plaintiff evidence", "case_stage": "Evidence"}))
    assert rec["status"] == "adjourned"
    case = ok(client.get(f"/api/cases/{S['case1']}"))
    assert case["next_hearing_date"] == nxt.isoformat() and case["stage"] == "Evidence"
    month = ok(client.get("/api/hearings", params={"start": TODAY.isoformat(),
                                                   "end": (TODAY + timedelta(days=30)).isoformat()}))
    assert len(month) == 3
    # a past hearing left as scheduled shows up as "pending update"
    past = ok(client.post("/api/hearings", json={"case_id": S["case2"],
                                                 "hearing_date": (TODAY - timedelta(days=3)).isoformat(),
                                                 "purpose": "Admission"}), 201)
    assert any(x["id"] == past["id"] for x in ok(client.get("/api/hearings/pending-updates")))
    ok(client.post("/api/hearings", json={"case_id": S["case2"], "hearing_date": past["hearing_date"]}), 409)


def test_tasks(client):
    t = ok(client.post("/api/tasks", json={"title": "File written statement reply", "category": "deadline",
                                           "case_id": S["case1"], "due_date": (TODAY - timedelta(days=1)).isoformat(),
                                           "priority": "urgent", "assigned_to_id": S["advocate_id"]}), 201)
    assert t["is_overdue"] is True
    ok(client.post("/api/tasks", json={"title": "Collect certified copy", "due_date": TODAY.isoformat(),
                                       "client_id": S["client2"]}), 201)
    assert len(ok(client.get("/api/tasks"))) == 2
    done = ok(client.post(f"/api/tasks/{t['id']}/toggle"))
    assert done["status"] == "done" and done["completed_at"]
    ok(client.post(f"/api/tasks/{t['id']}/toggle"))


# --------------------------------------------------------------------------- client work & documents
def test_meetings_and_document_requests(client):
    m = ok(client.post(f"/api/clients/{S['client1']}/meetings", json={
        "case_id": S["case1"], "meeting_at": f"{TODAY.isoformat()}T11:30", "mode": "in_person",
        "subject": "Evidence preparation", "notes": "Discussed witness list", "consultation_fee": 1500}), 201)
    assert m["case_number"] == "OS 1234/2025"
    r = ok(client.post(f"/api/clients/{S['client1']}/document-requests", json={
        "case_id": S["case1"], "document_name": "Sale deed copy", "due_date": (TODAY + timedelta(days=2)).isoformat()}),
        201)
    S["request1"] = r["id"]
    detail = ok(client.get(f"/api/clients/{S['client1']}"))
    assert detail["pending_documents"] == 1 and len(detail["cases"]) == 1 and len(detail["meetings"]) == 1
    assert detail["ledger"] is not None


def test_documents(client):
    files = {"file": ("sale-deed.txt", io.BytesIO(b"Registered sale deed of property at Jayanagar zebracrossing"),
                      "text/plain")}
    doc = ok(client.post("/api/documents", files=files, data={
        "title": "Sale Deed", "category": "evidence", "case_id": str(S["case1"]),
        "request_id": str(S["request1"]), "tags": "property, original"}), 201)
    S["doc1"] = doc["id"]
    assert doc["client_id"] == S["client1"]  # inherited from the case
    reqs = ok(client.get("/api/document-requests", params={"status": "all", "client_id": S["client1"]}))
    assert reqs[0]["status"] == "received" and reqs[0]["document_id"] == doc["id"]

    found = ok(client.get("/api/documents", params={"q": "zebracrossing"}))  # full-text search
    assert found["total"] == 1 and "zebracrossing" in found["items"][0]["match_snippet"]
    assert ok(client.get("/api/documents", params={"q": "OS 1234"}))["total"] == 1  # by case number

    v2 = ok(client.post(f"/api/documents/{doc['id']}/versions",
                        files={"file": ("sale-deed-v2.txt", io.BytesIO(b"corrected copy"), "text/plain")},
                        data={"change_note": "Certified copy"}), 201)
    assert v2["current_version"] == 2 and len(v2["versions"]) == 2
    dl = client.get(f"/api/documents/{doc['id']}/download")
    assert dl.content == b"corrected copy"
    assert client.get(f"/api/documents/{doc['id']}/download", params={"version": 1}).content.startswith(b"Registered")
    ok(client.post(f"/api/documents/{doc['id']}/versions/1/restore"))
    bad = client.post("/api/documents", files={"file": ("x.exe", io.BytesIO(b"MZ"), "application/octet-stream")},
                      data={"case_id": str(S["case1"])})
    assert bad.status_code == 400
    assert client.post("/api/documents", files={"file": ("a.pdf", io.BytesIO(b"%PDF"), "application/pdf")},
                       data={}).status_code == 400  # needs case or client


# --------------------------------------------------------------------------- drafting
def test_drafting(client):
    templates = ok(client.get("/api/templates"))
    assert len(templates) == 6 and not any(t["is_approved"] for t in templates)
    vak = next(t for t in templates if t["category"] == "vakalatnama")
    ok(client.post("/api/drafts", json={"title": "Vakalat", "template_id": vak["id"], "case_id": S["case1"]}), 400)
    ok(client.post(f"/api/templates/{vak['id']}/approve"))
    fields = ok(client.post(f"/api/templates/{vak['id']}/fields", json={"case_id": S["case1"]}))
    by = {f["name"]: f for f in fields}
    assert by["client_name"]["value"] == "Suresh Kumar" and by["place"]["known"] is False
    assert by["respondent_names"]["value"] == "Mahesh Gowda, Ramesh Gowda"
    assert by["petitioner_label"]["value"] == "Plaintiff(s)" and by["respondent_label"]["value"] == "Defendant(s)"
    d = ok(client.post("/api/drafts", json={"title": "Vakalatnama - OS 1234/2025", "template_id": vak["id"],
                                            "case_id": S["case1"], "field_values": {"place": "Bengaluru"}}), 201)
    assert "Suresh Kumar" in d["content"] and "Adv. K. Rao" in d["content"] and "{{" not in d["content"]
    assert d["client_id"] == S["client1"]
    S["draft1"] = d["id"]

    # unapproved export carries the DRAFT watermark
    docx_bytes = client.get(f"/api/drafts/{d['id']}/export", params={"format": "docx"}).content
    assert docx_bytes[:2] == b"PK"
    import docx as pydocx
    header = pydocx.Document(io.BytesIO(docx_bytes)).sections[0].header.paragraphs[0].text
    assert "PENDING ADVOCATE REVIEW" in header

    ok(client.post(f"/api/drafts/{d['id']}/submit"))
    # clerk cannot approve
    ok(login(client, "ravi@test.local", "Ravi@2027x"))
    ok(client.post(f"/api/drafts/{d['id']}/review", json={"action": "approve"}), 403)
    ok(client.delete(f"/api/cases/{S['case1']}"), 403)
    ok(client.get("/api/reports/monthly"), 403)
    assert "drafts.approve" not in ok(client.get("/api/auth/me"))["permissions"]
    # advocate requests changes, then approves
    ok(login(client, "priya@test.local", "Priya@2026"))
    ok(client.post(f"/api/drafts/{d['id']}/review", json={"action": "request_changes"}), 400)
    ok(client.post(f"/api/drafts/{d['id']}/review", json={"action": "request_changes", "comments": "Add date"}))
    ok(client.post(f"/api/drafts/{d['id']}/submit"))
    ap = ok(client.post(f"/api/drafts/{d['id']}/review", json={"action": "approve", "comments": "OK"}))
    assert ap["status"] == "approved" and ap["reviewed_by"]["name"] == "Priya Sharma"
    pdf = client.get(f"/api/drafts/{d['id']}/export", params={"format": "pdf"})
    assert pdf.content[:4] == b"%PDF"
    saved = ok(client.post(f"/api/drafts/{d['id']}/save-to-documents"))
    assert saved["version"] == 1
    # editing an approved draft sends it back for review
    upd = ok(client.put(f"/api/drafts/{d['id']}", json={"title": ap["title"], "content": ap["content"] + "\nExtra",
                                                        "case_id": S["case1"], "client_id": S["client1"]}))
    assert upd["status"] == "draft"
    ok(client.post(f"/api/drafts/{d['id']}/submit"))
    ok(client.post(f"/api/drafts/{d['id']}/review", json={"action": "approve"}))
    filed = ok(client.post(f"/api/drafts/{d['id']}/mark-filed"))
    assert filed["status"] == "filed"
    ok(client.put(f"/api/drafts/{d['id']}", json={"title": "x x", "content": "y"}), 400)
    # blank draft without template
    ok(client.post("/api/drafts", json={"title": "Synopsis notes", "content": "# SYNOPSIS\n\nText"}), 201)
    # editing a template's body resets its approval
    t = ok(client.put(f"/api/templates/{vak['id']}", json={"name": vak["name"], "category": "vakalatnama",
                                                            "body": vak["body"] + "\n"}))
    assert t["is_approved"] is False
    ok(login(client, "admin@test.local", "NewAdmin@2026"))


# --------------------------------------------------------------------------- billing
def test_billing(client):
    e = ok(client.post("/api/expenses", json={"case_id": S["case1"], "expense_date": TODAY.isoformat(),
                                              "category": "court_fee", "description": "Court fee stamps",
                                              "amount": 750}), 201)
    assert e["client_id"] == S["client1"]
    unbilled = ok(client.get("/api/expenses", params={"unbilled": True}))
    assert unbilled["total"] == 1

    inv = ok(client.post("/api/invoices", json={
        "client_id": S["client1"], "case_id": S["case1"], "issue_date": TODAY.isoformat(), "tax_percent": 18,
        "discount": 1000, "items": [
            {"description": "Professional fee - appearance (3 hearings)", "quantity": 3, "rate": 5000},
            {"description": "Court fee stamps", "item_type": "expense", "quantity": 1, "rate": 750,
             "expense_id": e["id"]}]}), 201)
    # (15000 + 750 - 1000) = 14750 ; GST 18% = 2655 ; total 17405
    assert inv["subtotal"] == 15750 and inv["tax_amount"] == 2655 and inv["total"] == 17405
    assert inv["status"] == "draft" and inv["invoice_number"].startswith("INV/")
    assert ok(client.get("/api/expenses", params={"unbilled": True}))["total"] == 0
    ok(client.post("/api/payments", json={"client_id": S["client1"], "invoice_id": inv["id"],
                                          "payment_date": TODAY.isoformat(), "amount": 100}), 400)  # draft
    inv = ok(client.post(f"/api/invoices/{inv['id']}/issue"))
    assert inv["status"] == "issued"
    S["inv1"] = inv["id"]

    p1 = ok(client.post("/api/payments", json={"client_id": S["client1"], "invoice_id": inv["id"],
                                               "payment_date": TODAY.isoformat(), "amount": 10000, "mode": "upi",
                                               "reference": "UPI123"}), 201)
    assert p1["allocated"] == 10000 and p1["receipt_number"].startswith("RCPT/")
    assert ok(client.get(f"/api/invoices/{inv['id']}"))["status"] == "partially_paid"

    adv = ok(client.post("/api/payments", json={"client_id": S["client1"], "payment_date": TODAY.isoformat(),
                                                "amount": 10000, "mode": "cash"}), 201)
    assert adv["is_advance"] is True and adv["unallocated"] == 10000
    adv = ok(client.post(f"/api/payments/{adv['id']}/allocate", json={"invoice_id": inv["id"]}))
    assert adv["allocated"] == 7405 and adv["unallocated"] == 2595
    full = ok(client.get(f"/api/invoices/{inv['id']}"))
    assert full["status"] == "paid" and full["balance"] == 0 and len(full["payments"]) == 2
    ok(client.post(f"/api/payments/{adv['id']}/allocate", json={"invoice_id": inv["id"]}), 400)

    ledger = ok(client.get(f"/api/clients/{S['client1']}/ledger"))
    assert ledger["total_invoiced"] == 17405 and ledger["total_received"] == 20000
    assert ledger["advance_available"] == 2595 and ledger["outstanding"] == 0

    assert client.get(f"/api/invoices/{inv['id']}/pdf").content[:4] == b"%PDF"
    assert client.get(f"/api/payments/{p1['id']}/receipt").content[:4] == b"%PDF"
    ok(client.put(f"/api/invoices/{inv['id']}", json={"client_id": S["client1"], "issue_date": TODAY.isoformat(),
                                                      "items": [{"description": "x", "rate": 1}]}), 400)

    # second, overdue invoice for client 2
    inv2 = ok(client.post("/api/invoices", json={
        "client_id": S["client2"], "case_id": S["case2"], "issue": True,
        "issue_date": (TODAY - timedelta(days=40)).isoformat(), "due_date": (TODAY - timedelta(days=10)).isoformat(),
        "items": [{"description": "Drafting writ petition", "rate": 25000}]}), 201)
    assert inv2["is_overdue"] is True
    S["inv2"] = inv2["id"]
    out = ok(client.get("/api/reports/outstanding"))
    assert out[0]["client_id"] == S["client2"] and out[0]["days_overdue"] == 10

    rep = ok(client.get("/api/reports/monthly"))
    assert rep["totals"]["collected"] == 20000 and rep["totals"]["expenses"] == 750
    assert len(rep["months"]) == 12
    csv = client.get("/api/reports/monthly.csv")
    assert csv.status_code == 200 and "Collected" in csv.text
    summ = ok(client.get("/api/billing/summary"))
    assert summ["outstanding"] == 25000 and summ["advances_held"] == 2595
    case_sum = ok(client.get(f"/api/cases/{S['case1']}/summary"))
    assert case_sum["invoiced"] == 17405 and case_sum["expenses"] == 750

    # deleting a payment re-opens the invoice
    ok(client.delete(f"/api/payments/{p1['id']}"))
    assert ok(client.get(f"/api/invoices/{inv['id']}"))["status"] == "partially_paid"


# --------------------------------------------------------------------------- dashboard, reminders, backups
def test_dashboard_and_notifications(client):
    dash = ok(client.get("/api/dashboard"))
    assert dash["stats"]["hearings_tomorrow"] == 1
    assert dash["stats"]["hearings_pending_update"] == 1
    assert dash["stats"]["pending_tasks"] == 2 and dash["billing"]["overdue_invoices"] == 1
    res = ok(client.post("/api/notifications/run-now"))
    assert res["notifications"] > 0
    again = ok(client.post("/api/notifications/run-now"))
    assert again["notifications"] == 0  # idempotent
    notes = ok(client.get("/api/notifications"))
    kinds = {n["kind"] for n in notes}
    assert {"hearing", "deadline", "invoice"} <= kinds, kinds
    assert ok(client.get("/api/notifications/count"))["unread"] == len(notes)
    ok(client.post("/api/notifications/read-all"))
    assert ok(client.get("/api/notifications/count"))["unread"] == 0


def test_backups_and_audit(client):
    b = ok(client.post("/api/backups"))
    names = [x["name"] for x in ok(client.get("/api/backups"))]
    assert b["name"] in names
    z = client.get(f"/api/backups/{b['name']}/download")
    zf = zipfile.ZipFile(io.BytesIO(z.content))
    entries = zf.namelist()
    assert "manifest.json" in entries and ("database.sql" in entries or "data.json" in entries)
    assert any(e.startswith("storage/documents/") for e in entries)
    ok(client.get("/api/backups/..%2F..%2Fetc%2Fpasswd/download"), 404)
    audit = ok(client.get("/api/audit", params={"page_size": 200}))
    actions = {a["action"] for a in audit["items"]}
    assert {"login", "login_failed", "create", "approve", "backup", "download"} <= actions
    status = ok(client.get("/api/system/status"))
    assert status["storage_used_bytes"] > 0


def test_delete_guards(client):
    ok(client.delete(f"/api/clients/{S['client1']}"), 409)  # has cases & billing
    ok(client.delete(f"/api/cases/{S['case1']}"), 409)  # has documents & billing
    ok(client.post(f"/api/invoices/{S['inv1']}/cancel"), 400)  # has payments
    ok(client.delete(f"/api/documents/{S['doc1']}"))
    ok(client.post("/api/auth/logout"))
    assert client.get("/api/auth/me").status_code == 401


def test_date_helpers():
    from app.utils import amount_in_words, financial_year, fmt_inr
    assert financial_year(date(2026, 3, 31)) == "2025-26" and financial_year(date(2026, 4, 1)) == "2026-27"
    assert fmt_inr(1234567.5) == "12,34,567.50"
    assert amount_in_words(17405) == "Rupees Seventeen Thousand Four Hundred Five Only"
    assert amount_in_words(10250000.25) == "Rupees One Crore Two Lakh Fifty Thousand and Twenty Five Paise Only"
