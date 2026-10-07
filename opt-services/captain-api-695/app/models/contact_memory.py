from sqlalchemy import BigInteger, Column, DateTime, String, Text, func

from app.config.database import Base


class ContactMemory(Base):
    """One remembered fact about a contact, mined from a resolved conversation.

    Kept in its own table rather than in Contact.custom_attributes on purpose:
    that JSON column is already surfaced verbatim into the prompt by the
    separate "Allow access to contact information" checkbox, so storing
    memories there would make each of those two checkboxes leak through the
    other.
    """

    __tablename__ = "captain_contact_memories"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    contact_id = Column(BigInteger, nullable=False, index=True)
    assistant_id = Column(BigInteger, nullable=True, index=True)
    # The conversation this was learned from, for provenance and so a single
    # conversation is never mined twice.
    conversation_id = Column(BigInteger, nullable=True, index=True)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
