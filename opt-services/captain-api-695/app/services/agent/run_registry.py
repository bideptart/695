import json
from app.config.redis import redis_client

TTL = 3600  # 1 hour


class RunRegistry:
    """Tracks idempotent tool actions within a single agent run (keyed by run_id)."""

    def __init__(self, run_id: str):
        self._key = f"captain:run:{run_id}:actions"

    def mark_once(self, tool_id: str, action: str, fingerprint: str) -> bool:
        """Returns True (first time) or False (already done). Atomic via Redis HSETNX."""
        field = f"{tool_id}:{action}:{fingerprint}"
        return bool(redis_client.hsetnx(self._key, field, "1"))

    def increment_tool_calls(self, run_id: str) -> int:
        counter_key = f"captain:run:{run_id}:tool_count"
        count = redis_client.incr(counter_key)
        redis_client.expire(counter_key, TTL)
        redis_client.expire(self._key, TTL)
        return count
