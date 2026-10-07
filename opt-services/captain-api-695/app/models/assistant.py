import uuid
from sqlalchemy import Column, String, Text, BigInteger, JSON, DateTime, Boolean, func
from app.config.database import Base


class Assistant(Base):
    __tablename__ = "captain_assistants"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    uuid = Column(String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    company_uuid = Column(String(36), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    config = Column(JSON, nullable=False, default=dict)
    guardrails = Column(JSON, nullable=True)
    response_guidelines = Column(JSON, nullable=True)
    # Set only from the Captain admin console; tenants cannot clear it.
    admin_suspended = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    @property
    def composio_entity_id(self):
        return f"assistant_{self.uuid}"
