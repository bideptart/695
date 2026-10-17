"""Write-side of the Captain analytics logs.

Every function here is best effort by design: a log row that fails to write
must never cost a customer their reply or an agent their Copilot answer. Each
write opens its own short session, so a failed insert can never leave the
caller's session in a broken transaction, and every error is swallowed after a
warning.

What is measured and how:

* Knowledge match. FAQ search always returns its nearest rows, however far away
  they are, so "a row came back" says nothing. The nearest row's cosine distance
  does: it is worked out here from the rows the search already returned (no
  second query, no second embedding call). A match is a distance under
  KB_MATCH_DISTANCE, the same cut-off the inbox's suggested replies already use
  (conversation_assist.MAX_FAQ_DISTANCE: on 17 Sep matches were <= 0.49 and
  unrelated FAQs >= 0.72).
* Tool success. A tool that raised, was not found, or returned the
  `{"successful": false}` envelope counts as failed; anything else as succeeded.
"""
from __future__ import annotations

import json
import logging
import math
import re
import time
from typing import Any, Iterable, Optional

logger = logging.getLogger(__name__)

KB_MATCH_DISTANCE = 0.6
QUESTION_MAX_CHARS = 300
_warned = {"once": False}

CUSTOM_PREFIX = "custom__"
APP_PREFIX = "composio_dynamic_"


# ── helpers ──────────────────────────────────────────────────────────────────

def _session():
    from app.config.database import SessionLocal
    return SessionLocal()


def _write(rows: list) -> None:
    if not rows:
        return
    db = None
    try:
        db = _session()
        db.add_all(rows)
        db.commit()
    except Exception as exc:  # noqa: BLE001
        if not _warned["once"]:
            _warned["once"] = True
            logger.warning("analytics log write failed (further failures are logged at debug): %s", exc)
        else:
            logger.debug("analytics log write failed: %s", exc)
        try:
            if db is not None:
                db.rollback()
        except Exception:  # noqa: BLE001
            pass
    finally:
        if db is not None:
            db.close()


def question_key(text: str) -> str:
    """Group the same question asked in slightly different ways together."""
    t = re.sub(r"\[\[file:[^\]]*\]\]", " ", str(text or ""))
    t = re.sub(r"[^\w\s]", " ", t.lower(), flags=re.UNICODE)
    return re.sub(r"\s+", " ", t).strip()[:255]


def _cosine_distance(a: Iterable[float], b: Iterable[float]) -> Optional[float]:
    try:
        a = [float(x) for x in a]
        b = [float(x) for x in b]
    except Exception:  # noqa: BLE001
        return None
    if not a or len(a) != len(b):
        return None
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if not na or not nb:
        return None
    return 1.0 - dot / (na * nb)


def knowledge_check(embedding, rows) -> dict:
    """Nearest-FAQ distance and the FAQs close enough to count as used.

    `rows` are the FAQ rows a search returned, nearest first; their stored
    embeddings are already loaded, so this costs no extra query.
    """
    best = None
    used = []
    for row in rows or []:
        stored = getattr(row, "embedding", None)
        if stored is None:
            continue
        d = _cosine_distance(embedding, stored)
        if d is None:
            continue
        if best is None or d < best:
            best = d
        if d < KB_MATCH_DISTANCE:
            used.append(int(row.id))
    return {"checked": embedding is not None, "best": best, "faq_ids": used}


def tool_ok(result: Any) -> bool:
    if result is None:
        return False
    text = str(result)
    if text.startswith(("Tool error", "Tool execution failed")) or (text.startswith("Tool '") and text.endswith("not found.")):
        return False
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict) and parsed.get("successful") is False:
            return False
    except Exception:  # noqa: BLE001
        pass
    return True


def classify_tool(name: str) -> tuple[str, str, Optional[str]]:
    """(stored name, kind, app) for a tool name as the model or the voice agent sees it."""
    raw = str(name or "")
    if raw.startswith(CUSTOM_PREFIX):
        raw = raw[len(CUSTOM_PREFIX):]
    if raw.startswith(APP_PREFIX):
        rest = raw[len(APP_PREFIX):]
        return raw[:128], "app", (rest.split("_")[0] or "app")[:64]
    from app.services.agent.tool_registry import BUILTIN_TOOL_CLASSES
    if raw in BUILTIN_TOOL_CLASSES:
        return raw[:128], "builtin", None
    return raw[:128], "custom", None


# ── in-run notes (chat) ──────────────────────────────────────────────────────

def note_tool(context: Optional[dict], name: str, result: Any, started: float) -> None:
    """Remember one tool run on the orchestrator's run context."""
    try:
        if context is None:
            return
        context.setdefault("analytics_tools", []).append(
            {"name": name, "ok": tool_ok(result), "ms": int((time.monotonic() - started) * 1000)}
        )
    except Exception:  # noqa: BLE001
        pass


def note_lookup(context: Optional[dict], embedding, rows) -> None:
    """Remember one faq_lookup the model made, with how close its best match was."""
    try:
        if context is None or embedding is None:
            return
        context.setdefault("analytics_lookups", []).append(knowledge_check(embedding, rows))
    except Exception:  # noqa: BLE001
        pass


