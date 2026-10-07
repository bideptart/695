from sqlalchemy.orm import Session

from app.models.contact_memory import ContactMemory

# How many remembered facts reach the prompt. Memories accumulate for the life
# of a contact, and every one read here lands in every system prompt for that
# contact — so an unbounded read would quietly degrade replies for exactly the
# customers who talk to you most. Newest first, because a later fact supersedes
# an earlier one ("moved to the Pro plan").
MEMORY_READ_LIMIT = 20


def get_contact_memories(
    db: Session,
    company_uuid: str,
    contact_id,
    limit: int = MEMORY_READ_LIMIT,
) -> list[str]:
    """The most recent remembered facts about one contact, newest first.

    company_uuid is required, not optional: contact_id is a global integer, and
    filtering on it alone would be the same tenant-boundary mistake that let
    FAQs cross companies.
    """
    if not company_uuid or not contact_id:
        return []
    try:
        contact_id = int(contact_id)
    except (TypeError, ValueError):
        return []
    rows = (
        db.query(ContactMemory.content)
        .filter(
            ContactMemory.company_uuid == company_uuid,
            ContactMemory.contact_id == contact_id,
        )
        .order_by(ContactMemory.created_at.desc())
        .limit(limit)
        .all()
    )
    return [c for (c,) in rows if c]
