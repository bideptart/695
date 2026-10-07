"""Turn an esl-manager transcript event into rows in the call store.

Kept free of NATS on purpose: the worker owns the transport, this owns the
meaning. That way ingestion can be tested by handing it a dict, with no bus
and no phone call.

The event we receive is what esl-manager publishes to `socket.emitRoom`:

    { "socketId": "1000mydomain.com",
      "emitter":  "transcript",
      "payload":  { "id": ..., "speaker": ..., "speakerDetails": {...},
                    "msg": "...", "sipCallId": "...", "mode": "transcript",
                    "user": "1000", "domain": "...", "start_time": ... } }
"""
from __future__ import annotations

import logging
from typing import Any, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import CopilotCall, CopilotTurn
from app.services.copilot.ids import normalize_sip_call_id

logger = logging.getLogger(__name__)

# esl-manager's transcript events all carry this emitter.
TRANSCRIPT_EMITTER = "transcript"


def classify_speaker(payload: dict) -> str:
    """Mirror the console's own rule (copilot-adapter.ts `toConsoleTurns`).

    Deliberately identical so a turn is attributed the same way on both
    sides — if these ever disagree, talk-ratio and coaching would be scored
    against the wrong person.
    """
    details = payload.get("speakerDetails") or {}
    role = str(details.get("role") or "").strip().lower()
    mode = str(payload.get("mode") or "").strip().lower()
    speaker_raw = str(payload.get("speaker") or "").strip().lower()

    if mode == "summary" or role == "summary" or speaker_raw == "summary":
        return "system"
    if role == "agent":
        return "agent"
    return "customer"


def extract_sip_call_id(event: dict) -> str:
    payload = event.get("payload") or {}
    return normalize_sip_call_id(payload.get("sipCallId"))


def is_transcript_event(event: dict) -> bool:
    """True for the events we care about, cheaply.

    The worker subscribes to the whole `socket.*` subject because that is what
    esl-manager publishes on, so most messages are not ours.
    """
    if str(event.get("emitter") or "").strip().lower() != TRANSCRIPT_EMITTER:
        return False
    payload = event.get("payload") or {}
    # A line with no text (or no call to attach it to) is not worth a row.
    return bool(str(payload.get("sipCallId") or "").strip()) and bool(
        str(payload.get("msg") or "").strip()
    )


def latest_seq(db: Session, sip_call_id: str) -> int:
    """The highest turn number stored for this call, or -1 if there are none.

    Used for pacing rather than the seq of the turn just written, because
    ingestion is an upsert: a line re-sent as speech recognition firms up
    returns its *original* turn, carrying an old seq. Pacing on that would run
    backwards — the corrected line would look like no progress, and would drag
    the pacer's high-water mark back with it, stalling the brain for the next
    few genuinely new turns.
    """
    return (
        db.query(func.coalesce(func.max(CopilotTurn.seq), -1))
        .filter(CopilotTurn.sip_call_id == sip_call_id)
        .scalar()
    )


def _get_or_create_call(
    db: Session, sip_call_id: str, event: dict, company_uuid: str
) -> CopilotCall:
    call = db.query(CopilotCall).filter_by(sip_call_id=sip_call_id).first()
    if call:
        # socketId is how suggestions get routed back to this agent's screen.
        # It can arrive on a later event than the first, so keep it fresh.
        socket_id = str(event.get("socketId") or "").strip()
        if socket_id and call.socket_id != socket_id:
            call.socket_id = socket_id
        return call

    payload = event.get("payload") or {}
    call = CopilotCall(
        company_uuid=company_uuid,
        sip_call_id=sip_call_id,
        socket_id=str(event.get("socketId") or "").strip() or None,
        agent_user_uuid=str(payload.get("user") or "").strip() or None,
        domain=str(payload.get("domain") or "").strip() or None,
    )
    db.add(call)
    db.flush()
    logger.info("copilot: opened call store for sip_call_id=%s", sip_call_id)
    return call


def ingest_transcript_event(
    db: Session, event: dict, company_uuid: str
) -> Optional[CopilotTurn]:
    """Persist one transcript line. Returns the row, or None if not ours.

    Idempotent: esl-manager can re-send a line as speech recognition firms up,
    so an event with a known external id updates that row in place instead of
    appending a duplicate.

    The company is resolved from the event's `domain` by the worker and passed
    in; a line whose tenant cannot be established is not stored at all. This
    used to default to account 1 for every tenant, which made the per-account
    filtering on the read side compare one constant with another.
    """
    if not is_transcript_event(event):
        return None

    payload: dict[str, Any] = event.get("payload") or {}
    sip_call_id = extract_sip_call_id(event)
    external_id = str(payload.get("id") or "").strip() or None
    text = str(payload.get("msg") or "").strip()

    call = _get_or_create_call(db, sip_call_id, event, company_uuid)

    existing = None
    if external_id:
        existing = (
            db.query(CopilotTurn)
            .filter_by(sip_call_id=sip_call_id, external_id=external_id)
            .first()
        )

    if existing:
        existing.text = text
        existing.speaker = classify_speaker(payload)
        db.commit()
        return existing

    # seq orders turns within the call; events can arrive out of order, so it
    # is assigned here rather than trusted from the event.
    next_seq = (
        db.query(func.coalesce(func.max(CopilotTurn.seq), -1))
        .filter(CopilotTurn.sip_call_id == sip_call_id)
        .scalar()
        + 1
    )

    details = payload.get("speakerDetails") or {}
    turn = CopilotTurn(
        sip_call_id=sip_call_id,
        seq=next_seq,
        external_id=external_id,
        speaker=classify_speaker(payload),
        speaker_name=str(details.get("name") or payload.get("speaker") or "").strip()
        or None,
        text=text,
        language=str(payload.get("language") or "").strip() or None,
    )
    db.add(turn)
    call.updated_at = func.now()
    db.commit()
    return turn
