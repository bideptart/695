import json
import logging
import re

from openai import OpenAI

from app.config.settings import settings
from app.services.llm.prompt_builder_service import build_conversation_faq_prompt, FAQ_MAX

logger = logging.getLogger(__name__)
_client = OpenAI(api_key=settings.openai_api_key)

# Same window the document miner uses, for the same reason: one focused
# generation call rather than a prompt that runs past what the model attends to.
MAX_TRANSCRIPT_CHARS = 12_000

# Roles that belong in a transcript the model is asked to mine.
#
# "note" is excluded on purpose: those are private agent notes, written where
# the customer cannot see them. Mining a note into an FAQ would publish internal
# commentary to the next customer who asks a similar question.
# "activity" is excluded because it is system bookkeeping ("marked resolved by
# ..."), not anything either party said.
_TRANSCRIPT_ROLES = {"user", "bot", "assistant", "agent"}

_SPEAKER = {"user": "Customer", "bot": "Agent", "assistant": "Agent", "agent": "Agent"}


def transcript_from_messages(messages: list) -> str:
    """A "Customer:"/"Agent:" transcript of what was actually said."""
    lines = []
    for m in messages:
        if m.role not in _TRANSCRIPT_ROLES:
            continue
        content = (m.content or "").strip()
        if not content:
            continue
        lines.append(f"{_SPEAKER.get(m.role, 'Agent')}: {content}")
    return "\n".join(lines)


def extract_faqs_from_conversation(transcript: str, language: str = "english") -> list:
    """FAQ pairs mined from one resolved conversation. [] when there is nothing
    worth keeping — the prompt is told to return an empty list in that case."""
    if not transcript or not transcript.strip():
        return []

    prompt = build_conversation_faq_prompt(transcript[:MAX_TRANSCRIPT_CHARS], language)
    try:
        response = _client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
            response_format={"type": "json_object"},
        )
        raw = response.choices[0].message.content or ""
        raw = re.sub(r"```(?:json)?\n?|\n?```", "", raw).strip()
        parsed = json.loads(raw)
        faqs = parsed.get("faqs", []) if isinstance(parsed, dict) else parsed
        if not isinstance(faqs, list):
            return []
        clean = [
            f for f in faqs
            if isinstance(f, dict) and (f.get("question") or "").strip() and (f.get("answer") or "").strip()
        ]
        return clean[:FAQ_MAX]
    except json.JSONDecodeError as e:
        logger.error("Conversation FAQ JSON parse error: %s", e)
        return []
    except Exception as e:
        logger.error("Conversation FAQ extraction failed: %s", e)
        return []
