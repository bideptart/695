from sqlalchemy import Column, String, Text, BigInteger, Boolean, DateTime, JSON, func
from app.config.database import Base


class Scenario(Base):
    __tablename__ = "captain_scenarios"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    assistant_id = Column(BigInteger, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    instruction = Column(Text, nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)
    tools = Column(JSON, nullable=True, default=list)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    @property
    def handoff_key(self):
        return f"scenario_{self.id}"

    @property
    def tool_ids(self):
        return [str(t) for t in self.tools] if isinstance(self.tools, list) else []
