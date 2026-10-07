from sqlalchemy import Column, BigInteger, String, DateTime, JSON, func
from app.config.database import Base


class TemplateSubmission(Base):
    """What a customer typed into an interactive tool template (a lead form, a
    custom form, or a widget's own form). One row per originating message —
    message_id is unique, so re-submitting the same widget updates rather than
    duplicates. tool_kind/tool_title snapshot the tool at submission time so a
    later rename/delete never changes what the answers meant. Mirrors
    Chatwoot's Captain::TemplateSubmission."""

    __tablename__ = "captain_template_submissions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    custom_tool_id = Column(BigInteger, nullable=True, index=True)
    conversation_id = Column(BigInteger, nullable=True, index=True)
    # The assistant message that presented the template — one submission per
    # delivered template, so a second click on the same form updates its row.
    message_id = Column(BigInteger, nullable=True, unique=True, index=True)
    contact_id = Column(BigInteger, nullable=True)
    tool_kind = Column(String(50), nullable=True)
    tool_title = Column(String(255), nullable=True)
    submitted_data = Column(JSON, nullable=True, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
