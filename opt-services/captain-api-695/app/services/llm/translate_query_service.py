import logging
from openai import OpenAI
from app.config.settings import settings

logger = logging.getLogger(__name__)

TRANSLATE_MODEL = "gpt-4.1-nano"

_client = OpenAI(api_key=settings.openai_api_key)

SYSTEM_PROMPT_TEMPLATE = (
    "You are a helpful assistant that translates queries from one language to another.\n"
    "Translate the query to {target_language}.\n"
    "Return just the translated query, no other text."
)


def translate_query(query: str, target_language: str = "English") -> str:
    """
    Translate a query to the target language before embedding for FAQ search.
    Falls back to the original query on any error — never blocks the search.
    Mirrors Floatchat's Captain::Llm::TranslateQueryService.
    """
    if not query or not query.strip():
        return query

    # Skip translation if already in target language (simple heuristic for English)
    if target_language.lower() == "english" and _looks_like_english(query):
        return query

    try:
        response = _client.chat.completions.create(
            model=TRANSLATE_MODEL,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT_TEMPLATE.format(target_language=target_language)},
                {"role": "user", "content": query.strip()},
            ],
            temperature=0.1,
            max_tokens=200,
        )
        translated = (response.choices[0].message.content or "").strip()
        return translated if translated else query
    except Exception as e:
        logger.warning(f"TranslateQueryService failed: {e}")
        return query


def _looks_like_english(text: str) -> bool:
    """
    Fast heuristic: if >80% of chars are ASCII printable, treat as English.
    Avoids calling the LLM for the common English-only case.
    """
    if not text:
        return True
    ascii_count = sum(1 for c in text if ord(c) < 128)
    return (ascii_count / len(text)) > 0.8
