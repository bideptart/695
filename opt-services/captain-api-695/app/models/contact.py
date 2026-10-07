from sqlalchemy import Column, BigInteger, String, Text, DateTime, JSON, func
from app.config.database import Base


class Contact(Base):
    """A known visitor identity for an inbox. Created when the host website
    calls ``setUser`` with an ``external_id``. Conversations are linked to
    the contact via ``captain_conversations.contact_id``."""

    __tablename__ = "captain_contacts"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    inbox_id = Column(BigInteger, nullable=False, index=True)
    external_id = Column(String(255), nullable=False, index=True)
    name = Column(String(255), nullable=True)
    email = Column(String(255), nullable=True)
    phone_number = Column(String(255), nullable=True)
    avatar_url = Column(Text, nullable=True)
    custom_attributes = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "external_id": self.external_id,
            "name": self.name,
            "email": self.email,
            "phone_number": self.phone_number,
            "avatar_url": self.avatar_url,
            "custom_attributes": self.custom_attributes or {},
        }
