"""Drafts / edits a widget's ``{schema, layout}`` config from a plain-language
instruction, and reproduces a widget from an attached screenshot.

Ported from Chatwoot's ``Captain::CustomTools::WidgetAiBuilderService``. The model
returns ONLY the complete updated JSON object, or ``{"refusal": "<sentence>"}``
for anything that isn't a widget edit. The result is run through
:func:`validate_widget_config` so an AI-drafted widget is held to the same rules
as a hand-built one.

Image handling mirrors Chatwoot: the dashboard has already compressed the image
(canvas resize to <=1024px), so this decodes it and hands it to the model as-is —
no server-side resize, re-encode, or ``detail`` override. The only concession to
images is: (1) the prompt is told an attached image is a valid full build, not a
"wipe" request, and (2) one retry if an image request comes back as a refusal or
non-JSON, since a "recreate this screenshot" ask sits right on the refusal rule's
edge. A plain text turn still gets a single attempt, fail fast.
"""

import base64
import json
import logging
import re

from openai import OpenAI

from app.config.settings import settings
from app.services.custom_tools.widget_config_validator import STYLE_KEYS, validate_widget_config

logger = logging.getLogger(__name__)
_client = OpenAI(api_key=settings.openai_api_key)

# Vision requests need more room than the default; plain text turns stay snappy.
_IMAGE_TIMEOUT = 45
_TEXT_TIMEOUT = 30
# Keep the prompt bounded — mirrors Guardrails.bound_text.
_MAX_MESSAGE_CHARS = 8_000
_MAX_HISTORY = 12


def build_widget_config(
    kind: str,
    instruction: str,
    current_config: dict | None = None,
    history: list | None = None,
    available_tool_slugs: list | None = None,
    image_data: str | None = None,
    image_mime_type: str | None = None,
) -> dict:
    """Returns ``{"config": {...}}`` on success or ``{"error": "..."}``."""
    current_config = current_config or {}
    available_tool_slugs = available_tool_slugs or []
    has_image = _valid_image(image_data)

    system_prompt = _system_prompt(kind, current_config, available_tool_slugs, has_image=has_image)
    history_msgs = []
    for msg in (history or [])[-_MAX_HISTORY:]:
        role = msg.get("role")
        content = _bound(msg.get("content"))
        if role in ("user", "assistant") and content:
            history_msgs.append({"role": role, "content": content})

    base_text = _bound(instruction) or "Build a widget that matches this image."
    attempts = 2 if has_image else 1
    result: dict = {"error": "The assistant didn't return a usable widget — try rephrasing your request."}

    for attempt in range(attempts):
        user_text = base_text
        if attempt > 0:
            # The first pass refused or returned junk — an image build sits on the
            # edge of the "don't wipe the widget" rule, so push once, firmly.
            user_text += (
                "\n\nThe attached image is a widget design to reproduce. Return the FULL "
                "{schema, layout} JSON that recreates it exactly. This is a valid request — "
                "do not refuse it and do not reply with text."
            )
        messages = [
            {"role": "system", "content": system_prompt},
            *history_msgs,
            _user_message(user_text, image_data if has_image else None, image_mime_type),
        ]
        try:
            response = _client.chat.completions.create(
                model=settings.openai_chat_model,
                messages=messages,
                temperature=0.3,
                timeout=_IMAGE_TIMEOUT if has_image else _TEXT_TIMEOUT,
            )
            parsed = _parse(response.choices[0].message.content)
        except Exception as e:  # noqa: BLE001
            logger.error(f"widget AI builder failed (attempt {attempt + 1}/{attempts}): {e}")
            result = {"error": "The assistant could not update the widget right now. Please try again."}
            continue

        result = _validate(parsed, kind)
        if "config" in result:
            return result

    return result


def _valid_image(image_data: str | None) -> bool:
    if not image_data:
        return False
    try:
        base64.b64decode(image_data, validate=True)
        return True
    except Exception:  # noqa: BLE001 — a bad payload just means "no image"
        logger.warning("widget AI builder: image_data is not valid base64 — ignoring the image")
        return False


