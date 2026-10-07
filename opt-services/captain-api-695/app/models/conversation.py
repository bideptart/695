from sqlalchemy import Column, BigInteger, Integer, String, Text, DateTime, JSON, Boolean, func
from app.config.database import Base


class Conversation(Base):
    """One visitor's chat thread against a Website-channel inbox (or, for a
    legacy per-assistant embed with no Inbox row, directly against an
    assistant). Identified by `session_key` — an id the widget generates once
    and keeps in localStorage, so the same browser reopening the widget later
    continues the same thread instead of starting a new one."""

    __tablename__ = "captain_conversations"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    inbox_id = Column(BigInteger, nullable=True, index=True)
    captain_assistant_id = Column(BigInteger, nullable=True, index=True)
    contact_id = Column(BigInteger, nullable=True, index=True)
    session_key = Column(String(64), nullable=False, index=True)
    visitor_name = Column(String(255), nullable=True)
    visitor_email = Column(String(255), nullable=True)
    page_url = Column(Text, nullable=True)
    owner = Column(String(10), nullable=False, default="ai")
    # "open" or "resolved" — an agent (or the visitor, via "End conversation")
    # can resolve a thread; gates whether new visitor messages are accepted,
    # per the inbox's `allow_messages_after_resolved` setting.
    status = Column(String(10), nullable=False, default="open")
    # Set at conversation creation when the inbox has auto-assignment on, or
    # at handoff if the thread was still unassigned — round robin over the
    # inbox's collaborator agents. Denormalized name so the list view doesn't
    # need a users join.
    assigned_agent_uuid = Column(String(64), nullable=True, index=True)
    assigned_agent_name = Column(String(255), nullable=True)
    csat_rating = Column(Integer, nullable=True)
    csat_feedback = Column(Text, nullable=True)
    # None = no priority; otherwise low | medium | high | urgent (Chatwoot parity)
    priority = Column(String(10), nullable=True)
    labels = Column(JSON, nullable=False, default=list, server_default="[]")
    snoozed_until = Column(DateTime(timezone=True), nullable=True)
    blocked = Column(Boolean, nullable=False, default=False, server_default="false")
    last_message_snippet = Column(Text, nullable=True)
    last_message_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    def to_summary_dict(self) -> dict:
        return {
            "id": str(self.id),
            "contact_id": str(self.contact_id) if self.contact_id else None,
            "visitor_name": self.visitor_name,
            "visitor_email": self.visitor_email,
            "page_url": self.page_url,
            "owner": self.owner,
            "status": self.status,
            "assigned_agent_uuid": self.assigned_agent_uuid,
            "assigned_agent_name": self.assigned_agent_name,
            "csat_rating": self.csat_rating,
            "csat_feedback": self.csat_feedback,
            "priority": self.priority,
            "labels": self.labels if isinstance(self.labels, list) else [],
            "snoozed_until": self.snoozed_until.isoformat() if self.snoozed_until else None,
            "blocked": bool(self.blocked),
            "last_message": self.last_message_snippet,
            "last_message_at": self.last_message_at.isoformat() if self.last_message_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
