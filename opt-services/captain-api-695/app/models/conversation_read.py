from sqlalchemy import BigInteger, Column, DateTime, String, UniqueConstraint, func

from app.config.database import Base


class ConversationRead(Base):
    """When this agent last opened a conversation.

    Unread is per agent, not per conversation: two collaborators looking at the
    same thread must not clear each other's badges. Opening the thread (the
    messages fetch, or an explicit mark-read) writes a row; visitor messages
    after `last_read_at` are what the sidebar counts.
    """

    __tablename__ = "captain_conversation_reads"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    conversation_id = Column(BigInteger, nullable=False, index=True)
    agent_user_uuid = Column(String(64), nullable=False, index=True)
    last_read_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    __table_args__ = (
        UniqueConstraint(
            "conversation_id",
            "agent_user_uuid",
            name="uq_captain_conversation_reads_convo_agent",
        ),
    )
