"""
Per-conversation store of full Standard/Secure tier Composio tool responses.
Keyed by conversation_id (not run_id) because fetch and verify happen in
different runs — the customer's reply starts a new run that needs prior data.
Uses Redis so it works across multiple worker processes.
"""
import json
import logging
from app.config.redis import redis_client

logger = logging.getLogger(__name__)

TTL = 3600          # 1 hour
MAX_RECORDS = 20    # per conversation


class VerificationRecordStore:
    def __init__(self, conversation_id):
        self._key = f"captain:vrec:{conversation_id}" if conversation_id else None
        self._active = bool(conversation_id)

    @property
    def active(self) -> bool:
        return self._active

    def record(self, data: str) -> None:
        if not self._active:
            return
        try:
            redis_client.rpush(self._key, data)
            redis_client.ltrim(self._key, -MAX_RECORDS, -1)
            redis_client.expire(self._key, TTL)
        except Exception as e:
            logger.error(f"VerificationRecordStore.record error: {e}")

    def records(self) -> list:
        if not self._active:
            return []
        try:
            return redis_client.lrange(self._key, 0, -1) or []
        except Exception as e:
            logger.error(f"VerificationRecordStore.records error: {e}")
            return []
