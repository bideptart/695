"""Agent-assist Copilot: the call store the console reads back.

The customer-facing voice agent (see routers/voice_internal.py) is a different
feature — that AI talks *to* the customer. These tables back the copilot that
coaches a *human* agent while they are on a call.

Calls are keyed by `sip_call_id` rather than our own id, because that is the
only identifier the console, esl-manager's transcription and the notification
socket all agree on. Everything the worker and the REST endpoints do is a
lookup by that value.
"""
from sqlalchemy import (
    Column, String, Text, BigInteger, Integer, Boolean, DateTime, JSON, Float,
    func, UniqueConstraint,
)
from app.config.database import Base


class CopilotCall(Base):
    """One live or completed call. Created on the first transcript line."""

    __tablename__ = "captain_copilot_calls"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)

    # The SIP call id as it appears on the console session and in the
    # transcript events esl-manager publishes.
    sip_call_id = Column(String(255), nullable=False, unique=True, index=True)

    # Echoed straight back when publishing suggestions: the notification
    # service routes on this, so the worker never has to rebuild a room name.
    socket_id = Column(String(255), nullable=True)

    agent_user_uuid = Column(String(64), nullable=True, index=True)

    # The tenant's FreeSWITCH domain, as esl-manager sends it. Stored because
    # it is the only tenant discriminator on a transcript event, and without
    # it an ingested call cannot be attributed to an account after the fact.
    # See the TODO(tenancy) note in the transcript ingest service.
    domain = Column(String(255), nullable=True, index=True)

    customer_phone = Column(String(32), nullable=True, index=True)
    contact_id = Column(String(64), nullable=True)
    direction = Column(String(16), nullable=True)          # inbound | outbound
    queue_name = Column(String(255), nullable=True)
    campaign_name = Column(String(255), nullable=True)

    started_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    ended_at = Column(DateTime(timezone=True), nullable=True)

    # Written by the recap endpoint so a second open of the Summary tab is a
    # read rather than another model call.
    recap = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class CopilotTurn(Base):
    """A single line of transcript.

    `seq` orders turns within a call. Transcript events can arrive out of
    order and can be re-sent, so (sip_call_id, external_id) is unique and
    ingestion is an upsert rather than an append.
    """

    __tablename__ = "captain_copilot_turns"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    sip_call_id = Column(String(255), nullable=False, index=True)
    seq = Column(Integer, nullable=False, default=0)

    # esl-manager's transcript id, so a repeated event updates in place.
    external_id = Column(String(255), nullable=True)

    speaker = Column(String(16), nullable=False)           # agent | customer | system
    speaker_name = Column(String(255), nullable=True)
    text = Column(Text, nullable=False)

    # Kept because the transcript and any suggested phrasing must stay in the
    # caller's language, while coaching notes come back in the agent's.
    language = Column(String(16), nullable=True)

    spoken_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("sip_call_id", "external_id", name="uq_copilot_turn_external"),
    )


class CopilotSuggestion(Base):
    """A card the worker produced, plus the agent's verdict on it.

    Stored rather than only pushed so that the thumbs up/down is a durable
    training signal, and so reopening a call shows what was suggested.
    """

    __tablename__ = "captain_copilot_suggestions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_uuid = Column(String(36), nullable=False, index=True)
    sip_call_id = Column(String(255), nullable=False, index=True)

    # The id the console de-duplicates on: a refined card replaces its draft.
    suggestion_key = Column(String(255), nullable=False)

    # Fixed by the console's CopilotCard type.
    kind = Column(String(32), nullable=False)              # context|lookup|billing|risk|compliance
    level = Column(String(16), nullable=True)              # crit | warn | null
    title = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    cites = Column(JSON, nullable=True, default=list)      # [[label, href], ...]
    confidence = Column(Float, nullable=True)

    # The "say this next" line, in the caller's language.
    say_next_text = Column(Text, nullable=True)
    say_next_language = Column(String(16), nullable=True)

    # Which transcript turn triggered this, for debugging the worker.
    trigger_seq = Column(Integer, nullable=True)

    vote = Column(String(8), nullable=True)                # up | down | null
    vote_comment = Column(Text, nullable=True)
    voted_at = Column(DateTime(timezone=True), nullable=True)

    delivered = Column(Boolean, nullable=False, default=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("sip_call_id", "suggestion_key", name="uq_copilot_suggestion_key"),
    )
