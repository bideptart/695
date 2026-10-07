"""
Public, unauthenticated surface for the embeddable Website-channel widget.

  - GET  /widget.html                          the chat UI (loaded in the SDK iframe)
  - GET  /widget.js                            back-compat loader -> /packs/js/sdk.js
  - GET  /public/inboxes/{id}                  widget config (business-hours computed)
  - POST /public/inboxes/{id}/identity-token   HMAC identity -> signed widget token
  - POST /public/inboxes/{id}/messages         a visitor turn (+ synchronous AI reply)
  - GET  /public/inboxes/{id}/messages         transcript / poll for a human reply
  - POST /public/inboxes/{id}/end-conversation visitor resolves the thread
  - POST /public/inboxes/{id}/csat             CSAT rating + feedback

Every visitor turn is persisted (captain_conversations / captain_messages) keyed by a
`session_key` the SDK generates once and keeps in a first-party cookie on the host page,
so the same browser reopening the widget later continues the same thread and the
agent-facing Conversations dashboard (compat.py) can list every visitor's history.
"""
import hashlib
import hmac as hmac_mod
import logging
import os
import random
import re
import uuid
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import (
    APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile,
    WebSocket, WebSocketDisconnect,
)
from fastapi.responses import FileResponse, HTMLResponse, Response
from jose import jwt
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config.database import SessionLocal
from app.config.settings import settings
from app.models.assistant import Assistant
from app.services.chat_reply_billing import (
    BILLING_UNAVAILABLE_REPLY,
    can_send_chat_reply,
    charge_chat_reply,
)
from app.models.inbox import Inbox, DEFAULT_CONFIG
from app.models.conversation import Conversation
from app.models.contact import Contact
from app.models.message import Message
from app.models.custom_tool import CustomTool
from app.models.template_submission import TemplateSubmission
from app.workers.contact_memory_worker import run_after_response as run_contact_memories
from app.workers.conversation_faq_worker import run_after_response as run_conversation_faqs
from app.services import console_events
from app.services import live_channels
from app.services.handoff_notify import notify_assigned_agent

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/public", tags=["widget-public"])
root_router = APIRouter(tags=["widget-public"])

FALLBACK_REPLY = "Thanks for reaching out — no one is available to answer right now. Please leave your question and we'll get back to you."
RESOLVED_REPLY = "This conversation has been marked as resolved. Please start a new conversation if you need further help."
MAX_HISTORY_MESSAGES = 30
DAY_KEYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")

# Visitor file uploads. A message that carries an attachment stores a trailing
# marker line the widget parses into a download card:  [[fc-file:<url>|<name>|<bytes>]]
_UPLOAD_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "uploads", "widget"))
_MAX_UPLOAD = 10 * 1024 * 1024
_ALLOWED_EXT = {
    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".heic", ".txt", ".csv",
    ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip", ".json", ".mp4", ".mp3", ".wav",
}
_FILE_MARKER_RE = re.compile(r"\s*\n?\[\[fc-file:[^\]]*\]\]\s*$")


# ── helpers ──────────────────────────────────────────────────────────────────

def _db() -> Session:
    return SessionLocal()


def _get_inbox(db: Session, inbox_id: int) -> Inbox:
    inbox = db.query(Inbox).filter_by(id=inbox_id).first()
    if not inbox or not inbox.enabled:
        raise HTTPException(404, "Inbox not found")
    return inbox


def _is_within_business_hours(cfg: dict) -> bool:
    """Informational only (Chatwoot doesn't block messaging outside hours — the AI
    still answers). The widget shows an away banner / home card when this is false."""
    schedule = cfg.get("business_hours") or {}
    tz_name = cfg.get("business_hours_timezone") or "UTC"
    try:
        now = datetime.now(ZoneInfo(tz_name))
    except Exception:
        now = datetime.now(timezone.utc)
    today = schedule.get(DAY_KEYS[now.weekday()]) or {}
    if not today.get("enabled"):
        return False
    try:
        open_h, open_m = (int(x) for x in today["open"].split(":"))
        close_h, close_m = (int(x) for x in today["close"].split(":"))
    except (KeyError, ValueError):
        return False
    minutes_now = now.hour * 60 + now.minute
    return (open_h * 60 + open_m) <= minutes_now < (close_h * 60 + close_m)


def _norm_host(value: str | None) -> str:
    """Reduce a domain / URL / host:port to a bare lowercase hostname.
    'https://codepen.io/pen' -> 'codepen.io', 'Acme.COM:443' -> 'acme.com'."""
    v = (value or "").strip().lower()
    if "://" in v:
        v = v.split("://", 1)[1]
    v = v.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0].split(":", 1)[0]
    return v.strip().strip(".")


_LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "::1"}


def _domain_allowed(inbox: Inbox, request: Request, explicit_host: str | None = None) -> bool:
    """Restrict which sites may embed the widget — ONLY when the inbox opts in via
    the Configuration tab's "Allowed Domains" field. `website_domain` is display-only
    and never restricts (matches Chatwoot + the settings UI copy). `explicit_host` is
    the embedding page's real hostname, forwarded by the SDK (it reads
    `location.hostname` on the host page) through the iframe URL and every API call —
    the iframe's own Origin/Referer only names captain-api's host once inside. A
    request with no host and no usable Origin/Referer is what
    `enable_widget_in_mobile_apps` widens for."""
    cfg = inbox.merged_config()
    configured = [
        _norm_host(d) for d in (cfg.get("allowed_domains") or "").split(",") if _norm_host(d)
    ]
    if not configured:
        return True  # no restriction set -> allow any site

    host = _norm_host(explicit_host)
    if not host:
        origin = request.headers.get("origin") or request.headers.get("referer")
        if not origin:
            return bool(cfg.get("enable_widget_in_mobile_apps"))
        host = _norm_host(origin)
        if host == (request.url.hostname or "").lower():
            return True  # same-origin call back into this API
    if host in _LOCAL_HOSTS:
        return True  # always allow local development hosts
    return any(host == d or host.endswith(f".{d}") for d in configured)


def _pick_collaborator(inbox: Inbox, db: Session) -> tuple[str | None, str | None]:
    """Round robin over the inbox's collaborators. Used at creation when
    auto-assignment is on, and at handoff so a human actually owns the thread."""
    collaborators = (inbox.merged_config() or {}).get("collaborators") or []
    if not collaborators:
        return None, None
    assigned = (
        db.query(Conversation)
        .filter(Conversation.inbox_id == inbox.id, Conversation.assigned_agent_uuid.isnot(None))
        .count()
    )
    pick = collaborators[assigned % len(collaborators)]
    return pick.get("user_uuid"), pick.get("user_name") or pick.get("user_email")


def _assign_agent(inbox: Inbox, db: Session) -> tuple[str | None, str | None]:
    """Round robin over the inbox's collaborators when auto-assignment is on."""
    if not inbox.merged_config().get("auto_assignment_enabled"):
        return None, None
    return _pick_collaborator(inbox, db)


def _ensure_handoff_assignee(db: Session, inbox: Inbox, convo: Conversation) -> None:
    """A handoff with nobody assigned is a conversation nobody is told about."""
    if convo.assigned_agent_uuid:
        return
    agent_uuid, agent_name = _pick_collaborator(inbox, db)
    if not agent_uuid:
        return
    convo.assigned_agent_uuid = agent_uuid
    convo.assigned_agent_name = agent_name
    db.add(convo)
    db.commit()


_ADJ = (
    "autumn", "hidden", "bitter", "misty", "silent", "empty", "dry", "dark", "summer",
    "icy", "delicate", "quiet", "white", "cool", "spring", "winter", "patient", "twilight",
    "dawn", "crimson", "wispy", "weathered", "blue", "billowing", "broken", "cold", "damp",
    "falling", "frosty", "green", "long", "late", "lingering", "bold", "little", "morning",
    "muddy", "old", "red", "rough", "still", "small", "sparkling", "shy", "wandering",
    "withered", "wild", "black", "young", "holy", "solitary", "fragrant", "aged", "snowy",
    "proud", "floral", "restless", "divine", "polished", "ancient", "purple", "lively", "nameless",
)
_NOUN = (
    "waterfall", "river", "breeze", "moon", "rain", "wind", "sea", "morning", "snow", "lake",
    "sunset", "pine", "shadow", "leaf", "dawn", "glitter", "forest", "hill", "cloud", "meadow",
    "sun", "glade", "bird", "brook", "butterfly", "bush", "dew", "dust", "field", "fire",
    "flower", "firefly", "feather", "grass", "haze", "mountain", "night", "pond", "darkness",
    "snowflake", "silence", "sound", "sky", "shape", "surf", "thunder", "violet", "water",
    "wildflower", "wave", "resonance", "log", "frog", "smoke", "star",
)


def _generate_visitor_name() -> str:
    return f"{random.choice(_ADJ)}-{random.choice(_NOUN)}-{random.randint(1000, 9999)}"


def _get_or_create_conversation(
    db: Session, *, inbox: Inbox, session_key: str, page_url: str | None,
    visitor_name: str | None = None, visitor_email: str | None = None,
) -> Conversation:
    convo = (
        db.query(Conversation)
        .filter_by(inbox_id=inbox.id, session_key=session_key)
        .first()
    )
    if convo:
        if page_url and not convo.page_url:
            convo.page_url = page_url
        if visitor_name and (not convo.visitor_name or convo.visitor_name == _NAME_UNSET):
            convo.visitor_name = visitor_name
        if visitor_email and not convo.visitor_email:
            convo.visitor_email = visitor_email
        db.add(convo)
        db.commit()
        return convo

    agent_uuid, agent_name = _assign_agent(inbox, db)
    convo = Conversation(
        company_uuid=inbox.company_uuid,
        inbox_id=inbox.id,
        captain_assistant_id=inbox.captain_assistant_id,
        session_key=session_key,
        visitor_name=visitor_name or _generate_visitor_name(),
        visitor_email=visitor_email,
        page_url=page_url,
        owner="ai",
        status="open",
        assigned_agent_uuid=agent_uuid,
        assigned_agent_name=agent_name,
    )
    db.add(convo)
    db.commit()
    db.refresh(convo)
    return convo


_NAME_UNSET = "__unset__"


def _record_message(
    db: Session, convo: Conversation, role: str, content: str,
    message_type: str = "text", author_name: str | None = None,
    content_type: str | None = None, content_attributes: dict | None = None,
) -> Message:
    msg = Message(
        conversation_id=convo.id, role=role, content=content,
        message_type=message_type, author_name=author_name,
        content_type=content_type, content_attributes=content_attributes,
    )
    db.add(msg)
    if message_type == "text":
        convo.last_message_snippet = (content or "")[:500]
    convo.last_message_at = _now()
    db.add(convo)
    db.commit()
    db.refresh(msg)
    return msg


async def _announce_messages(db: Session, inbox: Inbox, convo: Conversation, messages: list) -> None:
    """Tell the company's consoles about new widget messages, one event each."""
    for msg in messages:
        await console_events.announce(
            db, convo, {"type": "message", "message": msg.to_dict()}, inbox=inbox,
        )


async def _notify_widget(conversation_id: int, event: dict) -> None:
    """Tell the visitor's open widget that something happened.

    Best effort by design: the widget still polls as a fallback, so a socket
    that is not there costs a few seconds of latency and nothing else.
    """
    await live_channels.push(live_channels.conversation_channel(conversation_id), event)


async def _run_assistant_turn(
    inbox_id: int, conversation_id: int, message: str,
    prior_history: list, contact_dict: dict | None,
) -> None:
    """Generate and deliver the assistant's reply after the POST has returned.

    A FastAPI background task rather than a Celery task, and that is the whole
    point: this runs in the same process as the request, so the sockets held in
    live_channels are reachable. A Celery worker is a separate process and the
    registry is in-process, so a reply generated there could not be pushed to
    the visitor at all without standing up a pub/sub bridge first.

    The visitor's own message is committed and announced before this starts, so
    a failure here costs the reply, not the message. `prior_history` is passed
    by value because the caller captured it before this turn was persisted —
    re-querying it here would include the visitor message we are replying to
    and feed the model the same line twice.
    """
    db = SessionLocal()
    try:
        inbox = db.query(Inbox).filter_by(id=inbox_id).first()
        convo = db.query(Conversation).filter_by(id=conversation_id).first()
        if not inbox or not convo:
            return
        await _notify_widget(convo.id, {"type": "typing", "on": True})
        try:
            reply, handoff, pending_templates, billable = await _reply_from_assistant(
                db, inbox.captain_assistant_id, inbox.company_uuid, message,
                prior_history,
                conversation={
                    "id": convo.id, "display_id": convo.id, "inbox_id": convo.inbox_id,
                    "status": convo.status,
                },
                contact=contact_dict,
            )
        finally:
            # In a finally so a generation failure cannot leave the dots
            # spinning in the widget forever.
            await _notify_widget(convo.id, {"type": "typing", "on": False})

        assistant_msg = _record_message(db, convo, "assistant", reply)
        if billable:
            await charge_chat_reply(inbox.company_uuid)
        if handoff:
            convo.owner = "human"
            db.add(convo)
            db.commit()
            _ensure_handoff_assignee(db, inbox, convo)
            who = convo.assigned_agent_name
            _record_activity(
                db, convo,
                f"Assigned to {who}." if who else "Assigned to human agent. Please wait.",
            )
        # A lead/form/button/widget action the model called this turn — each
        # queued template becomes its own message, right after the text reply.
        template_msgs = [
            _record_message(
                db, convo, "assistant", "",
                content_type=t.get("content_type"), content_attributes=t.get("content_attributes") or {},
            )
            for t in pending_templates
        ]
        delivered = [assistant_msg, *template_msgs]
        for msg in delivered:
            await _notify_widget(convo.id, {"type": "message", "message": msg.to_dict()})
        # After the templates, so one push carries the whole turn, and after any
        # handoff above, so the summary already says the thread is a human's.
        await _announce_messages(db, inbox, convo, delivered)
        # Last, deliberately. This is an HTTP call to another service with an
        # 8s timeout, and awaiting it before the pushes above left the visitor
        # watching the typing dots stop and nothing arrive for as long as that
        # service took to answer. Nobody is waiting on the agent's bell.
        if handoff:
            await notify_assigned_agent(convo.id)
    except Exception:
        logger.exception(
            "widget: assistant turn failed for conversation %s", conversation_id,
        )
    finally:
        db.close()


def _record_activity(db: Session, convo: Conversation, text: str) -> None:
    db.add(Message(
        conversation_id=convo.id, role="activity", message_type="activity", content=text,
    ))
    convo.last_message_at = _now()
    db.add(convo)
    db.commit()


def _now():
    from sqlalchemy import func
    return func.now()


def _recent_history(db: Session, convo: Conversation) -> list:
    rows = (
        db.query(Message)
        .filter_by(conversation_id=convo.id)
        .filter(Message.role.in_(("visitor", "assistant")))
        .filter(Message.message_type == "text")
        .order_by(Message.id.desc())
        .limit(MAX_HISTORY_MESSAGES)
        .all()
    )
    rows.reverse()
    out = []
    for m in rows:
        content = _FILE_MARKER_RE.sub("", m.content or "").strip() or "(sent a file)"
        out.append({"role": "user" if m.role == "visitor" else "assistant", "content": content})
    return out


async def _reply_from_assistant(
    db: Session, assistant_id: int, company_uuid: str, message: str, history: list,
    conversation: dict | None = None, contact: dict | None = None,
) -> tuple[str, bool, list, bool]:
    """Returns (reply_text, handoff, pending_templates, billable).
    `handoff` True => a human should take over. `pending_templates` is a
    lead/form/button/widget action the model called this turn, queued by
    CustomHttpTool._present_template. `billable` True => charge one AI reply.
    """
    from app.routers.settings import is_captain_enabled, is_assistant_active
    if not is_captain_enabled(company_uuid) or not is_assistant_active(assistant_id):
        return "", False, [], False  # AI disabled — no reply, no charge

    from app.services.agent.orchestrator import AgentOrchestrator

    orch = AgentOrchestrator(
        assistant_id=assistant_id, company_uuid=company_uuid, db=db,
        conversation=conversation, contact=contact,
        customer_context=True, is_playground=False,
    )
    safe_history = [
        {"role": m.get("role"), "content": m.get("content", "")}
        for m in (history or [])
        if m.get("role") in ("user", "assistant") and m.get("content")
    ]
    safe_history.append({"role": "user", "content": message})
    try:
        result = await orch.generate_response(message_history=safe_history)
    except Exception:
        logger.exception("widget: assistant %s failed to reply", assistant_id)
        try:
            db.rollback()
        except Exception:
            pass
        return "Sorry, something went wrong on our end. Please try again in a moment.", False, [], False
    reply = str(result.get("response") or "").strip()
    templates = result.get("pending_templates") or []
    if not reply:
        return FALLBACK_REPLY, bool(result.get("handoff")), templates, bool(templates)
    return reply, bool(result.get("handoff")), templates, True


