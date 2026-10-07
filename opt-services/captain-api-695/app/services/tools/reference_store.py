import json
import re
from app.config.redis import redis_client

TTL = 3600
HANDLE_RE = re.compile(r"@ref_(\d+)")
MIN_ID_LEN = 8
ID_KEY_PATTERN = re.compile(r"(?:^|_)id$|Id$")
EXTRA_ID_KEYS = {"ts", "channel"}


class ReferenceStore:
    """
    Maps opaque resource IDs → short @ref_N handles within a run so the LLM
    echoes the handle instead of hallucinating the raw ID on the next turn.
    """

    def __init__(self, run_id: str):
        self._map_key = f"captain:ref:{run_id}:map"
        self._rev_key = f"captain:ref:{run_id}:rev"
        self._active = bool(run_id)

    @property
    def active(self) -> bool:
        return self._active

    def handle_for(self, value: str) -> str:
        existing = redis_client.hget(self._rev_key, value)
        if existing:
            return existing
        idx = redis_client.hlen(self._map_key) + 1
        handle = f"@ref_{idx}"
        redis_client.hset(self._map_key, handle, value)
        redis_client.hset(self._rev_key, value, handle)
        redis_client.expire(self._map_key, TTL)
        redis_client.expire(self._rev_key, TTL)
        return handle

    def resolve(self, text: str) -> str:
        def _replace(m):
            handle = m.group(0)
            real = redis_client.hget(self._map_key, handle)
            return real if real else handle
        return HANDLE_RE.sub(_replace, text)

    def rewrite_ids_in_response(self, obj):
        """Walk a parsed JSON object, rewrite opaque ID fields to handles."""
        if isinstance(obj, dict):
            result = {}
            for k, v in obj.items():
                if isinstance(v, str) and _is_id_key(k) and _is_opaque(v):
                    result[f"{k}_display"] = v
                    result[k] = self.handle_for(v)
                else:
                    result[k] = self.rewrite_ids_in_response(v)
            return result
        if isinstance(obj, list):
            return [self.rewrite_ids_in_response(i) for i in obj]
        return obj


def _is_id_key(key: str) -> bool:
    return bool(ID_KEY_PATTERN.search(key)) or key in EXTRA_ID_KEYS


def _is_opaque(val: str) -> bool:
    return len(val) >= MIN_ID_LEN and bool(re.match(r"^[A-Za-z0-9_.\-]+$", val))
