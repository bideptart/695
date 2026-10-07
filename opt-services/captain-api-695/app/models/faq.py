from sqlalchemy import Column, String, Text, BigInteger, Integer, Boolean, DateTime, func
from pgvector.sqlalchemy import Vector
from app.config.database import Base


class FAQ(Base):
    __tablename__ = "captain_assistant_responses"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    assistant_id = Column(BigInteger, nullable=False, index=True)
    documentable_id = Column(BigInteger, nullable=True)
    documentable_type = Column(String(100), nullable=True)
    question = Column(String(1000), nullable=False)
    answer = Column(Text, nullable=False)
    embedding = Column(Vector(1536), nullable=True)
    # status: 0=draft (suggested, not yet approved), 1=approved
    status = Column(Integer, nullable=False, default=1)
    edited = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    STATUS_LABELS = {0: "draft", 1: "approved"}

    @property
    def status_label(self):
        return self.STATUS_LABELS.get(self.status, "draft")
