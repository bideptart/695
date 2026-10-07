from sqlalchemy import Column, BigInteger, String, Text, DateTime, JSON, func
from app.config.database import Base


class Message(Base):
    __tablename__ = "captain_messages"

    # message_type values:
    #   'text'     — a real chat message (visitor / assistant / agent). The only
    #                type the embedded widget is ever allowed to see.
    #   'note'     — an agent-only private note. Never sent to the visitor.
    #   'activity' — a system event line ("Conversation was marked resolved by X").
    PUBLIC_TYPES = ("text",)

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    conversation_id = Column(BigInteger, nullable=False, index=True)
    # 'visitor' (widget end user), 'assistant' (Captain AI reply), 'agent' (human
    # takeover reply), 'note' (agent private note), 'activity' (system event)
    role = Column(String(10), nullable=False)
    content = Column(Text, nullable=False)
    message_type = Column(String(12), nullable=False, server_default="text", default="text")
    # Who wrote the note / performed the action — for dashboard display only.
    author_name = Column(String(255), nullable=True)
    # A lead/form/button/widget action's rendered template, presented as its own
    # message right after the assistant's text reply. content_type is one of
    # 'widget' (full schema/layout tree), 'cards' (button kind), or 'form' (plain
    # lead/form fields) — null for an ordinary text message.
    content_type = Column(String(20), nullable=True)
    content_attributes = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)

    def to_dict(self) -> dict:
        out = {
            "id": str(self.id),
            "role": self.role,
            "content": self.content,
            "message_type": self.message_type or "text",
            "author_name": self.author_name,
            "created_at": self.created_at.isoformat(),
        }
        if self.content_type:
            out["content_type"] = self.content_type
            out["content_attributes"] = self.content_attributes or {}
        return out
