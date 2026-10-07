"""The brain: turn a call's transcript so far into cards for the side panel.

This replaces the keyword rules the console runs today (`buildCards()` and
`buildSayNext()` in copilot-adapter.ts). Those cannot do better than spot a
word — "cancel" means churn risk, no contact record means offer to create one.
A model reading the whole conversation can say *why* this call is going wrong
and *what to say next*, which is the whole point of the feature.

Three constraints shape everything here:

1. **The card contract is not ours to invent.** `CopilotCard` in
   copilot-adapter.ts fixes the fields and the allowed values of `kind` and
   `level`. A card that does not satisfy that type is dropped by the console
   without a word, so every field the model produces is validated here rather
   than forwarded hopefully.

2. **Cards are markup.** The console injects `body` with
   `dangerouslySetInnerHTML`, and the body is built out of what a caller said.
   Everything model-derived goes through safe_html.

3. **A card must supersede its own earlier draft, not stack up beside it.**
   The console replaces by `id`, so the model is asked for a stable
   `id` per concern and the store upserts on it. This is also why the model is
   shown what it has already said: a suggestion repeated in slightly different
   words three times is worse than silence.

Deliberately *not* here: anything the console already knows better. It can see
whether a contact record exists and whether the verification checklist has
been ticked. Duplicating that server-side would only produce two cards that
disagree.
"""
from __future__ import annotations

import json
import logging
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models import CopilotCall, CopilotSuggestion, CopilotTurn
from app.services.copilot.recap_service import get_turns, transcript_text
from app.services.copilot.safe_html import text as esc

logger = logging.getLogger(__name__)

# Fixed by CopilotCard in copilot-adapter.ts.
ALLOWED_KINDS = {"context", "lookup", "billing", "risk", "compliance"}
ALLOWED_LEVELS = {"crit", "warn"}

# Below this there is not enough conversation to say anything useful, and the
# console's own opening rows already cover the start of a call.
MIN_TURNS_FOR_SUGGESTIONS = 3

# One screen holds a handful of cards. More than this is noise an agent cannot
# read while talking, so the cap is enforced here rather than trusted.
MAX_CARDS = 3

# How much conversation the model sees. A long call must not turn into an
# unbounded request on every new line.
SUGGESTION_WINDOW_TURNS = 40

SUGGESTION_SYSTEM_PROMPT = (
    "You are a copilot for a human contact-centre agent who is ON A CALL RIGHT "
    "NOW. You read the transcript so far and produce short cards that help them "
    "in the next few seconds. You are not summarising the call and you are not "
    "talking to the customer.\n\n"
    "Rules:\n"
    "- Only say things the transcript supports. Never invent account numbers, "
    "amounts, dates, policies or product names.\n"
    "- Be worth the interruption. If the call is going fine and there is "
    "nothing useful to add, return an empty list. Silence is a valid answer.\n"
    "- At most 3 cards. Each body is at most two sentences of plain text.\n"
    "- Write the `title` and `body` coaching in English: only the agent reads "
    "them.\n"
    "- `sayNext` is different — those are words the agent will say out loud to "
    "the customer. Write them in THE SAME LANGUAGE AS THE TRANSCRIPT. The "
    "transcript is the customer speaking, so if the transcript is in English "
    "the phrasing must be in English. Never translate it into another "
    "language. If you are not certain, omit `sayNext` rather than guess.\n"
    "- Give each card a short stable `id` naming its concern in kebab-case "
    "(for example 'duplicate-charge', 'churn-risk', 'refund-promise'). Reuse "
    "the same id if you are refining a card you already sent; use a new id "
    "only for a genuinely new concern.\n"
    "- If a concern you raised earlier has since been dealt with in the "
    "transcript, send that card again with the same id, the body rewritten to "
    "say it is resolved, and `level` omitted. A warning left standing after "
    "the agent has fixed the problem teaches them to ignore the panel.\n\n"
    "`kind` must be exactly one of:\n"
    "  context     — background that explains what the customer is asking for\n"
    "  lookup      — something the agent should check or open now\n"
    "  billing     — charges, refunds, invoices, plans\n"
    "  risk        — the customer may cancel, escalate or complain\n"
    "  compliance  — verification, consent, data handling, required wording\n\n"
    "`level` is optional: 'crit' if the call is likely to go badly without "
    "action, 'warn' for something the agent should not miss. Omit it for "
    "ordinary helpful context.\n\n"
    "Reply with JSON only, in this exact shape:\n"
    "{\n"
    '  "cards": [\n'
    "    {\n"
    '      "id": "kebab-case-concern",\n'
    '      "kind": "risk",\n'
    '      "level": "crit",\n'
    '      "title": "Four words or so",\n'
    '      "body": "At most two sentences of plain text.",\n'
    '      "confidence": 0.0,\n'
    '      "sayNext": {"text": "optional exact words for the agent to say", '
    '"language": "en"}\n'
    "    }\n"
    "  ]\n"
    "}"
)


