"""HTTP client for calling captain-api internal voice endpoints."""
import logging

import httpx

from config import settings

logger = logging.getLogger(__name__)

TIMEOUT = 10.0


class CaptainClient:
    def __init__(self):
        self._base_url = settings.captain_api_url.rstrip("/")
        self._headers  = {
            "X-Internal-Secret": settings.internal_service_secret,
            "Content-Type": "application/json",
        }
        # One persistent connection per call — reused across all requests,
        # saving a TCP handshake on every tool call.
        self._client = httpx.AsyncClient(timeout=TIMEOUT, headers=self._headers)

    async def aclose(self):
        await self._client.aclose()

    async def resolve_voice_context(self, *, to_number: str, call_sid: str, from_number: str = "") -> dict:
        resp = await self._client.get(
            f"{self._base_url}/internal/captain/voice/resolve",
            params={"to_number": to_number, "call_sid": call_sid, "from_number": from_number},
        )
        resp.raise_for_status()
        return resp.json()

    async def get_voice_context(self, *, assistant_id: int, company_uuid: str) -> dict:
        resp = await self._client.get(
            f"{self._base_url}/internal/captain/voice/context",
            params={"assistant_id": assistant_id, "company_uuid": company_uuid},
        )
        resp.raise_for_status()
        return resp.json()

    async def faq_search(self, *, query: str, assistant_id: int, company_uuid: str, conversation_id: int = 0) -> str:
        resp = await self._client.get(
            f"{self._base_url}/internal/captain/voice/faq_search",
            params={
                "query": query,
                "assistant_id": assistant_id,
                "company_uuid": company_uuid,
                "conversation_id": conversation_id,
            },
        )
        if not resp.is_success:
            logger.warning("FAQ search failed: %s %s", resp.status_code, resp.text)
            return "No relevant information found."
        return resp.json().get("result", "No relevant information found.")

    async def execute_tool(
        self,
        *,
        action_slug: str,
        tool_params: dict,
        assistant_id: int,
        company_uuid: str,
        conversation_id: int,
    ) -> dict:
        """
        Execute a Composio tool via captain-api's voice internal endpoint.
        Returns a dict with 'status' and either 'result', 'message', or both.
        Possible statuses: 'ok', 'otp_required', 'verification_required', 'error'.
        """
        import json as _json
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/execute_tool",
            json={
                "action_slug":     action_slug,
                "tool_params":     _json.dumps(tool_params),
                "assistant_id":    assistant_id,
                "company_uuid":      company_uuid,
                "conversation_id": conversation_id,
            },
        )
        if not resp.is_success:
            logger.warning("execute_tool failed: %s %s", resp.status_code, resp.text)
            return {"status": "error", "message": "Tool execution failed."}
        return resp.json()

    async def send_otp(self, *, assistant_id: int, company_uuid: str, conversation_id: int) -> dict:
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/send_otp",
            json={"assistant_id": assistant_id, "company_uuid": company_uuid, "conversation_id": conversation_id},
        )
        return resp.json() if resp.is_success else {"status": "error", "message": "Failed to send OTP."}

    async def verify_otp(self, *, otp_code: str, assistant_id: int, company_uuid: str, conversation_id: int) -> dict:
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/verify_otp",
            json={"otp_code": otp_code, "assistant_id": assistant_id, "company_uuid": company_uuid, "conversation_id": conversation_id},
        )
        return resp.json() if resp.is_success else {"status": "failed", "message": "OTP verification failed."}

    async def verify_field(
        self,
        *,
        field: str,
        stated_value: str,
        assistant_id: int,
        company_uuid: str,
        conversation_id: int,
    ) -> dict:
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/verify_field",
            json={
                "field":           field,
                "stated_value":    stated_value,
                "assistant_id":    assistant_id,
                "company_uuid":      company_uuid,
                "conversation_id": conversation_id,
            },
        )
        return resp.json() if resp.is_success else {"status": "failed", "message": "Verification failed."}

    async def save_recording(self, *, conversation_id: int, company_uuid: str, recording_url: str, duration: int, transcript: list | None = None) -> bool:
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/save_recording",
            json={
                "conversation_id": conversation_id,
                "company_uuid":      company_uuid,
                "recording_url":   recording_url,
                "duration":        duration,
                "transcript":      transcript or [],
            },
        )
        if not resp.is_success:
            logger.error("save_recording failed: %s %s", resp.status_code, resp.text)
            return False
        return True

    async def freeswitch_transfer(
        self,
        *,
        freeswitch_uuid: str,
        transfer_number: str,
        conversation_id: int,
        company_uuid: str,
    ) -> bool:
        """Ask captain-api to instruct esl-manager to bridge the FreeSWITCH
        call leg to transfer_number via uuid_transfer."""
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/freeswitch_transfer",
            json={
                "freeswitch_uuid": freeswitch_uuid,
                "transfer_number": transfer_number,
                "conversation_id": conversation_id,
                "company_uuid": company_uuid,
            },
        )
        if not resp.is_success:
            logger.error(
                "freeswitch_transfer failed: uuid=%s status=%s body=%s",
                freeswitch_uuid, resp.status_code, resp.text,
            )
            return False
        return resp.json().get("status") == "ok"

    async def request_handoff(self, *, conversation_id: int, company_uuid: str, reason: str = "") -> bool:
        resp = await self._client.post(
            f"{self._base_url}/internal/captain/voice/handoff",
            json={"conversation_id": conversation_id, "company_uuid": company_uuid, "reason": reason},
        )
        if not resp.is_success:
            logger.error(
                "Handoff request failed: conversation=%s status=%s body=%s",
                conversation_id, resp.status_code, resp.text,
            )
            return False
        return True
