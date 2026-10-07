from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.assistant import Assistant


def assert_assistant_in_company(db: Session, assistant_id, company_uuid: str) -> None:
    """Refuse an assistant_id that belongs to somebody else.

    Every tenant-scoped write that accepts an assistant_id from the request body
    needs this. company_uuid comes from the authenticated session, but
    assistant_id is just a number the caller sent — without the check, a row can
    be written against another tenant's assistant, and it is that assistant's
    answers the row then turns up in.
    """
    if assistant_id is None:
        return
    try:
        assistant_id = int(assistant_id)
    except (TypeError, ValueError):
        # /faqs/bulk reads assistant_id straight out of raw JSON, so it can be any
        # type at all. Postgres raises on `bigint = 'abc'`, which would surface as
        # a 500; a non-numeric id is simply a miss, so report it as one.
        raise HTTPException(404, "Assistant not found")
    exists = (
        db.query(Assistant.id)
        .filter(Assistant.id == assistant_id, Assistant.company_uuid == company_uuid)
        .first()
    )
    if not exists:
        # 404, not 403: whether that id exists at all is not this tenant's business.
        raise HTTPException(404, "Assistant not found")


def visible_to_agent(collaborators: list, agent_user_id: Optional[str]) -> bool:
    """Whether an agent may see a conversation on an inbox with these collaborators.

    An inbox with no collaborators configured is open to every agent (matches
    the wizard's "leave empty to allow everyone" copy); one with collaborators
    is only visible to the agents on that list.

    This lives here rather than beside the conversation list because the live
    push path has to apply the identical rule — a socket that learned about a
    conversation the list endpoint would have filtered out is a disclosure, and
    two copies of the rule is how that happens.
    """
    if not collaborators:
        return True
    if not agent_user_id:
        return True
    return any(c.get("user_uuid") == agent_user_id for c in collaborators)
