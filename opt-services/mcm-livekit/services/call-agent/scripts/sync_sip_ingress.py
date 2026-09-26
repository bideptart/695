from __future__ import annotations

import asyncio
import json
import os
from typing import Any

from livekit import api


def _http_url_from_ws(value: str) -> str:
    return str(value or "").replace("wss://", "https://", 1).replace("ws://", "http://", 1)


def _env_list(name: str) -> list[str]:
    raw = str(os.getenv(name, "") or "").strip()
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = [item.strip() for item in raw.split(",")]
    return [str(item).strip() for item in parsed if str(item).strip()]


def _env_bool(name: str, default: bool = False) -> bool:
    raw = str(os.getenv(name, "") or "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


def _env_json(name: str, default: dict[str, Any]) -> dict[str, Any]:
    raw = str(os.getenv(name, "") or "").strip()
    if not raw:
        return default
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return default
    return parsed if isinstance(parsed, dict) else default


def _find_by_name(items: list[Any], name: str) -> Any | None:
    for item in items:
        if str(getattr(item, "name", "") or "") == name:
            return item
    return None


def _make_trunk(
    name: str,
    metadata: str,
    numbers: list[str],
    allowed_addresses: list[str],
    allowed_numbers: list[str],
    auth_username: str,
    auth_password: str,
) -> api.SIPInboundTrunkInfo:
    trunk = api.SIPInboundTrunkInfo(
        name=name,
        metadata=metadata,
        auth_username=auth_username,
        auth_password=auth_password,
        headers_to_attributes={
            "X-AiSessionId": "sip.h.X-AiSessionId",
            "X-originalNumber": "sip.h.X-originalNumber",
            "X-CompanyUuid": "sip.h.X-CompanyUuid",
            "X-IVRUuid": "sip.h.X-IVRUuid",
        },
        include_headers=api.SIPHeaderOptions.SIP_X_HEADERS,
    )
    trunk.numbers.extend(numbers)
    trunk.allowed_addresses.extend(allowed_addresses)
    trunk.allowed_numbers.extend(allowed_numbers)
    return trunk


def _validate_trunk(trunk: api.SIPInboundTrunkInfo) -> None:
    has_numbers = bool(list(trunk.numbers))
    has_allowed_addresses = bool(list(trunk.allowed_addresses))
    has_auth = bool(str(trunk.auth_username or "").strip()) and bool(str(trunk.auth_password or "").strip())
    if has_numbers or has_allowed_addresses or has_auth:
        return

    raise RuntimeError(
        "LiveKit SIP inbound routing requires livekit_sip_inbound_allowed_addresses "
        "or livekit_sip_inbound_auth_username/livekit_sip_inbound_auth_password. "
        "Dynamic agentId@host calls cannot use fixed inbound numbers."
    )


def _trunk_matches(trunk: api.SIPInboundTrunkInfo, desired: api.SIPInboundTrunkInfo) -> bool:
    return (
        str(trunk.name or "") == str(desired.name or "")
        and str(trunk.metadata or "") == str(desired.metadata or "")
        and list(trunk.numbers) == list(desired.numbers)
        and list(trunk.allowed_addresses) == list(desired.allowed_addresses)
        and list(trunk.allowed_numbers) == list(desired.allowed_numbers)
        and str(trunk.auth_username or "") == str(desired.auth_username or "")
        and dict(trunk.headers_to_attributes) == dict(desired.headers_to_attributes)
        and int(trunk.include_headers) == int(desired.include_headers)
    )


def _make_dispatch_rule(
    name: str,
    trunk_id: str,
    agent_name: str,
    metadata: str,
    agent_metadata: str,
    randomize: bool,
) -> api.SIPDispatchRuleInfo:
    dispatch = api.SIPDispatchRuleInfo(
        name=name,
        metadata=metadata,
        rule=api.SIPDispatchRule(
            dispatch_rule_callee=api.SIPDispatchRuleCallee(
                room_prefix="",
                randomize=randomize,
            )
        ),
        room_config=api.RoomConfiguration(
            agents=[
                api.RoomAgentDispatch(
                    agent_name=agent_name,
                    metadata=agent_metadata,
                )
            ]
        ),
    )
    if trunk_id:
        dispatch.trunk_ids.append(trunk_id)
    return dispatch


def _dispatch_matches(rule: api.SIPDispatchRuleInfo, desired: api.SIPDispatchRuleInfo) -> bool:
    existing_rule = rule.rule
    desired_rule = desired.rule
    if not existing_rule.HasField("dispatch_rule_callee"):
        return False
    if not desired_rule.HasField("dispatch_rule_callee"):
        return False
    existing_callee = existing_rule.dispatch_rule_callee
    desired_callee = desired_rule.dispatch_rule_callee
    existing_agents = list(rule.room_config.agents)
    desired_agents = list(desired.room_config.agents)
    if len(existing_agents) != len(desired_agents):
        return False

    return (
        str(rule.name or "") == str(desired.name or "")
        and str(rule.metadata or "") == str(desired.metadata or "")
        and list(rule.trunk_ids) == list(desired.trunk_ids)
        and str(existing_callee.room_prefix or "") == str(desired_callee.room_prefix or "")
        and bool(existing_callee.randomize) == bool(desired_callee.randomize)
        and all(
            str(existing.agent_name or "") == str(wanted.agent_name or "")
            and str(existing.metadata or "") == str(wanted.metadata or "")
            for existing, wanted in zip(existing_agents, desired_agents)
        )
    )


async def main() -> None:
    livekit_url = _http_url_from_ws(os.getenv("LIVEKIT_URL") or os.getenv("LIVEKIT_INTERNAL_WS_URL") or "")
    livekit_api_key = str(os.getenv("LIVEKIT_API_KEY", "") or "").strip()
    livekit_api_secret = str(os.getenv("LIVEKIT_API_SECRET", "") or "").strip()
    trunk_name = str(os.getenv("LIVEKIT_SIP_INBOUND_TRUNK_NAME", "mcm-agent-direct-sip") or "").strip()
    dispatch_name = str(os.getenv("LIVEKIT_SIP_DISPATCH_RULE_NAME", "mcm-agent-callee-dispatch") or "").strip()
    agent_name = str(os.getenv("LIVEKIT_AGENT_NAME", "mcm-call-agent") or "").strip()
    randomize = _env_bool("LIVEKIT_SIP_DISPATCH_RANDOMIZE", True)

    metadata = json.dumps(_env_json("LIVEKIT_SIP_METADATA", {"source": "sip", "channel": "call", "mode": "voice"}), separators=(",", ":"))
    agent_metadata = json.dumps(_env_json("LIVEKIT_SIP_AGENT_METADATA", {"source": "sip", "channel": "call", "mode": "voice"}), separators=(",", ":"))
    trunk = _make_trunk(
        trunk_name,
        metadata,
        _env_list("LIVEKIT_SIP_INBOUND_NUMBERS"),
        _env_list("LIVEKIT_SIP_INBOUND_ALLOWED_ADDRESSES"),
        _env_list("LIVEKIT_SIP_INBOUND_ALLOWED_NUMBERS"),
        str(os.getenv("LIVEKIT_SIP_INBOUND_AUTH_USERNAME", "") or "").strip(),
        str(os.getenv("LIVEKIT_SIP_INBOUND_AUTH_PASSWORD", "") or "").strip(),
    )
    _validate_trunk(trunk)

    changed = False
    client = api.LiveKitAPI(url=livekit_url, api_key=livekit_api_key, api_secret=livekit_api_secret)
    try:
        trunks = await client.sip.list_inbound_trunk(api.ListSIPInboundTrunkRequest())
        existing_trunk = _find_by_name(list(trunks.items), trunk_name)
        if existing_trunk is None:
            existing_trunk = await client.sip.create_inbound_trunk(api.CreateSIPInboundTrunkRequest(trunk=trunk))
            changed = True
        elif not _trunk_matches(existing_trunk, trunk):
            existing_trunk = await client.sip.update_inbound_trunk(existing_trunk.sip_trunk_id, trunk)
            changed = True

        dispatch_rule = _make_dispatch_rule(
            dispatch_name,
            str(existing_trunk.sip_trunk_id or ""),
            agent_name,
            metadata,
            agent_metadata,
            randomize,
        )
        rules = await client.sip.list_dispatch_rule(api.ListSIPDispatchRuleRequest())
        existing_rule = _find_by_name(list(rules.items), dispatch_name)
        if existing_rule is None:
            await client.sip.create_dispatch_rule(api.CreateSIPDispatchRuleRequest(dispatch_rule=dispatch_rule))
            changed = True
        elif not _dispatch_matches(existing_rule, dispatch_rule):
            await client.sip.update_dispatch_rule(existing_rule.sip_dispatch_rule_id, dispatch_rule)
            changed = True
    finally:
        await client.aclose()

    print(f"changed={str(changed).lower()} trunk={trunk_name} dispatch={dispatch_name} agent={agent_name}")


if __name__ == "__main__":
    asyncio.run(main())
