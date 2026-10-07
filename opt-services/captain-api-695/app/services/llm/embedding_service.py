import logging
from typing import Optional
from openai import OpenAI
from app.config.settings import settings

logger = logging.getLogger(__name__)
_client = OpenAI(api_key=settings.openai_api_key)


def generate_embedding(text: str) -> Optional[list]:
    if not text or not text.strip():
        return None
    try:
        response = _client.embeddings.create(
            input=text.strip(),
            model=settings.openai_embedding_model,
        )
        return response.data[0].embedding
    except Exception as e:
        logger.error(f"Embedding generation failed: {e}")
        return None
