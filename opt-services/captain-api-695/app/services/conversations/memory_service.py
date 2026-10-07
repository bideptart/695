import json
import logging
import re

from openai import OpenAI

from app.config.settings import settings
from app.services.llm.prompt_builder_service import build_memory_extraction_prompt, MEMORY_MAX

logger = logging.getLogger(__name__)
_client = OpenAI(api_key=settings.openai_api_key)

MAX_TRANSCRIPT_CHARS = 12_000
# A memory is one short sentence. Anything longer is the model summarising the
# conversation rather than recording a fact, and it would crowd every future
# prompt for this contact.
MAX_MEMORY_CHARS = 200


def extract_memories_from_conversation(transcript: str) -> list[str]:
    """Durable facts about the customer worth carrying into a later conversation.

    [] is the expected result most of the time — the prompt says so explicitly,
    because a model asked to "extract facts" will otherwise invent some.
    """
    if not transcript or not transcript.strip():
        return []

    prompt = build_memory_extraction_prompt(transcript[:MAX_TRANSCRIPT_CHARS])
    try:
        response = _client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
            response_format={"type": "json_object"},
        )
        raw = response.choices[0].message.content or ""
        raw = re.sub(r"```(?:json)?\n?|\n?```", "", raw).strip()
        parsed = json.loads(raw)
        items = parsed.get("memories", []) if isinstance(parsed, dict) else parsed
        if not isinstance(items, list):
            return []
        out = []
        for item in items:
            if not isinstance(item, str):
                continue
            text = item.strip()
            if text:
                out.append(text[:MAX_MEMORY_CHARS])
        return out[:MEMORY_MAX]
    except json.JSONDecodeError as e:
        logger.error("Memory JSON parse error: %s", e)
        return []
    except Exception as e:
        logger.error("Memory extraction failed: %s", e)
        return []
