"""Captain reports for the Analytics pages.

Every figure here is counted from rows in this service's own database, for the
caller's company only: each query is filtered on `company_uuid` taken from
`get_company_uuid(request)`, exactly as the other routers do, and nothing a
caller sends can widen that.

Sources, and what each can and cannot say:

* Chats (assistants / chat): captain_conversations + captain_messages, since the
  first conversation. A hand-over is recorded three ways and all three are read:
  the AI's own hand-off writes an activity line "Assigned to <who>." / "Assigned
  to human agent. Please wait." (widget_public._run_assistant_turn), an agent
  reply sets owner='human' (compat reply), and owner itself. "Answered by AI
  only" = the AI replied and no person ever stepped in. Many chats are never
  formally resolved, so the resolved status is shown on its own. Time to the
  AI's first answer cannot be read from messages: an AI reply row is stamped
  when its database transaction began, before the model was asked, so it sits
  ~0.02 s after the visitor's message whatever the model took. Reply time is
  therefore taken from the turn log (latency_ms) from install onwards.
* Calls (assistants): captain_voice_call_logs, since the first call. outcome is
  'transferred' when the AI handed the call to a person, 'resolved' when the
  call ended without a transfer, 'in_progress' when it never closed. A call
  counts as resolved by the AI only when it ended without a transfer AND had a
  real exchange (the caller spoke and the AI answered), the same test billing
  uses (voice_internal._has_real_exchange).
* Knowledge, tools, AI hand-off reasons: captain_ai_turn_logs and
  captain_ai_tool_call_logs, written from the day this kit was installed.
* Copilot: captain_copilot_usage_logs (from install) plus the phone console's
  live suggestion cards (captain_copilot_suggestions, since they began).
  Per person (20 Oct 2026, captain-copilot-person): by_person[] with a by_day[]
  each; the owner may name people (user_uuids), anyone else reads only their own.
* Guardrails: an assistant's guardrails are instructions in its prompt; nothing
  records when one changed an answer, so there is no guardrails report.
"""
from __future__ import annotations

import datetime as dt
from collections import defaultdict
from typing import Any, Optional
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import hashlib
import logging
import re

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import bindparam, inspect, text
from sqlalchemy.orm import Session

from app.config.database import engine, get_db
from app.config.redis import redis_client
from app.config.settings import settings
from app.middlewares.auth import _bearer, get_company_uuid, get_current_user
from app.services.analytics.usage_log import KB_MATCH_DISTANCE

try:  # written by the kit at install time
    from app.services.analytics.installed import INSTALLED_AT
except Exception:  # noqa: BLE001
    INSTALLED_AT = None

router = APIRouter(tags=["analytics-reports"])

MAX_DAYS = 366
TOP = 20

LOG_TABLES = {
    "turns": "captain_ai_turn_logs",
    "tools": "captain_ai_tool_call_logs",
    "copilot": "captain_copilot_usage_logs",
}
_tables_cache: dict = {}


# ---------- who may read what ----------
# Captain's own auth names the company and the user, not the role. These reports
# hold customer questions and colleagues' figures, so the role is asked of
# default-api here (the same /socket-verify the identity lookup uses), cached for
# five minutes per token. Only the account owner (ADMIN, whole-company reach) or
# another service reads company-wide; everyone else gets their own rows or a 403.
_ROLE_TTL_SECONDS = 300
_log = logging.getLogger(__name__)


def _caller_role(request: Request) -> str:
    if getattr(request.state, "is_internal", False):
        return "INTERNAL"
    token = _bearer(request)
    if not token:
        return ""
    key = "captain:analytics-role:" + hashlib.sha256(token.encode()).hexdigest()
    try:
        hit = redis_client.get(key)
        if hit is not None:
            return hit.decode() if isinstance(hit, (bytes, bytearray)) else str(hit)
    except Exception:
        pass
    try:
        res = httpx.post(
            f"{settings.main_api_url.rstrip('/')}/socket-verify",
            headers={"Authorization": f"Bearer {token}"},
            timeout=settings.identity_timeout_seconds,
        )
    except Exception as exc:  # not cached: a blip must not stick
        _log.warning("analytics role lookup failed (%s)", type(exc).__name__)
        return ""
    role = ""
    if res.status_code == 200:
        try:
            user = (res.json().get("data") or {}).get("result", {}).get("user") or {}
            role = str(user.get("role") or "").strip().upper()
        except Exception:
            role = ""
    try:
        redis_client.setex(key, _ROLE_TTL_SECONDS, role)
    except Exception:
        pass
    return role


def _company_wide(request: Request) -> bool:
    return _caller_role(request) in ("ADMIN", "INTERNAL")


def _owner_only(request: Request) -> None:
    if not _company_wide(request):
        raise HTTPException(status_code=403, detail="Only the account owner can open this report.")


def _has_table(name: str) -> bool:
    if name not in _tables_cache or not _tables_cache[name]:
        try:
            _tables_cache[name] = inspect(engine).has_table(name)
        except Exception:  # noqa: BLE001
            return False
    return _tables_cache[name]


# ── request parsing ──────────────────────────────────────────────────────────

