from __future__ import annotations

import asyncio
import array
import json
import re
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import quote

from livekit import api as livekit_api
from redis import Redis

from .config import CONFIG
from .defaults import merge_agent_config


def _agent_api_url(path: str) -> str:
    return f"{CONFIG.agent_api_base_url}{path}"


def _agent_api_request(path: str, payload: dict[str, Any] | None = None, timeout: int = 15) -> dict:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        _agent_api_url(path),
        data=body,
        headers={
            "Authorization": f"Bearer {CONFIG.agent_api_secret}",
            "x-internal-key": CONFIG.agent_api_secret,
            "Content-Type": "application/json",
            "User-Agent": "MCM-LiveKit-Agent/1.0",
        },
        method="POST" if payload is not None else "GET",
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Agent API request failed: HTTP {error.code} {detail[:220]}") from error
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Agent API request failed: {error}") from error


def find_agent_runtime(agent_id: str | None) -> tuple[dict, dict]:
    if not agent_id:
        return merge_agent_config(None), {}

    payload = _agent_api_request(
        "/api/livekit/agent/profile",
        {
            "agentId": agent_id,
        },
        timeout=20,
    )
    agent = payload.get("profile") or payload.get("agent") or {}
    agent["_id"] = agent.get("_id") or agent.get("id") or agent_id
    runtime = agent.get("runtime") or {}
    account_keys = payload.get("accountKeys") or {
        "gemini": {
            "apiKey": ((runtime.get("google") or {}).get("apiKey") or ""),
        },
        "azureOpenAI": {
            "apiKey": ((runtime.get("azure") or {}).get("apiKey") or ""),
            "endpoint": ((runtime.get("azure") or {}).get("endpoint") or ""),
            "deployment": ((runtime.get("azure") or {}).get("deployment") or (runtime.get("azure") or {}).get("chatModel") or ""),
            "embeddingDeployment": ((runtime.get("azure") or {}).get("embeddingDeployment") or ""),
            "apiVersion": ((runtime.get("azure") or {}).get("apiVersion") or (runtime.get("azure") or {}).get("chatApiVersion") or ""),
        },
        "azureSpeech": {
            "apiKey": ((runtime.get("speech") or {}).get("key") or ""),
            "region": ((runtime.get("speech") or {}).get("region") or ""),
        },
        "googleSpeech": {
            "credentials": ((runtime.get("google") or {}).get("sttCredentials") or ""),
        },
        "googleTTS": {
            "credentials": ((runtime.get("google") or {}).get("ttsCredentials") or ""),
        },
    }
    return merge_agent_config(agent), account_keys


def find_schedule_call_runtime(company_uuid: str | None, ivr_uuid: str | None) -> tuple[dict, dict]:
    payload = _agent_api_request(
        "/api/livekit/schedule-call/profile",
        {
            "company_uuid": company_uuid,
            "ivr_uuid": ivr_uuid,
        },
        timeout=20,
    )
    profile = payload.get("profile") or {}
    account_keys = payload.get("accountKeys") or {}
    return merge_agent_config(profile), account_keys


def _account_value(account_keys: dict | None, section: str, key: str) -> str:
    return ((account_keys or {}).get(section) or {}).get(key) or ""


def _redis_tag_value(value: str) -> str:
    return re.sub(r"""([\\{}|,.\s<>"':;!@#$%^&*()[\]\-+=~/])""", r"\\\1", str(value or ""))


def _vector_buffer(vector: list[float]) -> bytes:
    return array.array("f", [float(value) for value in vector]).tobytes()


def _azure_base_endpoint(endpoint: str) -> str:
    value = str(endpoint or "").strip().rstrip("/")
    marker = value.find("/openai/")
    return value[:marker] if marker >= 0 else value


def _normalize_gemini_embedding_model(model: str) -> str:
    value = str(model or "").strip()
    if not value or value.startswith("text-embedding-"):
        return "models/gemini-embedding-001"
    return value if value.startswith("models/") else f"models/{value}"


