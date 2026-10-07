"""
2-stage LLM tool router — mirrors Floatchat's ComposioService::ToolRouterService.

Instead of passing ALL Composio tools to OpenAI on every turn (which burns tokens
and confuses the model), this selects only the relevant ≤20 tools per turn
based on the conversation context.

Stage 1 (multi-app): pick which apps are relevant (1-3)
Stage 2:             pick specific tools from those apps
Single-app:          one combined call (skip Stage 1)
"""
import json
import logging
import re
from typing import Optional

from openai import OpenAI
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.models.assistant import Assistant
from app.models.custom_tool import CustomTool

logger = logging.getLogger(__name__)

MAX_TOOLS_PER_REQUEST = 20
ROUTER_MODEL = "gpt-5.4-mini"   # fast + cheap — routing only
COMPOSIO_PREFIX = "composio_dynamic_"

_client = OpenAI(api_key=settings.openai_api_key)

APP_SELECTOR_PROMPT = """You are an app selector. Given a recent conversation and a list of connected apps, identify which 1-3 apps the user needs.

Rules:
- Read the FULL conversation context to understand which app the user is referring to.
- If the user mentions a specific app name (e.g., "Razorpay", "Slack", "HubSpot"), select that app.
- If the user asks something generic like "fetch customers", use conversation context clues to pick the right app.
- CAPABILITY QUESTIONS: If the user asks if an app is connected, return that app name so we can confirm.
- If the request is purely conversational and doesn't need any external app, return { "apps": [] }.
- Respond with ONLY a valid JSON object: { "apps": ["app_name_1", "app_name_2"] }
- App names must exactly match the names from the provided list (case-insensitive matching is fine)."""

TOOL_SELECTOR_PROMPT = """You are a tool selector. Given a conversation and a filtered list of tools from specific apps, select the exact tools needed.

Rules:
- Select tools that fulfill the user's latest request.
- SEMANTIC MATCHING: Users rarely use exact API terms. If they say 'description', look for 'purpose' or 'topic'. Think conceptually.
- DEPENDENCY RULE: If you select a tool that requires an ID parameter, ALSO include the corresponding search/list/find tool so the assistant can look up that ID first.
- Keep total selected tools under 20.
- If no tools match, return { "tools": [] }.
- Respond with ONLY a valid JSON object: { "tools": ["tool_slug_1", "tool_slug_2"] }"""

COMBINED_SELECTOR_PROMPT = """You are a tool selector. Given a conversation and a list of available tools, decide which tools are needed.

Rules:
- If the message is purely conversational (greetings, thanks, small talk), return { "tools": [] }.
- CAPABILITY / CONNECTION QUESTIONS: If the user asks what you can do, whether an app is connected, or what actions are available — return representative tools covering each action category so the assistant can answer accurately.
- CONNECTION STATUS: "is X connected?", "do you have X?", "can you use X?" — return 2-3 representative tools from that app.
- SEMANTIC MATCHING: Match intent conceptually — map user language to the closest tool name.
- DEPENDENCY RULE: If a selected tool requires an ID as input, ALSO include the corresponding search/list/find tool.
- Keep total selected tools under 20.
- Respond with ONLY a valid JSON object: { "tools": ["tool_slug_1", "tool_slug_2"] }"""


def select_composio_tools(
    assistant: Assistant,
    db: Session,
    message_history: list,
    allowed_ids: list,
) -> Optional[list]:
    """
    Returns list of selected composio tool slugs for this turn, or None if routing failed
    (None = let all allowed tools through as fallback).
    """
    composio_tools = _load_composio_tools(assistant, db, allowed_ids)
    if not composio_tools:
        return []

    conversation_context = _build_context(message_history)
    grouped = {}
    for t in composio_tools:
        app = _extract_app(t["slug"])
        grouped.setdefault(app, []).append(t)

    app_names = list(grouped.keys())

    try:
        if len(app_names) == 1:
            all_tools = grouped[app_names[0]]
            valid_slugs = {t["slug"] for t in all_tools}
            selected = _select_combined(conversation_context, all_tools, valid_slugs)
            return _pin_tools(selected, app_names, composio_tools)
        else:
            selected_apps = _select_apps(conversation_context, app_names)
            if not selected_apps:
                return []
            filtered = [t for app in selected_apps for t in grouped.get(app, [])]
            if not filtered:
                return []
            valid_slugs = {t["slug"] for t in filtered}
            selected = _select_specific_tools(conversation_context, filtered, valid_slugs)
            return _pin_tools(selected, selected_apps, composio_tools)
    except Exception as e:
        logger.error(f"ToolRouterService failed: {e}")
        return None  # fallback — let all tools through