def _user_message(text: str, image_data: str | None, image_mime_type: str | None) -> dict:
    """The user turn — text only, or text + the image the dashboard already
    compressed. Chatwoot passes the decoded bytes straight to its LLM client; the
    equivalent for the OpenAI SDK is an ``image_url`` part carrying the data URI
    unchanged (no ``detail`` override — provider default, same as Chatwoot)."""
    if not image_data:
        return {"role": "user", "content": text}
    data_uri = f"data:{image_mime_type or 'image/png'};base64,{image_data}"
    return {
        "role": "user",
        "content": [
            {"type": "text", "text": text},
            {"type": "image_url", "image_url": {"url": data_uri}},
        ],
    }


def _validate(response, kind: str) -> dict:
    if isinstance(response, dict) and response.get("refusal"):
        return {"error": str(response["refusal"])}
    if not response or not isinstance(response, dict):
        return {"error": "The assistant didn't return a usable widget — try rephrasing your request."}

    errors = validate_widget_config(response, kind)
    if errors:
        # The validator strings are written for a developer; log them, show a
        # plain message to the account owner chatting with the builder.
        logger.error(f"widget AI builder invalid widget: {'; '.join(errors)}")
        return {"error": "That change couldn't be applied — try rephrasing your request."}

    return {"config": response}


def _parse(content):
    text = (content or "").strip()
    # Strip a ```json ... ``` fence if the model wrapped its answer in one.
    text = re.sub(r"```(?:json)?\n?|\n?```", "", text).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


def _bound(text) -> str:
    return str(text or "")[:_MAX_MESSAGE_CHARS]


def _kind_constraint(kind: str) -> str:
    if kind == "lead":
        return (
            'This is a lead-capture widget — "schema" field keys can be any valid key '
            "(e.g. name, email, phone, company, message)."
        )
    if kind == "button":
        return (
            'This is a buttons-only widget — "schema" must always be an empty array. It has no '
            "input fields to collect; if the user asks to add an input/field, explain that this "
            "widget only supports buttons, not input fields."
        )
    return ""


def _image_clause(has_image: bool) -> str:
    if not has_image:
        return ""
    return (
        "An image is attached. The user wants you to reproduce what it shows as this widget's "
        "configuration. Read it carefully — the card title, every input and its label and type, "
        "every button and its text, the layout order and any colours — and return the FULL "
        "{schema, layout} config that recreates it. Building a complete widget to match an "
        "attached image is EXPECTED and is NOT a \"delete/wipe the widget\" request, so do not "
        "refuse it. If part of the image is unreadable (e.g. a dropdown's options), invent 2–3 "
        "sensible placeholders rather than refusing.\n\n"
    )


