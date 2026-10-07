from sqlalchemy import Column, String, BigInteger, DateTime, func
from app.config.database import Base


class ComposioAppVerificationTool(Base):
    """Which Composio action (by tool slug) can look up a single record's own
    contact details from just an ID — used to verify a customer's identity
    against a Standard/Secure tier record that itself has no email/phone
    field (e.g. a Razorpay order). One row per connected app; not scoped to a
    tenant — which action best serves this purpose for a given third-party
    app doesn't vary per account. Mirrors Chatwoot's ComposioAppVerificationTool.
    """

    __tablename__ = "composio_app_verification_tools"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    app_name = Column(String(255), nullable=False, unique=True, index=True)
    tool_slug = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