def _public_config(inbox: Inbox) -> dict:
    data = inbox.to_public_dict()
    cfg = inbox.merged_config()
    data["business_hours_open"] = _is_within_business_hours(cfg) if cfg.get("business_hours_enabled") else True
    data["channel_greeting_message"] = cfg.get("channel_greeting_message")
    data["csat_survey_rule"] = cfg.get("csat_survey_rule")
    return data


# ── identity token (HMAC verify -> signed widget token) ──────────────────────

def _verify_identity_hash(identifier: str, secret: str, given: str) -> bool:
    if not secret or not given:
        return False
    expected = hmac_mod.new(secret.encode(), identifier.encode(), hashlib.sha256).hexdigest()
    return hmac_mod.compare_digest(expected, given)


def _encode_contact_token(inbox_id: int, contact_id: int) -> str:
    return jwt.encode(
        {"inbox_id": inbox_id, "contact_id": contact_id},
        settings.jwt_secret, algorithm=settings.jwt_algorithm,
    )


def _decode_contact_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except Exception:
        return {}


# ── endpoints ────────────────────────────────────────────────────────────────

@router.get("/inboxes/{inbox_id}")
async def public_get_inbox(inbox_id: int, request: Request, host: str | None = None):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        if not _domain_allowed(inbox, request, host):
            raise HTTPException(403, "This domain is not allowed to embed this widget")
        return {"data": _public_config(inbox)}
    finally:
        db.close()


class IdentityTokenRequest(BaseModel):
    identifier: str
    identifier_hash: str
    name: str | None = None
    email: str | None = None
    phone_number: str | None = None
    avatar_url: str | None = None
    custom_attributes: dict | None = None


@router.post("/inboxes/{inbox_id}/identity-token")
async def public_identity_token(inbox_id: int, body: IdentityTokenRequest):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        cfg = inbox.merged_config()
        secret = cfg.get("identity_validation_secret")
        if cfg.get("identity_validation_enabled") and not _verify_identity_hash(
            body.identifier, secret, body.identifier_hash
        ):
            raise HTTPException(403, "Invalid identity signature")

        contact = (
            db.query(Contact)
            .filter_by(inbox_id=inbox.id, external_id=body.identifier)
            .first()
        )
        if not contact:
            contact = Contact(
                company_uuid=inbox.company_uuid, inbox_id=inbox.id, external_id=body.identifier,
            )
            db.add(contact)
        contact.name = body.name or contact.name
        contact.email = body.email or contact.email
        contact.phone_number = body.phone_number or contact.phone_number
        contact.avatar_url = body.avatar_url or contact.avatar_url
        if body.custom_attributes:
            contact.custom_attributes = {**(contact.custom_attributes or {}), **body.custom_attributes}
        db.commit()
        db.refresh(contact)
        return {"data": {"widget_auth_token": _encode_contact_token(inbox.id, contact.id)}}
    finally:
        db.close()


@router.post("/inboxes/{inbox_id}/messages")
async def public_post_message(
    inbox_id: int, request: Request, background_tasks: BackgroundTasks,
):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        body = await request.json()
        if not _domain_allowed(inbox, request, body.get("host")):
            raise HTTPException(403, "This domain is not allowed to embed this widget")

        message = (body.get("message") or body.get("content") or "").strip()
        session_key = (body.get("session_key") or "").strip()
        if not message:
            raise HTTPException(400, "message required")
        if not session_key:
            raise HTTPException(400, "session_key required")

        cfg = inbox.merged_config()

        contact = None
        identity_token = (body.get("widget_auth_token") or "").strip()
        if cfg.get("identity_validation_enabled"):
            if cfg.get("require_identity_validation") and not identity_token:
                raise HTTPException(403, "Identity token required for this inbox")
            if identity_token:
                claims = _decode_contact_token(identity_token)
                if claims.get("inbox_id") == inbox.id and claims.get("contact_id"):
                    contact = db.query(Contact).filter_by(id=claims["contact_id"]).first()

        convo = _get_or_create_conversation(
            db, inbox=inbox, session_key=session_key, page_url=body.get("page_url"),
            visitor_name=(body.get("visitor_name") or "").strip() or (contact.name if contact else None),
            visitor_email=(body.get("visitor_email") or "").strip() or (contact.email if contact else None),
        )
        if contact and not convo.contact_id:
            convo.contact_id = contact.id
            db.add(convo)
            db.commit()

        if convo.status == "resolved" and not cfg.get("allow_messages_after_resolved"):
            return {"data": {"role": "assistant", "content": RESOLVED_REPLY}}
        if getattr(convo, "blocked", False):
            return {"data": None}

        if convo.status in ("snoozed", "pending"):
            convo.status = "open"
            convo.snoozed_until = None
            db.add(convo)
            _record_activity(db, convo, "System reopened the conversation due to a new incoming message.")

        # Captured before this turn's visitor message is persisted below —
        # _reply_from_assistant appends `message` itself, so history here must
        # be prior turns only or the model sees the same message twice in a
        # row (it did: _recent_history was fetched *after* the commit, so it
        # already ended with this very message, and the model would need the
        # same answer repeated once before it actually registered).
        prior_history = _recent_history(db, convo)

        # An attachment rides along as a trailing marker line so it persists and
        # replays as a download card; the assistant only ever sees `message`.
        stored = message
        att = body.get("attachment") if isinstance(body.get("attachment"), dict) else None
        if att and att.get("url"):
            stored = "%s\n[[fc-file:%s|%s|%d]]" % (
                message, att["url"], (att.get("filename") or "file"), int(att.get("size") or 0),
            )
        visitor_msg = _record_message(db, convo, "visitor", stored)
        # The reason an agent sees the customer's message now, rather than
        # whenever the console's list poll next came round.
        await _announce_messages(db, inbox, convo, [visitor_msg])

        if convo.owner == "human":
            # A human agent owns the thread — store the message; the widget polls
            # GET /messages for the agent's reply. No auto-reply.
            return {"data": None, "visitor_message_id": visitor_msg.id}

        if not inbox.captain_assistant_id:
            fallback_msg = _record_message(db, convo, "assistant", FALLBACK_REPLY)
            await _announce_messages(db, inbox, convo, [fallback_msg])
            return {"data": {"role": "assistant", "content": FALLBACK_REPLY}, "visitor_message_id": visitor_msg.id}

        if not await can_send_chat_reply(inbox.company_uuid):
            _record_message(db, convo, "assistant", BILLING_UNAVAILABLE_REPLY)
            return {"data": {"role": "assistant", "content": BILLING_UNAVAILABLE_REPLY}}

        # Generation is the slow part of this request — a model call plus any
        # tools it decides to run. Handing it to a background task lets the
        # POST return as soon as the visitor's own message is safe, and the
        # reply arrives over the live socket (or the widget's poll) when it is
        # ready, with typing dots in between.
        background_tasks.add_task(
            _run_assistant_turn,
            inbox.id, convo.id, message, prior_history,
            (contact.to_dict() if contact else None),
        )
        return {
            "data": None,
            "visitor_message_id": visitor_msg.id,
            "pending_reply": True,
        }
    finally:
        db.close()


# A visitor filling in / submitting a delivered lead/form/button/widget template.
# Ported from Chatwoot's Captain::TemplateSubmissions::ResponseBuilder — there it
# runs off a message-update listener; here it's its own endpoint the widget calls
# when the visitor clicks Submit or a call_tool button.

class SubmissionRequest(BaseModel):
    session_key: str
    message_id: int  # the assistant message that presented the template
    custom_tool_id: int
    values: dict | None = None
    invoked_tool_slug: str | None = None  # a call_tool button click


def _clean_urls(raw) -> list[str]:
    return [u.strip() for u in (raw or []) if isinstance(u, str) and u.strip()]


def _deliver_webhook_bg(url: str, payload: dict) -> None:
    from app.services.webhook_delivery_service import deliver_webhook
    deliver_webhook(url, payload)


_GENERATED_NAME_RE = re.compile(
    r"^(?:%s)-(?:%s)-\d{4}$" % ("|".join(re.escape(w) for w in _ADJ), "|".join(re.escape(w) for w in _NOUN))
)


def _looks_generated(name: str | None) -> bool:
    """True for a name that is exactly one of our own `_generate_visitor_name()`
    placeholders (e.g. "dawn-river-4821") — used to tell "nobody has identified
    this visitor yet" apart from a real name that happens to already be set."""
    return bool(name and _GENERATED_NAME_RE.match(name))


def _identify_lead_contact(db: Session, convo: Conversation, values: dict) -> None:
    """Fills in a blank identity field from the lead form — never overwrites an
    existing value (a visitor-typed name/email on a lead form is unverified free
    text, and the contact/conversation may already carry a verified identity).

    Most widget visitors never go through identity-token validation, so
    ``convo.contact_id`` is null and there is no ``Contact`` row to update. In
    that common case the visitor's identity lives on the conversation's own
    ``visitor_name``/``visitor_email`` instead, so update those: the name
    always starts out as an auto-generated placeholder rather than truly
    blank, so a placeholder counts as "unset" for this purpose."""
    if convo.contact_id:
        contact = db.query(Contact).filter_by(id=convo.contact_id).first()
        if contact:
            changed = False
            for field, key in (("name", "name"), ("email", "email"), ("phone_number", "phone")):
                value = values.get(key)
                if value and not getattr(contact, field):
                    setattr(contact, field, str(value))
                    changed = True
            if changed:
                db.add(contact)
                db.commit()
        return

    changed = False
    name = values.get("name")
    if name and (not convo.visitor_name or _looks_generated(convo.visitor_name)):
        convo.visitor_name = str(name)
        changed = True
    email = values.get("email")
    if email and not convo.visitor_email:
        convo.visitor_email = str(email)
        changed = True
    if changed:
        db.add(convo)
        db.commit()


class IdentifyRequest(BaseModel):
    session_key: str
    email: str | None = None
    name: str | None = None


@router.post("/inboxes/{inbox_id}/identify")
async def public_identify(inbox_id: int, body: IdentifyRequest):
    """The inline "Get notified by email" card's submit — persisted the moment
    the visitor clicks it, not deferred until they happen to send another
    chat message. Ported from Chatwoot's MessagesController#update handling a
    content_type: 'input_email' message, which calls ContactIdentifyAction
    synchronously on submit rather than waiting on the next turn; reuses the
    same fill-blank-only semantics as a lead form's own identify step."""
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=body.session_key.strip()
        ).first()
        if not convo:
            raise HTTPException(404, "Conversation not found")
        values = {k: v for k, v in {"email": body.email, "name": body.name}.items() if v}
        if values:
            _identify_lead_contact(db, convo, values)
        return {"data": {"status": "ok"}}
    finally:
        db.close()


def _handle_first_submission(
    db: Session, convo: Conversation, tool: CustomTool, values: dict, background_tasks: BackgroundTasks,
) -> list:
    """One-time side effects for a template's first submission (Chatwoot's
    ResponseBuilder#handle_first_submission) — a re-submission of the same
    template updates the row but never re-fires these."""
    cfg = tool.config or {}
    if tool.kind == "lead":
        _identify_lead_contact(db, convo, values)
        payload = {"lead": tool.title, "conversation_id": convo.id, "contact_id": convo.contact_id, "fields": values}
        for url in _clean_urls(cfg.get("webhook_urls")):
            background_tasks.add_task(_deliver_webhook_bg, url, payload)
    elif tool.kind == "form":
        url = (cfg.get("webhook_url") or "").strip()
        if url:
            payload = {"form": tool.title, "conversation_id": convo.id, "contact_id": convo.contact_id, "fields": values}
            background_tasks.add_task(_deliver_webhook_bg, url, payload)

    success_text = (cfg.get("success_message") or "").strip()
    return [_record_message(db, convo, "assistant", success_text)] if success_text else []


def _save_submission(
    db: Session, inbox: Inbox, convo: Conversation, message_id: int, tool: CustomTool, values: dict,
) -> tuple[TemplateSubmission, bool]:
    submission = db.query(TemplateSubmission).filter_by(message_id=message_id).first()
    first_submission = submission is None
    if not submission:
        submission = TemplateSubmission(message_id=message_id)
    submission.company_uuid = inbox.company_uuid
    submission.custom_tool_id = tool.id
    submission.conversation_id = convo.id
    submission.contact_id = convo.contact_id
    submission.tool_kind = tool.kind
    submission.tool_title = tool.title
    submission.submitted_data = values
    db.add(submission)
    db.commit()
    db.refresh(submission)
    return submission, first_submission


def _collect_call_tool_slugs(nodes: list) -> set:
    slugs: set = set()
    for node in nodes or []:
        if not isinstance(node, dict):
            continue
        on_click = node.get("onClick")
        if isinstance(on_click, dict) and on_click.get("type") == "call_tool" and on_click.get("tool_slug"):
            slugs.add(on_click["tool_slug"])
        slugs |= _collect_call_tool_slugs(node.get("children") or [])
    return slugs


def _polish_tool_response(tool_name: str, raw_result: str) -> str:
    """Turns a raw HTTP tool result into one plain-language sentence for the
    visitor. Best-effort — a fallback line is used if the model call fails,
    never the raw JSON."""
    try:
        from openai import OpenAI
        client = OpenAI(api_key=settings.openai_api_key)
        prompt = (
            f'A tool named "{tool_name}" was just run for a customer and returned this raw JSON result:\n\n'
            f"{raw_result[:4000]}\n\n"
            "Summarize it for the customer in one or two short, friendly sentences. Pull out and mention any "
            "concrete values the JSON actually contains (ids, names, amounts, statuses, urls, etc.) — do not "
            "say no data came back if the JSON has fields in it. Never show raw JSON, field names, or code. "
            "Only say something went wrong if the result is actually an HTTP error or empty."
        )
        resp = client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
        )
        return (resp.choices[0].message.content or "").strip() or f"{tool_name} ran successfully."
    except Exception:
        logger.exception("widget: tool response polish failed for %s", tool_name)
        return f"{tool_name} ran successfully."


async def _invoke_tool_call(
    db: Session, inbox: Inbox, convo: Conversation, tool: CustomTool, slug: str, values: dict,
):
    """A call_tool button click — runs the real http tool for real (unlike a
    lead/form submit, this isn't LLM-mediated) and posts its result. The slug
    must actually be configured as a call_tool button on *this* tool's own
    widget — account-scoping alone isn't enough, or a visitor could pair any
    http tool's guessable slug with attacker-chosen values and have it executed
    with that tool's stored server-side auth."""
    widget = (tool.config or {}).get("widget") or {}
    if slug not in _collect_call_tool_slugs(widget.get("layout") or []):
        return None
    target = db.query(CustomTool).filter_by(company_uuid=inbox.company_uuid, slug=slug, kind="http").first()
    if not target:
        return None
    assistant = db.query(Assistant).filter_by(id=inbox.captain_assistant_id).first()
    if not assistant:
        return None

    from app.services.tools.custom_http_tool import CustomHttpTool
    import asyncio
    loop = asyncio.get_event_loop()
    raw_result = await loop.run_in_executor(
        None, lambda: CustomHttpTool(assistant, target, db=db, context={}).execute(**values)
    )
    polished = await loop.run_in_executor(None, _polish_tool_response, target.title, str(raw_result))
    return _record_message(db, convo, "assistant", polished)