class Range:
    def __init__(self, start: dt.datetime, end: dt.datetime, tz: str, d_from: dt.date, d_to: dt.date):
        self.start, self.end, self.tz, self.d_from, self.d_to = start, end, tz, d_from, d_to

    def params(self, company_uuid: str, **extra) -> dict:
        return {"co": company_uuid, "start": self.start, "end": self.end, "tz": self.tz, **extra}

    def days(self) -> list[str]:
        out, d = [], self.d_from
        while d <= self.d_to and len(out) <= MAX_DAYS:
            out.append(d.isoformat())
            d += dt.timedelta(days=1)
        return out

    def as_dict(self) -> dict:
        return {"from": self.d_from.isoformat(), "to": self.d_to.isoformat(), "tz": self.tz}


def _date(v: Any) -> Optional[dt.date]:
    try:
        return dt.date.fromisoformat(str(v or "")[:10])
    except ValueError:
        return None


async def _body(request: Request) -> dict:
    body: dict = dict(request.query_params)
    if request.method == "POST":
        try:
            raw = await request.json()
            if isinstance(raw, dict):
                body.update(raw)
        except Exception:  # noqa: BLE001
            pass
    return body


# Browsers still report some zones by their old names (Chrome in India says
# "Asia/Calcutta"). Python accepts those, but this Postgres's zone list may not,
# and a name it does not know fails the whole query. Map the common old names to
# today's, then keep a name only if Postgres knows it; otherwise use UTC.
_ZONE_ALIASES = {
    "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Asia/Rangoon": "Asia/Yangon", "Asia/Dacca": "Asia/Dhaka", "Asia/Thimbu": "Asia/Thimphu",
    "Asia/Ulan_Bator": "Asia/Ulaanbaatar", "Asia/Macao": "Asia/Macau", "Asia/Chongqing": "Asia/Shanghai",
    "Europe/Kiev": "Europe/Kyiv", "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
    "America/Indianapolis": "America/Indiana/Indianapolis", "Pacific/Truk": "Pacific/Chuuk",
    "Atlantic/Faeroe": "Atlantic/Faroe", "Africa/Asmera": "Africa/Asmara", "US/Eastern": "America/New_York",
    "US/Central": "America/Chicago", "US/Mountain": "America/Denver", "US/Pacific": "America/Los_Angeles",
}
_PG_ZONES: Optional[set] = None


def _pg_zone(name: str) -> str:
    global _PG_ZONES
    name = _ZONE_ALIASES.get(name, name)
    if _PG_ZONES is None:
        try:
            with engine.connect() as conn:
                _PG_ZONES = {r[0] for r in conn.execute(text("SELECT name FROM pg_timezone_names"))}
        except Exception:  # noqa: BLE001
            return name if name in ("UTC", "Asia/Kolkata") else "UTC"
    if name in _PG_ZONES:
        return name
    return "UTC"


def _range(body: dict) -> Range:
    tz = _pg_zone(str(body.get("tz") or "UTC"))
    try:
        zone = ZoneInfo(tz)
    except Exception:  # noqa: BLE001
        tz, zone = "UTC", ZoneInfo("UTC")
    today = dt.datetime.now(zone).date()
    d_to = _date(body.get("to")) or today
    d_from = _date(body.get("from")) or d_to
    if d_from > d_to:
        d_from, d_to = d_to, d_from
    if (d_to - d_from).days > MAX_DAYS:
        d_from = d_to - dt.timedelta(days=MAX_DAYS)
    start = dt.datetime.combine(d_from, dt.time.min, zone)
    end = dt.datetime.combine(d_to + dt.timedelta(days=1), dt.time.min, zone)
    return Range(start, end, tz, d_from, d_to)


def _n(v) -> int:
    return int(v or 0)


def _f(v, digits: int = 1) -> Optional[float]:
    return None if v is None else round(float(v), digits)


def _avg(xs: list) -> Optional[float]:
    return round(sum(xs) / len(xs), 1) if xs else None


def _median(xs: list) -> Optional[float]:
    if not xs:
        return None
    ys = sorted(xs)
    mid = len(ys) // 2
    return round(ys[mid] if len(ys) % 2 else (ys[mid - 1] + ys[mid]) / 2, 1)


def _since(db: Session, table: str, company_uuid: str) -> Optional[str]:
    """When counting began: the install date if known, else this company's first row."""
    if INSTALLED_AT:
        return INSTALLED_AT
    row = db.execute(text(f"SELECT min(created_at) FROM {table} WHERE company_uuid = :co"), {"co": company_uuid}).scalar()
    return row.isoformat() if row else None


def _assistant_names(db: Session, company_uuid: str) -> dict:
    rows = db.execute(text("SELECT id, name FROM captain_assistants WHERE company_uuid = :co ORDER BY id"), {"co": company_uuid}).all()
    return {int(r.id): r.name for r in rows}


# ── capabilities ─────────────────────────────────────────────────────────────

