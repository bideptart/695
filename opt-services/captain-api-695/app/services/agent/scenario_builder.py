"""Scenario sub-agent construction.

Port of Chatwoot's Captain scenario wiring:
  - lib/captain/prompts/scenario.liquid                  -> build_scenario_system_prompt
  - lib/captain/prompts/assistant.liquid  (section 2)    -> scenario_routing_lines
  - app/models/captain/scenario.rb#handoff_key           -> Scenario.handoff_key (model)
  - CaptainAgentable#build_agent handoff naming          -> assistant_slug

We have no `ai-agents` Runner, so the orchestrator (orchestrator.py) drives the
handoff loop itself: it exposes a `route_to_scenario` tool built from
`scenario_routing_lines`, and when the model routes into a scenario it runs a
nested tool loop with the prompt from `build_scenario_system_prompt`.
"""
import html
import re

from sqlalchemy.orm import Session

from app.models.assistant import Assistant
from app.models.scenario import Scenario


def _html_to_text(value: str) -> str:
    """The Scenarios UI's "How to handle" field is a rich-text editor (Chatwoot
    parity) that stores HTML — turn it into plain, LLM-readable text rather than
    feeding raw markup into the system prompt. Best-effort: list items become
    "- " bullet lines, block elements become line breaks, remaining tags are
    stripped, entities unescaped, and blank lines collapsed."""
    if not value:
        return ""
    text = re.sub(r"<li[^>]*>", "\n- ", value, flags=re.IGNORECASE)
    text = re.sub(r"</(p|div|li|ol|ul|br)\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def assistant_slug(assistant: Assistant) -> str:
    """Mirror ai-agents' `handoff_to_#{name.downcase.gsub(/\\s+/, "_")}`."""
    return re.sub(r"\s+", "_", (assistant.name or "assistant").strip().lower()) or "assistant"


def handback_tool_name(assistant: Assistant) -> str:
    return f"handoff_to_{assistant_slug(assistant)}"


def get_enabled_scenarios(assistant_id: int, db: Session) -> list[Scenario]:
    """Enabled scenarios, newest first — matches Chatwoot's `scenarios.enabled.ordered`."""
    return (
        db.query(Scenario)
        .filter_by(assistant_id=assistant_id, enabled=True)
        .order_by(Scenario.created_at.desc())
        .all()
    )


def find_scenario_by_key(scenarios: list[Scenario], scenario_key: str) -> Scenario | None:
    return next((s for s in scenarios if s.handoff_key == scenario_key), None)


def scenario_routing_lines(scenarios: list[Scenario]) -> str:
    """The bullet list rendered into the orchestrator prompt — port of
    assistant.liquid "## 2. Check for Specialized Scenarios First"."""
    lines = []
    for s in scenarios:
        desc = (s.description or "").strip()
        suffix = f": {desc}" if desc else ""
        lines.append(
            f'- {s.title}{suffix} — call `route_to_scenario` with '
            f'scenario_key="{s.handoff_key}" to transfer the conversation to the {s.title} agent.'
        )
    return "\n".join(lines)


def build_scenario_system_prompt(scenario: Scenario, assistant: Assistant) -> str:
    """Port of lib/captain/prompts/scenario.liquid.

    Substitutions for this codebase:
      - `captain--tools--handoff`        -> `handoff_to_human`
      - `handoff_to_{{ assistant_name }}` -> handback_tool_name(assistant)
    """
    handback = handback_tool_name(assistant)
    guidelines = assistant.response_guidelines or []
    guardrails = assistant.guardrails or []

    parts = [
        "# System Context",
        "You are a specialized scenario agent working within a multi-agent system. "
        "You have been handed this conversation by an orchestrator agent to handle a "
        f"specific scenario. When your task is complete or you are unable to proceed, hand "
        f"control back to the orchestrator using the `{handback}` tool.",
        "",
        "# Your Role",
        f"You are handling the following scenario: **{scenario.title}**",
        "",
        "# Instructions",
        _html_to_text(scenario.instruction or ""),
        "",
        "# Interaction Style",
        "Your instructions above may describe several questions or steps. Treat each one as "
        "a separate conversation turn:",
        "- Every reply you send may contain AT MOST ONE question. If you have more than one "
        "thing to ask, ask only the first and stop — do not add \"Also, ...\" or a second "
        "question mark to the same message.",
        "- After the customer answers, ask the next unanswered question in your instructions "
        "— just that one — and stop again. Repeat until every question in your instructions "
        "has been asked and answered.",
        "- A step that is a suggestion or instruction rather than a question (e.g. \"suggest "
        "they reset their password\") can be said together with your next question, since it "
        "is not itself something the customer must answer — but never merge two questions.",
        "- Example of what NOT to do: \"What error do you see? Also, can you confirm your "
        "email?\" — that is two questions in one message and is wrong.",
        "- Example of correct pacing: turn 1 asks only \"What error message do you see when "
        "you try to sign in?\"; after the customer replies, turn 2 asks only \"Can you confirm "
        "the email or username you're using to log in?\"; and so on, one question per turn.",
    ]

    if guidelines:
        parts += [
            "",
            "# Response Guidelines",
            "Your responses should follow these guidelines:",
            *[f"- {g}" for g in guidelines],
        ]

    if guardrails:
        parts += [
            "",
            "# Guardrails",
            "Always respect these boundaries:",
            *[f"- {g}" for g in guardrails],
        ]

    parts += [
        "",
        "# Handoff Protocol",
        f"- If the task described in your instructions is complete, use `{handback}` to "
        "return control to the orchestrator.",
        f"- If the user's request is outside the scope of this scenario, use `{handback}` "
        "to return to the orchestrator so it can handle the request appropriately.",
        "- If you need to escalate to a human agent, use the `handoff_to_human` tool directly.",
        "- Never mention the handoff process to the user.",
        "",
        "# Response Format",
        "Always return your answer as a valid JSON object, never plain text:",
        '```json',
        '{',
        '  "reasoning": "",',
        '  "response": ""',
        '}',
        '```',
    ]

    return "\n".join(parts)
