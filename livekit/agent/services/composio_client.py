"""HTTP client for executing Composio actions via the Python Composio sidecar."""
import json
import logging

import httpx

from config import settings

logger = logging.getLogger(__name__)

TIMEOUT = 30.0
MAX_RESPONSE_CHARS = 2000


class ComposioClient:
    def __init__(self):
        self._base_url = settings.composio_service_url.rstrip("/")
        self._headers = {
            "X-Internal-Secret": settings.internal_service_secret,
            "Content-Type": "application/json",
        }
        self._client = httpx.AsyncClient(timeout=TIMEOUT, headers=self._headers)

    async def aclose(self):
        await self._client.aclose()

    async def execute_action(self, *, action: str, params: dict, company_uuid: str) -> str:
        """
        Execute a Composio action for the given account.
        Mirrors the /actions/execute endpoint used by Captain custom tools.
        """
        entity_id = f"company_{company_uuid}"
        body = {"action": action, "entity_id": entity_id, "params": params}

        resp = await self._client.post(f"{self._base_url}/actions/execute", json=body)
        if not resp.is_success:
            logger.warning("Composio action %s failed: %s %s", action, resp.status_code, resp.text)
            return f"Action {action} failed: service returned {resp.status_code}"

        result = resp.json()
        text = json.dumps(result) if isinstance(result, (dict, list)) else str(result)
        return text[:MAX_RESPONSE_CHARS]
