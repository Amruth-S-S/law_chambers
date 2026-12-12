"""Load sample data so you can explore the app.

    cd backend && python -m scripts.seed_demo

Refuses to run if cases already exist (use --force to add anyway).
"""
import sys
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.config import today_local
from app.database import SessionLocal
from app.models import (
    Case, CaseNote, CaseParty, Client, ClientDocumentRequest, ClientMeeting, Expense, Hearing, Invoice, InvoiceItem,
    Payment, Task, User,
)
from app.services.cases import build_title, refresh_next_hearing
from app.services.ledger import allocate_payment, recalc_invoice
from app.services.seed import init_db
from app.utils import money, next_number, set_setting

T = today_local()


def d(days: int):
    return T + timedelta(days=days)


CLIENTS = [
    dict(name="Suresh Kumar", phone="98450 11223", email="suresh.k@example.com", address="45, 3rd Cross, Jayanagar",
         city="Bengaluru", state="Karnataka", pincode="560011", occupation="Businessman"),
    dict(name="Lakshmi Textiles Pvt. Ltd.", client_type="organisation", contact_person="Anand Rao",
         phone="080 2222 3344", email="legal@lakshmitextiles.example", address="Plot 12, Peenya Industrial Area",
         city="Bengaluru", state="Karnataka", gstin="29AAACL1234F1Z5"),
    dict(name="Fathima Begum", phone="99001 22334", address="18, Fraser Town", city="Bengaluru",
         occupation="Teacher"),
    dict(name="Venkatesh Murthy", phone="97411 55667", email="venky.m@example.com", address="Hebbal",
         city="Bengaluru", occupation="Retired government employee"),
    dict(name="Deepa Nair", phone="90080 77889", address="Indiranagar", city="Bengaluru", occupation="Software engineer"),
]

CASES = [
    # (client index, case data, parties, hearings offsets)
    (0, dict(case_number="O.S. 1234/2025", case_year=2025, case_type="Original Suit",
             court_name="City Civil Court, Bengaluru", court_hall="CCH-10", judge="LXV Addl. City Civil & Sessions Judge",
             cnr_number="KABC010012342025", client_role="plaintiff", stage="Plaintiff evidence", priority="high",
             filing_date=d(-400), opposing_counsel="Sri. B. Patil",
             description="Suit for declaration and permanent injunction regarding property at Jayanagar."),
     [("plaintiff", "Suresh Kumar", True), ("defendant", "Mahesh Gowda", False), ("defendant", "Ramesh Gowda", False)],
     [(-21, "held", "Issues framed"), (0, "scheduled", "Plaintiff evidence")]),
    (1, dict(case_number="W.P. 5678/2026", case_year=2026, case_type="Writ Petition",
             court_name="High Court of Karnataka", court_hall="Court Hall 12", client_role="petitioner",
             stage="Admission", priority="urgent", filing_date=d(-30)),
     [("petitioner", "Lakshmi Textiles Pvt. Ltd.", True), ("respondent", "State of Karnataka", False),
      ("respondent", "Karnataka State Pollution Control Board", False)],
     [(1, "scheduled", "Admission")]),
    (2, dict(case_number="M.C. 245/2024", case_year=2024, case_type="Matrimonial Case",
             court_name="Family Court, Bengaluru", court_hall="FC-3", client_role="petitioner",
             stage="Mediation", filing_date=d(-500)),
     [("petitioner", "Fathima Begum", True), ("respondent", "Imran Khan", False)],
     [(-3, "scheduled", "Mediation report"), (6, "scheduled", "Counselling")]),
    (3, dict(case_number="C.C. 8899/2025", case_year=2025, case_type="Criminal Complaint (S.138 NI Act)",
             court_name="XXIV ACMM Court, Bengaluru", court_hall="Hall 24", client_role="complainant",
             stage="Accused evidence", filing_date=d(-300)),
     [("complainant", "Venkatesh Murthy", True), ("accused", "Prakash Shetty", False)],
     [(0, "scheduled", "Cross-examination of DW1"), (3, "scheduled", "Arguments")]),
    (4, dict(case_number="R.A. 77/2026", case_year=2026, case_type="Regular Appeal",
             court_name="City Civil Court, Bengaluru", court_hall="CCH-2", client_role="appellant",
             stage="Hearing on IA", filing_date=d(-60)),
     [("appellant", "Deepa Nair", True), ("respondent", "Skyline Builders", False)],
     [(4, "scheduled", "Hearing on I.A. No. 1")]),
    (0, dict(case_number="O.S. 501/2019", case_year=2019, case_type="Original Suit",
             court_name="City Civil Court, Bengaluru", client_role="plaintiff", status="disposed",
             stage="Decreed", filing_date=d(-2200), disposal_date=d(-200), disposal_nature="Decreed with costs"),
     [("plaintiff", "Suresh Kumar", True), ("defendant", "Nagaraj", False)],
     []),
]


