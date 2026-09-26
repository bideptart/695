from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv


load_dotenv()


def _env(name: str, fallback: str = "") -> str:
    return os.getenv(name, fallback)


@dataclass(frozen=True)
class RuntimeConfig:
    env: str
    agent_api_base_url: str
    agent_api_secret: str
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    livekit_agent_name: str
    business_name: str
    booking_timezone: str
    redis_host: str
    redis_port: int
    redis_password: str


def load_config() -> RuntimeConfig:
    livekit_url = (
        _env("LIVEKIT_URL")
        or _env("LIVEKIT_AGENT_WS_URL")
        or _env("LIVEKIT_INTERNAL_WS_URL")
        or _env("LIVEKIT_INTERNAL_URL")
        or _env("LIVEKIT_PUBLIC_URL")
    )

    if livekit_url and not _env("LIVEKIT_URL"):
        os.environ["LIVEKIT_URL"] = livekit_url

    return RuntimeConfig(
        env=_env("NODE_ENV", _env("PYTHON_ENV", "development")),
        agent_api_base_url=(
            _env("AGENT_API_BASE_URL")
            or _env("MCM_API_BASE_URL")
            or _env("AI_API_BASE_URL")
            or _env("BOT_AI_BASE_URL")
            or _env("INTERNAL_API_BASE_URL")
            or _env("PUBLIC_BASE_URL")
            or "http://127.0.0.1:3000"
        ).rstrip("/"),
        agent_api_secret=(
            _env("AGENT_API_SECRET")
            or _env("MCM_PRIVATE_CALL_SECRET")
            or _env("PRIVATE_CALL_SECRET")
            or _env("INTERNAL_API_SECRET")
            or _env("AUTH_SECRET", "dev-only-change-this-secret")
        ),
        livekit_url=livekit_url,
        livekit_api_key=_env("LIVEKIT_API_KEY"),
        livekit_api_secret=_env("LIVEKIT_API_SECRET"),
        livekit_agent_name=_env("LIVEKIT_AGENT_NAME") or _env("CALL_AGENT_NAME", "mcm-call-agent"),
        business_name=_env("BUSINESS_NAME", "My Country Mobile"),
        booking_timezone=_env("BOOKING_TIMEZONE", "Asia/Kolkata"),
        redis_host=_env("REDIS_HOST", "127.0.0.1"),
        redis_port=int(_env("REDIS_PORT", "6379")),
        redis_password=_env("REDIS_PASSWORD"),
    )


def float_from_config(value: object, fallback: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return fallback


CONFIG = load_config()
