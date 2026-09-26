from __future__ import annotations

import inspect
import json
import os
from typing import Any, Callable

from livekit.agents import AgentSession
from livekit.plugins import azure, deepgram, google, openai, silero

from .config import float_from_config


def _model_id(provider: str, model: str | None, fallback: str) -> str:
    value = (model or fallback).strip() or fallback
    for prefix in [provider, "azure", "google", "openai"]:
        marker = f"{prefix}/"
        if value.startswith(marker):
            return value[len(marker) :]
    return value


def _azure_locale(language: str | None) -> str:
    value = (language or "en-US").strip() or "en-US"
    aliases = {
        "en": "en-US",
        "hi": "hi-IN",
        "es": "es-ES",
        "fr": "fr-FR",
        "de": "de-DE",
        "pt": "pt-BR",
        "ja": "ja-JP",
        "zh": "zh-CN",
    }
    return aliases.get(value.lower(), value)


def _deepgram_language(language: str | None) -> str:
    value = (language or "en").strip() or "en"
    aliases = {
        "hi-IN": "hi",
        "es-ES": "es",
        "es-MX": "es",
    }
    return aliases.get(value, value)


def _language_mode(agent_config: dict) -> str:
    mode = str(agent_config.get("languageMode") or "").strip().lower()
    return "multilingual" if mode == "multilingual" else "fixed"


def _stt_languages(agent_config: dict, language: str) -> list[str]:
    stt = agent_config.get("stt") or {}
    raw_languages = stt.get("languages") or agent_config.get("allowedLanguages") or []
    languages = [str(item).strip() for item in raw_languages if str(item).strip()]

    if _language_mode(agent_config) == "multilingual" and languages:
        return languages

    return [language]


def _supports_reasoning_effort(model: str) -> bool:
    value = (model or "").lower()
    return value.startswith(("o1", "o3", "o4", "gpt-5"))


def _valid_reasoning_effort(value: str | None) -> str:
    normalized = (value or "").strip().lower()
    if normalized in {"none", "minimal", "low", "medium", "high", "xhigh"}:
        return normalized
    return ""


def _call_with_supported(factory: Callable[..., Any], **kwargs: Any) -> Any:
    try:
        signature = inspect.signature(factory)
    except (TypeError, ValueError):
        return factory(**{key: value for key, value in kwargs.items() if value not in (None, "")})

    has_kwargs = any(param.kind == inspect.Parameter.VAR_KEYWORD for param in signature.parameters.values())
    clean_kwargs = {key: value for key, value in kwargs.items() if value not in (None, "")}
    if has_kwargs:
        return factory(**clean_kwargs)

    supported = {key: value for key, value in clean_kwargs.items() if key in signature.parameters}
    return factory(**supported)


def _bool_from_config(value: Any, fallback: bool) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes", "on"}:
            return True
        if normalized in {"false", "0", "no", "off"}:
            return False
    return fallback


def _clamp(value: float, minimum: float, maximum: float) -> float:
    return min(max(value, minimum), maximum)


def _turn_session_options(agent_config: dict) -> dict[str, Any]:
    turn = agent_config.get("turnDetection") or {}
    silence_ms = float_from_config(turn.get("silenceDurationMs"), 450.0)
    silence_seconds = _clamp(silence_ms / 1000.0, 0.25, 2.0)
    min_endpointing = _clamp(min(0.25, silence_seconds), 0.1, silence_seconds)
    allow_interruptions = _bool_from_config(turn.get("interruptResponse"), True) or _bool_from_config(
        turn.get("bargeIn"), True
    )

    return {
        "min_endpointing_delay": min_endpointing,
        "max_endpointing_delay": silence_seconds,
        "allow_interruptions": allow_interruptions,
        "min_interruption_duration": 0.2,
        "preemptive_generation": False,
    }


def _vad_options(agent_config: dict) -> dict[str, Any]:
    turn = agent_config.get("turnDetection") or {}
    silence_seconds = _clamp(float_from_config(turn.get("silenceDurationMs"), 450.0) / 1000.0, 0.25, 2.0)
    prefix_seconds = _clamp(float_from_config(turn.get("prefixPaddingMs"), 300.0) / 1000.0, 0.0, 1.0)
    threshold = _clamp(float_from_config(turn.get("threshold"), 0.55), 0.05, 0.95)

    return {
        "min_silence_duration": silence_seconds,
        "prefix_padding_duration": prefix_seconds,
        "activation_threshold": threshold,
    }


def _account_value(account_keys: dict | None, section: str, key: str) -> str:
    return ((account_keys or {}).get(section) or {}).get(key) or ""


def _google_credentials_info(account_keys: dict | None, section: str) -> dict | None:
    credentials = ((account_keys or {}).get(section) or {}).get("credentials")
    if isinstance(credentials, dict):
        return credentials
    if isinstance(credentials, str) and credentials.strip():
        return json.loads(credentials)
    return None


def _gemini_api_key(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "gemini", "apiKey") or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")