@router.get("/reports/capabilities")
async def capabilities(request: Request, _=Depends(get_current_user)):
    get_company_uuid(request)
    return {
        "data": {
            "captain-reports": True,
            "captain-knowledge": _has_table(LOG_TABLES["turns"]),
            "captain-tools": _has_table(LOG_TABLES["tools"]),
            "captain-guardrails": False,
            "captain-copilot": _has_table(LOG_TABLES["copilot"]),
            "captain-copilot-person": True,
            "installed_at": INSTALLED_AT,
            "kb_match_distance": KB_MATCH_DISTANCE,
        }
    }


# ── conversations (chat) ─────────────────────────────────────────────────────

# One row per conversation started in the range, with what happened in it.
CONVERSATIONS_SQL = """
WITH conv AS (
    SELECT c.id, c.owner, c.status, c.csat_rating, c.page_url, c.created_at,
           COALESCE(c.captain_assistant_id, ib.captain_assistant_id) AS assistant_id,
           COALESCE(NULLIF(ib.name, ''), NULLIF(ib.website_domain, ''), 'Website widget') AS inbox_name,
           COALESCE(ib.channel_type, 'website') AS channel_type
    FROM captain_conversations c
    LEFT JOIN captain_inboxes ib ON ib.id = c.inbox_id AND ib.company_uuid = c.company_uuid
    WHERE c.company_uuid = :co AND c.created_at >= :start AND c.created_at < :end
),
msg AS (
    SELECT m.conversation_id,
           count(*) FILTER (WHERE m.role = 'visitor' AND m.message_type = 'text') AS visitor_msgs,
           count(*) FILTER (WHERE m.role = 'assistant' AND m.message_type = 'text') AS ai_msgs,
           count(*) FILTER (WHERE m.role = 'agent' AND m.message_type = 'text') AS agent_msgs,
           bool_or(m.message_type = 'activity'
                   AND m.content ~ '^Assigned to .+\\.$' AND m.content !~ ' by ') AS ai_handoff,
           min(m.created_at) FILTER (WHERE m.message_type = 'text') AS first_at,
           max(m.created_at) FILTER (WHERE m.message_type = 'text') AS last_at
    FROM captain_messages m
    WHERE m.conversation_id IN (SELECT id FROM conv)
    GROUP BY m.conversation_id
)
SELECT conv.*, (conv.created_at AT TIME ZONE :tz)::date AS day,
       COALESCE(msg.visitor_msgs, 0) AS visitor_msgs, COALESCE(msg.ai_msgs, 0) AS ai_msgs,
       COALESCE(msg.agent_msgs, 0) AS agent_msgs, COALESCE(msg.ai_handoff, false) AS ai_handoff,
       EXTRACT(EPOCH FROM (msg.last_at - msg.first_at)) AS length_s
FROM conv
LEFT JOIN msg ON msg.conversation_id = conv.id
"""


def _classify(r) -> dict:
    handed = bool(r.ai_handoff) or _n(r.agent_msgs) > 0 or r.owner == "human"
    return {
        "handed": handed,
        "handed_by_ai": bool(r.ai_handoff),
        "taken_over": handed and not r.ai_handoff,
        "ai_only": _n(r.ai_msgs) > 0 and not handed,
        "no_ai_reply": _n(r.ai_msgs) == 0 and not handed,
        "no_message": _n(r.visitor_msgs) == 0,
    }


class _Agg:
    def __init__(self):
        self.conversations = self.ai_only = self.handed = self.handed_by_ai = self.taken_over = 0
        self.no_ai_reply = self.no_message = self.resolved = self.open = 0
        self.lengths: list = []
        self.csat: list = []

    def add(self, r, k):
        self.conversations += 1
        self.ai_only += k["ai_only"]
        self.handed += k["handed"]
        self.handed_by_ai += k["handed_by_ai"]
        self.taken_over += k["taken_over"]
        self.no_ai_reply += k["no_ai_reply"]
        self.no_message += k["no_message"]
        self.resolved += r.status == "resolved"
        self.open += r.status != "resolved"
        if r.length_s is not None and float(r.length_s) > 0:
            self.lengths.append(float(r.length_s))
        if r.csat_rating is not None:
            self.csat.append(float(r.csat_rating))

    def out(self) -> dict:
        return {
            "conversations": self.conversations, "ai_only": self.ai_only, "handed": self.handed,
            "handed_by_ai": self.handed_by_ai, "taken_over": self.taken_over,
            "no_ai_reply": self.no_ai_reply, "no_message": self.no_message,
            "resolved": self.resolved, "open": self.open,
            "avg_seconds": _avg(self.lengths), "median_seconds": _median(self.lengths),
            "csat_avg": _avg(self.csat), "csat_count": len(self.csat),
        }


def _conversations(db: Session, rng: Range, company_uuid: str):
    return db.execute(text(CONVERSATIONS_SQL), rng.params(company_uuid)).all()


# ── calls (voice) ────────────────────────────────────────────────────────────