@router.post("/inboxes/{inbox_id}/submissions")
async def public_submit_template(inbox_id: int, body: SubmissionRequest, background_tasks: BackgroundTasks):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=body.session_key.strip()
        ).first()
        if not convo:
            raise HTTPException(404, "Conversation not found")
        # The template message must actually belong to this conversation —
        # otherwise a visitor could pair someone else's message_id with
        # attacker-chosen values/tool ids.
        origin_msg = db.query(Message).filter_by(id=body.message_id, conversation_id=convo.id).first()
        if not origin_msg:
            raise HTTPException(404, "Message not found")
        tool = db.query(CustomTool).filter_by(
            id=body.custom_tool_id, company_uuid=inbox.company_uuid, customer_facing=True
        ).first()
        if not tool:
            raise HTTPException(404, "Tool not found")

        new_messages = []
        # A call_tool Function on a field-less widget (any button-kind template)
        # submits nothing, so there's no submission to record — just run the tool.
        values = {str(k): v for k, v in (body.values or {}).items() if str(k).strip()}
        if values:
            _submission, first_submission = _save_submission(db, inbox, convo, origin_msg.id, tool, values)
            if first_submission:
                new_messages += _handle_first_submission(db, convo, tool, values, background_tasks)

        if body.invoked_tool_slug:
            msg = await _invoke_tool_call(db, inbox, convo, tool, body.invoked_tool_slug, values)
            if msg:
                new_messages.append(msg)

        return {"data": {"status": "ok", "messages": [m.to_dict() for m in new_messages]}}
    finally:
        db.close()


@router.get("/inboxes/{inbox_id}/messages")
async def public_get_messages(inbox_id: int, session_key: str, after_id: int = 0):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        convo = db.query(Conversation).filter_by(inbox_id=inbox.id, session_key=session_key).first()
        if not convo:
            # has_conversation is what stops the widget opening a live socket
            # before there is anything to subscribe to. Without it this reply is
            # indistinguishable from an existing conversation with no new
            # messages, and the widget cannot tell the two apart.
            return {"data": [], "status": "open", "has_conversation": False}
        # Visitor-facing: only real chat messages ever leave here — private notes
        # (message_type='note') and system lines ('activity') are dashboard-only.
        query = (
            db.query(Message)
            .filter(Message.conversation_id == convo.id, Message.id > after_id)
            .filter(Message.message_type == "text")
        )
        if after_id:
            # Everything the visitor is meant to see, minus their own messages,
            # which are already on their screen.
            #
            # This used to be `role == "agent"` alone, and that was right while
            # the assistant's reply always travelled back in the POST body: the
            # poll only had to fetch human replies, and excluding "assistant"
            # stopped the reply rendering twice. Since the reply moved to a
            # background task it arrives over the socket instead, and the poll
            # is its fallback — so the one filter left in place was excluding
            # exactly the message the fallback exists to recover. A visitor
            # whose socket was not up yet (the first message of a conversation
            # is the common case) never saw the answer at all.
            #
            # "bot" is the resolution goodbye, which is pushed to the widget on
            # resolve and was being lost the same way. An allowlist rather than
            # `!= "visitor"` so a role added later has to be considered here
            # rather than appearing in the widget by default.
            query = query.filter(Message.role.in_(["agent", "assistant", "bot"]))
        rows = query.order_by(Message.id.asc()).all()
        return {
            "data": [m.to_dict() for m in rows],
            "status": convo.status,
            "has_conversation": True,
        }
    finally:
        db.close()


@router.websocket("/inboxes/{inbox_id}/live")
async def public_live_socket(
    websocket: WebSocket,
    inbox_id: int,
    session_key: str,
    widget_auth_token: str = "",
):
    """The visitor's live channel — agent replies and status changes arrive here.

    Replaces a four-second poll per open chat. The poll stays in the widget as a
    fallback, because this runs on the customer's own website and some networks
    will not carry a WebSocket at all.

    Auth is the session key, which is what identifies a visitor everywhere else
    on this router. An inbox with identity validation turned on gets the same
    treatment the HTTP endpoints give it: no valid token, no channel. Skipping
    that here would have made the socket a way around a check the rest of the
    router enforces.
    """
    # Everything is checked before accept(), so a caller that fails a check is
    # rejected at the handshake and never holds an open socket.
    db = _db()
    try:
        try:
            inbox = _get_inbox(db, inbox_id)
        except HTTPException:
            await live_channels.safe_close(websocket, code=4404, reason="Unknown inbox")
            return

        cfg = inbox.merged_config()
        if cfg.get("identity_validation_enabled"):
            token = (widget_auth_token or "").strip()
            if cfg.get("require_identity_validation") and not token:
                await live_channels.safe_close(websocket, code=4403, reason="Identity token required")
                return
            if token:
                try:
                    claims = _decode_contact_token(token)
                except Exception:
                    await live_channels.safe_close(websocket, code=4403, reason="Invalid identity token")
                    return
                if claims.get("inbox_id") != inbox.id:
                    await live_channels.safe_close(websocket, code=4403, reason="Identity token does not match this inbox")
                    return

        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=(session_key or "").strip()
        ).first()
        if not convo:
            # Nothing to watch yet — the visitor has not said anything. The
            # widget reconnects once it has a conversation; until then its poll
            # is doing no harm because there is nothing to poll for.
            await live_channels.safe_close(websocket, code=4409, reason="No conversation yet")
            return
        conversation_id = convo.id
    finally:
        db.close()

    channel = live_channels.conversation_channel(conversation_id)
    await websocket.accept()
    await live_channels.register(channel, websocket)
    try:
        # Messages still go over HTTP, which keeps the send path and its
        # validation unchanged. The only thing read here is the heartbeat.
        #
        # The reply matters more than it looks: nginx's proxy_read_timeout
        # counts silence *from upstream*, so a chat where nobody types would
        # have the tunnel closed under it on a timer. Answering the ping is
        # what keeps the connection alive through the proxy.
        while True:
            raw = await websocket.receive_text()
            if raw and '"ping"' in raw:
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.debug("live_channels: socket for convo %s ended", conversation_id, exc_info=True)
    finally:
        await live_channels.unregister(channel, websocket)


class CsatRequest(BaseModel):
    session_key: str
    rating: int
    feedback: str | None = None


@router.post("/inboxes/{inbox_id}/end-conversation")
async def public_end_conversation(inbox_id: int, request: Request, background_tasks: BackgroundTasks):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        body = await request.json()
        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=(body.get("session_key") or "").strip()
        ).first()
        if not convo:
            raise HTTPException(404, "Conversation not found")
        convo.status = "resolved"
        db.add(convo)
        _record_activity(db, convo, "Conversation was marked as resolved by the visitor")
        cfg = inbox.merged_config()
        # Same mining hook as the agent-side resolve; the worker checks the
        # assistant's feature_faq flag itself.
        background_tasks.add_task(run_conversation_faqs, convo.id)
        # "Capture key details as memories" — likewise gated inside the worker.
        background_tasks.add_task(run_contact_memories, convo.id)
        return {"data": {"status": "resolved", "show_csat": bool(cfg.get("csat_enabled"))}}
    finally:
        db.close()


@router.post("/inboxes/{inbox_id}/csat")
async def public_submit_csat(inbox_id: int, body: CsatRequest):
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=body.session_key.strip()
        ).first()
        if not convo:
            raise HTTPException(404, "Conversation not found")
        convo.csat_rating = max(1, min(5, int(body.rating)))
        convo.csat_feedback = (body.feedback or "").strip() or None
        db.add(convo)
        db.commit()
        return {"data": {"ok": True}}
    finally:
        db.close()


@router.post("/inboxes/{inbox_id}/attachments")
async def public_upload_attachment(
    inbox_id: int,
    file: UploadFile = File(...),
    session_key: str = Form(...),
    host: str | None = Form(None),
):
    """Store a visitor's file and hand back a URL the widget turns into a download
    card (sent as the next message's `attachment`). Files land in `uploads/widget/`."""
    db = _db()
    try:
        inbox = _get_inbox(db, inbox_id)
        convo = db.query(Conversation).filter_by(
            inbox_id=inbox.id, session_key=(session_key or "").strip()
        ).first()
        if not convo:
            raise HTTPException(404, "Conversation not found")

        raw = await file.read()
        if not raw:
            raise HTTPException(400, "Empty file")
        if len(raw) > _MAX_UPLOAD:
            raise HTTPException(413, "File too large (max 10 MB)")

        orig = os.path.basename(file.filename or "file") or "file"
        ext = os.path.splitext(orig)[1].lower()[:12]
        if ext and ext not in _ALLOWED_EXT:
            raise HTTPException(415, "This file type is not allowed")

        os.makedirs(_UPLOAD_DIR, exist_ok=True)
        stored = uuid.uuid4().hex + ext
        with open(os.path.join(_UPLOAD_DIR, stored), "wb") as fh:
            fh.write(raw)
        with open(os.path.join(_UPLOAD_DIR, stored + ".name"), "w", encoding="utf-8") as fh:
            fh.write(orig)

        return {"data": {
            "url": "/public/attachments/%s" % stored,
            "filename": orig,
            "size": len(raw),
        }}
    finally:
        db.close()


@router.get("/attachments/{name}")
def public_download_attachment(name: str):
    safe = os.path.basename(name or "")
    path = os.path.join(_UPLOAD_DIR, safe)
    if not safe or safe.endswith(".name") or not os.path.isfile(path):
        raise HTTPException(404, "Attachment not found")
    orig = safe
    try:
        with open(path + ".name", encoding="utf-8") as fh:
            orig = fh.read().strip() or safe
    except OSError:
        pass
    return FileResponse(path, filename=orig, media_type="application/octet-stream")


# ── static: widget.html + a back-compat /widget.js loader ─────────────────────