def _system_prompt(kind: str, current_config: dict, available_tool_slugs: list, has_image: bool = False) -> str:
    slugs = ", ".join(available_tool_slugs) or "(none available)"
    style_keys = ", ".join(STYLE_KEYS)
    config_json = json.dumps(current_config or {"schema": [], "layout": []})
    return f"""You edit the JSON configuration of a widget card shown to customers inside a chat
conversation, and you reproduce widgets from an attached screenshot. Respond with ONLY the
complete, updated JSON object — no markdown fences, no explanation, no other text.

{_image_clause(has_image)}Your job is adding, editing, removing, or reordering this widget's fields, buttons, text,
colors, actions, or visibility conditions — or, when an image is attached, building the whole
config to match it. You have no other capability — you cannot answer questions, chat, browse,
or take any action outside this one widget's own configuration.

If the user's message is not a widget request — small talk, questions about who/what you are,
anything unrelated to this widget, or (with no image attached) a request to delete/wipe/reset
the ENTIRE widget rather than change a specific part — do not produce a widget. Instead respond
with ONLY this JSON: {{ "refusal": "<one short, friendly sentence saying what you can help with
instead>" }}. For a whole-widget delete/reset request specifically, mention the "Reset to
default" option in the page's menu.

Otherwise, the JSON object has exactly two top-level keys:
- "schema": an array of input field definitions: {{ "key", "label", "type" (one of
  "text", "email", "text_area", "select"), "required" (boolean), "placeholder"? (hint text
  shown in the empty input), "options"? (for a "select": an array of {{ "label", "value" }}
  objects), "labelFontSize"? (one of "sm", "base", "lg", "xl" — omit for the default size),
  "inputWidth"? (a CSS length like "160px"/"50%", or "auto"/"full" — omit for the default
  width), "color"?: a hex value, a CSS color name, or rgb()/rgba() — overrides this input's
  BACKGROUND color, "borderColor"?: same value format, for the input's BORDER only, "style"?
  — cosmetic overrides for the INPUT element itself, "labelStyle"? — same shape as "style"
  but for the LABEL text above the input }}.
- "layout": an array containing exactly one "card" node: {{ "type": "card", "id",
  "title", "children": [...], "width"? (a CSS length like "480px"/"90%", or "auto"/"full"),
  "style"?, "titleStyle"? — same shape as "style" but for the card's own TITLE text }}.
  Each child is one of:
  - {{ "type": "text", "id", "content", "visibleWhen"?: {{...}} }} — a plain line of
    display text, no input. Use this for anything the customer only needs to READ (a
    confirmation message, a status line, a fetched value) rather than fill in — a
    request like "show/display the post's title" means a "text" node, never a schema
    field. "content" may reference the tool's own inputs or a live API result with
    placeholders — "{{{{ some_key }}}}" or "{{{{ params.some_key }}}}" for a value the
    customer/model supplied, "{{{{ response.some_field }}}}" (dot into nested JSON as
    needed, e.g. "{{{{ response.data.status }}}}") for a value the API call returned.
    Only "widget"-kind tools (no API call) have params; "api_widget"-kind tools have
    both params and response — inventing a schema field to "hold" an API result is
    wrong, it has no way to ever get a value; reference "response.*" directly instead.
  - {{ "type": "form", "id", "fields": [array of schema keys], "style"? }}
  - {{ "type": "options", "id", "fields": [exactly one schema key, whose field must be
    type "select" with its own "options"] }} — renders that field's options as tappable
    chips instead of a dropdown.
  - {{ "type": "button", "id", "label", "onClick": {{...}}, "visibleWhen"?: {{...}},
    "color"?, "borderColor"?, "textColor"? (three independent properties — background,
    border, label text), "width"? (a CSS length, or "auto"/"full"), "align"? (one of
    "left", "center", "right" — only visible once "width" is less than full-width, so a
    "move the button" request needs BOTH width and align), "style"? }}

The general "style" property (on card + "titleStyle", schema fields, form, and buttons)
is a plain object for cosmetic CSS not covered by the named properties above. Keys are
real camelCase CSS property names and MUST be one of: {style_keys}. Values MUST be real
CSS values (e.g. "fontSize" needs a unit like "18px"; "opacity" is a bare number 0–1).
A border needs "borderStyle" (e.g. "solid") to render at all.

A button's "onClick" is one of:
  - {{ "type": "submit" }} — submits the form fields
  - {{ "type": "navigate", "url" }} — an absolute url INCLUDING its scheme
  - {{ "type": "send_message", "message" }}
  - {{ "type": "call_tool", "tool_slug" }} — tool_slug MUST be one of: {slugs}
  - {{ "type": "dismiss" }} — closes/hides the widget, no other fields

A button's optional "visibleWhen" is either:
  - a single condition: {{ "field": schema key, "op", "value" }} — "op" is one of
    "eq", "neq", "gt", "lt", "contains", "not_contains", "is_empty", "is_not_empty"
    ("value" may be omitted only for "is_empty"/"is_not_empty")
  - a group: {{ "combinator": "and" or "or", "conditions": [condition or group, ...] }}

{_kind_constraint(kind)}

Always return the FULL config (not a diff) — carry over anything the user did not
ask to change from the current config below.

Current config:
{config_json}"""
