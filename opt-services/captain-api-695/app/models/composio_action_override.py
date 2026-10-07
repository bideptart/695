from sqlalchemy import Column, String, Text, BigInteger, Boolean, DateTime, JSON, func, UniqueConstraint
from app.config.database import Base


class ComposioActionOverride(Base):
    __tablename__ = "captain_composio_action_overrides"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    composio_tool_slug = Column(String(255), nullable=False)
    display_name = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    when_to_use = Column(Text, nullable=True)
    enabled = Column(Boolean, nullable=False, default=True)
    default_parameters = Column(JSON, nullable=True, default=dict)
    hidden_parameters = Column(JSON, nullable=True, default=list)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("company_uuid", "composio_tool_slug", name="uq_composio_override_company_slug"),
    )
