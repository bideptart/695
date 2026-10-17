"""Analytics logs: what Captain did, written as it happens.

Before these tables, three things the Analytics pages ask about were never
stored anywhere:

* which tools an AI reply ran, whether they worked and how long they took
  (the orchestrator kept a trace in memory and dropped it after the reply);
* whether the knowledge base had anything close to what the customer asked
  (FAQ search always returns its nearest rows, however far away they are);
* who used Copilot, for what, and whether it answered.

Each row is one event, keyed by company like every other Captain table, so
the reports can only ever read the caller's own company. Rows start on the day
the kit was installed; nothing before that can be reconstructed.
"""
from sqlalchemy import Column, BigInteger, Boolean, DateTime, Float, Index, Integer, JSON, String, Text, func

from app.config.database import Base


class AiTurnLog(Base):
    """One AI reply to a customer (website chat) or one knowledge search on a voice call."""

    __tablename__ = "captain_ai_turn_logs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False)
    assistant_id = Column(BigInteger, nullable=True)
    channel = Column(String(16), nullable=False)            # website | voice
    conversation_id = Column(String(64), nullable=True)     # chat conversation id, or voice call log id
    # What the customer asked (chat) or what the voice agent searched for.
    # Truncated: enough to group and read, not a second transcript.
    question = Column(Text, nullable=True)
    question_key = Column(String(255), nullable=True)       # lower-cased, punctuation stripped, for grouping
    # Nearest approved FAQ to the customer's message (cosine distance), and
    # whether that check ran at all (no embedding = not checked, never counted).
    kb_checked = Column(Boolean, nullable=False, default=False)
    kb_best_distance = Column(Float, nullable=True)
    # faq_lookup calls the model made this turn, and the nearest FAQ any of them found.
    lookup_count = Column(Integer, nullable=False, default=0)
    lookup_best_distance = Column(Float, nullable=True)
    faq_ids = Column(JSON(none_as_null=True), nullable=True)                   # FAQs close enough to have been used
    handoff = Column(Boolean, nullable=False, default=False)
    termination_reason = Column(String(32), nullable=True)  # completed | handoff | timeout | limit_reached | max_turns | error
    handoff_reason = Column(String(255), nullable=True)
    tool_calls = Column(Integer, nullable=False, default=0)
    tool_failures = Column(Integer, nullable=False, default=0)
    latency_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (Index("ix_captain_ai_turn_logs_company_created", "company_uuid", "created_at"),)


class AiToolCallLog(Base):
    """One tool the AI ran, in chat or on a voice call."""

    __tablename__ = "captain_ai_tool_call_logs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False)
    assistant_id = Column(BigInteger, nullable=True)
    channel = Column(String(16), nullable=False)            # website | voice
    conversation_id = Column(String(64), nullable=True)
    tool_name = Column(String(128), nullable=False)
    tool_kind = Column(String(16), nullable=False)          # builtin | custom | app
    app = Column(String(64), nullable=True)                 # connected app, for app tools
    ok = Column(Boolean, nullable=False)
    latency_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (Index("ix_captain_ai_tool_call_logs_company_created", "company_uuid", "created_at"),)


class CopilotUsageLog(Base):
    """One Copilot request by a person: suggested replies, summary, ask, recap, chat."""

    __tablename__ = "captain_copilot_usage_logs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False)
    user_uuid = Column(String(64), nullable=True)
    action = Column(String(32), nullable=False)
    surface = Column(String(16), nullable=False)            # inbox | phone | admin
    ok = Column(Boolean, nullable=False)
    status_code = Column(Integer, nullable=True)
    latency_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        Index("ix_captain_copilot_usage_logs_company_created", "company_uuid", "created_at"),
        Index("ix_captain_copilot_usage_logs_company_user", "company_uuid", "user_uuid"),
    )
