"""Post-call recap and pre-call context, from the call store.

Two rules run through this file:

1. **Measured beats guessed.** Talk ratio, duration and turn counts come out
   of the stored turns and are exact. Only the prose (why they called, what
   happened, what to do next) needs a model.
2. **No key, no invention.** If OPENAI_API_KEY is unset or the call fails, the
   prose comes back empty rather than fabricated. The console keeps its own
   fallback for empty sections, so a quiet backend degrades the panel instead
   of lying in it.

That split is also what lets these endpoints be tested with nothing but
seeded transcript rows.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models import CopilotCall, CopilotTurn
from app.services.copilot.ids import normalize_sip_call_id
from app.services.copilot.safe_html import strong, text as esc

logger = logging.getLogger(__name__)

# Anything shorter is not a real call; summarising it would be noise.
MIN_TURNS_FOR_PROSE = 4
# Keep the prompt bounded — a long call must not become an unbounded request.
MAX_PROSE_TURNS = 120

# Stored inside the cached recap, never returned: how many turns the prose was
# written from, so a recap written before the last lines arrived is recomputed
# rather than kept forever.
CACHED_TURN_COUNT_KEY = "_turns_at_write"

RECAP_SYSTEM_PROMPT = (
    "You summarise a finished customer-support phone call for the agent who "
    "handled it. Be specific and factual; use only what the transcript shows. "
    "Never invent account details, amounts or dates. If the transcript does "
    "not support a field, return an empty string or an empty list for it.\n\n"
    "Reply with JSON only, in this exact shape:\n"
    "{\n"
    '  "reason": "one sentence on why they called",\n'
    '  "happened": "two or three sentences on how the call went",\n'
    '  "outcome": [{"label": "short phrase", "tone": "pos|warn|neg"}],\n'
    '  "outcomeNote": "one sentence qualifying the outcome",\n'
    '  "actions": [{"text": "what must be done", "owner": "who \\u00b7 when"}]\n'
    "}"
)


def _is_llm_available() -> bool:
    key = str(settings.openai_api_key or "").strip()
    # The local .env ships a placeholder; treat it as absent rather than
    # firing a request that will only 401.
    return bool(key) and not key.startswith("sk-placeholder")


def get_turns(db: Session, sip_call_id: str) -> list[CopilotTurn]:
    return (
        db.query(CopilotTurn)
        .filter(CopilotTurn.sip_call_id == sip_call_id)
        .order_by(CopilotTurn.seq.asc())
        .all()
    )


def transcript_text(turns: list[CopilotTurn], limit: int = MAX_PROSE_TURNS) -> str:
    recent = turns[-limit:]
    lines = []
    for t in recent:
        if t.speaker == "system":
            continue
        who = "Agent" if t.speaker == "agent" else "Customer"
        lines.append(f"{who}: {(t.text or '').strip()}")
    return "\n".join(lines)


def compute_stats(call: CopilotCall, turns: list[CopilotTurn]) -> list[dict]:
    """Exact, measured figures only — each is countable from the stored turns.

    Deliberately omits the things the design shows but the platform cannot
    measure (CSAT, auto-QA, sentiment): there is no model for them, and a
    made-up score next to real ones would be indistinguishable.
    """
    def words(t: CopilotTurn) -> int:
        return len((t.text or "").split())

    agent_words = sum(words(t) for t in turns if t.speaker == "agent")
    customer_words = sum(words(t) for t in turns if t.speaker == "customer")
    total = agent_words + customer_words

    stats: list[dict] = []

    if total:
        stats.append({
            "k": "Talk ratio",
            "v": f"You {round(agent_words / total * 100)}% · "
                 f"Customer {round(customer_words / total * 100)}%",
        })

    stats.append({"k": "Turns", "v": str(len([t for t in turns if t.speaker != "system"]))})

    if call.ended_at and call.started_at:
        secs = int((call.ended_at - call.started_at).total_seconds())
        stats.append({"k": "Duration", "v": f"{secs // 60}m {secs % 60}s"})

    return stats


def _llm_prose(transcript: str) -> dict:
    from openai import OpenAI

    client = OpenAI(api_key=settings.openai_api_key)
    response = client.chat.completions.create(
        model=settings.openai_chat_model,
        messages=[
            {"role": "system", "content": RECAP_SYSTEM_PROMPT},
            {"role": "user", "content": f"Transcript:\n\n{transcript}"},
        ],
        temperature=0.2,
        response_format={"type": "json_object"},
    )
    return json.loads(response.choices[0].message.content or "{}")


def build_recap(
    db: Session, sip_call_id: str, company_uuid: str, refresh: bool = False
) -> dict:
    """Assemble the Summary tab's payload.

    Cached on the call row: reopening the tab should be a read, not another
    model call. `refresh=True` recomputes.

    Scoped to `company_uuid`: a call id is a random FreeSWITCH string, but it is
    not a secret, and it must not be usable to read another tenant's call.
    """
    sip_call_id = normalize_sip_call_id(sip_call_id)
    call = (
        db.query(CopilotCall)
        .filter(
            CopilotCall.sip_call_id == sip_call_id,
            CopilotCall.company_uuid == company_uuid,
        )
        .first()
    )
    if not call:
        return {"reason": "", "happened": "", "outcome": [], "outcomeNote": "",
                "actions": [], "stats": [], "source": "empty"}

    turns = get_turns(db, sip_call_id)
    stats = compute_stats(call, turns)

    if call.recap and not refresh:
        cached = dict(call.recap)
        # The cache is keyed on how much of the call it was written from. The
        # console asks for a recap the moment a call flips to wrap-up, and the
        # last lines of a transcript can land a beat after that — or be re-sent
        # corrected. Without this check the first, partial recap would be the
        # permanent one, with nothing to indicate it was written early.
        if cached.pop(CACHED_TURN_COUNT_KEY, None) == len(turns):
            cached["stats"] = stats      # always the live measurement
            cached["source"] = "cached"
            return cached

    prose: dict[str, Any] = {}
    source = "measured"

    if len(turns) >= MIN_TURNS_FOR_PROSE and _is_llm_available():
        try:
            prose = _llm_prose(transcript_text(turns))
            source = "live"
        except Exception:
            logger.exception("copilot recap: model call failed for %s", sip_call_id)
            prose = {}

    recap = {
        "reason": str(prose.get("reason") or ""),
        "happened": str(prose.get("happened") or ""),
        "outcome": prose.get("outcome") or [],
        "outcomeNote": str(prose.get("outcomeNote") or ""),
        "actions": prose.get("actions") or [],
    }

    # Only persist a recap worth caching, and record how much of the call it
    # was written from so a later request can tell it is out of date.
    if source == "live":
        call.recap = {**recap, CACHED_TURN_COUNT_KEY: len(turns)}
        db.commit()

    recap["stats"] = stats
    recap["source"] = source
    return recap


def _stamp_customer_phone(
    db: Session, sip_call_id: str, phone: str, company_uuid: str
) -> None:
    """Record the caller's number on the current call, if it is not set yet.

    Only ever fills a blank. The console asks for context at the start of every
    call, so this runs repeatedly for the same row; overwriting would let a
    later, worse value (a blank-turned-placeholder, a transferred leg) replace
    a good one.

    A missing call row is normal and not an error: context can be requested
    before the first transcript line has arrived, and the number will be
    stamped on the next request.
    """
    if not sip_call_id or not phone:
        return

    call = (
        db.query(CopilotCall)
        .filter(
            CopilotCall.sip_call_id == sip_call_id,
            CopilotCall.company_uuid == company_uuid,
        )
        .first()
    )
    if call and not (call.customer_phone or "").strip():
        call.customer_phone = phone
        db.commit()
        logger.info(
            "copilot: stamped customer_phone on sip_call_id=%s", sip_call_id
        )


def build_context(
    db: Session,
    company_uuid: str,
    sip_call_id: str = "",
    phone: str = "",
    contact_id: str = "",
) -> dict:
    """Pre-call context: what our own call store knows about this caller.

    This is the row the console cannot fill itself — `buildBrief()` marks
    "Why they are probably calling" as `Not connected` because it needs a
    summary of prior interactions. Everything else in the brief (who is on
    the line, how the call arrived) the console already knows from the live
    session and knows better than we do, so it is not returned here: the
    frontend merges by key and keeps its own live rows.

    Per the agreed design, prior conversations are read from this call store
    at request time and are never ingested into the assistant's knowledge
    base.

    This is also where a call row learns the customer's number. A transcript
    event carries no phone number, so ingestion cannot set one; the console
    does know it (`session.remoteNumber`) and sends it here. Stamping it on the
    current call is therefore what makes the *next* call from that number find
    this one. Without the stamp this lookup can only ever return "no earlier
    calls", however many there were.
    """
    sip_call_id = normalize_sip_call_id(sip_call_id)
    phone = str(phone or "").strip()
    brief: list[dict] = []
    facts: dict[str, str] = {}

    if not phone:
        return {"brief": brief, "facts": facts}

    _stamp_customer_phone(db, sip_call_id, phone, company_uuid)

    since = datetime.now(timezone.utc) - timedelta(days=90)
    prior = (
        db.query(CopilotCall)
        .filter(
            CopilotCall.company_uuid == company_uuid,
            CopilotCall.customer_phone == phone,
            CopilotCall.sip_call_id != sip_call_id,
            CopilotCall.started_at >= since,
        )
        .order_by(CopilotCall.started_at.desc())
        .limit(10)
        .all()
    )

    if not prior:
        brief.append({
            "k": "Why they are probably calling",
            "v": "No earlier calls from this number in the last 90 days.",
            "src": "Call store · live",
            "source": "live",
        })
        facts["Prior calls (90d)"] = "0"
        return {"brief": brief, "facts": facts}

    facts["Prior calls (90d)"] = str(len(prior))
    last = prior[0]
    facts["Last call"] = last.started_at.strftime("%d %b %Y")

    # Prefer the previous call's own recap reason — it is the most direct
    # answer, and it was already summarised when that call ended.
    last_reason = ""
    if isinstance(last.recap, dict):
        last_reason = str(last.recap.get("reason") or "").strip()

    # `v` is injected as HTML by the console, and `last_reason` is a model's
    # summary of what a caller said — so it is escaped, and the emphasis is
    # ours. See services/copilot/safe_html.py.
    if last_reason:
        value = (
            f"{len(prior)} earlier call(s) in 90 days. "
            f"The last, on {strong(facts['Last call'])}, was about: "
            f"{esc(last_reason)}"
        )
    else:
        value = (
            f"{len(prior)} earlier call(s) in 90 days, the last on "
            f"{strong(facts['Last call'])}. No summary was stored for it — the "
            f"History and Notes tabs hold the detail."
        )

    brief.append({
        "k": "Why they are probably calling",
        "v": value,
        "src": "Call store · live",
        "source": "live",
    })
    return {"brief": brief, "facts": facts}