def _azure_openai_key(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureOpenAI", "apiKey") or os.getenv("AZURE_OPENAI_API_KEY")


def _azure_openai_endpoint(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureOpenAI", "endpoint") or os.getenv("AZURE_OPENAI_ENDPOINT")


def _azure_openai_deployment(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureOpenAI", "deployment") or os.getenv("AZURE_OPENAI_DEPLOYMENT")


def _azure_openai_api_version(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureOpenAI", "apiVersion") or os.getenv("AZURE_OPENAI_API_VERSION")


def _azure_speech_key(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureSpeech", "apiKey") or os.getenv("AZURE_SPEECH_KEY")


def _azure_speech_region(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "azureSpeech", "region") or os.getenv("AZURE_SPEECH_REGION")


def _deepgram_api_key(account_keys: dict | None) -> str | None:
    return _account_value(account_keys, "deepgram", "apiKey") or os.getenv("DEEPGRAM_API_KEY")


def _stt(agent_config: dict, account_keys: dict | None = None) -> Any:
    stt = agent_config.get("stt") or {}
    provider = stt.get("provider") or "azure"
    model_fallback = (
        "nova-3"
        if provider == "deepgram"
        else "latest_long"
        if provider == "google"
        else "azure-speech-to-text"
    )
    model = _model_id(provider, stt.get("model"), model_fallback)
    language = stt.get("language") or "en"
    is_multilingual = _language_mode(agent_config) == "multilingual"
    languages = _stt_languages(agent_config, language)

    if provider == "deepgram":
        return _call_with_supported(
            deepgram.STT,
            model=model,
            language="multi" if is_multilingual else _deepgram_language(language),
            detect_language=False,
            api_key=_deepgram_api_key(account_keys),
        )

    if provider == "google":
        return _call_with_supported(
            google.STT,
            model=model,
            languages=None if is_multilingual else languages,
            language=None if is_multilingual else language,
            detect_language=is_multilingual,
            credentials_info=_google_credentials_info(account_keys, "googleSpeech"),
        )

    if provider == "azure":
        azure_languages = [_azure_locale(item) for item in languages]
        return _call_with_supported(
            azure.STT,
            speech_key=_azure_speech_key(account_keys),
            speech_region=_azure_speech_region(account_keys),
            language=None if is_multilingual else _azure_locale(language),
        )

    raise RuntimeError(f"Unsupported STT provider: {provider}")


def _llm(agent_config: dict, account_keys: dict | None = None) -> Any:
    llm = agent_config.get("llm") or {}
    provider = llm.get("provider") or "azure"
    model = _model_id(provider, llm.get("model"), "azure/gpt-4o")
    temperature = float_from_config(llm.get("temperature"), 0.7)
    reasoning_effort = _valid_reasoning_effort(llm.get("reasoningEffort"))
    supports_reasoning_effort = _supports_reasoning_effort(model)

    if provider == "google":
        return _call_with_supported(
            google.LLM,
            model=model,
            api_key=_gemini_api_key(account_keys),
            temperature=temperature,
        )

    if provider == "azure":
        factory = getattr(openai.LLM, "with_azure", None)
        if factory is None:
            raise RuntimeError("Azure OpenAI is selected, but this LiveKit OpenAI plugin has no Azure LLM factory.")
        deployment = llm.get("customEndpoint") or _azure_openai_deployment(account_keys) or model
        kwargs = {
            "model": model,
            "azure_deployment": deployment,
            "azure_endpoint": _azure_openai_endpoint(account_keys),
            "api_key": _azure_openai_key(account_keys),
            "api_version": _azure_openai_api_version(account_keys),
        }
        if supports_reasoning_effort:
            kwargs["reasoning_effort"] = reasoning_effort or "low"
        else:
            kwargs["temperature"] = temperature

        return _call_with_supported(factory, **kwargs)

    raise RuntimeError(f"Unsupported LLM provider: {provider}")


def _tts(agent_config: dict, account_keys: dict | None = None) -> Any:
    tts = agent_config.get("tts") or {}
    provider = tts.get("provider") or "azure"
    model = _model_id(provider, tts.get("model"), "neural")
    voice = tts.get("voice") or "en-US-JennyNeural"
    language = tts.get("language") or "en-US"
    speed = float_from_config(tts.get("speed"), 1.0)

    if provider == "google":
        return _call_with_supported(
            google.TTS,
            model_name=model,
            voice_name=voice,
            language=language,
            speaking_rate=speed,
            credentials_info=_google_credentials_info(account_keys, "googleTTS"),
        )

    if provider == "azure":
        return _call_with_supported(
            azure.TTS,
            speech_key=_azure_speech_key(account_keys),
            speech_region=_azure_speech_region(account_keys),
            voice=voice,
            language=language,
        )

    raise RuntimeError(f"Unsupported TTS provider: {provider}")


def build_session(agent_config: dict, account_keys: dict | None = None) -> AgentSession:
    return AgentSession(
        stt=_stt(agent_config, account_keys),
        llm=_llm(agent_config, account_keys),
        tts=_tts(agent_config, account_keys),
        vad=silero.VAD.load(**_vad_options(agent_config)),
        **_turn_session_options(agent_config),
    )


def build_llm(agent_config: dict, account_keys: dict | None = None) -> Any:
    return _llm(agent_config, account_keys)