CALLS_SQL = """
SELECT v.captain_assistant_id AS assistant_id, v.outcome, v.duration_seconds, v.summary,
       (v.started_at AT TIME ZONE :tz)::date AS day,
       CASE WHEN json_typeof(v.transcript) = 'array' THEN (
            SELECT bool_or(lower(e->>'role') = 'user' AND btrim(COALESCE(e->>'text', '')) <> '')
               AND bool_or(lower(e->>'role') = 'assistant' AND btrim(COALESCE(e->>'text', '')) <> '')
            FROM json_array_elements(v.transcript) e
       ) ELSE false END AS real_exchange
FROM captain_voice_call_logs v
WHERE v.company_uuid = :co AND v.started_at >= :start AND v.started_at < :end
"""


class _Calls:
    def __init__(self):
        self.calls = self.ai_resolved = self.transferred = self.unfinished = self.no_exchange = 0
        self.durations: list = []

    def add(self, r):
        self.calls += 1
        if r.outcome == "transferred":
            self.transferred += 1
        elif r.outcome == "in_progress":
            self.unfinished += 1
        elif r.real_exchange:
            self.ai_resolved += 1
        else:
            self.no_exchange += 1
        if r.outcome != "in_progress" and _n(r.duration_seconds) > 0:
            self.durations.append(_n(r.duration_seconds))

    def out(self) -> dict:
        return {
            "calls": self.calls, "calls_ai_resolved": self.ai_resolved, "calls_transferred": self.transferred,
            "calls_unfinished": self.unfinished, "calls_no_exchange": self.no_exchange,
            "call_avg_seconds": _avg(self.durations), "call_median_seconds": _median(self.durations),
        }


def _calls(db: Session, rng: Range, company_uuid: str):
    return db.execute(text(CALLS_SQL), rng.params(company_uuid)).all()


def _leads(db: Session, rng: Range, company_uuid: str) -> dict:
    rows = db.execute(text("""
        SELECT COALESCE(c.captain_assistant_id, ib.captain_assistant_id) AS assistant_id, count(*) AS n
        FROM captain_template_submissions s
        LEFT JOIN captain_conversations c ON c.id = s.conversation_id AND c.company_uuid = s.company_uuid
        LEFT JOIN captain_inboxes ib ON ib.id = c.inbox_id AND ib.company_uuid = s.company_uuid
        WHERE s.company_uuid = :co AND s.created_at >= :start AND s.created_at < :end
        GROUP BY 1
    """), rng.params(company_uuid)).all()
    return {(int(r.assistant_id) if r.assistant_id is not None else None): _n(r.n) for r in rows}


# Why the AI handed a chat over, when it gave no reason of its own. "completed"
# with a hand-off is the model answering `conversation_handoff` itself (or a
# verification check doing it for the model), so it reads as the AI's choice.
TERMINATION_LABELS = {
    "handoff": "The AI chose to hand over",
    "completed": "The AI chose to hand over",
    "timeout": "The AI took too long to answer",
    "limit_reached": "Too many tool steps in one reply",
    "max_turns": "No answer after several attempts",
}


def _ai_handoff_reasons(db: Session, rng: Range, company_uuid: str) -> list:
    if not _has_table(LOG_TABLES["turns"]):
        return []
    rows = db.execute(text("""
        SELECT termination_reason, handoff_reason, count(*) AS n FROM captain_ai_turn_logs
        WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
          AND channel = 'website' AND handoff
        GROUP BY 1, 2
    """), rng.params(company_uuid)).all()
    tally: dict = defaultdict(int)
    for r in rows:
        label = (r.handoff_reason or "").strip() or TERMINATION_LABELS.get(r.termination_reason or "", "The AI chose to hand over")
        tally[label[:120]] += _n(r.n)
    return [{"reason": k, "count": v} for k, v in sorted(tally.items(), key=lambda x: -x[1])][:TOP]


