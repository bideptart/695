import json
import logging
import re
from openai import OpenAI
from app.config.settings import settings
from app.services.llm.prompt_builder_service import build_faq_prompt, FAQ_MAX

logger = logging.getLogger(__name__)
_client = OpenAI(api_key=settings.openai_api_key)

# Chatwoot bounds each page's text to Guardrails::MAX_PROMPT_CHARACTERS (12k)
# before mining it. One page per document now, so a tighter window is enough and
# keeps every generation call focused.
MAX_CONTENT_CHARS = 12_000


def extract_faqs_from_content(content: str) -> list:
    if not content or not content.strip():
        return []

    prompt = build_faq_prompt(content[:MAX_CONTENT_CHARS])
    try:
        response = _client.chat.completions.create(
            model=settings.openai_chat_model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
            response_format={"type": "json_object"},
        )
        raw = response.choices[0].message.content or ""
        # Strip markdown fences if present
        raw = re.sub(r"```(?:json)?\n?|\n?```", "", raw).strip()
        parsed = json.loads(raw)
        faqs = parsed.get("faqs", []) if isinstance(parsed, dict) else parsed
        clean = [f for f in faqs if f.get("question") and f.get("answer")]
        return clean[:FAQ_MAX]
    except json.JSONDecodeError as e:
        logger.error(f"FAQ JSON parse error: {e}")
        return []
    except Exception as e:
        logger.error(f"FAQ extraction failed: {e}")
        return []
