"""Tell the assigned human that a conversation now belongs to them.

Handoff used to only flip `owner` to human. The visitor saw "please wait";
the agent whose name was on the thread found out when they next opened
Conversations. This asks default-api to drop a row in the header bell — that
path owns the user's SIP domain/extension and the notification/send call the
bell reads.

Best effort: the handoff is already committed. A notification service that is
down must not turn the visitor's turn into a 500.
"""
from __future__ import annotations

import logging

import httpx

from app.config.database import SessionLocal
from app.config.settings import settings
from app.models.conversation import Conversation

logger = logging.getLogger(__name__)


async def notify_assigned_agent(conversation_id: int) -> None:
    """Drop a header-bell row for the agent assigned to `conversation_id`.

    Re-queries by id so FastAPI can run this as a background task after the
    request has returned — the ORM objects from the request are not safe to
    keep across that boundary.
    """
    # Read what the call needs, then let the connection go. The POST below can
    # take up to its full timeout, and a pooled connection parked on a remote
    # service for that long is a connection the request path cannot have.
    db = SessionLocal()
    try:
        convo = db.query(Conversation).filter_by(id=conversation_id).first()
        if not convo or not convo.assigned_agent_uuid:
            return
        target = {
            "user_uuid": convo.assigned_agent_uuid,
            "company_uuid": convo.company_uuid,
            "conversation_id": convo.id,
            "description": "A conversation with %s was handed off to you."
            % (convo.visitor_name or "a visitor"),
        }
    except Exception:
        logger.exception("handoff_notify: failed to load convo %s", conversation_id)
        return
    finally:
        db.close()

    try:
        await _push_header_bell(target)
    except Exception:
        logger.exception("handoff_notify: failed for convo %s", conversation_id)


async def _push_header_bell(target: dict) -> None:
    """Ask default-api to write the header-bell notification.

    captain-api does not know the agent's SIP extension or domain, and the
    bell is filled through notification/send — both of those live on
    default-api. Fire-and-forget: a 404 here must not undo the handoff.
    """
    base = (settings.captain_internal_api_url or settings.main_api_url or "").rstrip("/")
    if not base or not settings.private_call_secret:
        logger.info("handoff_notify: internal API is not configured; skipping header bell")
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                f"{base}/internal/captain/handoff-notification",
                json=target,
                headers={"Authorization": f"Bearer {settings.private_call_secret}"},
            )
        if not resp.is_success:
            logger.warning(
                "handoff_notify: header bell failed for convo %s: %s %s",
                target["conversation_id"], resp.status_code, resp.text[:300],
            )
    except httpx.HTTPError as exc:
        logger.warning("handoff_notify: header bell unreachable: %s", exc)