def _json_request(url: str, body: dict[str, Any], headers: dict[str, str], timeout: int = 20) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _create_query_embedding(agent_config: dict, account_keys: dict | None, query: str) -> list[float]:
    knowledge_base = agent_config.get("knowledgeBase") or {}
    provider = str(knowledge_base.get("embeddingProvider") or (agent_config.get("llm") or {}).get("provider") or "").lower()
    model = str(knowledge_base.get("embeddingModel") or "").strip()

    if provider in {"google", "gemini"}:
        api_key = _account_value(account_keys, "gemini", "apiKey")
        payload = _json_request(
            f"https://generativelanguage.googleapis.com/v1beta/{_normalize_gemini_embedding_model(model)}:embedContent?key={quote(api_key, safe='')}",
            {
                "content": {"parts": [{"text": query}]},
                "taskType": "RETRIEVAL_QUERY",
            },
            {},
        )
        vector = ((payload.get("embedding") or {}).get("values") or [])
        return [float(value) for value in vector]

    endpoint = _account_value(account_keys, "azureOpenAI", "endpoint")
    api_key = _account_value(account_keys, "azureOpenAI", "apiKey")
    api_version = _account_value(account_keys, "azureOpenAI", "apiVersion")
    deployment = _account_value(account_keys, "azureOpenAI", "embeddingDeployment") or model
    payload = _json_request(
        f"{_azure_base_endpoint(endpoint)}/openai/deployments/{quote(deployment, safe='')}/embeddings?api-version={quote(api_version, safe='')}",
        {"input": query},
        {"api-key": api_key},
    )
    vector = ((payload.get("data") or [{}])[0] or {}).get("embedding") or []
    return [float(value) for value in vector]


def _redis_search_knowledge(agent_config: dict, account_keys: dict | None, query: str, limit: int) -> dict:
    company_uuid = str(agent_config.get("company_uuid") or agent_config.get("companyUuid") or "").strip()
    kb_ids = [
        str(value).strip()
        for value in (agent_config.get("knowledgeBase") or {}).get("kbIds") or []
        if str(value).strip()
    ]
    if not company_uuid or not kb_ids:
        return {"mode": "redis-vector", "matches": []}

    vector = _create_query_embedding(agent_config, account_keys, query)
    dimension = len(vector)
    redis = Redis(
        host=CONFIG.redis_host,
        port=CONFIG.redis_port,
        password=CONFIG.redis_password or None,
        decode_responses=False,
    )
    kb_filter = "|".join(_redis_tag_value(value) for value in kb_ids)
    raw_result = redis.execute_command(
        "FT.SEARCH",
        f"mcm_ai_kb_vectors_{dimension}",
        f"(@company_uuid:{{{_redis_tag_value(company_uuid)}}} @kb_uuid:{{{kb_filter}}})=>[KNN {limit} @embedding $query_vector AS score]",
        "PARAMS",
        "2",
        "query_vector",
        _vector_buffer(vector),
        "RETURN",
        "6",
        "chunk_uuid",
        "kb_uuid",
        "content",
        "source_type",
        "source_url",
        "score",
        "SORTBY",
        "score",
        "ASC",
        "DIALECT",
        "2",
    )

    matches = []
    for index in range(1, len(raw_result), 2):
        fields = raw_result[index + 1]
        row = {}
        for field_index in range(0, len(fields), 2):
            key = fields[field_index].decode("utf-8") if isinstance(fields[field_index], bytes) else str(fields[field_index])
            value = fields[field_index + 1]
            row[key] = value.decode("utf-8") if isinstance(value, bytes) else str(value or "")
        if row.get("content"):
            matches.append(
                {
                    "text": row.get("content") or "",
                    "score": float(row.get("score") or 0),
                    "source": {
                        "type": row.get("source_type") or "knowledge",
                        "title": "",
                        "url": row.get("source_url") or "",
                        "kbId": row.get("kb_uuid") or "",
                        "chunkId": row.get("chunk_uuid") or "",
                    },
                }
            )

    return {"mode": "redis-vector-local", "matches": matches}


def search_knowledge_base(
    agent_id: str | None,
    query: str,
    limit: int = 5,
    agent_config: dict | None = None,
    account_keys: dict | None = None,
) -> dict:
    if not agent_id:
        return {"mode": "none", "matches": []}

    return _redis_search_knowledge(agent_config or {}, account_keys, query, limit)


