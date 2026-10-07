from sqlalchemy import Column, BigInteger, String, Boolean, DateTime, func, UniqueConstraint
from app.config.database import Base


class VoiceChannel(Base):
    __tablename__ = "captain_voice_channels"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    captain_assistant_id = Column(BigInteger, nullable=False, index=True)
    phone_number = Column(String(64), nullable=False, index=True)
    label = Column(String(255), nullable=True)
    did_uuid = Column(String(64), nullable=True)
    transfer_number = Column(String(64), nullable=True)
    enabled = Column(Boolean, nullable=False, default=True)
    livekit_sip_trunk_id = Column(String(64), nullable=True)
    livekit_sip_dispatch_rule_id = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("company_uuid", "phone_number", name="uq_captain_voice_channel_company_phone"),
    )
