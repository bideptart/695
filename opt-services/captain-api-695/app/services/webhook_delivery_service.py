"""
Fire-and-forget POST of a template submission payload to a tool's endpoint_url.
SSRF-guarded — mirrors Floatchat's Captain::TemplateSubmissions::WebhookDeliveryService.
"""
import ipaddress
import json
import logging
import socket
import requests
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

PRIVATE_RANGES = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]


def deliver_webhook(url: str, payload: dict) -> None:
    """
    POST payload to url. Errors are logged and swallowed — never raises.
    Response is discarded so a malicious endpoint cannot feed data back.
    """
    try:
        parsed = urlparse(url.strip())
        if parsed.scheme not in ("http", "https"):
            logger.warning(f"WebhookDelivery: blocked non-http URL {url}")
            return

        _check_private_ip(parsed.hostname or "")

        requests.post(
            url,
            data=json.dumps(payload),
            headers={"Content-Type": "application/json"},
            timeout=15,
        )
    except Exception as e:
        logger.warning(f"WebhookDelivery failed for {url}: {e}")


def _check_private_ip(hostname: str) -> None:
    try:
        ip = ipaddress.ip_address(socket.gethostbyname(hostname))
        for net in PRIVATE_RANGES:
            if ip in net:
                raise ValueError(f"Webhook blocked: {hostname} resolves to private IP {ip}")
    except socket.gaierror as e:
        raise ValueError(f"DNS resolution failed for {hostname}: {e}")