def schedule_callback(
    agent_id: str | None,
    callback: dict[str, Any],
    agent_config: dict[str, Any] | None = None,
    session_id: str | None = None,
) -> dict:
    ivr_uuid = str((agent_config or {}).get("ivr_uuid") or (agent_config or {}).get("ivrUuid") or "").strip()
    if not agent_id and not ivr_uuid:
        return {
            "scheduled": False,
            "reason": "missing_agent",
            "message": "No agent or IVR is selected for this callback.",
        }

    company_uuid = str((agent_config or {}).get("company_uuid") or (agent_config or {}).get("companyUuid") or "").strip()
    if not company_uuid:
        return {
            "scheduled": False,
            "reason": "missing_company",
            "message": "Company is not configured for callback scheduling.",
        }

    callback_time = str(callback.get("time") or "").strip()
    if len(callback_time) == 5:
        callback_time = f"{callback_time}:00"
    scheduled_for = f"{callback.get('date')} {callback_time}" if callback.get("date") and callback_time else ""

    _agent_api_request(
        "/api/ai/schedule/callback",
        {
            "company_uuid": company_uuid,
            "agentId": agent_id or ivr_uuid,
            "ivr_uuid": ivr_uuid,
            "sessionId": session_id or "",
            "name": callback.get("name") or "",
            "phone": callback.get("contact") or "",
            "datetime": scheduled_for,
            "timezone": callback.get("timezone") or "",
            "type": "callback",
            "description": callback.get("reason") or "",
        },
        timeout=10,
    )

    return {
        "scheduled": True,
        "callback": {
            "agentId": agent_id or ivr_uuid,
            "ivr_uuid": ivr_uuid,
            "sessionId": session_id or "",
            **callback,
            "scheduledFor": scheduled_for,
        },
    }


def record_call_session_event(room: str | None, payload: dict[str, Any]) -> dict:
    if not room:
        return {"ok": False}

    result = _agent_api_request(
        "/api/livekit/session/event",
        {
            "room": room,
            "sessionId": payload.get("sessionId") or payload.get("session_id") or room,
            **payload,
        },
        timeout=5,
    )
    return {"ok": True, **result}


def check_call_billing(room: str | None, payload: dict[str, Any]) -> dict:
    if not room:
        return {"ok": False}

    result = _agent_api_request(
        "/api/livekit/call/billing-check",
        {
            "room": room,
            "sessionId": payload.get("sessionId") or payload.get("session_id") or room,
            **payload,
        },
        timeout=5,
    )
    return {"ok": True, **result}


def transfer_call(call_uuid: str, transfer_type: str, transfer_value: str) -> dict:
    result = _agent_api_request(
        "/api/ai/transfer/call",
        {
            "uuid": call_uuid,
            "type": transfer_type,
            "value": transfer_value,
        },
        timeout=10,
    )
    return {"ok": True, **result}


def _http_url_from_ws(value: str) -> str:
    return str(value or "").replace("wss://", "https://", 1).replace("ws://", "http://", 1)


async def _delete_livekit_room(room: str) -> None:
    client = livekit_api.LiveKitAPI(
        url=_http_url_from_ws(CONFIG.livekit_url),
        api_key=CONFIG.livekit_api_key,
        api_secret=CONFIG.livekit_api_secret,
    )
    try:
        await client.room.delete_room(livekit_api.DeleteRoomRequest(room=room))
    finally:
        await client.aclose()


def end_call(room: str | None, reason: str = "") -> dict:
    if not room:
        return {"ok": False, "ended": False, "reason": "missing_room"}

    try:
        record_call_session_event(
            room,
            {
                "type": "call_end",
                "endedBy": "agent",
                "reason": reason or "Agent ended the call.",
            },
        )
    except Exception:
        pass

    try:
        asyncio.run(_delete_livekit_room(room))
        return {"ok": True, "ended": True, "room": room}
    except Exception as error:
        message = str(error)
        if "not found" in message.lower() or "does not exist" in message.lower() or "404" in message:
            return {"ok": True, "ended": True, "alreadyEnded": True, "room": room}

        try:
            return _agent_api_request(
                f"/api/livekit/calls/{quote(room, safe='')}/end",
                {
                    "endedBy": "agent",
                    "reason": reason or "Agent ended the call.",
                },
                timeout=8,
            )
        except Exception:
            raise error
