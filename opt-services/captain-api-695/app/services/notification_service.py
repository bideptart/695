import logging

import httpx

from app.config.settings import settings

logger = logging.getLogger(__name__)
TIMEOUT = 20.0


class NotificationApiError(RuntimeError):
    """The notification service could not accept an email for delivery."""


async def send_email(to: str, subject: str, body: str) -> None:
    """Hands an email to notification-api, the only service in the fleet with a mailer.

    captain-api deliberately holds no SMTP/SendGrid credentials of its own, so
    anything it needs to email goes through `POST /api/v1/send-email` there.
    That endpoint takes the message as a single `body` string (its schema has no
    attachment field), which is why callers inline their content.

    `notification_api_url` follows the fleet convention and already includes the
    `/api/v1` prefix (as it does for sms-api, socket-api and security-api), so
    only the route name is appended here.

    Raises `NotificationApiError` if the message was not accepted — never
    swallows the failure, because callers record what happened on a timeline.
    """
    base = (settings.notification_api_url or "").rstrip("/")
    if not base:
        raise NotificationApiError("Email delivery is not configured on this server.")

    payload = {"email": to, "subject": subject, "body": body, "template": False, "data": {}}

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.post(f"{base}/send-email", json=payload)
    except httpx.HTTPError as exc:
        logger.warning("notification-api send-email unreachable: %s", exc)
        raise NotificationApiError("The email service could not be reached.") from exc

    if not resp.is_success:
        logger.warning(
            "notification-api send-email failed: %s %s", resp.status_code, resp.text[:300]
        )
        raise NotificationApiError("The email service rejected the message.")