def record_chat_turn(orch, context: dict, result: dict, question: str, started: float) -> None:
    """One AI reply to a website visitor, and every tool it ran."""
    try:
        company_uuid = getattr(orch, "company_uuid", None)
        if not company_uuid:
            return
        conv = getattr(orch, "conversation", None) or {}
        conversation_id = str(conv.get("id")) if conv.get("id") is not None else None
        assistant_id = getattr(orch, "assistant_id", None)
        kb = getattr(orch, "_analytics_kb", None) or {"checked": False, "best": None, "faq_ids": []}
        lookups = context.get("analytics_lookups") or []
        tools = context.get("analytics_tools") or []
        lookup_bests = [l["best"] for l in lookups if l.get("best") is not None]
        faq_ids = sorted({*kb.get("faq_ids", []), *(i for l in lookups for i in l.get("faq_ids", []))})
        rows = []
        from app.models.analytics_log import AiTurnLog, AiToolCallLog

        q = str(question or "")
        rows.append(AiTurnLog(
            company_uuid=company_uuid,
            assistant_id=assistant_id,
            channel="website",
            conversation_id=conversation_id,
            question=q[:QUESTION_MAX_CHARS] or None,
            question_key=question_key(q) or None,
            kb_checked=bool(kb.get("checked")),
            kb_best_distance=kb.get("best"),
            lookup_count=len(lookups),
            lookup_best_distance=min(lookup_bests) if lookup_bests else None,
            faq_ids=faq_ids or None,
            handoff=bool(result.get("handoff")),
            termination_reason=str(result.get("termination_reason") or "completed")[:32],
            handoff_reason=(str(context.get("handoff_reason"))[:255] if context.get("handoff_reason") else None),
            tool_calls=len(tools),
            tool_failures=sum(1 for t in tools if not t.get("ok")),
            latency_ms=int((time.monotonic() - started) * 1000),
        ))
        for t in tools:
            name, kind, app = classify_tool(t.get("name"))
            rows.append(AiToolCallLog(
                company_uuid=company_uuid, assistant_id=assistant_id, channel="website",
                conversation_id=conversation_id, tool_name=name, tool_kind=kind, app=app,
                ok=bool(t.get("ok")), latency_ms=t.get("ms"),
            ))
        _write(rows)
    except Exception as exc:  # noqa: BLE001
        logger.debug("record_chat_turn skipped: %s", exc)


# ── voice ────────────────────────────────────────────────────────────────────

def record_voice_tool(company_uuid, assistant_id, conversation_id, slug: str, result: Any, started: float) -> None:
    try:
        if not company_uuid:
            return
        from app.models.analytics_log import AiToolCallLog

        name, kind, app = classify_tool(slug)
        _write([AiToolCallLog(
            company_uuid=str(company_uuid), assistant_id=assistant_id, channel="voice",
            conversation_id=str(conversation_id) if conversation_id else None,
            tool_name=name, tool_kind=kind, app=app, ok=tool_ok(result),
            latency_ms=int((time.monotonic() - started) * 1000),
        )])
    except Exception as exc:  # noqa: BLE001
        logger.debug("record_voice_tool skipped: %s", exc)


def record_voice_lookup(company_uuid, assistant_id, conversation_id, query: str, embedding, rows, started: float) -> None:
    """One knowledge search the voice agent made during a call."""
    try:
        if not company_uuid or embedding is None:
            return
        from app.models.analytics_log import AiTurnLog

        kb = knowledge_check(embedding, rows)
        q = str(query or "")
        _write([AiTurnLog(
            company_uuid=str(company_uuid), assistant_id=assistant_id, channel="voice",
            conversation_id=str(conversation_id) if conversation_id else None,
            question=q[:QUESTION_MAX_CHARS] or None, question_key=question_key(q) or None,
            kb_checked=True, kb_best_distance=kb["best"],
            lookup_count=1, lookup_best_distance=kb["best"], faq_ids=kb["faq_ids"] or None,
            handoff=False, termination_reason="completed",
            latency_ms=int((time.monotonic() - started) * 1000),
        )])
    except Exception as exc:  # noqa: BLE001
        logger.debug("record_voice_lookup skipped: %s", exc)


# ── copilot ──────────────────────────────────────────────────────────────────

def record_copilot(company_uuid, user_uuid, action: str, surface: str, status_code: int, latency_ms: int) -> None:
    try:
        if not company_uuid:
            return
        from app.models.analytics_log import CopilotUsageLog

        user = str(user_uuid or "").strip()
        _write([CopilotUsageLog(
            company_uuid=str(company_uuid),
            user_uuid=(user if user and user != "anonymous" else None),
            action=action[:32], surface=surface[:16],
            ok=200 <= int(status_code) < 300, status_code=int(status_code), latency_ms=int(latency_ms),
        )])
    except Exception as exc:  # noqa: BLE001
        logger.debug("record_copilot skipped: %s", exc)