@router.api_route("/reports/assistants", methods=["GET", "POST"])
async def report_assistants(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    rng = _range(await _body(request))
    names = _assistant_names(db, company_uuid)

    total, per = _Agg(), defaultdict(_Agg)
    days = {d: {"day": d, "conversations": 0, "ai_only": 0, "handed": 0, "calls": 0, "calls_ai_resolved": 0, "calls_transferred": 0} for d in rng.days()}
    for r in _conversations(db, rng, company_uuid):
        k = _classify(r)
        total.add(r, k)
        per[r.assistant_id].add(r, k)
        slot = days.get(r.day.isoformat())
        if slot:
            slot["conversations"] += 1
            slot["ai_only"] += k["ai_only"]
            slot["handed"] += k["handed"]

    calls_total, calls_per = _Calls(), defaultdict(_Calls)
    voice_reasons: dict = defaultdict(int)
    for r in _calls(db, rng, company_uuid):
        calls_total.add(r)
        calls_per[r.assistant_id].add(r)
        slot = days.get(r.day.isoformat())
        if slot:
            slot["calls"] += 1
            slot["calls_ai_resolved"] += r.outcome == "resolved" and bool(r.real_exchange)
            slot["calls_transferred"] += r.outcome == "transferred"
        if r.outcome == "transferred":
            reason = (r.summary or "").removeprefix("Transferred to human:").strip() if (r.summary or "").startswith("Transferred to human:") else ""
            voice_reasons[(reason or "No reason given")[:120]] += 1

    leads = _leads(db, rng, company_uuid)
    ids = sorted({*names.keys(), *(i for i in per.keys() if i is not None), *(i for i in calls_per.keys() if i is not None)})
    rows = []
    for aid in ids:
        rows.append({
            "id": str(aid), "name": names.get(aid) or f"Assistant {aid} (deleted)",
            **per[aid].out(), **calls_per[aid].out(), "leads": leads.get(aid, 0),
        })
    if None in per or None in calls_per or leads.get(None):
        rows.append({"id": "none", "name": "No assistant recorded", **per[None].out(), **calls_per[None].out(), "leads": leads.get(None, 0)})

    t = total.out()
    return {
        "data": {
            "range": rng.as_dict(),
            "totals": {**t, **calls_total.out(), "leads": sum(leads.values())},
            "assistants": rows,
            "by_day": list(days.values()),
            "handover": {
                "chat": [
                    {"reason": "The AI handed the chat over", "count": t["handed_by_ai"]},
                    {"reason": "A person stepped in", "count": t["taken_over"]},
                ],
                "chat_ai_reasons": _ai_handoff_reasons(db, rng, company_uuid),
                "chat_ai_reasons_since": _since(db, LOG_TABLES["turns"], company_uuid) if _has_table(LOG_TABLES["turns"]) else None,
                "voice": [{"reason": k, "count": v} for k, v in sorted(voice_reasons.items(), key=lambda x: -x[1])][:TOP],
            },
        }
    }


def _page(url: Optional[str]) -> str:
    if not url:
        return "Not recorded"
    try:
        parts = urlsplit(url)
        return ((parts.netloc or "") + (parts.path or "/"))[:120] or "Not recorded"
    except Exception:  # noqa: BLE001
        return "Not recorded"


@router.api_route("/reports/chat", methods=["GET", "POST"])
async def report_chat(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    _owner_only(request)
    rng = _range(await _body(request))
    total = _Agg()
    by_inbox: dict = defaultdict(_Agg)
    pages: dict = defaultdict(int)
    days = {d: {"day": d, "chats": 0, "ai_only": 0, "handed": 0} for d in rng.days()}
    for r in _conversations(db, rng, company_uuid):
        k = _classify(r)
        total.add(r, k)
        by_inbox[r.inbox_name].add(r, k)
        pages[_page(r.page_url)] += 1
        slot = days.get(r.day.isoformat())
        if slot:
            slot["chats"] += 1
            slot["ai_only"] += k["ai_only"]
            slot["handed"] += k["handed"]
    reply = None
    if _has_table(LOG_TABLES["turns"]):
        lat = [float(x) / 1000.0 for (x,) in db.execute(text("""
            SELECT latency_ms FROM captain_ai_turn_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
              AND channel = 'website' AND latency_ms IS NOT NULL
        """), rng.params(company_uuid)).all()]
        reply = {
            "replies": len(lat), "avg_seconds": _avg(lat), "median_seconds": _median(lat),
            "since": _since(db, LOG_TABLES["turns"], company_uuid),
        }
    return {
        "data": {
            "range": rng.as_dict(),
            "totals": total.out(),
            "ai_reply_time": reply,
            "by_inbox": [{"inbox": name, **agg.out()} for name, agg in sorted(by_inbox.items(), key=lambda x: -x[1].conversations)],
            "pages": [{"page": p, "count": n} for p, n in sorted(pages.items(), key=lambda x: -x[1])][:TOP],
            "by_day": list(days.values()),
        }
    }


# ── knowledge ────────────────────────────────────────────────────────────────

# A turn whose question the knowledge base had no answer for: the AI searched
# (faq_lookup, or the voice agent's search) and nothing was close enough, or the
# AI handed the chat over while the customer's message matched nothing.
UNANSWERED = """(
    (lookup_count > 0 AND (lookup_best_distance IS NULL OR lookup_best_distance >= :t))
    OR (handoff AND kb_checked AND (kb_best_distance IS NULL OR kb_best_distance >= :t))
)"""


@router.api_route("/reports/knowledge", methods=["GET", "POST"])
async def report_knowledge(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    _owner_only(request)
    rng = _range(await _body(request))
    if not _has_table(LOG_TABLES["turns"]):
        return {"data": None, "error": "not_installed"}
    p = rng.params(company_uuid, t=KB_MATCH_DISTANCE)
    names = _assistant_names(db, company_uuid)

    head = db.execute(text(f"""
        SELECT count(*) AS turns,
               count(*) FILTER (WHERE lookup_count > 0 OR kb_checked) AS checked,
               count(*) FILTER (WHERE {UNANSWERED}) AS unanswered,
               count(*) FILTER (WHERE {UNANSWERED} AND handoff) AS unanswered_handed,
               count(DISTINCT question_key) FILTER (WHERE {UNANSWERED}) AS different,
               count(*) FILTER (WHERE json_typeof(faq_ids) = 'array') AS answered_from_kb
        FROM captain_ai_turn_logs
        WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
    """), p).one()

    by_channel = db.execute(text(f"""
        SELECT channel, count(*) AS turns, count(*) FILTER (WHERE {UNANSWERED}) AS unanswered
        FROM captain_ai_turn_logs
        WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
        GROUP BY channel ORDER BY 2 DESC
    """), p).all()

    gaps = db.execute(text(f"""
        SELECT question_key, assistant_id,
               (array_agg(question ORDER BY created_at DESC))[1] AS question,
               count(*) AS times, count(*) FILTER (WHERE handoff) AS handed,
               array_agg(DISTINCT channel) AS channels, max(created_at) AS last_at
        FROM captain_ai_turn_logs
        WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
          AND {UNANSWERED} AND question_key IS NOT NULL AND question_key <> ''
        GROUP BY question_key, assistant_id
        ORDER BY times DESC, last_at DESC
        LIMIT :lim
    """), {**p, "lim": TOP * 2}).all()

    # Which documents (or hand-written FAQs) the answers came from. Joined on
    # company as well as id, so a stray id can never name another company's file.
    sources = db.execute(text("""
        WITH used AS (
            SELECT (json_array_elements_text(faq_ids))::bigint AS faq_id
            FROM captain_ai_turn_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
              AND json_typeof(faq_ids) = 'array'
        )
        SELECT f.assistant_id,
               CASE WHEN f.documentable_type = 'Document' THEN f.documentable_id END AS document_id,
               COALESCE(NULLIF(d.name, ''), d.external_link) AS document_name,
               count(*) AS times
        FROM used
        JOIN captain_assistant_responses f ON f.id = used.faq_id AND f.company_uuid = :co
        LEFT JOIN captain_documents d ON d.id = f.documentable_id AND d.company_uuid = :co AND f.documentable_type = 'Document'
        GROUP BY 1, 2, 3
        ORDER BY times DESC
        LIMIT 50
    """), p).all()
    docs_total = db.execute(text("SELECT count(*) FROM captain_documents WHERE company_uuid = :co"), p).scalar()

    return {
        "data": {
            "range": rng.as_dict(),
            "measured_since": _since(db, LOG_TABLES["turns"], company_uuid),
            "match_distance": KB_MATCH_DISTANCE,
            "turns": _n(head.turns),
            "checked": _n(head.checked),
            "unanswered": _n(head.unanswered),
            "unanswered_handed": _n(head.unanswered_handed),
            "different": _n(head.different),
            "answered_from_kb": _n(head.answered_from_kb),
            "by_channel": [{"channel": r.channel, "turns": _n(r.turns), "unanswered": _n(r.unanswered)} for r in by_channel],
            "gaps": [
                {
                    "question": r.question or r.question_key,
                    "assistant": names.get(int(r.assistant_id)) if r.assistant_id is not None else None,
                    "assistant_id": str(r.assistant_id) if r.assistant_id is not None else None,
                    "times": _n(r.times), "handed": _n(r.handed),
                    "channels": list(r.channels or []), "last_at": r.last_at.isoformat() if r.last_at else None,
                }
                for r in gaps
            ][:TOP],
            "sources": [
                {
                    "name": r.document_name or ("FAQs added by hand" if r.document_id is None else f"Document {r.document_id} (removed)"),
                    "type": "document" if r.document_id is not None else "faq",
                    "assistant": names.get(int(r.assistant_id)) if r.assistant_id is not None else None,
                    "times": _n(r.times),
                }
                for r in sources
            ],
            "documents_total": _n(docs_total),
            "documents_used": len({r.document_id for r in sources if r.document_id is not None}),
        }
    }


# ── tools ────────────────────────────────────────────────────────────────────

@router.api_route("/reports/tools", methods=["GET", "POST"])
async def report_tools(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    rng = _range(await _body(request))
    p = rng.params(company_uuid)
    names = _assistant_names(db, company_uuid)
    data: dict = {"range": rng.as_dict()}

    if _has_table(LOG_TABLES["tools"]):
        head = db.execute(text("""
            SELECT count(*) AS calls, count(*) FILTER (WHERE ok) AS ok, count(*) FILTER (WHERE NOT ok) AS failed,
                   count(DISTINCT app) AS apps
            FROM captain_ai_tool_call_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
        """), p).one()
        rows = db.execute(text("""
            SELECT tool_name, tool_kind, app, assistant_id, channel,
                   count(*) AS calls, count(*) FILTER (WHERE ok) AS ok, count(*) FILTER (WHERE NOT ok) AS failed,
                   avg(latency_ms) AS avg_ms, max(created_at) AS last_at
            FROM captain_ai_tool_call_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
            GROUP BY 1, 2, 3, 4, 5
            ORDER BY calls DESC
            LIMIT 200
        """), p).all()
        by_day = db.execute(text("""
            SELECT (created_at AT TIME ZONE :tz)::date AS day, count(*) AS calls, count(*) FILTER (WHERE NOT ok) AS failed
            FROM captain_ai_tool_call_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end
            GROUP BY 1
        """), p).all()
        titles = {
            r.slug: r.title for r in db.execute(text("SELECT slug, title FROM captain_custom_tools WHERE company_uuid = :co"), p).all()
        }

        def title(slug: str) -> str:
            if slug in titles:
                return titles[slug]
            for s, t in titles.items():  # model-side names are cut at 64 characters
                if len(slug) >= 50 and s.startswith(slug):
                    return t
            return slug

        day_map = {r.day.isoformat(): r for r in by_day}
        data.update({
            "measured_since": _since(db, LOG_TABLES["tools"], company_uuid),
            "calls": _n(head.calls), "succeeded": _n(head.ok), "failed": _n(head.failed), "apps": _n(head.apps),
            "tools": [
                {
                    "name": title(r.tool_name), "tool": r.tool_name, "kind": r.tool_kind, "app": r.app,
                    "assistant": names.get(int(r.assistant_id)) if r.assistant_id is not None else None,
                    "channel": r.channel, "calls": _n(r.calls), "succeeded": _n(r.ok), "failed": _n(r.failed),
                    "success_rate": round(100.0 * _n(r.ok) / _n(r.calls), 1) if _n(r.calls) else None,
                    "avg_seconds": _f((float(r.avg_ms) / 1000.0) if r.avg_ms is not None else None, 2),
                    "last_at": r.last_at.isoformat() if r.last_at else None,
                }
                for r in rows
            ],
            "by_day": [
                {"day": d, "calls": _n(day_map[d].calls) if d in day_map else 0, "failed": _n(day_map[d].failed) if d in day_map else 0}
                for d in rng.days()
            ],
        })

    # Before the log existed: forms, buttons and widgets a chat assistant
    # presented (each is a tool run that produced a message), and voice calls
    # where a tool or knowledge search ran. Counted from the messages and call
    # logs themselves, so these go back to the start.
    presented = db.execute(text("""
        SELECT COALESCE(t.title, m.content_type) AS name, m.content_type AS kind, count(*) AS n
        FROM captain_messages m
        JOIN captain_conversations c ON c.id = m.conversation_id AND c.company_uuid = :co
        LEFT JOIN captain_custom_tools t
               ON t.company_uuid = :co AND json_typeof(m.content_attributes) = 'object'
              AND t.id::text = (m.content_attributes->>'custom_tool_id')
        WHERE m.role = 'assistant' AND m.content_type IS NOT NULL
          AND m.created_at >= :start AND m.created_at < :end
        GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50
    """), p).all()
    voice_skill = db.execute(text("""
        SELECT count(*) FILTER (WHERE skill_used) AS with_skill, count(*) AS calls
        FROM captain_voice_call_logs WHERE company_uuid = :co AND started_at >= :start AND started_at < :end
    """), p).one()
    data["history"] = {
        "templates_presented": [{"name": r.name, "kind": r.kind, "count": _n(r.n)} for r in presented],
        "voice_calls": _n(voice_skill.calls),
        "voice_calls_with_tool": _n(voice_skill.with_skill),
    }
    return {"data": data}


# ── copilot ──────────────────────────────────────────────────────────────────

COPILOT_ACTIONS = ("suggest_reply", "summary", "ask", "recap", "chat", "rewrite", "suggest_replies", "chat_ask")


@router.api_route("/reports/copilot", methods=["GET", "POST"])
async def report_copilot(request: Request, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company_uuid = get_company_uuid(request)
    body = await _body(request)
    rng = _range(body)
    # Anyone below the owner reads only their own use, whatever they ask for.
    mine = str(body.get("mine") or "").lower() in ("1", "true", "yes") or not _company_wide(request)
    me = str(getattr(request.state, "user_id", "") or "")
    # The owner may narrow to named people (user_uuids); for anyone else the list
    # is ignored - they are already narrowed to themselves.
    picked = [] if mine else _uuid_list(body.get("user_uuids"))
    p = rng.params(company_uuid, me=me, uids=picked or [""])
    who = " AND user_uuid = :me" if mine else (" AND user_uuid IN :uids" if picked else "")
    card_who = "AND c.agent_user_uuid = :me" if mine else ("AND c.agent_user_uuid IN :uids" if picked else "")
    q = lambda sql: text(sql).bindparams(bindparam("uids", expanding=True)) if ":uids" in sql else text(sql)  # noqa: E731
    data: dict = {"range": rng.as_dict(), "mine": mine, "user_uuids": picked or None}
    days = rng.days()
    per_day: dict = defaultdict(lambda: {d: {"requests": 0, "ok": 0, "cards_shown": 0} for d in days})

    people: dict = defaultdict(lambda: {"requests": 0, "ok": 0, "failed": 0, "by_action": {}, "cards_shown": 0, "cards_up": 0, "cards_down": 0, "last_at": None})

    if _has_table(LOG_TABLES["copilot"]):
        rows = db.execute(q(f"""
            SELECT user_uuid, action, count(*) AS n, count(*) FILTER (WHERE ok) AS ok, max(created_at) AS last_at,
                   avg(latency_ms) FILTER (WHERE ok) AS avg_ms
            FROM captain_copilot_usage_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end {who}
            GROUP BY 1, 2
        """), p).all()
        day_rows = db.execute(q(f"""
            SELECT user_uuid, (created_at AT TIME ZONE :tz)::date AS day, count(*) AS n, count(*) FILTER (WHERE ok) AS ok
            FROM captain_copilot_usage_logs
            WHERE company_uuid = :co AND created_at >= :start AND created_at < :end {who}
            GROUP BY 1, 2
        """), p).all()
        day_map: dict = {}
        for r in day_rows:
            d = r.day.isoformat()
            t = day_map.setdefault(d, {"n": 0, "ok": 0})
            t["n"] += _n(r.n)
            t["ok"] += _n(r.ok)
            if d in per_day[r.user_uuid or ""]:
                per_day[r.user_uuid or ""][d]["requests"] += _n(r.n)
                per_day[r.user_uuid or ""][d]["ok"] += _n(r.ok)
        by_action: dict = {}
        for r in rows:
            person = people[r.user_uuid or ""]
            person["requests"] += _n(r.n)
            person["ok"] += _n(r.ok)
            person["failed"] += _n(r.n) - _n(r.ok)
            person["by_action"][r.action] = _n(r.ok)
            if r.last_at and (person["last_at"] is None or r.last_at.isoformat() > person["last_at"]):
                person["last_at"] = r.last_at.isoformat()
            a = by_action.setdefault(r.action, {"action": r.action, "requests": 0, "ok": 0, "failed": 0, "_ms": [], "avg_seconds": None})
            a["requests"] += _n(r.n)
            a["ok"] += _n(r.ok)
            a["failed"] += _n(r.n) - _n(r.ok)
            if r.avg_ms is not None:
                a["_ms"].append((float(r.avg_ms), _n(r.ok)))
        for a in by_action.values():
            w = sum(n for _, n in a["_ms"])
            a["avg_seconds"] = round(sum(ms * n for ms, n in a["_ms"]) / w / 1000.0, 2) if w else None
            del a["_ms"]
        data.update({
            "measured_since": _since(db, LOG_TABLES["copilot"], company_uuid),
            "requests": sum(a["requests"] for a in by_action.values()),
            "succeeded": sum(a["ok"] for a in by_action.values()),
            "failed": sum(a["failed"] for a in by_action.values()),
            "by_action": sorted(by_action.values(), key=lambda a: -a["requests"]),
            "by_day": [
                {"day": d, "requests": day_map[d]["n"] if d in day_map else 0, "ok": day_map[d]["ok"] if d in day_map else 0}
                for d in days
            ],
        })

    # Live suggestion cards on the phone console, with the agent's thumbs.
    card_rows = db.execute(q(f"""
        SELECT c.agent_user_uuid AS user_uuid, (s.created_at AT TIME ZONE :tz)::date AS day, count(*) AS shown,
               count(*) FILTER (WHERE s.vote = 'up') AS up, count(*) FILTER (WHERE s.vote = 'down') AS down
        FROM captain_copilot_suggestions s
        JOIN captain_copilot_calls c ON c.sip_call_id = s.sip_call_id AND c.company_uuid = :co
        WHERE s.company_uuid = :co AND s.created_at >= :start AND s.created_at < :end
              {card_who}
        GROUP BY 1, 2
    """), p).all()
    cards: dict = {}
    for r in card_rows:
        k = r.user_uuid or ""
        t = cards.setdefault(k, {"shown": 0, "up": 0, "down": 0})
        t["shown"] += _n(r.shown)
        t["up"] += _n(r.up)
        t["down"] += _n(r.down)
        d = r.day.isoformat()
        if d in per_day[k]:
            per_day[k][d]["cards_shown"] += _n(r.shown)
    for k, t in cards.items():
        person = people[k]
        person["cards_shown"] += t["shown"]
        person["cards_up"] += t["up"]
        person["cards_down"] += t["down"]
    data["cards"] = {
        "shown": sum(t["shown"] for t in cards.values()),
        "up": sum(t["up"] for t in cards.values()),
        "down": sum(t["down"] for t in cards.values()),
    }
    data["people"] = sorted(
        ({"user_uuid": k or None, **v} for k, v in people.items()),
        key=lambda x: -(x["requests"] + x["cards_shown"]),
    )
    # One entry per person with a day-by-day line (every day of the range, zeros
    # included), so a person's page can draw their own chart.
    data["by_person"] = [
        {
            "user_uuid": x["user_uuid"],
            "requests": x["requests"],
            "ok": x["ok"],
            "failed": x["failed"],
            "cards_shown": x["cards_shown"],
            "cards_up": x["cards_up"],
            "cards_down": x["cards_down"],
            "last_at": x["last_at"],
            "by_day": [{"day": d, **per_day[x["user_uuid"] or ""][d]} for d in days],
        }
        for x in data["people"]
    ]
    return {"data": data}


_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def _uuid_list(value) -> list:
    """user_uuids as sent (a list, or a comma-separated string) -> distinct valid UUIDs, at most 500."""
    items = value if isinstance(value, list) else (str(value).split(",") if isinstance(value, str) else [])
    out: list = []
    for v in items:
        s = str(v or "").strip()
        if _UUID_RE.match(s) and s not in out:
            out.append(s)
    return out[:500]
