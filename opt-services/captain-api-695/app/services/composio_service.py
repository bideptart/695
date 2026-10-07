import logging
import httpx
from app.config.settings import settings

logger = logging.getLogger(__name__)
TIMEOUT = 30.0


class ComposioService:
    def __init__(self):
        self._base = settings.composio_service_url.rstrip("/")
        self._headers = {
            "X-Internal-Secret": settings.internal_service_secret,
            "Content-Type": "application/json",
        }

    async def list_tools(self, entity_id: str) -> list:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.get(f"{self._base}/tools", headers=self._headers, params={"entity_id": entity_id})
            if resp.is_success:
                return resp.json()
            logger.warning(f"Composio list_tools failed: {resp.status_code}")
            return []

    async def execute_action(self, action: str, params: dict, entity_id: str) -> dict:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.post(
                f"{self._base}/actions/execute",
                json={"action": action, "params": params, "entity_id": entity_id},
                headers=self._headers,
            )
            if resp.is_success:
                return resp.json()
            return {"error": f"Composio action failed: {resp.status_code}"}

    async def get_connections(self, entity_id: str) -> list:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.get(
                f"{self._base}/connections",
                headers=self._headers,
                params={"entity_id": entity_id},
            )
            return resp.json() if resp.is_success else []

    async def initiate_connect(self, entity_id: str, app_name: str, redirect_url: str = "") -> dict:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.post(
                f"{self._base}/connect",
                json={"entity_id": entity_id, "app_name": app_name, "callback_url": redirect_url},
                headers=self._headers,
            )
            return resp.json() if resp.is_success else {"error": "Connect failed"}


    async def list_toolkits(self, search: str = "", category: str = "", limit: int = 24, cursor: str = "") -> dict:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            params = {"limit": limit}
            if search:
                params["search"] = search
            if category:
                params["category"] = category
            if cursor:
                params["cursor"] = cursor
            resp = await client.get(f"{self._base}/toolkits", headers=self._headers, params=params)
            if resp.is_success:
                data = resp.json()
                return data if isinstance(data, dict) else {"items": data, "next_cursor": None, "total_items": len(data), "total_pages": 1}
            logger.warning(f"Composio list_toolkits failed: {resp.status_code}")
            return {"items": [], "next_cursor": None, "total_items": 0, "total_pages": 0}


    async def get_toolkit_tools(self, toolkit_slug: str) -> list:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.get(
                f"{self._base}/tools/by-toolkit",
                headers=self._headers,
                params={"toolkit_slug": toolkit_slug},
            )
            if resp.is_success:
                return resp.json()
            logger.warning(f"Composio get_toolkit_tools failed: {resp.status_code}")
            return []


    async def list_categories(self) -> list:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.get(f"{self._base}/toolkits/categories", headers=self._headers)
            if resp.is_success:
                data = resp.json()
                return data if isinstance(data, list) else []
            logger.warning(f"Composio list_categories failed: {resp.status_code}")
            return []

    async def delete_connection(self, connection_id: str) -> dict:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            resp = await client.delete(
                f"{self._base}/connections/{connection_id}",
                headers=self._headers,
            )
            return resp.json() if resp.is_success else {"error": "Delete failed"}


composio_service = ComposioService()