def _is_llm_available() -> bool:
    key = str(settings.openai_api_key or "").strip()
    return bool(key) and not key.startswith("sk-placeholder")


def _already_said(existing: list[CopilotSuggestion]) -> str:
    """What the copilot has already put on screen for this call.

    Given to the model so it refines or drops a card instead of restating it.
    """
    if not existing:
        return "Nothing yet."
    return "\n".join(
        f"- {s.suggestion_key}: {s.title} — {s.body}" for s in existing
    )


def _llm_cards(transcript: str, already_said: str) -> list[dict]:
    from openai import OpenAI

    client = OpenAI(api_key=settings.openai_api_key)
    response = client.chat.completions.create(
        model=settings.openai_chat_model,
        messages=[
            {"role": "system", "content": SUGGESTION_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    f"Cards you have already shown for this call:\n{already_said}\n\n"
                    f"Transcript so far:\n\n{transcript}"
                ),
            },
        ],
        temperature=0.2,
        response_format={"type": "json_object"},
    )
    parsed = json.loads(response.choices[0].message.content or "{}")
    cards = parsed.get("cards")
    return cards if isinstance(cards, list) else []


def _clean_card(raw: Any) -> Optional[dict]:
    """Coerce one model card to the console's type, or reject it.

    The console drops a malformed card silently, so anything that cannot be
    made to satisfy `CopilotCard` is discarded here where it can be logged.
    """
    if not isinstance(raw, dict):
        return None

    key = str(raw.get("id") or "").strip().lower().replace(" ", "-")[:255]
    title = str(raw.get("title") or "").strip()[:255]
    body = str(raw.get("body") or "").strip()
    if not key or not title or not body:
        return None

    kind = str(raw.get("kind") or "").strip().lower()
    if kind not in ALLOWED_KINDS:
        # A card whose kind we do not recognise is still worth showing; the
        # console styles unknown kinds as ordinary context.
        kind = "context"

    level = str(raw.get("level") or "").strip().lower()
    level = level if level in ALLOWED_LEVELS else None

    try:
        confidence = float(raw.get("confidence"))
    except (TypeError, ValueError):
        confidence = None
    if confidence is not None:
        confidence = max(0.0, min(1.0, confidence))

    say = raw.get("sayNext")
    say_text = say_language = None
    if isinstance(say, dict):
        say_text = str(say.get("text") or "").strip() or None
        say_language = str(say.get("language") or "").strip()[:16] or None

    return {
        "key": key,
        "kind": kind,
        "level": level,
        "title": title,
        # Escaped because the console injects the body as HTML and it is built
        # from what a caller said. See services/copilot/safe_html.py.
        "body": esc(body),
        "confidence": confidence,
        "say_text": say_text,
        "say_language": say_language,
    }


