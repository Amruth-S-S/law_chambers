from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import today_local
from ..models import Case, Hearing

PETITIONER_SIDE = {"petitioner", "plaintiff", "appellant", "complainant", "applicant"}
RESPONDENT_SIDE = {"respondent", "defendant", "accused", "opponent"}


def refresh_next_hearing(db: Session, case: Case) -> None:
    """Keep the denormalised cases.next_hearing_date in sync with scheduled hearings."""
    db.flush()
    case.next_hearing_date = db.scalar(
        select(Hearing.hearing_date)
        .where(Hearing.case_id == case.id, Hearing.status == "scheduled", Hearing.hearing_date >= today_local())
        .order_by(Hearing.hearing_date)
        .limit(1)
    )


def side_names(case: Case, side: set[str]) -> list[str]:
    return [p.name for p in case.parties if p.party_type in side]


def build_title(case: Case) -> str:
    def short(names: list[str]) -> str:
        if not names:
            return ""
        return names[0] + (" & Ors." if len(names) > 1 else "")

    left = short(side_names(case, PETITIONER_SIDE))
    right = short(side_names(case, RESPONDENT_SIDE))
    if left and right:
        return f"{left} vs {right}"
    if left or right:
        return left or right
    if case.clients:
        return case.clients[0].name
    return case.case_number
