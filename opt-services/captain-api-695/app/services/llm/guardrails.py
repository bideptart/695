import asyncio
import logging
from typing import Optional

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT_SECONDS = 20
MAX_HISTORY_MESSAGES = 30
MAX_MESSAGE_CHARS = 4000


def bound_history(messages: list) -> list:
    return [_bound_message(m) for m in messages[-MAX_HISTORY_MESSAGES:]]


def bound_text(text: str) -> str:
    return str(text)[:MAX_MESSAGE_CHARS]


async def with_timeout(coro, seconds: int = DEFAULT_TIMEOUT_SECONDS):
    try:
        return await asyncio.wait_for(coro, timeout=seconds)
    except asyncio.TimeoutError:
        logger.error(f"LLM call timed out after {seconds}s")
        raise


def _bound_message(message: dict) -> dict:
    msg = dict(message)
    if "content" in msg and msg["content"]:
        msg["content"] = bound_text(msg["content"])
    return msg
