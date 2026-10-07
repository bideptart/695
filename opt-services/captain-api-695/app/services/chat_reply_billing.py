"""Charge one Captain assistant reply against default-api.

Used by the public widget and the admin playground after a real model reply.
Included stays on the plan; used counts up on the company.
"""
from __future__ import annotations

import logging
from typing import Optional

import httpx

from app.config.settings import settings

logger = logging.getLogger(__name__)

BILLING_UNAVAILABLE_REPLY = (
    "We're unable to reply right now. Please try again later, or ask to speak with a person."
)


def _result(payload: dict) -> dict:
    data = payload.get("data") or {}
    if isinstance(data, dict) and isinstance(data.get("result"), dict):
        return data["result"]
    return data if isinstance(data, dict) else {}


async def _post(path: str, company_uuid: str) -> Optional[httpx.Response]:
    secret = (settings.private_call_secret or "").strip()
    if not secret:
        logger.warning("chat reply billing skipped: PRIVATE_CALL_SECRET is not set")
        return None

    url = f"{settings.main_api_url.rstrip('/')}/{path.lstrip('/')}"
    try:
        async with httpx.AsyncClient(timeout=settings.identity_timeout_seconds) as client:
            return await client.post(
                url,
                headers={"Authorization": f"Bearer {secret}"},
                json={"company_uuid": company_uuid},
            )
    except Exception as exc:
        logger.warning("chat reply billing %s failed (%s): %s", path, type(exc).__name__, exc)
        return None


async def can_send_chat_reply(company_uuid: str) -> bool:
    """True when the next reply is allowed. Network failure fails open."""
    uuid = str(company_uuid or "").strip()
    if not uuid:
        return False

    response = await _post("/internal/captain/chat/reply-check", uuid)
    if response is None:
        return True
    if response.status_code == 402:
        return False
    if response.status_code >= 400:
        logger.info("chat reply pre-check rejected (%s)", response.status_code)
        return True
    return True


async def charge_chat_reply(company_uuid: str) -> None:
    """Increment used (and wallet past included). Failures are logged, not raised."""
    uuid = str(company_uuid or "").strip()
    if not uuid:
        return

    response = await _post("/internal/captain/chat/reply-charge", uuid)
    if response is None:
        return
    if response.status_code >= 400:
        try:
            body = response.json()
        except Exception:
            body = {}
        logger.warning(
            "chat reply charge failed (%s) company=%s result=%s",
            response.status_code,
            uuid,
            _result(body) or body,
        )
        return
    logger.info("chat reply charged for company %s", uuid)
