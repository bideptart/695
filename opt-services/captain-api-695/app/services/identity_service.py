"""Who is this request for? — resolving a caller to one company.

captain-api stores every tenant's data in one database and separates them by a
column, so that column is the only thing standing between one customer and
another's. It therefore has to come from something the caller cannot simply
assert.

The login JWT this platform issues carries **only a user uuid** — no company,
no account. So the token cannot be trusted to say which company it belongs to;
it can only be exchanged, at default-api, for the user record that does. That
exchange is what this module does, and it caches the answer because it would
otherwise run on every request.

Two callers, two mechanisms:

* A person's browser sends its login token, which is exchanged here.
* Another service sends `X-Internal-Secret` and states the company explicitly,
  because there is no user to look up.

There is deliberately no third way and no default. An earlier version of this
file fell back to a fixed account when it could not tell, which silently turned
every tenant into the same tenant.
"""
from __future__ import annotations

import hashlib
import json
import logging
from typing import Optional

import httpx

from app.config.redis import redis_client
from app.config.settings import settings

logger = logging.getLogger(__name__)

# Long enough to keep a busy console off default-api, short enough that a
# disabled or moved user stops being served from cache quickly.
IDENTITY_TTL_SECONDS = 300

# Set when a company genuinely cannot be resolved, so a hostile or broken caller
# cannot make us re-ask default-api on every request.
NEGATIVE_TTL_SECONDS = 30
_NEGATIVE = "__none__"


def _cache_key(prefix: str, value: str) -> str:
    # The token is a credential, so it is hashed rather than used as a key that
    # would sit in plain sight in Redis and in any dump of it.
    digest = hashlib.sha256(value.encode()).hexdigest()
    return f"captain:identity:{prefix}:{digest}"


def _cached(key: str) -> Optional[str]:
    try:
        return redis_client.get(key)
    except Exception:
        # A cache that is down must not take authentication down with it.
        logger.warning("identity cache unavailable; falling through to default-api")
        return None


def _remember(key: str, value: Optional[str]) -> None:
    try:
        redis_client.setex(
            key,
            IDENTITY_TTL_SECONDS if value else NEGATIVE_TTL_SECONDS,
            value or _NEGATIVE,
        )
    except Exception:
        pass


def identity_for_token(token: str) -> Optional[dict]:
    """Exchange a login token for who is calling: {user_uuid, company_uuid}.

    Both come from the same lookup, so returning only the company would mean a
    second round trip — or, as it did before, every user in a company sharing
    one identity.

    Uses default-api's own token verification — the same endpoint socket-api
    uses to authenticate a socket — so there is one authority for what a token
    means, rather than a second opinion here that could drift from it.
    """
    if not token:
        return None

    key = _cache_key("token", token)
    hit = _cached(key)
    if hit is not None:
        if hit == _NEGATIVE:
            return None
        try:
            return json.loads(hit)
        except json.JSONDecodeError:
            pass  # unreadable cache entry: fall through and re-resolve

    try:
        response = httpx.post(
            f"{settings.main_api_url.rstrip('/')}/socket-verify",
            headers={"Authorization": f"Bearer {token}"},
            timeout=settings.identity_timeout_seconds,
        )
    except Exception as exc:
        # Deliberately not cached: a network blip must not lock a valid user
        # out for the length of a negative TTL.
        logger.warning("identity lookup failed (%s): %s", type(exc).__name__, exc)
        return None

    if response.status_code != 200:
        logger.info("identity lookup rejected a token (%s)", response.status_code)
        _remember(key, None)
        return None

    try:
        user = (response.json().get("data") or {}).get("result", {}).get("user") or {}
    except (json.JSONDecodeError, AttributeError):
        logger.warning("identity lookup returned an unreadable body")
        return None

    company_uuid = str(user.get("company_uuid") or "").strip()
    if not company_uuid:
        # A valid user with no company is a data problem, not an auth one, but
        # it still cannot be attributed — so it is refused rather than guessed.
        logger.warning("identity lookup returned a user with no company_uuid")
        _remember(key, None)
        return None

    identity = {
        "company_uuid": company_uuid,
        "user_uuid": str(user.get("uuid") or "").strip() or None,
    }
    _remember(key, json.dumps(identity))
    return identity


def company_uuid_for_domain(domain: str) -> Optional[str]:
    """Which company owns a FreeSWITCH domain, or None.

    Needed by the copilot worker: a transcript event names the domain the call
    ran on and nothing else about the tenant.

    default-api derives the domain from the company's database name
    (AuthMiddleware.ts: `company.db_name.replace("mcm_", "") + DOMAIN_SUFFIX`),
    so the reverse lookup lives there, behind the internal-secret endpoint —
    doing that arithmetic here would mean copying another service's naming rule
    and being quietly wrong the day it changes.
    """
    domain = str(domain or "").strip().lower()
    if not domain:
        return None

    key = _cache_key("domain", domain)
    hit = _cached(key)
    if hit is not None:
        return None if hit == _NEGATIVE else hit

    if not settings.private_call_secret:
        logger.warning("no private_call_secret configured; cannot resolve domains")
        return None

    try:
        response = httpx.post(
            f"{settings.main_api_url.rstrip('/')}/internal/resolve-domain",
            # default-api's established internal-call convention: the shared
            # secret as a Bearer token (middlewares/PrivateCallAuth.ts).
            headers={"Authorization": f"Bearer {settings.private_call_secret}"},
            json={"domain": domain},
            timeout=settings.identity_timeout_seconds,
        )
    except Exception as exc:
        logger.warning("domain lookup failed (%s): %s", type(exc).__name__, exc)
        return None

    if response.status_code != 200:
        logger.info("domain lookup found nothing for %s (%s)", domain, response.status_code)
        _remember(key, None)
        return None

    try:
        result = (response.json().get("data") or {}).get("result") or {}
    except (json.JSONDecodeError, AttributeError):
        logger.warning("domain lookup returned an unreadable body")
        return None

    company_uuid = str(result.get("company_uuid") or "").strip()
    if not company_uuid:
        _remember(key, None)
        return None

    _remember(key, company_uuid)
    return company_uuid