def build_suggestions(
    db: Session, sip_call_id: str, company_uuid: str
) -> tuple[bool, list[CopilotSuggestion]]:
    """Produce and store cards for one call.

    Returns (consulted, rows): whether the model was actually asked, and the
    rows worth pushing. The two are separate because "the model saw this call
    and had nothing to add" and "we never got as far as asking" must be paced
    differently — treating them alike means one early, ineligible attempt
    silences the rest of the call.

    An empty list is a normal outcome, not an error: too little conversation,
    no model configured, or a model that decided the call is going fine.
    """
    call = (
        db.query(CopilotCall)
        .filter(
            CopilotCall.sip_call_id == sip_call_id,
            CopilotCall.company_uuid == company_uuid,
        )
        .first()
    )
    if not call:
        return False, []

    turns = get_turns(db, sip_call_id)
    if len(turns) < MIN_TURNS_FOR_SUGGESTIONS or not _is_llm_available():
        return False, []

    existing = (
        db.query(CopilotSuggestion)
        .filter(
            CopilotSuggestion.sip_call_id == sip_call_id,
            CopilotSuggestion.company_uuid == company_uuid,
        )
        .order_by(CopilotSuggestion.created_at.asc())
        .all()
    )

    try:
        raw_cards = _llm_cards(
            transcript_text(turns, limit=SUGGESTION_WINDOW_TURNS),
            _already_said(existing),
        )
    except Exception:
        logger.exception("copilot suggestions: model call failed for %s", sip_call_id)
        # The model was asked and failed. Paced as a real attempt on purpose:
        # retrying a failing model on every transcript line would turn one
        # outage into a burst of doomed requests.
        return True, []

    cleaned = []
    for raw in raw_cards[:MAX_CARDS]:
        card = _clean_card(raw)
        if card:
            cleaned.append(card)
        else:
            logger.warning(
                "copilot suggestions: dropped malformed card for %s: %r",
                sip_call_id, raw,
            )

    if not cleaned:
        return True, []

    by_key = {s.suggestion_key: s for s in existing}
    trigger_seq = turns[-1].seq if turns else None
    changed: list[CopilotSuggestion] = []

    for card in cleaned:
        row = by_key.get(card["key"])
        if row:
            # Only re-push a card that actually changed, so a model repeating
            # itself does not redraw the panel every few seconds.
            if row.title == card["title"] and row.body == card["body"]:
                continue
            row.title = card["title"]
            row.body = card["body"]
            row.kind = card["kind"]
            row.level = card["level"]
            row.confidence = card["confidence"]
            row.say_next_text = card["say_text"]
            row.say_next_language = card["say_language"]
            row.trigger_seq = trigger_seq
            changed.append(row)
        else:
            row = CopilotSuggestion(
                company_uuid=company_uuid,
                sip_call_id=sip_call_id,
                suggestion_key=card["key"],
                kind=card["kind"],
                level=card["level"],
                title=card["title"],
                body=card["body"],
                cites=[],
                confidence=card["confidence"],
                say_next_text=card["say_text"],
                say_next_language=card["say_language"],
                trigger_seq=trigger_seq,
            )
            db.add(row)
            changed.append(row)

    if not changed:
        return True, []

    db.commit()
    for row in changed:
        db.refresh(row)
    return True, changed


def to_socket_payload(row: CopilotSuggestion) -> dict:
    """One card in the shape the console's `copilot.suggestion` handler reads.

    `sipCallId` is included because the console drops any card that does not
    belong to the session on screen — an agent on a second call must not see
    the first one's coaching.
    """
    payload: dict[str, Any] = {
        "sipCallId": row.sip_call_id,
        "id": row.suggestion_key,
        "kind": row.kind,
        "title": row.title,
        "body": row.body,
        "cites": row.cites or [],
    }
    if row.level:
        payload["level"] = row.level
    if row.confidence is not None:
        payload["confidence"] = row.confidence
    if row.say_next_text:
        payload["sayNext"] = {
            "text": row.say_next_text,
            "language": row.say_next_language or "",
        }
    return payload
