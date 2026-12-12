"""First-run setup: tables, the first admin account and starter drafting templates."""
import logging

from sqlalchemy import func, inspect, select, text

from ..config import settings
from ..database import Base, SessionLocal, engine
from ..models import DraftTemplate, User
from ..security import hash_password
from .masters import seed_masters

log = logging.getLogger(__name__)

STARTER_NOTE = "Starter template - review the wording for your court and approve it before use."

STARTER_TEMPLATES = [
    ("Vakalatnama", "vakalatnama", """# BEFORE THE {{court_name}}

## Case No. {{case_number}}

{{petitioner_names}}
>> ...{{petitioner_label}}

# VERSUS

{{respondent_names}}
>> ...{{respondent_label}}

# VAKALATNAMA

I/We, **{{client_name}}**, the {{client_role}} in the above case, do hereby appoint and retain **{{advocate_name}}**, Advocate, {{firm_address}}, to appear, act and plead for me/us in the above case and to conduct, prosecute or defend the same and all proceedings that may be taken in respect of any application connected with it, or any decree or order passed therein, including proceedings in execution, appeal and review; to file and obtain return of documents; and to deposit and receive money on my/our behalf in the said case.

I/We agree to ratify all acts done by the said Advocate in pursuance of this authority.

Signed at {{place}} on this {{today_long}}.

>> **Signature of Client**
>> ({{client_name}})

Accepted:

>> **{{advocate_name}}**
>> Advocate, Enrolment No. {{advocate_enrollment}}
>> {{firm_phone}}
"""),
    ("Affidavit (general)", "affidavit", """# BEFORE THE {{court_name}}

## Case No. {{case_number}}

{{case_title}}

# AFFIDAVIT

I, **{{client_name}}**, aged about {{deponent_age}} years, {{deponent_relation}}, residing at {{client_address}}, do hereby solemnly affirm and state on oath as follows:

1. That I am the {{client_role}} in the above case and as such I am well acquainted with the facts and circumstances of the case and competent to swear to this affidavit.

2. {{statement_of_facts}}

3. That the contents of this affidavit are true and correct to the best of my knowledge, information and belief, and nothing material has been concealed therefrom.

>> **DEPONENT**

# VERIFICATION

I, the deponent above named, do hereby verify that the contents of paragraphs 1 to 3 above are true and correct to my knowledge and belief, and that no part of it is false and nothing material has been concealed therefrom.

Verified at {{place}} on this {{today_long}}.

>> **DEPONENT**

Identified by me:

**{{advocate_name}}**
Advocate
"""),
    ("Interlocutory Application", "application", """# BEFORE THE {{court_name}}

## I.A. No. ______ of {{case_year}}
## In Case No. {{case_number}}

{{petitioner_names}}
>> ...{{petitioner_label}}

# VERSUS

{{respondent_names}}
>> ...{{respondent_label}}

# APPLICATION UNDER {{provision_of_law}}

The {{client_role}} above named respectfully submits as follows:

1. That the above case is pending before this Hon'ble Court and is now posted for {{case_stage}}.

2. {{grounds_of_application}}

3. That this application is made bona fide and in the interest of justice, and no prejudice will be caused to the other side if it is allowed.

## PRAYER

Wherefore, it is most respectfully prayed that this Hon'ble Court may be pleased to {{relief_sought}}, and pass such other orders as this Hon'ble Court deems fit in the circumstances of the case, in the interest of justice and equity.

Place: {{place}}
Date: {{today}}

>> **{{advocate_name}}**
>> Advocate for the {{client_role}}

(Supported by affidavit)
"""),
    ("Application for Adjournment", "application", """# BEFORE THE {{court_name}}

## Case No. {{case_number}}

{{case_title}}

# APPLICATION SEEKING ADJOURNMENT

The {{client_role}} above named respectfully submits:

1. That the above matter is listed on {{next_hearing_date}} for {{case_stage}}.

2. That {{reason_for_adjournment}}.

3. That this request is made bona fide and not with an intention to delay the proceedings.

## PRAYER

It is therefore prayed that this Hon'ble Court may be pleased to adjourn the matter to a convenient date, in the interest of justice.

Place: {{place}}
Date: {{today}}

>> **{{advocate_name}}**
>> Advocate for the {{client_role}}
"""),
    ("Legal Notice (demand)", "notice", """**{{firm_name}}**
{{advocate_name}}, Advocate
{{firm_address}}
Phone: {{firm_phone}}  |  E-mail: {{firm_email}}

Ref: {{reference_number}}
>> Date: {{today}}

## BY REGISTERED POST A.D. / SPEED POST / E-MAIL

To,
{{noticee_name}}
{{noticee_address}}

# LEGAL NOTICE

Sir / Madam,

Under instructions from and on behalf of my client, **{{client_name}}**, residing at {{client_address}} (hereinafter referred to as "my client"), I hereby serve upon you the following legal notice:

1. {{facts_of_the_matter}}

2. That despite repeated requests and reminders, you have failed to {{default_description}}.

3. I therefore call upon you to {{demand}} within {{notice_period_days}} days from the date of receipt of this notice, failing which my client shall be constrained to initiate appropriate civil and/or criminal proceedings against you, entirely at your risk as to costs and consequences.

4. You are further called upon to pay Rs. {{notice_charges}} towards the cost of this notice.

A copy of this notice is retained in my office for further action.

>> Yours faithfully,

>> **{{advocate_name}}**
>> Advocate for {{client_name}}
"""),
    ("Memo of Appearance", "memo", """# BEFORE THE {{court_name}}

## Case No. {{case_number}}

{{case_title}}

# MEMO OF APPEARANCE

Please take notice that I, **{{advocate_name}}**, Advocate, appear on behalf of the {{client_role}}, {{client_name}}, in the above case. Kindly enter my appearance and serve all notices and papers on me at the address given below.

Place: {{place}}
Date: {{today}}

>> **{{advocate_name}}**
>> Advocate, Enrolment No. {{advocate_enrollment}}
>> {{firm_address}}
>> {{firm_phone}}
"""),
]


# Columns added after a table was first created: (table, column, DDL type). create_all only creates
# missing tables, so these are added here with ALTER TABLE when an older database lacks them.
ADDED_COLUMNS = [
    ("appointments", "case_number", "VARCHAR(100) NULL"),
    ("appointments", "advocate", "VARCHAR(150) NULL"),
    ("users", "menu_access", "TEXT NULL"),
]


def _add_missing_columns() -> None:
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, column, ddl in ADDED_COLUMNS:
            if insp.has_table(table) and column not in {c["name"] for c in insp.get_columns(table)}:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
                log.info("Added column %s.%s", table, column)


def init_db() -> None:
    settings.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    settings.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    _add_missing_columns()
    db = SessionLocal()
    try:
        if (db.scalar(select(func.count(User.id))) or 0) == 0:
            db.add(User(name=settings.ADMIN_NAME, email=settings.ADMIN_EMAIL.lower(), role="admin",
                        password_hash=hash_password(settings.ADMIN_PASSWORD), must_change_password=True))
            log.warning("Created first admin account %s - change the password after logging in",
                        settings.ADMIN_EMAIL)
        if (db.scalar(select(func.count(DraftTemplate.id))) or 0) == 0:
            for name, category, body in STARTER_TEMPLATES:
                db.add(DraftTemplate(name=name, category=category, body=body, description=STARTER_NOTE,
                                     is_approved=False))
        seed_masters(db)
        db.commit()
    finally:
        db.close()