def main(force: bool = False) -> None:
    init_db()
    db = SessionLocal()
    try:
        if db.scalar(select(func.count(Case.id))) and not force:
            print("Cases already exist - not adding demo data (use --force).")
            return
        admin = db.scalar(select(User).where(User.role == "admin").order_by(User.id))
        for key, value in {"firm_name": "Rao & Associates", "advocate_name": "Adv. K. Rao",
                           "enrollment_no": "KAR/1234/2010", "address": "No. 12, 1st Floor, Court Road",
                           "city": "Bengaluru - 560009", "phone": "+91 98450 00000",
                           "email": "office@raoassociates.example",
                           "bank_details": "HDFC Bank, Court Road Branch\nA/c No. 50200000000000, IFSC HDFC0000001"
                           }.items():
            set_setting(db, key, value)

        clients = [Client(**c, created_by_id=admin.id) for c in CLIENTS]
        db.add_all(clients)
        db.flush()

        cases = []
        for ci, data, parties, hearings in CASES:
            case = Case(**data, title="", created_by_id=admin.id, assigned_to_id=admin.id)
            case.clients = [clients[ci]]
            case.parties = [CaseParty(party_type=t, name=n, is_our_client=o, position=i)
                            for i, (t, n, o) in enumerate(parties)]
            case.title = build_title(case)
            db.add(case)
            db.flush()
            for offset, status, purpose in hearings:
                db.add(Hearing(case_id=case.id, hearing_date=d(offset), status=status, purpose=purpose,
                               outcome="Done" if status == "held" else None, created_by_id=admin.id))
            db.add(CaseNote(case_id=case.id, note_type="status", note="Case registered.", created_by_id=admin.id))
            refresh_next_hearing(db, case)
            cases.append(case)

        db.add_all([
            Task(title="File rejoinder to statement of objections", category="deadline", case_id=cases[1].id,
                 due_date=d(2), priority="urgent", assigned_to_id=admin.id, created_by_id=admin.id),
            Task(title="Prepare examination-in-chief affidavit of PW1", category="filing", case_id=cases[0].id,
                 due_date=d(-1), priority="high", created_by_id=admin.id),
            Task(title="Collect certified copy of order", category="task", case_id=cases[5].id, due_date=d(5),
                 created_by_id=admin.id),
            Task(title="Call client regarding mediation", category="follow_up", case_id=cases[2].id,
                 client_id=clients[2].id, due_date=T, created_by_id=admin.id),
        ])
        db.add_all([
            ClientMeeting(client_id=clients[0].id, case_id=cases[0].id,
                          meeting_at=datetime.combine(d(-2), datetime.min.time()).replace(hour=17),
                          subject="Evidence preparation", notes="Went through witness list and documents.",
                          follow_up_date=d(5), consultation_fee=money(2000), created_by_id=admin.id),
            ClientMeeting(client_id=clients[3].id, case_id=cases[3].id, mode="phone",
                          meeting_at=datetime.combine(d(-1), datetime.min.time()).replace(hour=11),
                          subject="Cheque return memo", notes="Client will bring bank memo.", created_by_id=admin.id),
        ])
        db.add_all([
            ClientDocumentRequest(client_id=clients[0].id, case_id=cases[0].id, document_name="Original sale deed",
                                  due_date=d(3)),
            ClientDocumentRequest(client_id=clients[3].id, case_id=cases[3].id,
                                  document_name="Bank return memo (original)", due_date=d(-2)),
            ClientDocumentRequest(client_id=clients[1].id, case_id=cases[1].id,
                                  document_name="Board resolution authorising signatory", due_date=d(1)),
        ])
        exp = Expense(case_id=cases[0].id, client_id=clients[0].id, expense_date=d(-10), category="court_fee",
                      description="Court fee for I.A.", amount=money(500), created_by_id=admin.id)
        db.add_all([exp, Expense(case_id=cases[3].id, client_id=clients[3].id, expense_date=d(-5),
                                 category="travel", description="Travel to ACMM court", amount=money(350),
                                 created_by_id=admin.id)])
        db.flush()

        def invoice(client, case, issue_offset, items, tax=0, issued=True, due_offset=15):
            inv = Invoice(invoice_number=next_number(db, "INV", d(issue_offset)), client_id=client.id,
                          case_id=case.id, issue_date=d(issue_offset), due_date=d(issue_offset + due_offset),
                          tax_percent=tax, status="issued" if issued else "draft", created_by_id=admin.id)
            db.add(inv)
            db.flush()
            for pos, (desc, qty, rate, exp_id) in enumerate(items):
                inv.items.append(InvoiceItem(description=desc, quantity=qty, rate=money(rate), position=pos,
                                             item_type="expense" if exp_id else "fee", expense_id=exp_id))
            recalc_invoice(inv)
            return inv

        inv1 = invoice(clients[0], cases[0], -20, [("Professional fee - appearances (2)", 2, 5000, None),
                                                   ("Court fee for I.A.", 1, 500, exp.id)])
        exp.invoice_id = inv1.id
        inv2 = invoice(clients[1], cases[1], -40, [("Drafting and filing writ petition", 1, 35000, None)], tax=18,
                       due_offset=20)
        invoice(clients[3], cases[3], -1, [("Appearance fee", 1, 3000, None)], issued=False)

        def pay(client, case, offset, amount, mode, inv=None):
            p = Payment(receipt_number=next_number(db, "RCPT", d(offset)), client_id=client.id, case_id=case.id,
                        payment_date=d(offset), amount=money(amount), mode=mode, is_advance=inv is None,
                        created_by_id=admin.id)
            db.add(p)
            db.flush()
            if inv:
                allocate_payment(db, p, inv)
            return p

        pay(clients[0], cases[0], -15, 6000, "upi", inv1)
        pay(clients[1], cases[1], -35, 20000, "bank_transfer", inv2)
        pay(clients[4], cases[4], -55, 15000, "cheque")  # advance
        db.commit()
        print(f"Demo data added: {len(clients)} clients, {len(cases)} cases.")
    finally:
        db.close()


if __name__ == "__main__":
    main(force="--force" in sys.argv)
