"""Request identity: which company is this request acting for.

This service keeps every tenant's data in one database, separated by a column,
so that column is the wall between customers. It is set from the caller's
credentials and never from anything the caller can simply claim.

The previous version of this file ended with:

    account_id = payload.get("account_id") or (org header) or 1

Every part of that was reachable and the last part always was — the platform's
JWT carries only a user uuid, and the org header holds a uuid, which the
`isdigit()` check rejected. So every request from every tenant resolved to
account 1, and any per-account filtering elsewhere compared 1 with 1 and passed.

There is now no fallback. A request that cannot be attributed is refused.
"""
from fastapi import Request, HTTPException

from app.config.settings import settings
from app.services.identity_service import identity_for_token


def _bearer(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return ""
    return header.split(" ", 1)[1].strip()


async def get_current_user(request: Request) -> dict:
    """Resolve the caller and remember it on the request.

    Two kinds of caller are accepted:

    1. A person's browser, sending its login token. The token is exchanged with
       default-api for the user record, which is what actually names a company.
    2. Another service, sending `X-Internal-Secret`. There is no user to look
       up, so it must name the company itself with `X-Company-Uuid`.

    Resolution is not enforced here, because a few endpoints are legitimately
    company-less (health, settings defaults). `get_company_uuid` is what
    enforces it, so an endpoint that needs a tenant says so explicitly rather
    than relying on this to have been strict enough.
    """
    company_uuid = None
    user_id = "anonymous"
    is_internal = False

    secret = settings.internal_service_secret
    provided = request.headers.get("X-Internal-Secret", "")
    if secret and provided == secret:
        is_internal = True
        company_uuid = str(request.headers.get("X-Company-Uuid", "") or "").strip() or None
    else:
        token = _bearer(request)
        if token:
            identity = identity_for_token(token) or {}
            company_uuid = identity.get("company_uuid")
            # The user's own uuid, not the company's: the admin Copilot keys its
            # chat threads on this, so sharing one value across a company would
            # put every colleague in the same conversation.
            user_id = identity.get("user_uuid") or user_id

    request.state.company_uuid = company_uuid
    request.state.user_id = user_id
    request.state.is_internal = is_internal
    return {"company_uuid": company_uuid, "user_id": user_id, "internal": is_internal}


def get_company_uuid(request: Request) -> str:
    """The company this request acts for, or 401.

    Every read and write of tenant data goes through here. Refusing is the
    correct answer to "we could not tell whose data this is": the alternative,
    picking a tenant, is how one customer ends up reading another's.
    """
    company_uuid = getattr(request.state, "company_uuid", None)
    if not company_uuid:
        raise HTTPException(
            status_code=401,
            detail=(
                "Unable to identify the account for this request. Send the "
                "user's Bearer token, or X-Internal-Secret with X-Company-Uuid."
            ),
        )
    return str(company_uuid)


def optional_company_uuid(request: Request):
    """For the few endpoints that work with or without a tenant."""
    return getattr(request.state, "company_uuid", None)
