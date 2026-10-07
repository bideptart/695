"""Bill Captain AI voice minutes against default-api.

Calls are invoiced, not metered: a call is checked once before it is answered
and charged once after it closes, for every minute it ran. Nothing is deducted
while it is in progress, so a call can outlast the balance and leave the wallet
negative - the next top-up pays that off.

Included stays on the plan; used counts up on the company - the same shape
`chat_reply_billing` uses for replies.
"""
from __future__ import annotations

import logging
from typing import Optional

import httpx

from app.config.settings import settings

logger = logging.getLogger(__name__)


def _result(payload: dict) -> dict:
    data = payload.get("data") or {}
    if isinstance(data, dict) and isinstance(data.get("result"), dict):
        return data["result"]
    return data if isinstance(data, dict) else {}


async def _post(path: str, body: dict) -> Optional[httpx.Response]:
    secret = (settings.private_call_secret or "").strip()
    if not secret:
        logger.warning("voice call billing skipped: PRIVATE_CALL_SECRET is not set")
        return None

    url = f"{settings.main_api_url.rstrip('/')}/{path.lstrip('/')}"
    try:
        async with httpx.AsyncClient(timeout=settings.identity_timeout_seconds) as client:
            return await client.post(
                url,
                headers={"Authorization": f"Bearer {secret}"},
                json=body,
            )
    except Exception as exc:
        logger.warning("voice call billing %s failed (%s): %s", path, type(exc).__name__, exc)
        return None


async def can_start_call(company_uuid: str) -> bool:
    """True when the company can pay for a minute of call.

    This is the only point a call can be refused for money: once answered it
    runs to its natural end. A company with no included minutes and no balance
    is turned away instead of being served for free. Network failure fails open
    - a billing outage must not take the phone line down.
    """
    uuid = str(company_uuid or "").strip()
    if not uuid:
        return False

    response = await _post("/internal/captain/call/check", {"company_uuid": uuid})
    if response is None:
        return True
    if response.status_code == 402:
        return False
    if response.status_code >= 400:
        logger.info("voice call pre-check rejected (%s)", response.status_code)
        return True
    return True


async def charge_call(company_uuid: str, call_ref, minutes: int) -> bool:
    """Charge a finished call for every minute it ran.

    Safe to retry: `call_ref` plus the minute count let default-api skip the
    minutes it has already written, so a report sent twice costs the company
    once. Returns False when nothing was charged - the call is then left marked
    `billing_unavailable`, since a call is only charged the once and nothing
    retries it.
    """
    uuid = str(company_uuid or "").strip()
    call_minutes = int(minutes or 0)
    if not uuid or call_minutes < 1:
        return False

    response = await _post(
        "/internal/captain/call/charge",
        {
            "company_uuid": uuid,
            "call_ref": str(call_ref),
            "minutes": call_minutes,
        },
    )
    if response is None:
        return False
    if response.status_code >= 400:
        try:
            body = response.json()
        except Exception:
            body = {}
        logger.warning(
            "voice call charge failed (%s) company=%s call=%s minutes=%s result=%s",
            response.status_code, uuid, call_ref, call_minutes, _result(body) or body,
        )
        return False

    return True