WIDGET_HTML = r"""<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Chat</title>
<script type="module" src="https://cdn.jsdelivr.net/npm/emoji-picker-element@^1/index.js"></script>
<style>
  :root { color-scheme: light only; --brand: #1f2d3d; --b-100: #f4f6fb; --brand-tint: #fbfcfe; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; background: #fff; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    display: flex; flex-direction: column; color: #1f2937;
  }

  /* ── Header (chat view only) ─────────────────────────────────────────────── */
  #head { display: none; align-items: center; gap: 10px; padding: 12px 14px;
    border-bottom: 1px solid #f1f5f9; background: #fff; min-height: 60px; }
  body.chat #head { display: flex; }
  #head-avatar { width: 36px; height: 36px; border-radius: 50%; background: var(--brand); color: #fff;
    font-size: 13px; font-weight: 700; display: flex; align-items: center; justify-content: center;
    flex-shrink: 0; position: relative; }
  #head-avatar-dot { position: absolute; bottom: 1px; right: 1px; width: 9px; height: 9px;
    border-radius: 50%; background: #22c55e; border: 2px solid #fff; }
  #head .grow { flex: 1; min-width: 0; }
  #heading { margin: 0; font-size: 14px; font-weight: 400; color: #0f172a;
    display: flex; align-items: center; gap: 6px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #online-dot { display: none; }
  #tagline { margin: 1px 0 0; font-size: 11.5px; color: #64748b;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .icon-btn { border: none; background: transparent; color: #94a3b8; cursor: pointer;
    padding: 5px; display: flex; align-items: center; justify-content: center;
    border-radius: 8px; flex-shrink: 0; }
  .icon-btn:hover { background: #f1f5f9; color: #475569; }
  .icon-btn svg { width: 18px; height: 18px; fill: currentColor; }
  #back-btn, #end-btn, #close-btn { display: none; }
  body.chat #back-btn { display: flex; }

  /* ── Home / welcome screen ──────────────────────────────────────────────── */
  #home { flex: 1; display: none; flex-direction: column; padding: 28px 22px 20px;
    overflow-y: auto; background: #fff; }
  body:not(.chat) #home { display: flex; }
  body:not(.chat) #log, body:not(.chat) #composer, body:not(.chat) #prechat, body:not(.chat) #resolved-footer { display: none !important; }
  #home-heading { margin: 0; font-size: 24px; font-weight: 400; color: #0f172a; }
  #home-tagline { margin: 10px 0 0; font-size: 14px; color: #64748b; line-height: 1.55; }
  #home-card { margin-top: auto; border-radius: 14px; padding: 16px; background: #fff;
    border: 1px solid #e8ebf0; box-shadow: 0 8px 24px rgba(15,23,42,.07);
    display: flex; flex-direction: column; gap: 14px; }
  #home-card-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  #home-card-titles { min-width: 0; }
  #home-card-avatar { width: 40px; height: 40px; border-radius: 50%; background: var(--brand); color: #fff;
    display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; flex-shrink: 0; }
  #home-card-title { margin: 0; font-size: 14px; font-weight: 700; color: #0f172a; }
  #home-card-sub { margin: 3px 0 0; font-size: 12.5px; color: #64748b; line-height: 1.45; }
  #start-btn { width: 100%; border: none; border-radius: 12px; background: var(--brand); color: #fff;
    font-size: 14px; font-weight: 700; padding: 12px 16px; cursor: pointer;
    display: flex; align-items: center; justify-content: space-between; }
  #start-btn svg { width: 16px; height: 16px; fill: currentColor; }

  /* ── Message log ────────────────────────────────────────────────────────── */
  #log { flex: 1; overflow-y: auto; padding: 16px 14px; display: flex; flex-direction: column;
    gap: 10px; background: #f8fafc; }
  .status-text { align-self: center; background: #e2e8f0; color: #64748b; font-size: 11px;
    padding: 4px 12px; border-radius: 100px; max-width: 92%; text-align: center; }
  #hours-banner { align-self: center; background: #fef3c7; color: #92400e; }
  .day-sep { align-self: center; font-size: 11px; color: #94a3b8; background: #e8edf2;
    padding: 3px 12px; border-radius: 100px; margin: 4px 0; }

  .row { display: flex; flex-direction: column; max-width: 78%; }
  .row.out { align-self: flex-end; align-items: flex-end; }
  .row.in { align-self: flex-start; flex-direction: column; align-items: flex-start; max-width: 88%; }
  .row.in .msg-body { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
  .msg-avatar { display: none; }
  .msg-sender { font-size: 10.5px; color: #94a3b8; margin-bottom: 3px; }
  .msg { padding: 9px 14px; border-radius: 18px; font-size: 13.5px; line-height: 1.5;
    white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; }
  .row.in .msg { background: #fff; color: #1e293b; border: 1px solid #f1f5f9;
    border-bottom-left-radius: 4px; box-shadow: 0 1px 3px rgba(0,0,0,.06); white-space: normal; }
  .row.out .msg { background: var(--brand); color: #fff; border-bottom-right-radius: 4px; }
  .msg.msg-file { padding: 0; background: transparent !important; border: none !important; box-shadow: none !important; }
  .row.in .msg p { margin: 0 0 6px; } .row.in .msg p:last-child { margin-bottom: 0; }
  .row.in .msg ol, .row.in .msg ul { margin: 4px 0; padding-left: 20px; }
  .row.in .msg ol { list-style: decimal; } .row.in .msg ul { list-style: disc; }
  .row.in .msg li { margin: 2px 0; }
  .row.in .msg code { background: #f1f5f9; border-radius: 4px; padding: 1px 4px; font-size: 12px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .row.in .msg a { color: var(--brand); text-decoration: underline; word-break: break-all; }
  .row.in .msg h1, .row.in .msg h2, .row.in .msg h3,
  .row.in .msg h4, .row.in .msg h5, .row.in .msg h6 { margin: 10px 0 6px; font-weight: 700; line-height: 1.3; }
  .row.in .msg h1:first-child, .row.in .msg h2:first-child, .row.in .msg h3:first-child,
  .row.in .msg h4:first-child, .row.in .msg h5:first-child, .row.in .msg h6:first-child { margin-top: 0; }
  .row.in .msg h1 { font-size: 16px; }
  .row.in .msg h2 { font-size: 15px; }
  .row.in .msg h3, .row.in .msg h4, .row.in .msg h5, .row.in .msg h6 { font-size: 13.5px; }
  .row.in .msg blockquote { margin: 6px 0; padding-left: 10px; border-left: 3px solid #e2e8f0;
    color: #64748b; font-style: italic; }
  .row.in .msg hr { border: none; border-top: 1px solid #e2e8f0; margin: 10px 0; }
  .row.in .msg del { opacity: .7; }
  .row.in .msg pre { background: #f1f5f9; border-radius: 8px; padding: 8px 10px; margin: 6px 0;
    overflow-x: auto; }
  .row.in .msg pre code { background: transparent; padding: 0; display: block; white-space: pre; }
  .row.in .msg table { border-collapse: collapse; margin: 6px 0; font-size: 12px; }
  .row.in .msg th, .row.in .msg td { border: 1px solid #e2e8f0; padding: 4px 8px; text-align: left; }
  .row.in .msg th { background: #f8fafc; }
  .row.in .msg img { max-width: 100%; border-radius: 8px; margin: 6px 0; display: block; }
  .row.in .msg input[type="checkbox"] { margin-right: 6px; vertical-align: middle; }
  .msg-time { font-size: 10px; color: #b0bec5; margin-top: 3px; }
  #typing { align-self: flex-start; display: none; background: #fff; border: 1px solid #f1f5f9;
    border-radius: 18px; border-bottom-left-radius: 4px; padding: 11px 14px;
    box-shadow: 0 1px 3px rgba(0,0,0,.06); }
  #typing.on { display: flex; gap: 4px; }
  #typing span { width: 6px; height: 6px; border-radius: 50%; background: #94a3b8;
    animation: td 1s infinite ease-in-out; }
  #typing span:nth-child(2) { animation-delay: .15s; }
  #typing span:nth-child(3) { animation-delay: .3s; }
  @keyframes td { 0%, 60%, 100% { transform: translateY(0); opacity: .5; } 30% { transform: translateY(-4px); opacity: 1; } }

  /* ── File attachment card ──────────────────────────────────────────────── */
  .file-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px;
    text-decoration: none; min-width: 190px; max-width: 260px; }
  .row.out .file-card { background: var(--brand); color: #fff; }
  .row.in .file-card { background: #fff; color: #1f2937; border: 1px solid #eef2f7; }
  .file-card svg { width: 18px; height: 18px; fill: currentColor; display: block; }
  .file-card .file-ic { flex-shrink: 0; opacity: .9; }
  .file-card .file-meta { display: flex; flex-direction: column; min-width: 0; }
  .file-card .file-name { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .file-card .file-sz { font-size: 10.5px; opacity: .7; }
  .file-card .file-dl { margin-left: auto; flex-shrink: 0; opacity: .85; }

  /* ── Email-collect in-stream card ──────────────────────────────────────── */
  .email-card { align-self: stretch; background: #fff; border: 1px solid #eef2f7; border-radius: 14px;
    padding: 14px; display: flex; flex-direction: column; gap: 10px;
    box-shadow: 0 6px 18px rgba(15,23,42,.06); }
  .email-card-title { margin: 0; font-size: 13px; font-weight: 700; color: #0f172a; }
  .email-card-row { display: flex; align-items: center; gap: 6px; border: 1px solid #e2e8f0;
    border-radius: 10px; padding: 4px 4px 4px 10px; }
  .email-card-row input { flex: 1; border: none; outline: none; font-size: 13px;
    font-family: inherit; background: transparent; }
  .email-card-row button { border: none; background: var(--brand); color: #fff; border-radius: 8px;
    width: 30px; height: 30px; font-size: 17px; line-height: 1; cursor: pointer;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0; }

  /* ── CSAT card (inline, centered in the conversation) ──────────────────── */
  .csat-card { align-self: stretch; background: #fff; border: 1px solid #eef2f7; border-radius: 14px;
    padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 12px;
    box-shadow: 0 6px 18px rgba(15,23,42,.06); }
  .csat-card .csat-q { margin: 0; font-size: 13px; font-weight: 600; color: #334155; text-align: center; }
  .csat-card .csat-options { display: flex; gap: 6px; }
  .csat-star { border: none; background: none; font-size: 26px; line-height: 1; padding: 2px;
    cursor: pointer; color: #d1d5db; transition: color .12s, transform .1s; }
  .csat-star.on { color: #f59e0b; }
  .csat-star:hover { transform: scale(1.12); }
  .csat-emoji { border: none; background: none; font-size: 24px; padding: 5px; border-radius: 10px;
    cursor: pointer; filter: grayscale(1); opacity: .55;
    transition: filter .12s, opacity .12s, transform .1s, background .12s; }
  .csat-emoji:hover { transform: scale(1.12); }
  .csat-emoji.selected { filter: none; opacity: 1; transform: scale(1.12); background: #f3f4f6; }
  .csat-fb-row { display: flex; align-items: center; gap: 6px; width: 100%;
    border: 1px solid #e2e8f0; border-radius: 10px; padding: 3px 3px 3px 12px; }
  .csat-fb-row input { flex: 1; border: none; outline: none; font-size: 12.5px; font-family: inherit; background: transparent; }
  .csat-fb-row button { border: none; background: var(--brand); color: #fff; border-radius: 8px;
    width: 30px; height: 30px; font-size: 16px; line-height: 1; cursor: pointer; flex-shrink: 0; }
  .csat-fb-row button:disabled { opacity: .5; cursor: default; }

  /* ── Pre-chat form ─────────────────────────────────────────────────────── */
  #prechat { display: none; flex: 1; flex-direction: column; gap: 18px; padding: 24px 20px;
    overflow-y: auto; background: #f5f6f8; color-scheme: light only; }
  #prechat-message { margin: 0; font-size: 14px; font-weight: 400; color: var(--brand); line-height: 1.5; }
  #prechat-fields { display: flex; flex-direction: column; gap: 16px; }
  .pcf-field { display: block; }
  .pcf-field label { display: block; font-size: 13px; font-weight: 600; color: #1e293b; margin: 0 0 6px 0; }
  .pcf-field input, .pcf-field textarea { border: 1px solid #e2e8f0; border-radius: 8px;
    padding: 10px 12px; font-size: 13.5px; font-family: inherit; outline: none; width: 100%;
    color: #1f2937; background: #fff !important; color-scheme: light only; }
  .pcf-field textarea { resize: none; min-height: 80px; }
  .pcf-field input::placeholder, .pcf-field textarea::placeholder { color: #9ca3af; }
  .pcf-field input:focus, .pcf-field textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(31,45,61,.08); }
  .pcf-phone { position: relative; display: flex; gap: 0; border: 1px solid #e2e8f0; border-radius: 8px;
    background: #fff !important; transition: border-color .15s, box-shadow .15s; }
  .pcf-phone.focused { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(31,45,61,.08); }
  .pcf-cc-btn { display: flex; align-items: center; gap: 5px; padding: 0 10px; height: 42px;
    border: none; border-right: 1px solid #e2e8f0; border-radius: 8px 0 0 8px; background: #f8fafc !important;
    cursor: pointer; flex-shrink: 0; color-scheme: light only; color: #1f2937 !important; }
  .pcf-cc-flag { font-size: 17px; line-height: 1; }
  .pcf-cc-btn svg { width: 11px; height: 11px; fill: #64748b !important; }
  .pcf-phone-box { flex: 1; display: flex; align-items: center; gap: 7px; padding: 0 12px;
    height: 42px; border: none; background: transparent !important; }
  .pcf-cc-code { font-size: 13px; color: #334155; flex-shrink: 0; }
  .pcf-phone-box input { flex: 1; border: none; outline: none; font-size: 13.5px; font-family: inherit;
    background: transparent !important; padding: 0; height: 100%; color: #1f2937 !important; color-scheme: light only; }
  .pcf-cc-menu { position: absolute; top: 46px; left: 0; z-index: 30; width: 264px;
    background: #fff !important; border: 1px solid #e2e8f0; border-radius: 10px;
    box-shadow: 0 14px 36px rgba(15,23,42,.16); padding: 8px; color-scheme: light only; }
  .pcf-cc-search { width: 100%; border: 1px solid #93c5fd; border-radius: 8px; padding: 9px 11px;
    font-size: 12.5px; font-family: inherit; outline: none; margin-bottom: 6px;
    box-shadow: 0 0 0 3px rgba(59,130,246,.12); background: #fff !important; color: #1f2937 !important; }
  .pcf-cc-list { max-height: 176px; overflow-y: auto; }
  .pcf-cc-item { display: flex; align-items: center; gap: 9px; padding: 8px; cursor: pointer;
    border-radius: 6px; font-size: 12.5px; color: #1f2937; }
  .pcf-cc-item:hover { background: #f1f5f9; }
  .pcf-cc-item .pcf-cc-flag { font-size: 15px; }
  .pcf-cc-item .nm { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
  .pcf-cc-item .dc { color: #64748b; }
  #prechat button[type="submit"] { align-self: stretch; border: none; border-radius: 10px; background: var(--brand) !important;
    color: #fff !important; font-size: 14px; font-weight: 600; padding: 12px 14px; cursor: pointer; margin-top: 6px;
    letter-spacing: 0.01em; }

  /* ── Resolved / locked footer (shown instead of the composer once a       */
  /*    conversation is resolved and the inbox disallows further messages) ── */
  #resolved-footer { display: none; padding: 0 14px 14px 14px; background: #f8fafc; }
  #resolved-footer button { width: 100%; border: none; border-radius: 10px; background: var(--brand);
    color: #fff; font-size: 14px; font-weight: 600; padding: 12px 14px; cursor: pointer; letter-spacing: 0.01em; }
  #resolved-footer button:hover { opacity: .92; }

  /* ── Composer ──────────────────────────────────────────────────────────── */
  #composer { padding: 0 14px 14px 14px; background: #f8fafc; }
  #composer-inner { display: flex; align-items: flex-end; gap: 4px; padding: 4px 6px;
    background: #fff; border: 1px solid #e8edf2; border-radius: 8px;
    box-shadow: 0 2px 10px rgba(0,0,0,0.04); flex: 1; }
  #text { flex: 1; border: none; padding: 10px 8px; font-size: 13.5px; resize: none;
    background: transparent; color: #1e293b; outline: none; font-family: inherit;
    max-height: 96px; line-height: 1.45; }
  #text:focus { outline: none !important; box-shadow: none !important; }
  #text::placeholder { color: #94a3b8; }
  #text:disabled { color: #b0b6c0; }
  #composer-inner .icon-btn { color: #94a3b8; padding: 8px; }
  #composer-inner .icon-btn:hover { color: #475569; background: #f1f5f9; }
  #send { display: none; }
  #send:disabled { opacity: .4; cursor: default; }
  #emoji-panel { display: none; position: absolute; bottom: 96px; right: 14px; background: #fff;
    border: 1px solid #e2e8f0; border-radius: 12px; padding: 0;
    box-shadow: 0 8px 28px rgba(0,0,0,.12); z-index: 100; overflow: hidden; width: 320px; }
  emoji-picker { --num-columns: 8; --emoji-size: 1.25rem; --background: #fff; 
    --input-border-color: #e2e8f0; --indicator-color: var(--brand);
    width: 100%; height: 320px; }
  emoji-picker::part(skintone-button) { display: none !important; }
  emoji-picker::part(skin-tone-button) { display: none !important; }
  emoji-picker::part(skin-tone-picker) { display: none !important; }
  emoji-picker::part(skin-tone) { display: none !important; }

  /* ── Templates (lead/form/button/widget actions rendered in-chat) ─────── */
  .tpl-card { display: flex; flex-direction: column; gap: 12px; background: #fff;
    border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px; max-width: 100%; }
  .tpl-title { margin: 0; font-size: 14px; font-weight: 700; color: #1f2937; }
  .tpl-text { margin: 0; font-size: 13.5px; color: #334155; white-space: pre-wrap; }
  .tpl-field { display: flex; flex-direction: column; gap: 6px; }
  .tpl-field label { font-size: 12.5px; font-weight: 700; color: #1f2937; }
  .tpl-field input, .tpl-field textarea, .tpl-field select { border: 1px solid #e2e8f0;
    border-radius: 8px; padding: 10px 12px; font-size: 13.5px; font-family: inherit;
    outline: none; width: 100%; color: #1f2937; background: #fff; box-sizing: border-box; }
  .tpl-field textarea { resize: none; min-height: 70px; }
  .tpl-field input:focus, .tpl-field textarea:focus, .tpl-field select:focus { border-color: var(--brand); }
  .tpl-field input:disabled, .tpl-field textarea:disabled, .tpl-field select:disabled { opacity: .6; }
  .tpl-btn { border: none; border-radius: 8px; background: var(--brand); color: #fff;
    font-size: 13.5px; font-weight: 700; padding: 10px 14px; cursor: pointer; text-align: center;
    text-decoration: none; display: inline-block; }
  .tpl-btn:disabled { opacity: .5; cursor: default; }
  .tpl-options { display: flex; flex-wrap: wrap; gap: 6px; }
  .tpl-opt { border: 1px solid #e2e8f0; border-radius: 999px; background: #fff; color: #1f2937;
    font-size: 12.5px; font-weight: 600; padding: 7px 12px; cursor: pointer; }
  .tpl-opt.selected { border-color: var(--brand); background: var(--brand-tint); color: var(--brand); }
  .tpl-note { margin: 0; font-size: 12px; font-style: italic; color: #94a3b8; }
  .tpl-cards { display: flex; flex-direction: column; gap: 10px; }</style>
</head>
<body class="chat">
  <div id="head">
    <button id="back-btn" class="icon-btn" type="button" aria-label="Back">
      <svg viewBox="0 0 24 24"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
    </button>
    <div class="grow">
      <div id="heading"><span id="heading-text">Chat</span><span id="online-dot"></span></div>
      <div id="tagline"></div>
    </div>
    <button id="end-btn" class="icon-btn" type="button" aria-label="End conversation" title="End conversation">
      <svg viewBox="0 0 24 24"><path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4z"/></svg>
    </button>
    <button id="close-btn" class="icon-btn" type="button" aria-label="Close">
      <svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
    </button>
  </div>

  <div id="home">
    <h2 id="home-heading">Hi There</h2>
    <p id="home-tagline"></p>
    <div id="home-card">
      <div id="home-card-row">
        <div id="home-card-titles">
          <p id="home-card-title">We are online</p>
          <p id="home-card-sub">Typically replies in a few minutes</p>
        </div>
        <div id="home-card-avatar">W</div>
      </div>
      <button id="start-btn" type="button">
        <span id="start-label">Start Conversation</span>
        <svg viewBox="0 0 24 24"><path d="M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z"/></svg>
      </button>
    </div>
  </div>

  <div id="log">
    <div id="hours-banner" class="status-text" style="display:none"></div>
    <div id="typing"><span></span><span></span><span></span></div>
  </div>

  <form id="prechat">
    <p id="prechat-message">Share your queries or comments here.</p>
    <div id="prechat-fields"></div>
    <button type="submit">Start Conversation</button>
  </form>

  <div id="emoji-panel"></div>
  <div id="composer">
    <div id="composer-inner">
      <input id="file-input" type="file" style="display:none" />
      <textarea id="text" rows="1" placeholder="Type your message..."></textarea>
      <button id="file-btn" class="icon-btn" type="button" aria-label="Attach" style="display:none">
        <svg viewBox="0 0 24 24"><path d="M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6h-1.5z"/></svg>
      </button>
      <button id="emoji-btn" class="icon-btn" type="button" aria-label="Emoji" style="display:none">
        <svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM8.5 9.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5zm7 0a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5zM7 14h10a5 5 0 0 1-10 0z"/></svg>
      </button>
      <button id="send" class="icon-btn" aria-label="Send">
        <svg viewBox="0 0 24 24"><path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"/></svg>
      </button>
    </div>
  </div>
  <div id="resolved-footer">
    <button id="new-convo-btn" type="button">Start a new conversation</button>
  </div>

<script>
(function () {
  var params = new URLSearchParams(location.search);
  var inboxId = params.get('inbox_id');
  var hostParam = params.get('host') || '';
  var sessionKeyParam = params.get('session_key') || '';
  var autoStart = params.get('start') === '1';
  var apiRoot = location.pathname.replace(/\/widget\.html$/, '');
  var base = apiRoot + '/public/inboxes/' + encodeURIComponent(inboxId);

  var lastMessageId = 0;
  var widgetAuthToken = null;
  var visitorName = null;
  var visitorEmail = null;
  var visitorPhone = null;
  var cfg = {};
  var allowEnd = false;
  var lastDayKey = '';

  // The visitor's name/email/phone, once known, live on the HOST PAGE as a
  // first-party cookie (same scoping as the session cookie) — set by the SDK
  // (frontend/src/sdk/iframe-helper.js) and handed to this iframe via the
  // `identity` URL param below. This iframe itself is served from captain-api's
  // origin and is the SAME regardless of which host page embeds it, so it must
  // NOT keep its own storage here — that would leak identity across different
  // host pages/websites instead of scoping it correctly per website.
  try {
    var identityParam = params.get('identity');
    if (identityParam) {
      var savedIdentity = JSON.parse(identityParam);
      if (savedIdentity.name) visitorName = savedIdentity.name;
      if (savedIdentity.email) visitorEmail = savedIdentity.email;
      if (savedIdentity.phone) visitorPhone = savedIdentity.phone;
    }
  } catch (e) {}
  function saveIdentity() {
    toParent('identitySet', { name: visitorName, email: visitorEmail, phone: visitorPhone });
  }

  var $ = function (id) { return document.getElementById(id); };
  var log = $('log'), text = $('text'), send = $('send'), typing = $('typing');
  var headingText = $('heading-text'), tagline = $('tagline');
  var onlineDot = $('online-dot'), hoursBanner = $('hours-banner');
  var homeHeading = $('home-heading'), homeTagline = $('home-tagline');
  var homeCardAvatar = $('home-card-avatar'), homeCardTitle = $('home-card-title'), homeCardSub = $('home-card-sub');
  var startBtn = $('start-btn'), startLabel = $('start-label');
  var backBtn = $('back-btn'), endBtn = $('end-btn'), closeBtn = $('close-btn');
  var resolvedFooter = $('resolved-footer'), newConvoBtn = $('new-convo-btn');
  var composer = $('composer'), preChat = $('prechat'), preChatMessage = $('prechat-message'), preChatFields = $('prechat-fields');
  var emojiBtn = $('emoji-btn'), emojiPanel = $('emoji-panel'), fileBtn = $('file-btn'), fileInput = $('file-input');

  function sessionKey() { return sessionKeyParam; }
  function withHost(url) { return url + (url.indexOf('?') === -1 ? '?' : '&') + 'host=' + encodeURIComponent(hostParam); }
  function toParent(event, extra) {
    try { parent.postMessage('floatchat-widget:' + JSON.stringify(Object.assign({ event: event }, extra || {})), '*'); } catch (e) {}
  }
  function stripHtml(s) { var d = document.createElement('div'); d.innerHTML = s || ''; return (d.textContent || '').trim(); }
  // XSS-safe Markdown -> HTML for assistant/agent replies only. HTML is escaped
  // first, so no raw markup from the source is ever honoured. Covers the same
  // GFM surface as the dashboard's react-markdown+remark-gfm renderer (see
  // frontend/src/components/captain/FormattedMessage.tsx): headings, bold,
  // italic, strikethrough, inline/fenced code, links, images, blockquotes,
  // horizontal rules, ordered/bulleted/task lists, and pipe tables.
  function mdInline(s) {
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    // Code spans are pulled out into placeholders before every other inline
    // rule runs, so `**not bold**` inside backticks renders literally instead
    // of the bold/link/etc. regexes reaching into the already-built <code> text.
    // The placeholder is built from an actual NUL char at runtime (never typed
    // as a literal escape in source) so it can't collide with any real message
    // text -- unlike a plain digit-with-spaces marker, which would misfire on an
    // ordinary number in the message, e.g. "call 1 or 2 for options".
    var NUL = String.fromCharCode(0);
    var codeSpans = [];
    s = s.replace(/`([^`\n]+)`/g, function (_, code) {
      codeSpans.push(code);
      return NUL + (codeSpans.length - 1) + NUL;
    });
    s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, '<img alt="$1" src="$2" loading="lazy">');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]+)/g,
      '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(new RegExp(NUL + '(\\d+)' + NUL, 'g'), function (_, idx) { return '<code>' + codeSpans[Number(idx)] + '</code>'; });
    return s;
  }
  function mdTableRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }
  function mdToHtml(src) {
    var lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var out = [], list = null, li = null, para = [], quote = null;
    function flushPara() {
      if (para.length) { out.push('<p>' + para.map(mdInline).join('<br>') + '</p>'); para = []; }
    }
    function flushLi() { if (li !== null && list) { list.items.push(li); li = null; } }
    function flushList() {
      flushLi();
      if (list) {
        out.push('<' + list.tag + '>' +
          list.items.map(function (x) { return '<li>' + x + '</li>'; }).join('') +
          '</' + list.tag + '>');
        list = null;
      }
    }
    function flushQuote() {
      if (quote) { out.push('<blockquote>' + mdToHtml(quote.join('\n')) + '</blockquote>'); quote = null; }
    }
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];

      // Fenced code block: ``` or ~~~, run to a matching closing fence (or EOF).
      var fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        flushList(); flushPara(); flushQuote();
        var closeRe = new RegExp('^\\s{0,3}' + fence[1].charAt(0) + '{' + fence[1].length + ',}\\s*$');
        var codeLines = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) { codeLines.push(lines[i]); i++; }
        i++;
        var escaped = codeLines.join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        out.push('<pre><code>' + escaped + '</code></pre>');
        continue;
      }

      // Horizontal rule: three-or-more -, * or _ alone on a line.
      if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushList(); flushPara(); flushQuote();
        out.push('<hr>');
        i++; continue;
      }

      // ATX heading: # .. ######
      var h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) {
        flushList(); flushPara(); flushQuote();
        var level = h[1].length;
        out.push('<h' + level + '>' + mdInline(h[2]) + '</h' + level + '>');
        i++; continue;
      }

      // Pipe table: a header row immediately followed by a |---|---| delimiter row.
      if (/^\s*\|?.+\|.*$/.test(line) && lines[i + 1] && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        flushList(); flushPara(); flushQuote();
        var headerCells = mdTableRow(line);
        var aligns = mdTableRow(lines[i + 1]).map(function (c) {
          var left = /^:/.test(c), right = /:$/.test(c);
          return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
        });
        i += 2;
        var rows = [];
        while (i < lines.length && /^\s*\|?.+\|.*$/.test(lines[i])) { rows.push(mdTableRow(lines[i])); i++; }
        var alignAttr = function (idx) { return aligns[idx] ? ' style="text-align:' + aligns[idx] + '"' : ''; };
        var thead = '<thead><tr>' + headerCells.map(function (c, idx) {
          return '<th' + alignAttr(idx) + '>' + mdInline(c) + '</th>';
        }).join('') + '</tr></thead>';
        var tbody = '<tbody>' + rows.map(function (r) {
          return '<tr>' + r.map(function (c, idx) { return '<td' + alignAttr(idx) + '>' + mdInline(c) + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody>';
        out.push('<table>' + thead + tbody + '</table>');
        continue;
      }

      // Blockquote: consecutive `>`-prefixed lines, rendered recursively so a
      // quote can itself contain lists/headings/etc.
      var bq = /^\s{0,3}>\s?(.*)$/.exec(line);
      if (bq) {
        flushList(); flushPara();
        if (!quote) quote = [];
        quote.push(bq[1]);
        i++; continue;
      }
      flushQuote();

      var m = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
      var b = /^\s*[-*+]\s+(.*)$/.exec(line);
      if (m || b) {
        flushPara();
        var tag = m ? 'ol' : 'ul';
        var itemText = m ? m[2] : b[1];
        var task = /^\[( |x|X)\]\s+/.exec(itemText);
        if (!list || list.tag !== tag) { flushList(); list = { tag: tag, items: [] }; }
        else { flushLi(); }
        li = task
          ? '<input type="checkbox" disabled' + (task[1].toLowerCase() === 'x' ? ' checked' : '') + '> ' + mdInline(itemText.slice(task[0].length))
          : mdInline(itemText);
        i++; continue;
      }
      if (/^\s+\S/.test(line) && li !== null) { li += '<br>' + mdInline(line.trim()); i++; continue; }
      if (/^\s*$/.test(line)) { flushList(); flushPara(); i++; continue; }
      flushList();
      para.push(line);
      i++;
    }
    flushList(); flushPara(); flushQuote();
    return out.join('');
  }
  function botName() { return String(cfg.bot_name || cfg.name || 'Bot'); }
  function initial(s) { return (String(s || '').trim().charAt(0) || 'B').toUpperCase(); }
  function hexToTint(hex) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    var n = parseInt(hex, 16);
    if (isNaN(n)) return '#fbfcfe';
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',0.06)';
  }
  function fmtTime(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  function dayKey(iso) {
    var d = iso ? new Date(iso) : new Date();
    return isNaN(d.getTime()) ? '' : d.toDateString();
  }
  function fmtSize(n) {
    n = parseInt(n, 10) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  var FILE_RE = /^([\s\S]*?)\n?\[\[fc-file:([^|\]]+)\|([^|\]]*)\|(\d+)\]\]\s*$/;
  function fileCardEl(url, name, size) {
    var href = url && url.charAt(0) === '/' ? apiRoot + url : url;
    var a = document.createElement('a');
    a.className = 'file-card';
    a.href = href; a.target = '_blank'; a.rel = 'noopener';
    if (name) a.setAttribute('download', name);
    a.innerHTML =
      '<span class="file-ic"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 7V3.5L18.5 9H13z"/></svg></span>' +
      '<span class="file-meta"><span class="file-name"></span><span class="file-sz"></span></span>' +
      '<span class="file-dl"><svg viewBox="0 0 24 24"><path d="M12 16l-5-5 1.4-1.4L11 12.2V4h2v8.2l2.6-2.6L17 11l-5 5zm-7 2h14v2H5v-2z"/></svg></span>';
    a.querySelector('.file-name').textContent = name || 'file';
    a.querySelector('.file-sz').textContent = fmtSize(size);
    return a;
  }

  function daySep(dk) {
    if (!dk || dk === lastDayKey) return;
    lastDayKey = dk;
    var sep = document.createElement('div');
    sep.className = 'day-sep';
    sep.textContent = dk === new Date().toDateString() ? 'Today' : dk;
    log.insertBefore(sep, typing);
  }

  // Backup dedup independent of `id` (the id-based check below only catches a
  // re-add once a message HAS a real id — the id-less window right after an
  // optimistic add, before the send POST returns, can't be covered that way).
  // Same content added again within 4s from the same "side" (visitor vs.
  // bot/agent) is treated as a re-render of the same message, not a
  // deliberate rapid repeat. Matched by side rather than exact role string
  // because the optimistic add uses role 'user' while a polled/backend copy
  // of the same message comes back as 'visitor' — a strict role== check let
  // that pair slip past the dedup and double-render the visitor's own
  // message when a 4s poll tick landed before the send POST resolved.
  var _recentAdds = [];
  function addMessage(role, content, id, iso, isHtml, senderName) {
    if (id) {
      var existing = document.querySelector('.row[data-id="' + id + '"]');
      if (existing) return existing;
    }
    var mine = role === 'user' || role === 'visitor' || role === 'guest' || role === 'contact';
    var now = Date.now();
    _recentAdds = _recentAdds.filter(function (r) { return now - r.ts < 4000; });
    if (!isHtml) {
      var dup = _recentAdds.filter(function (r) {
        return r.content === content && (r.role === role || (r.mine && mine));
      })[0];
      if (dup && dup.row.isConnected) return dup.row;
    }
    daySep(dayKey(iso));

    var fileM = (!isHtml && typeof content === 'string') ? FILE_RE.exec(content) : null;

    var row = document.createElement('div');
    row.className = 'row ' + (mine ? 'out' : 'in');
    if (id) row.setAttribute('data-id', id);

    var bubble = document.createElement('div');
    bubble.className = 'msg';
    if (fileM) {
      bubble.classList.add('msg-file');
      bubble.appendChild(fileCardEl(fileM[2], fileM[3] || (fileM[1] || '').replace(/^\s*📎\s*/, '').trim(), fileM[4]));
    } else if (isHtml) {
      bubble.innerHTML = content;
    } else if (mine) {
      bubble.textContent = content;
    } else {
      // Assistant / agent text — render Markdown (lists, bold, links); HTML is
      // escaped inside mdToHtml so this is safe.
      bubble.innerHTML = mdToHtml(content);
    }

    var meta = document.createElement('div');
    meta.className = 'msg-time';

    if (mine) {
      meta.textContent = fmtTime(iso);
      row.appendChild(bubble);
      row.appendChild(meta);
    } else {
      var nm = senderName || (role === 'agent' ? 'Support' : botName());
      var av = document.createElement('div');
      av.className = 'msg-avatar';
      av.textContent = initial(nm);
      var body = document.createElement('div');
      body.className = 'msg-body';
      meta.textContent = nm + ' · ' + fmtTime(iso);
      body.appendChild(bubble);
      body.appendChild(meta);
      row.appendChild(av);
      row.appendChild(body);
    }
    log.insertBefore(row, typing);
    log.scrollTop = log.scrollHeight;
    if (!isHtml) _recentAdds.push({ role: role, content: content, ts: now, row: row, mine: mine });
    return row;
  }
  function addStatus(msg) {
    var d = document.createElement('div');
    d.className = 'status-text';
    d.textContent = msg;
    log.insertBefore(d, typing);
    log.scrollTop = log.scrollHeight;
  }
  function showTyping(on) { typing.className = on ? 'on' : ''; if (on) log.scrollTop = log.scrollHeight; }
  function trackId(m) { lastMessageId = Math.max(lastMessageId, parseInt(m.id, 10) || 0); }

  function setResolvedState(resolved) {
    var locked = resolved && cfg.allow_messages_after_resolved === false;
    text.disabled = locked; send.disabled = locked;
    text.placeholder = locked ? 'This conversation has been resolved.' : 'Type your message...';
    if (resolved) endBtn.style.display = 'none';
    composer.style.display = locked ? 'none' : 'flex';
    resolvedFooter.style.display = locked ? 'flex' : 'none';
  }
  newConvoBtn.addEventListener('click', function () { toParent('reset', { autoStart: true }); });

  function applyConfig(c) {
    cfg = c || {};
    var color = cfg.widget_color || '#1f2d3d';
    document.documentElement.style.setProperty('--brand', color);
    document.documentElement.style.setProperty('--brand-tint', hexToTint(color));
    var flags = cfg.feature_flags || {};
    homeCardAvatar.textContent = initial(botName());
    headingText.textContent = cfg.name || cfg.welcome_heading || 'Chat';

    var away = cfg.business_hours_enabled && !cfg.business_hours_open;
    var times = { in_a_few_minutes: 'in a few minutes', in_a_few_hours: 'in a few hours', in_a_day: 'in a day' };
    onlineDot.style.display = away ? 'none' : 'inline-block';
    tagline.textContent = away
      ? (stripHtml(cfg.business_hours_unavailable_message) || 'Away at the moment')
      : ('Typically replies ' + (times[cfg.reply_time] || 'in a few minutes'));
    if (away) {
      hoursBanner.innerHTML = cfg.business_hours_unavailable_message || 'We are unavailable at the moment.';
      hoursBanner.style.display = 'block';
    }

    allowEnd = !!flags.allow_end_conversation;
    if (flags.display_emoji_picker) emojiBtn.style.display = 'flex';
    if (flags.display_file_picker) {
      fileBtn.style.display = 'flex';
      fileBtn.dataset.enabled = 'true';
    }

    // Tell the SDK we booted so it can build the launcher bubble.
    toParent('loaded', { config: { widgetColor: color } });
  }

  function showHome() {
    document.body.classList.remove('chat');
    endBtn.style.display = 'none';
    homeHeading.textContent = cfg.welcome_heading || 'Hi There';
    homeTagline.textContent = cfg.welcome_tagline || '';
    var away = cfg.business_hours_enabled && !cfg.business_hours_open;
    var times = { in_a_few_minutes: 'in a few minutes', in_a_few_hours: 'in a few hours', in_a_day: 'in a day' };
    if (away) {
      homeCardTitle.textContent = 'We are away';
      homeCardSub.innerHTML = cfg.business_hours_unavailable_message || "We'll be back soon.";
    } else {
      homeCardTitle.textContent = 'We are online';
      homeCardSub.textContent = 'Typically replies ' + (times[cfg.reply_time] || 'in a few minutes');
    }
    // Update button label: once a chat has started, always show Continue
    startLabel.textContent = chatStarted ? 'Continue Conversation' : (isNew ? 'Start Conversation' : 'Continue Conversation');
  }
  function enterChat() {
    document.body.classList.add('chat');
    endBtn.style.display = allowEnd ? 'flex' : 'none';
  }
  backBtn.addEventListener('click', showHome);

  function maybeShowEmailCard() {
    if (cfg.email_collect_enabled && !visitorEmail) showEmailCard();
  }
  function showEmailCard() {
    if (document.querySelector('.email-card')) return;
    addMessage('assistant', 'Give the team a way to reach you.', null, new Date().toISOString(), false, botName());
    var card = document.createElement('div');
    card.className = 'email-card';
    var title = document.createElement('p');
    title.className = 'email-card-title';
    title.textContent = 'Get notified by email';
    var row = document.createElement('div');
    row.className = 'email-card-row';
    var inp = document.createElement('input');
    inp.type = 'email'; inp.placeholder = 'Please enter your email';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.setAttribute('aria-label', 'Submit email'); btn.innerHTML = '&rsaquo;';
    row.appendChild(inp); row.appendChild(btn);
    card.appendChild(title); card.appendChild(row);
    log.insertBefore(card, typing);
    log.scrollTop = log.scrollHeight;
    function submitEmail() {
      var v = (inp.value || '').trim();
      if (!v || v.indexOf('@') < 1) { inp.focus(); return; }
      visitorEmail = v;
      saveIdentity();
      card.remove();
      addStatus("Thanks! We'll reach you at " + v + '.');
      // Persisted right away — visitor_email riding along on the *next* chat
      // message isn't enough, since there may never be one (they can close the
      // tab straight after this "Thanks!"). Fire-and-forget, same as a
      // template submission: the thank-you already showed optimistically.
      fetch(withHost(base + '/identify'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_key: sessionKey(), email: v }),
      }).catch(function () {});
    }
    btn.addEventListener('click', submitEmail);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitEmail(); } });
  }

  function defPlaceholder(f) { return f.placeholder || f.label || ''; }

  // ── country-code data for the phone field ───────────────────────────────
  var COUNTRIES = ("Afghanistan|AF|93,Albania|AL|355,Algeria|DZ|213,Andorra|AD|376,Angola|AO|244,Antigua and Barbuda|AG|1268,Argentina|AR|54,Armenia|AM|374,Australia|AU|61,Austria|AT|43,Azerbaijan|AZ|994,Bahamas|BS|1242,Bahrain|BH|973,Bangladesh|BD|880,Barbados|BB|1246,Belarus|BY|375,Belgium|BE|32,Belize|BZ|501,Benin|BJ|229,Bhutan|BT|975,Bolivia|BO|591,Bosnia and Herzegovina|BA|387,Botswana|BW|267,Brazil|BR|55,Brunei|BN|673,Bulgaria|BG|359,Burkina Faso|BF|226,Burundi|BI|257,Cambodia|KH|855,Cameroon|CM|237,Canada|CA|1,Cape Verde|CV|238,Central African Republic|CF|236,Chad|TD|235,Chile|CL|56,China|CN|86,Colombia|CO|57,Comoros|KM|269,Congo|CG|242,Congo (DRC)|CD|243,Costa Rica|CR|506,Cote d'Ivoire|CI|225,Croatia|HR|385,Cuba|CU|53,Cyprus|CY|357,Czech Republic|CZ|420,Denmark|DK|45,Djibouti|DJ|253,Dominica|DM|1767,Dominican Republic|DO|1809,Ecuador|EC|593,Egypt|EG|20,El Salvador|SV|503,Equatorial Guinea|GQ|240,Eritrea|ER|291,Estonia|EE|372,Eswatini|SZ|268,Ethiopia|ET|251,Fiji|FJ|679,Finland|FI|358,France|FR|33,Gabon|GA|241,Gambia|GM|220,Georgia|GE|995,Germany|DE|49,Ghana|GH|233,Greece|GR|30,Grenada|GD|1473,Guatemala|GT|502,Guinea|GN|224,Guinea-Bissau|GW|245,Guyana|GY|592,Haiti|HT|509,Holy See (Vatican City)|VA|379,Honduras|HN|504,Hong Kong|HK|852,Hungary|HU|36,Iceland|IS|354,India|IN|91,Indonesia|ID|62,Iran|IR|98,Iraq|IQ|964,Ireland|IE|353,Israel|IL|972,Italy|IT|39,Jamaica|JM|1876,Japan|JP|81,Jordan|JO|962,Kazakhstan|KZ|7,Kenya|KE|254,Kiribati|KI|686,Kuwait|KW|965,Kyrgyzstan|KG|996,Laos|LA|856,Latvia|LV|371,Lebanon|LB|961,Lesotho|LS|266,Liberia|LR|231,Libya|LY|218,Liechtenstein|LI|423,Lithuania|LT|370,Luxembourg|LU|352,Macau|MO|853,Madagascar|MG|261,Malawi|MW|265,Malaysia|MY|60,Maldives|MV|960,Mali|ML|223,Malta|MT|356,Marshall Islands|MH|692,Mauritania|MR|222,Mauritius|MU|230,Mexico|MX|52,Micronesia|FM|691,Moldova|MD|373,Monaco|MC|377,Mongolia|MN|976,Montenegro|ME|382,Morocco|MA|212,Mozambique|MZ|258,Myanmar|MM|95,Namibia|NA|264,Nauru|NR|674,Nepal|NP|977,Netherlands|NL|31,New Zealand|NZ|64,Nicaragua|NI|505,Niger|NE|227,Nigeria|NG|234,North Korea|KP|850,North Macedonia|MK|389,Norway|NO|47,Oman|OM|968,Pakistan|PK|92,Palau|PW|680,Palestine|PS|970,Panama|PA|507,Papua New Guinea|PG|675,Paraguay|PY|595,Peru|PE|51,Philippines|PH|63,Poland|PL|48,Portugal|PT|351,Qatar|QA|974,Romania|RO|40,Russia|RU|7,Rwanda|RW|250,Saint Kitts and Nevis|KN|1869,Saint Lucia|LC|1758,Saint Vincent and the Grenadines|VC|1784,Samoa|WS|685,San Marino|SM|378,Sao Tome and Principe|ST|239,Saudi Arabia|SA|966,Senegal|SN|221,Serbia|RS|381,Seychelles|SC|248,Sierra Leone|SL|232,Singapore|SG|65,Slovakia|SK|421,Slovenia|SI|386,Solomon Islands|SB|677,Somalia|SO|252,South Africa|ZA|27,South Korea|KR|82,South Sudan|SS|211,Spain|ES|34,Sri Lanka|LK|94,Sudan|SD|249,Suriname|SR|597,Sweden|SE|46,Switzerland|CH|41,Syria|SY|963,Taiwan|TW|886,Tajikistan|TJ|992,Tanzania|TZ|255,Thailand|TH|66,Timor-Leste|TL|670,Togo|TG|228,Tonga|TO|676,Trinidad and Tobago|TT|1868,Tunisia|TN|216,Turkey|TR|90,Turkmenistan|TM|993,Tuvalu|TV|688,Uganda|UG|256,Ukraine|UA|380,United Arab Emirates|AE|971,United Kingdom|GB|44,United States|US|1,Uruguay|UY|598,Uzbekistan|UZ|998,Vanuatu|VU|678,Venezuela|VE|58,Vietnam|VN|84,Yemen|YE|967,Zambia|ZM|260,Zimbabwe|ZW|263").split(',').map(function (s) {
    var p = s.split('|');
    return { name: p[0], iso: p[1], dc: p[2] };
  });
  // National significant-number digit-count [min, max] per ISO country — used to
  // validate the phone field per the selected country rather than one fixed
  // length for everyone. Countries not listed fall back to PHONE_LEN_DEFAULT.
  var PHONE_LEN = {
    US: [10, 10], CA: [10, 10], GB: [10, 10], IN: [10, 10], AU: [9, 9], DE: [6, 11],
    FR: [9, 9], IT: [8, 11], ES: [9, 9], BR: [10, 11], MX: [10, 10], CN: [11, 11],
    JP: [10, 10], RU: [10, 10], ZA: [9, 9], NG: [10, 10], PK: [10, 10], BD: [10, 10],
    ID: [9, 12], PH: [10, 10], VN: [9, 10], TH: [9, 9], SG: [8, 8], MY: [9, 10],
    AE: [9, 9], SA: [9, 9], EG: [10, 10], KE: [9, 9], GH: [9, 9], KR: [9, 10],
    NZ: [8, 9], IE: [9, 9], NL: [9, 9], BE: [8, 9], CH: [9, 9], AT: [7, 13],
    SE: [7, 9], NO: [8, 8], DK: [8, 8], FI: [6, 12], PL: [9, 9], PT: [9, 9],
    GR: [10, 10], TR: [10, 10], IL: [8, 9], UA: [9, 9], RO: [9, 9], HU: [8, 9],
    CZ: [9, 9], SK: [9, 9], BG: [8, 9], HR: [8, 9], RS: [8, 9], AR: [10, 10],
    CL: [9, 9], CO: [10, 10], PE: [9, 9], VE: [10, 10], EC: [9, 9], HK: [8, 8],
    TW: [8, 9], IQ: [10, 10], JO: [9, 9], KW: [8, 8],
    QA: [8, 8], OM: [8, 8], LB: [7, 8], MA: [9, 9], DZ: [9, 9], TN: [8, 8],
  };
  var PHONE_LEN_DEFAULT = [4, 14];
  function flagOf(iso) {
    return String(iso || '').toUpperCase().replace(/[A-Z]/g, function (c) {
      return String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65);
    });
  }
  function defaultCountry() {
    var langs = [navigator.language].concat(navigator.languages || []);
    for (var i = 0; i < langs.length; i++) {
      var m = /[-_]([A-Za-z]{2})$/.exec(langs[i] || '');
      if (m) {
        var iso = m[1].toUpperCase();
        for (var j = 0; j < COUNTRIES.length; j++) if (COUNTRIES[j].iso === iso) return COUNTRIES[j];
      }
    }
    for (var k = 0; k < COUNTRIES.length; k++) if (COUNTRIES[k].iso === 'US') return COUNTRIES[k];
    return COUNTRIES[0];
  }

  function buildPhoneField(f) {
    var wrap = document.createElement('div');
    wrap.className = 'pcf-field';
    var lab = document.createElement('label');
    lab.textContent = (f.label || 'Phone Number') + (f.required ? ' *' : '');
    wrap.appendChild(lab);

    var ph = document.createElement('div');
    ph.className = 'pcf-phone';
    var current = defaultCountry();

    var ccBtn = document.createElement('button');
    ccBtn.type = 'button'; ccBtn.className = 'pcf-cc-btn';
    var flagSpan = document.createElement('span');
    flagSpan.className = 'pcf-cc-flag'; flagSpan.textContent = flagOf(current.iso);
    ccBtn.appendChild(flagSpan);
    ccBtn.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>');

    var box = document.createElement('div');
    box.className = 'pcf-phone-box';
    var code = document.createElement('span');
    code.className = 'pcf-cc-code'; code.textContent = '+' + current.dc;
    var pin = document.createElement('input');
    pin.type = 'tel'; pin.inputMode = 'numeric'; pin.pattern = '[0-9]*';
    pin.dataset.name = 'phone_number'; pin.required = !!f.required;
    pin.placeholder = defPlaceholder(f);
    pin.onfocus = function () { ph.classList.add('focused'); };
    pin.onblur = function () { ph.classList.remove('focused'); };
    box.appendChild(code); box.appendChild(pin);

    var menu = document.createElement('div');
    menu.className = 'pcf-cc-menu'; menu.hidden = true;
    var search = document.createElement('input');
    search.type = 'text'; search.className = 'pcf-cc-search'; search.placeholder = 'Search country';
    var listEl = document.createElement('div');
    listEl.className = 'pcf-cc-list';
    menu.appendChild(search); menu.appendChild(listEl);

    function renderList(q) {
      q = (q || '').toLowerCase().trim();
      listEl.innerHTML = '';
      COUNTRIES.forEach(function (c) {
        if (q && c.name.toLowerCase().indexOf(q) === -1 &&
            ('+' + c.dc).indexOf(q) === -1 && c.iso.toLowerCase().indexOf(q) === -1) return;
        var it = document.createElement('div');
        it.className = 'pcf-cc-item';
        it.innerHTML = '<span class="pcf-cc-flag"></span><span class="nm"></span><span class="dc"></span>';
        it.querySelector('.pcf-cc-flag').textContent = flagOf(c.iso);
        it.querySelector('.nm').textContent = c.name;
        it.querySelector('.dc').textContent = '+' + c.dc;
        it.onclick = function () {
          current = c;
          flagSpan.textContent = flagOf(c.iso);
          code.textContent = '+' + c.dc;
          menu.hidden = true;
          pin.focus();
        };
        listEl.appendChild(it);
      });
    }
    renderList('');

    ccBtn.onclick = function (e) {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      if (!menu.hidden) { search.value = ''; renderList(''); search.focus(); }
    };
    search.onclick = function (e) { e.stopPropagation(); };
    search.oninput = function () { renderList(search.value); };
    document.addEventListener('click', function () { menu.hidden = true; });

    ph.appendChild(ccBtn); ph.appendChild(box); ph.appendChild(menu);
    wrap.appendChild(ph);

    // Inline error message
    var errEl = document.createElement('span');
    errEl.textContent = 'Please enter a valid phone number.';
    errEl.style.cssText = 'display:none; color:#ef4444; font-size:12px; margin-top:4px;';
    wrap.appendChild(errEl);
    // Hide error as soon as user starts typing again
    pin.oninput = function () { errEl.style.display = 'none'; };

    wrap._getPhone = function () {
      var num = (pin.value || '').trim();
      return num ? ('+' + current.dc + ' ' + num) : '';
    };
    wrap._getRawDigits = function () {
      return (pin.value || '').replace(/[^0-9]/g, '');
    };
    // Validity is checked against the selected country's expected digit
    // count, not one fixed length for every country.
    wrap._isValid = function () {
      var digits = wrap._getRawDigits();
      if (!digits) return !f.required;
      var range = PHONE_LEN[current.iso] || PHONE_LEN_DEFAULT;
      return digits.length >= range[0] && digits.length <= range[1];
    };
    wrap._errorEl = errEl;
    return wrap;
  }

  function showPreChatForm(onDone) {
    // A returning visitor on THIS website — identified by the `identity` param
    // the host page's SDK passed in (see the `identityParam` block above) —
    // already gave their name/email/phone; don't ask again, just for a
    // message. A genuinely new visitor (no saved identity for this website)
    // still gets every configured field.
    var knownIdentity = !!(visitorName || visitorEmail);
    var fields = (cfg.pre_chat_fields || []).filter(function (f) {
      if (!f.enabled) return false;
      if (knownIdentity && f.name !== 'message') return false;
      return true;
    });
    preChatMessage.innerHTML = cfg.pre_chat_message || 'Share your queries or comments here.';
    preChatFields.innerHTML = '';

    var hasMessageField = false;
    var phoneWraps = [];

    fields.forEach(function (f) {
      var key = f.name || '';
      if (key === 'message') hasMessageField = true;

      if (key === 'phone_number' || f.type === 'phone') {
        var pw = buildPhoneField(f);
        phoneWraps.push(pw);
        preChatFields.appendChild(pw);
        return;
      }

      var wrap = document.createElement('div');
      wrap.className = 'pcf-field';
      var lab = document.createElement('label');
      lab.textContent = (f.label || key) + (f.required ? ' *' : '');
      wrap.appendChild(lab);

      var el;
      if (key === 'message' || f.type === 'text_area' || f.type === 'textarea') {
        el = document.createElement('textarea');
      } else {
        el = document.createElement('input');
        el.type = f.type === 'email' ? 'email' : 'text';
      }
      el.dataset.name = key;
      el.required = !!f.required;
      el.placeholder = defPlaceholder(f);
      wrap.appendChild(el);
      preChatFields.appendChild(wrap);
    });

    if (!hasMessageField) {
      var mWrap = document.createElement('div');
      mWrap.className = 'pcf-field';
      var mLab = document.createElement('label');
      mLab.textContent = 'Message';
      var mTa = document.createElement('textarea');
      mTa.dataset.name = 'message';
      mTa.placeholder = 'Please enter your message';
      mWrap.appendChild(mLab); mWrap.appendChild(mTa);
      preChatFields.appendChild(mWrap);
    }

    log.style.display = 'none';
    composer.style.display = 'none';
    preChat.style.display = 'flex';
    preChat.onsubmit = function (e) {
      e.preventDefault();

      // Validate phone fields against the selected country's expected length
      var phoneErr = null;
      phoneWraps.forEach(function (pw) {
        if (pw._isValid && !pw._isValid()) phoneErr = pw._errorEl;
      });
      if (phoneErr) { phoneErr.style.display = 'block'; return; }

      var firstMsg = '';
      Array.prototype.forEach.call(preChatFields.querySelectorAll('input, textarea'), function (input) {
        var v = (input.value || '').trim();
        var n = input.dataset.name;
        if (n === 'message') { firstMsg = v; return; }
        if (n === 'phone_number') return;
        if (!v) return;
        if (n === 'email_address' || input.type === 'email') visitorEmail = v;
        else if (n === 'full_name') visitorName = v;
      });
      phoneWraps.forEach(function (pw) {
        var val = pw._getPhone();
        if (val) visitorPhone = val;
      });
      saveIdentity();
      preChat.style.display = 'none';
      log.style.display = '';
      composer.style.display = 'flex';
      onDone(firstMsg);
    };
  }

  // ── CSAT (rendered inline in the conversation, stays after submit) ────────
  var csatRating = 0;
  function showCsat() {
    if (document.querySelector('.csat-card')) return;
    csatRating = 0;

    var row = document.createElement('div');
    row.className = 'row in';
    var av = document.createElement('div');
    av.className = 'msg-avatar';
    av.textContent = initial(botName());
    var body = document.createElement('div');
    body.className = 'msg-body';
    body.style.width = '100%';

    var card = document.createElement('div');
    card.className = 'csat-card';
    var q = document.createElement('p');
    q.className = 'csat-q';
    q.innerHTML = cfg.csat_message || 'Please rate your conversation with us.';
    var opts = document.createElement('div');
    opts.className = 'csat-options';
    var fbRow = document.createElement('div');
    fbRow.className = 'csat-fb-row';
    var fbInput = document.createElement('input');
    fbInput.type = 'text'; fbInput.placeholder = 'Tell us more...';
    var fbBtn = document.createElement('button');
    fbBtn.type = 'button'; fbBtn.setAttribute('aria-label', 'Submit feedback');
    fbBtn.innerHTML = '&rsaquo;'; fbBtn.disabled = true;
    fbRow.appendChild(fbInput); fbRow.appendChild(fbBtn);
    card.appendChild(q); card.appendChild(opts); card.appendChild(fbRow);

    var meta = document.createElement('div');
    meta.className = 'msg-time';
    meta.textContent = botName() + ' · ' + fmtTime(new Date().toISOString());
    body.appendChild(card); body.appendChild(meta);
    row.appendChild(av); row.appendChild(body);
    log.insertBefore(row, typing);
    log.scrollTop = log.scrollHeight;

    var isStar = cfg.csat_display_type === 'star';
    var faces = ['😞', '😕', '😐', '🙂', '😍'];
    var picks = [];
    function paint(upto) {
      picks.forEach(function (b, i) {
        if (isStar) { if (i < upto) b.classList.add('on'); else b.classList.remove('on'); }
        else { if (i === upto - 1) b.classList.add('selected'); else b.classList.remove('selected'); }
      });
    }
    for (var i = 0; i < 5; i++) {
      (function (i) {
        var b = document.createElement('button');
        b.type = 'button';
        if (isStar) { b.className = 'csat-star'; b.textContent = '★'; }
        else { b.className = 'csat-emoji'; b.textContent = faces[i]; }
        b.onmouseenter = function () { if (isStar) paint(i + 1); };
        b.onmouseleave = function () { if (isStar) paint(csatRating); };
        b.onclick = function () { csatRating = i + 1; fbBtn.disabled = false; paint(csatRating); fbInput.focus(); };
        picks.push(b); opts.appendChild(b);
      })(i);
    }

    function doSubmit() {
      if (!csatRating) return;
      fbBtn.disabled = true; fbInput.disabled = true;
      picks.forEach(function (b) { b.disabled = true; b.style.cursor = 'default'; });
      fetch(withHost(base + '/csat'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_key: sessionKey(), rating: csatRating, feedback: fbInput.value.trim() || null }),
      }).catch(function () {}).finally(function () {
        q.textContent = 'Thank you for submitting the rating';
        fbRow.remove();
      });
    }
    fbBtn.onclick = doSubmit;
    fbInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSubmit(); } });
  }

  function endConversation() {
    fetch(withHost(base + '/end-conversation'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_key: sessionKey() }),
    }).then(function (r) { return r.json(); }).then(function (json) {
      addStatus('This conversation was marked as resolved.');
      setResolvedState(true);
      if (json.data && json.data.show_csat) showCsat();
    }).catch(function () {});
  }
  endBtn.addEventListener('click', endConversation);
  closeBtn.addEventListener('click', function () { toParent('closeWindow'); });

  // ── templates (lead/form/button/widget actions rendered in-chat) ─────────
  // Ported from shared/helpers/widgetVisibility.js — same rule shape a State
  // in the widget builder produces, evaluated here against what the customer
  // has typed so far in this card.
  function evalVisibility(rule, values) {
    if (!rule) return true;
    if (rule.combinator) {
      var conds = rule.conditions || [], i, results = [];
      for (i = 0; i < conds.length; i++) results.push(evalVisibility(conds[i], values));
      if (rule.combinator === 'or') { for (i = 0; i < results.length; i++) { if (results[i]) return true; } return false; }
      for (i = 0; i < results.length; i++) { if (!results[i]) return false; } return true;
    }
    var cur = values[rule.field];
    var blank = cur === undefined || cur === null || cur === '';
    switch (rule.op) {
      case 'neq': return cur !== rule.value;
      case 'gt': return Number(cur) > Number(rule.value);
      case 'lt': return Number(cur) < Number(rule.value);
      case 'contains': return String(cur == null ? '' : cur).indexOf(String(rule.value == null ? '' : rule.value)) !== -1;
      case 'not_contains': return String(cur == null ? '' : cur).indexOf(String(rule.value == null ? '' : rule.value)) === -1;
      case 'is_empty': return blank;
      case 'is_not_empty': return !blank;
      default: return cur === rule.value;
    }
  }
  function isNodeVisible(node, values) { return evalVisibility(node && node.visibleWhen, values); }

  function applyStyle(el, style) {
    if (!style) return;
    for (var k in style) {
      if (Object.prototype.hasOwnProperty.call(style, k)) { try { el.style[k] = style[k]; } catch (e) {} }
    }
    if (style.borderColor && !style.borderStyle) el.style.borderStyle = 'solid';
  }
  function resolveTplWidth(w) { return w === 'full' ? '100%' : w; }

  // Ported from shared/helpers/widgetNavigateURL.js — a scheme-less base
  // ("www.example.com") defaults to https, every filled value is percent-
  // encoded, and only http/https/mailto/tel URLs are ever returned.
  var NAV_SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'];
  function navIsFilled(v) { return v !== undefined && v !== null && String(v).trim() !== ''; }
  function navEncode(v) { return encodeURIComponent(String(v).trim()); }
  function buildNavigateUrl(url, values, keys) {
    var base = String(url || '').trim();
    if (!base) return null;
    var tokenRe = /\{\{\s*([\w.-]+)\s*\}\}/g;
    var resolved;
    if (/\{\{\s*[\w.-]+\s*\}\}/.test(base)) {
      resolved = base.replace(tokenRe, function (_m, key) { return navIsFilled(values[key]) ? navEncode(values[key]) : ''; });
    } else {
      var ks = keys || Object.keys(values || {});
      var filled = ks.filter(function (k) { return navIsFilled(values[k]); });
      if (!filled.length) {
        resolved = base;
      } else {
        var sep = /[=?&]$/.test(base) ? '' : '/';
        var trimmed = sep === '/' ? base.replace(/\/+$/, '') : base;
        resolved = trimmed + sep + filled.map(function (k) { return navEncode(values[k]); }).join('/');
      }
    }
    var candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(resolved) ? resolved : ('https://' + resolved);
    try {
      var protocol = new URL(candidate).protocol;
      return NAV_SAFE_PROTOCOLS.indexOf(protocol) !== -1 ? candidate : null;
    } catch (e) { return null; }
  }

  // Full {schema, layout} widget renderer — a widget/api_widget action, or a
  // lead/form/button action carrying its own widget override. `values`
  // accumulates as the customer types; visibility/submit/call_tool all read
  // it live.
  function renderWidgetTree(root, schema, layout, customToolId, msgId, prefilledValues) {
    var values = {};
    // "Sync inputs with widget schema" — the model's own collected Input for a
    // field pre-fills it, still editable by the customer (unlike a submitted
    // form, which locks). Mirrors the schema/layout renderer's own re-render
    // path: values seeded here flow through fieldEl the same as anything typed.
    (prefilledValues || []).forEach(function (item) {
      if (item && item.name) values[item.name] = item.value;
    });
    var schemaByKey = {};
    (schema || []).forEach(function (f) { schemaByKey[f.key] = f; });
    var submitted = false;

    function fieldEl(field) {
      var wrap = document.createElement('div');
      wrap.className = 'tpl-field';
      var label = document.createElement('label');
      label.textContent = field.label || field.key;
      applyStyle(label, field.labelStyle);
      wrap.appendChild(label);
      var input;
      if (field.type === 'text_area') {
        input = document.createElement('textarea');
      } else if (field.type === 'select') {
        input = document.createElement('select');
        var blank = document.createElement('option');
        blank.value = ''; blank.textContent = field.placeholder || 'Select…';
        input.appendChild(blank);
        (field.options || []).forEach(function (o) {
          var opt = document.createElement('option');
          opt.value = o.value; opt.textContent = o.label || o.value;
          input.appendChild(opt);
        });
      } else {
        input = document.createElement('input');
        input.type = field.type === 'email' ? 'email' : 'text';
        if (field.placeholder) input.placeholder = field.placeholder;
      }
      input.setAttribute('data-field-key', field.key);
      // rerender() below tears this element down and recreates it on every
      // keystroke (needed here, unlike renderTplForm, since a field's
      // visibleWhen can depend on another field's value) — so the value just
      // typed has to be carried onto the freshly created element, or it
      // visually snaps back to empty after every character.
      if (values[field.key] != null) input.value = values[field.key];
      if (field.inputWidth) input.style.width = resolveTplWidth(field.inputWidth);
      applyStyle(input, field.style);
      if (submitted) input.disabled = true;
      input.addEventListener('input', function () {
        values[field.key] = input.value;
        rerender();
      });
      input.addEventListener('change', function () {
        values[field.key] = input.value;
        rerender();
      });
      wrap.appendChild(input);
      return wrap;
    }

    function optionsEl(field) {
      var wrap = document.createElement('div');
      wrap.className = 'tpl-options';
      (field.options || []).forEach(function (o) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tpl-opt' + (values[field.key] === o.value ? ' selected' : '');
        chip.textContent = o.label || o.value;
        chip.disabled = submitted;
        chip.addEventListener('click', function () {
          values[field.key] = o.value;
          rerender();
        });
        wrap.appendChild(chip);
      });
      return wrap;
    }

    function doSubmit() {
      submitted = true;
      rerender();
      submitTemplate(customToolId, msgId, values, null);
    }

    function doInvoke(payload) {
      if (payload.type === 'navigate') {
        var target = buildNavigateUrl(payload.url, values, null);
        if (target) window.open(target, '_blank', 'noopener,noreferrer');
        return;
      }
      if (payload.type === 'dismiss') {
        submitted = true;
        rerender();
        return;
      }
      if (payload.type === 'send_message') {
        text.value = payload.message || '';
        submit();
        return;
      }
      if (payload.type === 'call_tool') {
        submitted = true;
        rerender();
        submitTemplate(customToolId, msgId, values, payload.tool_slug);
      }
    }

    function buttonEl(node) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tpl-btn';
      btn.textContent = node.label || 'Submit';
      // Generic cosmetic style first — the three dedicated properties below
      // (background/border/text) must always win over it, so a stray `color`
      // in node.style (not meant to carry text color; see textColor) can
      // never silently make the label unreadable against the background.
      applyStyle(btn, node.style);
      if (node.width) btn.style.width = resolveTplWidth(node.width);
      if (node.align === 'left') btn.style.marginRight = 'auto';
      if (node.align === 'right') btn.style.marginLeft = 'auto';
      if (node.align === 'center') { btn.style.marginLeft = 'auto'; btn.style.marginRight = 'auto'; }
      if (node.color) btn.style.background = node.color;
      if (node.borderColor) { btn.style.border = '1px solid ' + node.borderColor; }
      btn.style.color = node.textColor || '#fff';
      btn.disabled = submitted;
      btn.addEventListener('click', function () {
        var onClick = node.onClick || {};
        if (onClick.type === 'submit') doSubmit();
        else doInvoke(onClick);
      });
      return btn;
    }

    function renderNode(node) {
      if (!isNodeVisible(node, values)) return null;
      if (node.type === 'text') {
        var p = document.createElement('p');
        p.className = 'tpl-text';
        p.textContent = node.content || '';
        return p;
      }
      if (node.type === 'form') {
        var formWrap = document.createElement('div');
        formWrap.style.display = 'flex'; formWrap.style.flexDirection = 'column'; formWrap.style.gap = '10px';
        applyStyle(formWrap, node.style);
        (node.fields || []).forEach(function (key) {
          var field = schemaByKey[key];
          if (!field || !isNodeVisible(field, values)) return;
          formWrap.appendChild(fieldEl(field));
        });
        return formWrap;
      }
      if (node.type === 'options') {
        var key = (node.fields || [])[0];
        var field = schemaByKey[key];
        if (!field) return null;
        return optionsEl(field);
      }
      if (node.type === 'button') {
        return buttonEl(node);
      }
      if (node.type === 'card') {
        var card = document.createElement('div');
        card.className = 'tpl-card';
        if (node.width) card.style.maxWidth = resolveTplWidth(node.width);
        applyStyle(card, node.style);
        if (node.title) {
          var title = document.createElement('p');
          title.className = 'tpl-title';
          title.textContent = node.title;
          applyStyle(title, node.titleStyle);
          card.appendChild(title);
        }
        (node.children || []).forEach(function (child) {
          var el = renderNode(child);
          if (el) card.appendChild(el);
        });
        if (submitted) {
          var note = document.createElement('p');
          note.className = 'tpl-note';
          note.textContent = 'Submitted — thanks!';
          card.appendChild(note);
        }
        return card;
      }
      return null;
    }

    function rerender() {
      // A full innerHTML rebuild on every keystroke drops browser focus, so
      // capture it (by field key, not DOM node — the node is about to be
      // destroyed) and restore it after the rebuild.
      var active = document.activeElement;
      var focusKey = active && active.getAttribute ? active.getAttribute('data-field-key') : null;
      var selStart = null, selEnd = null;
      if (focusKey && typeof active.selectionStart === 'number') {
        selStart = active.selectionStart; selEnd = active.selectionEnd;
      }
      root.innerHTML = '';
      (layout || []).forEach(function (n) { var el = renderNode(n); if (el) root.appendChild(el); });
      if (focusKey) {
        var toFocus = root.querySelector('[data-field-key="' + focusKey + '"]');
        if (toFocus) {
          toFocus.focus();
          if (selStart !== null && toFocus.setSelectionRange) {
            try { toFocus.setSelectionRange(selStart, selEnd); } catch (e) {}
          }
        }
      }
    }

    rerender();
  }

  // Plain lead/form action with no widget override — a bare list of fields.
  // Built once, not on every keystroke: `items` is a flat list (no
  // visibleWhen/conditional fields, unlike renderWidgetTree below), so there
  // is nothing structural an input needs to trigger. The previous version
  // tore the DOM down and rebuilt it on every 'input' event, but never
  // carried the just-typed value onto the freshly created element — so the
  // field visually snapped back to empty after every single character,
  // making it look like the form couldn't be typed into at all.
  function renderTplForm(root, items, customToolId, msgId) {
    var values = {};
    root.innerHTML = '';
    var card = document.createElement('div');
    card.className = 'tpl-card';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'tpl-btn'; btn.textContent = 'Submit';
    var required = (items || []).filter(function (i) { return i.required; });
    function updateValidity() {
      var valid = required.every(function (i) { return values[i.name] && String(values[i.name]).trim(); });
      btn.disabled = !valid;
    }
    (items || []).forEach(function (item) {
      var wrap = document.createElement('div');
      wrap.className = 'tpl-field';
      var label = document.createElement('label');
      label.textContent = item.label + (item.required ? '' : ' (optional)');
      wrap.appendChild(label);
      var input = item.type === 'text_area' ? document.createElement('textarea') : document.createElement('input');
      if (input.tagName === 'INPUT') input.type = item.type === 'email' ? 'email' : 'text';
      input.setAttribute('data-field-key', item.name);
      input.addEventListener('input', function () { values[item.name] = input.value; updateValidity(); });
      wrap.appendChild(input);
      card.appendChild(wrap);
    });
    updateValidity();
    btn.addEventListener('click', function () {
      Array.prototype.forEach.call(card.querySelectorAll('input, textarea'), function (el) { el.disabled = true; });
      btn.remove();
      var note = document.createElement('p');
      note.className = 'tpl-note';
      note.textContent = 'Submitted — thanks!';
      card.appendChild(note);
      submitTemplate(customToolId, msgId, values, null);
    });
    card.appendChild(btn);
    root.appendChild(card);
  }

  // Plain button action with no widget override — one card of link/postback actions.
  function renderTplCards(root, items) {
    root.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'tpl-cards';
    (items || []).forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'tpl-card';
      if (item.title) { var t = document.createElement('p'); t.className = 'tpl-title'; t.textContent = item.title; card.appendChild(t); }
      if (item.description) { var d = document.createElement('p'); d.className = 'tpl-text'; d.textContent = item.description; card.appendChild(d); }
      (item.actions || []).forEach(function (action) {
        if (action.type === 'link') {
          var a = document.createElement('a');
          a.className = 'tpl-btn'; a.href = action.uri; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.textContent = action.text;
          card.appendChild(a);
        } else {
          var btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'tpl-btn'; btn.textContent = action.text;
          btn.addEventListener('click', function () { text.value = action.payload || action.text; submit(); });
          card.appendChild(btn);
        }
      });
      wrap.appendChild(card);
    });
    root.appendChild(wrap);
  }

  function submitTemplate(customToolId, msgId, values, invokedToolSlug) {
    var payload = { session_key: sessionKey(), message_id: parseInt(msgId, 10), custom_tool_id: customToolId, values: values || {} };
    if (invokedToolSlug) payload.invoked_tool_slug = invokedToolSlug;
    fetch(withHost(base + '/submissions'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }).then(function (r) { return r.json(); }).then(function (json) {
      var msgs = (json.data && json.data.messages) || [];
      msgs.forEach(function (m) { renderIncoming(m); });
    }).catch(function () {});
  }

  // Builds one incoming message's row (avatar + body, matching addMessage's
  // non-mine layout) and dispatches to the right renderer for its content_type.
  function addTemplate(m) {
    if (m.id && document.querySelector('.row[data-id="' + m.id + '"]')) return;
    daySep(dayKey(m.created_at));
    var row = document.createElement('div');
    row.className = 'row in';
    if (m.id) row.setAttribute('data-id', m.id);
    var av = document.createElement('div');
    av.className = 'msg-avatar';
    av.textContent = initial(botName());
    var body = document.createElement('div');
    body.className = 'msg-body';
    var holder = document.createElement('div');
    var attrs = m.content_attributes || {};
    if (m.content_type === 'widget') {
      renderWidgetTree(holder, attrs.schema, attrs.layout, attrs.custom_tool_id, m.id, attrs.prefilled_values);
    } else if (m.content_type === 'cards') {
      renderTplCards(holder, attrs.items);
    } else {
      renderTplForm(holder, attrs.items, attrs.custom_tool_id, m.id);
    }
    body.appendChild(holder);
    row.appendChild(av);
    row.appendChild(body);
    log.insertBefore(row, typing);
    log.scrollTop = log.scrollHeight;
  }

  // Single dispatch point for every incoming message (poll, send reply,
  // submission reply, initial history) — a templated message renders its
  // card/form/widget instead of a plain text bubble.
  var seenIds = {};
  function renderIncoming(m) {
    // A poll already in flight when the socket delivers can return the same
    // row again; lastMessageId alone does not close that window.
    var key = String(m.id || '');
    if (key) {
      if (seenIds[key]) return;
      seenIds[key] = 1;
    }
    // Otherwise the dots and the reply they were standing in for show
    // together for a frame.
    if (m.role === 'assistant' || m.role === 'agent') showTyping(false);
    if (m.content_type) {
      addTemplate(m);
    } else {
      addMessage(m.role, m.content, m.id, m.created_at, false, m.author_name);
    }
    trackId(m);
  }

  // ── live channel, with polling kept as the fallback ──────────────────────
  // The socket is the fast path: an agent reply appears as it is sent instead
  // of up to four seconds later. The poll is not removed, because this widget
  // runs on somebody else's website and plenty of corporate networks will not
  // carry a WebSocket — losing the socket has to cost latency, never messages.
  // While the socket is healthy the poll drops to a slow reconciliation tick.
  var liveSocket = null, liveRetry = 0, pollTimer = null, liveTimer = null, pingTimer = null;
  // The live channel refuses to open until the visitor's first message has
  // created a conversation. Dialling before that earns a 403 per attempt and
  // grows the backoff, so by the time there IS a conversation the socket can
  // be seconds away from its next try. Track it and only dial when it is real.
  var conversationReady = false;
  var POLL_FAST = 4000, POLL_SLOW = 30000;

  function liveConnected() { return !!liveSocket && liveSocket.readyState === 1; }
  // CONNECTING counts as busy. connectLive() runs again after every send, and
  // checking OPEN alone would start a second socket while the first is still
  // handshaking, orphaning it.
  function liveBusy() { return !!liveSocket && (liveSocket.readyState === 0 || liveSocket.readyState === 1); }

  function schedulePoll() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(pollOnce, liveConnected() ? POLL_SLOW : POLL_FAST);
  }

  function pollOnce() {
    fetch(withHost(base + '/messages?session_key=' + encodeURIComponent(sessionKey()) + '&after_id=' + lastMessageId))
      .then(function (r) { return r.json(); })
      .then(function (json) {
        // A conversation the visitor started in an earlier visit counts too, so
        // a reloaded page reconnects without waiting to be written to again.
        if (json.has_conversation && !conversationReady) {
          conversationReady = true;
          connectLive();
        }
        (json.data || []).forEach(function (m) { renderIncoming(m); });
        if (json.status) setResolvedState(json.status === 'resolved');
      })
      .catch(function () {})
      .then(schedulePoll, schedulePoll);
  }

  function connectLive() {
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
    if (!conversationReady) return;
    if (liveBusy() || !sessionKey() || typeof WebSocket === 'undefined') return;
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var url = proto + location.host + base + '/live?session_key=' + encodeURIComponent(sessionKey());
    try { liveSocket = new WebSocket(url); } catch (e) { liveSocket = null; return; }

    liveSocket.onopen = function () {
      liveRetry = 0;
      // Catch up on anything sent while this socket was not registered. The
      // first message of a conversation is the sharp case: connectLive() only
      // runs once the POST that created the conversation comes back, so an
      // assistant reply generated in the background can be pushed to a channel
      // nobody is listening on yet — push() is a silent no-op then, and the
      // reply would sit unseen until the next poll tick. This also closes the
      // same gap after any reconnect. renderIncoming dedupes by id, so a
      // message that did arrive over the socket costs nothing here.
      pollOnce();
      schedulePoll();
      // Well inside the usual 60s proxy idle timeout. The server answers, and
      // it is that answer travelling back through nginx that keeps an idle
      // chat's tunnel open.
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(function () {
        if (!liveConnected()) return;
        try { liveSocket.send('{"type":"ping"}'); } catch (e) {}
      }, 25000);
    };
    liveSocket.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'pong') return;
      if (m.type === 'message' && m.message) renderIncoming(m.message);
      else if (m.type === 'typing') showTyping(!!m.on);
      else if (m.type === 'status') setResolvedState(m.status === 'resolved');
    };
    liveSocket.onerror = function () {};
    liveSocket.onclose = function () {
      liveSocket = null;
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      schedulePoll();
      // Backs off to half a minute. The common early close is "no conversation
      // yet" (the visitor has not said anything), and retrying that every
      // second for an idle tab would be rude to both ends.
      liveRetry = Math.min(liveRetry + 1, 5);
      liveTimer = setTimeout(connectLive, Math.min(1000 * Math.pow(2, liveRetry), 30000));
    };
  }

  function startPolling() {
    connectLive();
    schedulePoll();
  }

  // ── emoji / file ─────────────────────────────────────────────────────────
  var picker = document.createElement('emoji-picker');
  picker.classList.add('light');
  picker.addEventListener('emoji-click', function (e) {
    text.value += e.detail.unicode;
    text.focus();
    text.dispatchEvent(new Event('input'));
  });
  emojiPanel.appendChild(picker);
  
  setTimeout(function() {
    if (picker.shadowRoot) {
      var s = document.createElement('style');
      s.textContent = '.skintone-button { display: none !important; }';
      picker.shadowRoot.appendChild(s);
    }
  }, 200);

  emojiBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    emojiPanel.style.display = emojiPanel.style.display === 'flex' ? 'none' : 'flex';
  });

  document.addEventListener('click', function(e) {
    if (emojiPanel.style.display === 'flex' && !emojiPanel.contains(e.target) && !emojiBtn.contains(e.target)) {
      emojiPanel.style.display = 'none';
    }
  });

  fileBtn.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) uploadFile(f);
  });

  function uploadFile(f) {
    if (text.disabled) return;
    var fd = new FormData();
    fd.append('file', f);
    fd.append('session_key', sessionKey());
    send.disabled = true;
    showTyping(true);
    var myRow = null;
    fetch(withHost(base + '/attachments'), { method: 'POST', body: fd })
      .then(function (r) { return r.json(); })
      .then(function (json) {
        var d = json && json.data;
        if (!d || !d.url) throw new Error('upload failed');
        var marker = '📎 ' + d.filename + '\n[[fc-file:' + d.url + '|' + d.filename + '|' + d.size + ']]';
        myRow = addMessage('user', marker, null, new Date().toISOString());
        var payload = {
          message: '📎 ' + d.filename, session_key: sessionKey(), host: hostParam,
          attachment: { url: d.url, filename: d.filename, size: d.size },
        };
        if (widgetAuthToken) payload.widget_auth_token = widgetAuthToken;
        if (visitorName) payload.visitor_name = visitorName;
        if (visitorEmail) payload.visitor_email = visitorEmail;
        return fetch(base + '/messages', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        });
      })
      .then(function (r) { return r ? r.json() : null; })
      .then(function (json) {
        // The reply is generated after the POST returns now, so the dots stay
        // up until the socket (or the poll) actually delivers it.
        if (!(json && json.pending_reply)) showTyping(false);
        if (json && json.visitor_message_id) {
          if (myRow) myRow.setAttribute('data-id', json.visitor_message_id);
          trackId({ id: json.visitor_message_id });
          // An attachment can be the first thing a visitor sends, and it creates
          // the conversation just as a typed message does.
          conversationReady = true;
          connectLive();
        }
        if (json && json.data && json.data.content) {
          addMessage('assistant', json.data.content, json.data.id, new Date().toISOString(), false, botName());
          if (json.data.id) trackId(json.data);
        }
        ((json && json.templates) || []).forEach(function (m) { renderIncoming(m); });
      })
      .catch(function () { showTyping(false); addStatus('Could not upload the file.'); })
      .finally(function () { send.disabled = false; });
  }

  // ── send ─────────────────────────────────────────────────────────────────
  function submit() {
    var value = text.value.trim();
    if (!value || text.disabled) return;
    text.value = ''; text.style.height = 'auto'; send.disabled = true;
    send.style.display = 'none';
    if (fileBtn.dataset.enabled) fileBtn.style.display = 'flex';
    var myRow = addMessage('user', value, null, new Date().toISOString());
    showTyping(true);

    var payload = { message: value, session_key: sessionKey(), page_url: location.href, host: hostParam };
    if (widgetAuthToken) payload.widget_auth_token = widgetAuthToken;
    if (visitorName) payload.visitor_name = visitorName;
    if (visitorEmail) payload.visitor_email = visitorEmail;
    if (visitorPhone) payload.visitor_phone = visitorPhone;

    fetch(base + '/messages', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }).then(function (r) { return r.json(); }).then(function (json) {
      // The reply is generated after the POST returns now, so the dots stay
      // up until the socket (or the poll) actually delivers it.
      if (!json.pending_reply) showTyping(false);
      // Tag the optimistic row with its real DB id, and advance lastMessageId
      // past it — without this, a poll tick landing before the assistant's
      // reply comes back (the LLM call can take many seconds) re-fetches this
      // same message with a real id, and since the optimistic row has no
      // data-id to match against, addMessage's dedup check misses it and the
      // visitor's own message renders twice.
      if (json.visitor_message_id) {
        if (myRow) myRow.setAttribute('data-id', json.visitor_message_id);
        trackId({ id: json.visitor_message_id });
        // The first message is what creates the conversation, and the live
        // channel refuses to open before there is one. Now there is.
        conversationReady = true;
        connectLive();
      }
      if (json.data && json.data.content) {
        addMessage('assistant', json.data.content, json.data.id, new Date().toISOString(), false, botName());
        if (json.data.id) trackId(json.data);
      }
      ((json && json.templates) || []).forEach(function (m) { renderIncoming(m); });
    }).catch(function () {
      showTyping(false);
      addMessage('assistant', 'Sorry, something went wrong.', null, new Date().toISOString(), false, botName());
    }).finally(function () { send.disabled = false; });
  }
  send.addEventListener('click', submit);
  text.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  });
  text.addEventListener('input', function () {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 96) + 'px';
    var hasText = text.value.trim().length > 0;
    send.style.display = hasText ? 'flex' : 'none';
    if (fileBtn.dataset.enabled) {
      fileBtn.style.display = hasText ? 'none' : 'flex';
    }



  });

  // ── inbound postMessage from the SDK ─────────────────────────────────────
  window.addEventListener('message', function (e) {
    if (typeof e.data !== 'string' || e.data.indexOf('floatchat-widget:') !== 0) return;
    var m;
    try { m = JSON.parse(e.data.replace('floatchat-widget:', '')); } catch (err) { return; }
    if (m.event === 'set-identity' && m.widget_auth_token) {
      widgetAuthToken = m.widget_auth_token;
    } else if (m.event === 'clear-identity') {
      widgetAuthToken = null;
    } else if (m.event === 'toggle-close-button') {
      closeBtn.style.display = m.isMobile ? 'flex' : 'none';
    } else if (m.event === 'config-set') {
      // position / launcher handled by the SDK bubble; nothing needed here.
    }
  });

  // ── boot ─────────────────────────────────────────────────────────────────
  var rows = [], isNew = true, chatStarted = false;

  function renderAndStart() {
    if (isNew && cfg.channel_greeting_enabled && cfg.channel_greeting_message) {
      addMessage('assistant', cfg.channel_greeting_message, null, new Date().toISOString(), true, botName());
    } else {
      rows.forEach(function (m) { renderIncoming(m); });
    }
    maybeShowEmailCard();
    startPolling();
    chatStarted = true;
  }
  function beginConversation() {
    enterChat();
    if (chatStarted) {
      // Already rendered — just go back to chat view and scroll to bottom
      log.scrollTop = log.scrollHeight;
      return;
    }
    if (isNew && cfg.pre_chat_form_enabled) {
      showPreChatForm(function (firstMsg) {
        renderAndStart();
        if (firstMsg) { text.value = firstMsg; submit(); }
      });
    } else {
      renderAndStart();
    }
  }

  Promise.all([
    fetch(withHost(base)).then(function (r) { return r.json(); }),
    fetch(withHost(base + '/messages?session_key=' + encodeURIComponent(sessionKey()))).then(function (r) { return r.json(); }),
  ]).then(function (res) {
    applyConfig((res[0] && res[0].data) || {});
    rows = (res[1] && res[1].data) || [];
    var status = (res[1] && res[1].status) || 'open';
    rows.forEach(trackId);
    setResolvedState(status === 'resolved');
    isNew = rows.length === 0;

    startLabel.textContent = isNew ? 'Start Conversation' : 'Continue Conversation';
    startBtn.onclick = beginConversation;
    if (autoStart) { beginConversation(); } else { showHome(); }
  }).catch(function () {
    applyConfig({});
    addStatus('Could not load the chat. Please try again.');
  });
})();
</script>
</body>
</html>"""


@root_router.get("/widget.js")
async def widget_js_loader():
    js = (
        "/* Back-compat: the widget SDK is now bundled at /packs/js/sdk.js. */\n"
        "(function(){var s=document.createElement('script');"
        "s.src=(window.floatchatSettings&&window.floatchatSettings.baseUrl||location.origin)"
        "+'/packs/js/sdk.js';s.async=true;document.head.appendChild(s);})();"
    )
    return Response(content=js, media_type="application/javascript")


@root_router.get("/widget.html")
async def widget_html():
    return HTMLResponse(content=WIDGET_HTML)
