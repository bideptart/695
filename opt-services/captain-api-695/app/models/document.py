from sqlalchemy import Column, String, Text, BigInteger, Integer, DateTime, JSON, func, UniqueConstraint
from app.config.database import Base


class Document(Base):
    __tablename__ = "captain_documents"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    assistant_id = Column(BigInteger, nullable=False, index=True)
    name = Column(String(255), nullable=True)
    external_link = Column(String(2048), nullable=False)
    content = Column(Text, nullable=True)
    # status: 0=pending, 1=processing, 2=available, 3=failed
    status = Column(Integer, nullable=False, default=0)
    # sync_status: 0=syncing, 1=synced, 2=failed
    sync_status = Column(Integer, nullable=True)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    last_sync_attempted_at = Column(DateTime(timezone=True), nullable=True)
    metadata_ = Column("metadata", JSON, nullable=True, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("assistant_id", "external_link", name="uq_document_assistant_link"),
    )

    STATUS_LABELS = {0: "pending", 1: "processing", 2: "available", 3: "failed"}
    SYNC_STATUS_LABELS = {0: "syncing", 1: "synced", 2: "failed"}

    @property
    def status_label(self):
        return self.STATUS_LABELS.get(self.status, "pending")

    @property
    def sync_status_label(self):
        return self.SYNC_STATUS_LABELS.get(self.sync_status) if self.sync_status is not None else None

    @property
    def is_pdf(self):
        return (self.external_link or "").lower().endswith(".pdf") or (
            self.metadata_ or {}
        ).get("is_pdf", False)
