from sqlalchemy import Column, BigInteger, Boolean, String, Integer, Text, JSON, DateTime, func
from app.config.database import Base


class VoiceCallLog(Base):
    __tablename__ = "captain_voice_call_logs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    captain_assistant_id = Column(BigInteger, nullable=True, index=True)
    voice_channel_id = Column(BigInteger, nullable=True, index=True)
    conversation_id = Column(String(128), nullable=True, index=True)
    call_sid = Column(String(128), nullable=True, index=True)
    from_number = Column(String(64), nullable=True)
    to_number = Column(String(64), nullable=True)
    duration_seconds = Column(Integer, default=0, nullable=False)
    recording_url = Column(Text, nullable=True)
    transcript = Column(JSON, nullable=True)
    outcome = Column(String(32), default="resolved", nullable=False)
    summary = Column(Text, nullable=True)
    # Billing. A closed call is billable when a real exchange happened and a
    # skill ran; it is then charged once, for every minute it lasted, through
    # default-api. Nothing is deducted while the call is still running.
    skill_used = Column(Boolean, default=False, nullable=False)
    billed_minutes = Column(Integer, default=0, nullable=False)
    billing_status = Column(String(32), nullable=True)
    started_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