def _load_composio_tools(
    assistant: Assistant,
    db: Session,
    allowed_ids: list,
) -> list:
    if allowed_ids:
        composio_slugs = [
            tid.replace("custom:", "")
            for tid in allowed_ids
            if COMPOSIO_PREFIX in tid
        ]
        if composio_slugs:
            tools = (
                db.query(CustomTool)
                .filter(CustomTool.assistant_id == assistant.id)
                .filter(CustomTool.enabled == True)
                .filter(CustomTool.slug.in_(composio_slugs))
                .all()
            )
            return [{"slug": t.slug, "title": t.title, "description": t.description} for t in tools]

    # No explicit allowed_ids: load all seeded+enabled composio tools for this assistant
    query = (
        db.query(CustomTool)
        .filter(CustomTool.assistant_id == assistant.id)
        .filter(CustomTool.slug.like(f"{COMPOSIO_PREFIX}%"))
        .filter(CustomTool.enabled == True)
    )
    tools = query.all()
    return [{"slug": t.slug, "title": t.title, "description": t.description} for t in tools]


def _build_context(message_history: list) -> str:
    recent = message_history[-5:] if message_history else []
    return "\n".join(
        f"{m.get('role', 'user').upper()}: {m.get('content', '')}"
        for m in recent
    )


def _select_apps(context: str, app_names: list) -> list:
    app_list = "\n".join(f"- {a}" for a in app_names)
    prompt = f"Recent conversation:\n{context}\n\nConnected apps:\n{app_list}"
    response = _call_llm(APP_SELECTOR_PROMPT, prompt)
    return _parse_json_key(response, "apps", set(a.lower() for a in app_names))


def _select_specific_tools(context: str, tools: list, valid_slugs: set) -> list:
    tool_list = "\n".join(f"- {t['slug']}: {t['title']}" for t in tools)
    prompt = f"Recent conversation:\n{context}\n\nAvailable tools:\n{tool_list}"
    response = _call_llm(TOOL_SELECTOR_PROMPT, prompt)
    slugs = _parse_json_key(response, "tools", valid_slugs)
    if not slugs:
        return _fallback_from_tools(tools)
    return [s for s in slugs if s in valid_slugs][:MAX_TOOLS_PER_REQUEST]


def _select_combined(context: str, tools: list, valid_slugs: set) -> list:
    tool_list = "\n".join(f"- {t['slug']}: {t['title']}" for t in tools)
    prompt = f"Recent conversation:\n{context}\n\nAvailable tools:\n{tool_list}"
    response = _call_llm(COMBINED_SELECTOR_PROMPT, prompt)
    slugs = _parse_json_key(response, "tools", valid_slugs)
    return [s for s in slugs if s in valid_slugs][:MAX_TOOLS_PER_REQUEST]


def _pin_tools(selected: list, apps: list, all_tools: list) -> list:
    """Always include safe read tools even if not explicitly selected."""
    if not selected:
        return selected
    all_slugs = {t["slug"] for t in all_tools}
    pinned = list(selected)
    for slug in all_slugs:
        if slug not in pinned:
            name = slug.lower()
            if any(x in name for x in ["get_", "list_", "search_", "find_", "fetch_"]):
                pinned.append(slug)
    return pinned[:MAX_TOOLS_PER_REQUEST]


def _fallback_from_tools(tools: list) -> list:
    safe = ["search_", "get_", "list_", "find_", "fetch_"]
    return [
        t["slug"] for t in tools
        if any(x in t["slug"].lower() for x in safe)
    ][:MAX_TOOLS_PER_REQUEST]


def _call_llm(system_prompt: str, user_prompt: str) -> str:
    try:
        response = _client.chat.completions.create(
            model=ROUTER_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.1,
            max_completion_tokens=200,
        )
        return response.choices[0].message.content or ""
    except Exception as e:
        logger.error(f"ToolRouter LLM call failed: {e}")
        return ""


def _parse_json_key(response: str, key: str, valid_values: set) -> list:
    clean = re.sub(r"```(?:json)?\n?|\n?```", "", response).strip()
    try:
        parsed = json.loads(clean)
        values = parsed.get(key, [])
        if not isinstance(values, list):
            return []
        if key == "apps":
            valid_lower = {v.lower() for v in valid_values}
            return [v.lower() for v in values if v.lower() in valid_lower]
        return [v for v in values if v in valid_values]
    except (json.JSONDecodeError, Exception):
        return []


def _extract_app(slug: str) -> str:
    return slug.replace(COMPOSIO_PREFIX, "").split("_")[0].lower()
