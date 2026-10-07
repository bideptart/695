import uuid
from sqlalchemy import Column, BigInteger, Integer, String, Boolean, DateTime, JSON, func
from app.config.database import Base

ADMIN_ROLES = ("owner", "admin", "viewer")


class AdminUser(Base):
    """A Captain admin console login. Separate from platform users and superadmins."""

    __tablename__ = "captain_admin_users"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    uuid = Column(String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    email = Column(String(255), unique=True, nullable=False)
    name = Column(String(255), nullable=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="admin")
    is_active = Column(Boolean, nullable=False, default=True)
    # Bumped on password change or deactivation so older tokens stop working.
    token_version = Column(Integer, nullable=False, default=0)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    def to_dict(self) -> dict:
        return {
            "uuid": self.uuid,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "is_active": bool(self.is_active),
            "last_login_at": self.last_login_at.isoformat() if self.last_login_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class AdminAudit(Base):
    __tablename__ = "captain_admin_audit"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    admin_uuid = Column(String(36), nullable=True)
    admin_email = Column(String(255), nullable=True)
    action = Column(String(64), nullable=False)
    target_type = Column(String(32), nullable=True)
    target_id = Column(String(64), nullable=True)
    company_uuid = Column(String(36), nullable=True)
    detail = Column(JSON, nullable=True)
    ip = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "admin_email": self.admin_email,
            "action": self.action,
            "target_type": self.target_type,
            "target_id": self.target_id,
            "company_uuid": self.company_uuid,
            "detail": self.detail or {},
            "ip": self.ip,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
