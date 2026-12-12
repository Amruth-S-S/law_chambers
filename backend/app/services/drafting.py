"""Template placeholders: {{ field_name }}.

Known fields are filled from the firm settings, the selected case and client.
Any other placeholder becomes a free-text field the user fills in before generating.
"""
import re

from sqlalchemy.orm import Session

from ..config import today_local
from ..models import Case, Client
from ..utils import fmt_date, get_settings
from .cases import PETITIONER_SIDE, RESPONDENT_SIDE, side_names

PLACEHOLDER = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")

KNOWN_FIELDS: dict[str, str] = {
    "today": "Today's date (DD-MM-YYYY)",
    "today_long": "Today's date in words, e.g. 13th day of October, 2026",
    "firm_name": "Firm / chamber name",
    "advocate_name": "Advocate name",
    "advocate_enrollment": "Bar Council enrolment number",
    "firm_address": "Office address",
    "firm_phone": "Office phone",
    "firm_email": "Office e-mail",
    "client_name": "Client name",
    "client_address": "Client address",
    "client_phone": "Client phone",
    "client_email": "Client e-mail",
    "client_occupation": "Client occupation",
    "case_number": "Case number",
    "case_year": "Case year",
    "case_type": "Case type",
    "case_title": "Cause title (A vs B)",
    "court_name": "Court name",
    "court_location": "Court place / district",
    "court_hall": "Court hall number",
    "judge": "Judge / bench",
    "cnr_number": "CNR number",
    "filing_date": "Filing date",
    "next_hearing_date": "Next hearing date",
    "case_stage": "Current stage",
    "client_role": "Our client's role (petitioner / respondent ...)",
    "petitioner_names": "Petitioner / plaintiff side names",
    "respondent_names": "Respondent / defendant side names",
    "petitioner_label": "First side's title, e.g. Petitioner(s), Plaintiff(s), Appellant(s)",
    "respondent_label": "Other side's title, e.g. Respondent(s), Defendant(s), Accused",
    "opposing_counsel": "Opposite counsel",
}


def placeholders(body: str) -> list[str]:
    seen: list[str] = []
    for name in PLACEHOLDER.findall(body or ""):
        if name not in seen:
            seen.append(name)
    return seen


def _ordinal(n: int) -> str:
    suffix = "th" if 11 <= n % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def known_values(db: Session, case: Case | None, client: Client | None) -> dict[str, str]:
    s = get_settings(db)
    today = today_local()
    values = {
        "today": fmt_date(today),
        "today_long": f"{_ordinal(today.day)} day of {today.strftime('%B')}, {today.year}",
        "firm_name": s.get("firm_name", ""),
        "advocate_name": s.get("advocate_name", ""),
        "advocate_enrollment": s.get("enrollment_no", ""),
        "firm_address": ", ".join(x for x in (s.get("address"), s.get("city")) if x),
        "firm_phone": s.get("phone", ""),
        "firm_email": s.get("email", ""),
    }
    values["petitioner_label"], values["respondent_label"] = "Petitioner(s)", "Respondent(s)"
    if case is not None:
        first = next((p.party_type for p in case.parties if p.party_type in PETITIONER_SIDE), None)
        second = next((p.party_type for p in case.parties if p.party_type in RESPONDENT_SIDE), None)
        if first:
            values["petitioner_label"] = f"{first.title()}(s)"
        if second:
            values["respondent_label"] = f"{second.title()}(s)"
    if client is None and case is not None and case.clients:
        client = case.clients[0]
    if client:
        addr = ", ".join(x for x in (client.address, client.city, client.state, client.pincode) if x)
        values.update({
            "client_name": client.name, "client_address": addr, "client_phone": client.phone or "",
            "client_email": client.email or "", "client_occupation": client.occupation or "",
        })
    if case:
        values.update({
            "case_number": case.case_number,
            "case_year": str(case.case_year or ""),
            "case_type": case.case_type or "",
            "case_title": case.title,
            "court_name": case.court_name,
            "court_location": case.court_location or "",
            "court_hall": case.court_hall or "",
            "judge": case.judge or "",
            "cnr_number": case.cnr_number or "",
            "filing_date": fmt_date(case.filing_date),
            "next_hearing_date": fmt_date(case.next_hearing_date),
            "case_stage": case.stage or "",
            "client_role": (case.client_role or "").title(),
            "petitioner_names": ", ".join(side_names(case, PETITIONER_SIDE)),
            "respondent_names": ", ".join(side_names(case, RESPONDENT_SIDE)),
            "opposing_counsel": case.opposing_counsel or "",
        })
    return {k: v for k, v in values.items() if v}


def render(body: str, values: dict[str, str]) -> str:
    def repl(m: re.Match) -> str:
        key = m.group(1)
        val = values.get(key)
        if val is None or str(val).strip() == "":
            return f"[{key.replace('_', ' ').upper()}]"
        return str(val)

    return PLACEHOLDER.sub(repl, body)
