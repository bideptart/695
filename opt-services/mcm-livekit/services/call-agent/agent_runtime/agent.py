from __future__ import annotations

import asyncio
import json
import re
import time
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from livekit.agents import Agent, AgentServer, AgentSession, AgentTask, JobContext, RunContext, cli, function_tool
from livekit.agents import llm as livekit_llm
from livekit.agents.beta.workflows import TaskGroup

from .config import CONFIG
from .db import end_call as end_agent_call_api
from .db import check_call_billing, find_agent_runtime, find_schedule_call_runtime, record_call_session_event, search_knowledge_base
from .models import build_llm, build_session
from .tools import _schedule_callback, _transfer_call, build_livekit_tools

CALL_CHAT_TOPIC = "captek.chat"
LANGUAGE_NAMES = {
    "en-US": "English (United States)",
    "en-GB": "English (United Kingdom)",
    "en-IN": "English (India)",
    "hi-IN": "Hindi (India)",
    "es-ES": "Spanish (Spain)",
    "es-MX": "Spanish (Mexico)",
    "fr-FR": "French (France)",
    "de-DE": "German (Germany)",
    "pt-BR": "Portuguese (Brazil)",
    "ja-JP": "Japanese (Japan)",
    "zh-CN": "Simplified Chinese (China)",
}
HINGLISH_MARKERS = {
    "acha",
    "achha",
    "batao",
    "bataiye",
    "dhanyavaad",
    "hai",
    "haan",
    "hanji",
    "help chahiye",
    "kaise",
    "kya",
    "mujhe",
    "nahi",
    "namaste",
    "shukriya",
}
SPANISH_MARKERS = {
    "buenas",
    "gracias",
    "hola",
    "necesito",
    "puede",
    "puedes",
    "quiero",
}
PRESEARCH_CONTEXT_MARKER = "ai360_kb_presearch"
KB_PRESEARCH_LIMIT = 5
CLOSING_CALL_ENDINGS = (
    "goodbye",
    "bye",
    "bye bye",
    "have a great day",
    "have a good day",
    "take care",
)
CLOSING_CALL_ACTIONS = (
    "hang up",
    "hangup",
    "end the call",
    "ending the call",
    "disconnect the call",
    "disconnecting the call",
)
CANNOT_CONTINUE_PHRASES = (
    "unable to continue",
    "cannot continue",
    "can't continue",
    "cant continue",
)
SSML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9:_.-]*(?:\s+[^<>]*)?/?>")


def _parse_metadata(value: object) -> dict:
    if not value:
        return {}
    if isinstance(value, dict):
        return value
    try:
        return json.loads(str(value))
    except json.JSONDecodeError:
        return {}


AGENT_UUID_RE = re.compile(
    r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:$|[^0-9a-fA-F])"
)


def _agent_id_from_call_context(metadata: dict, room_name: str) -> str:
    agent_id = str(metadata.get("agentId") or metadata.get("agent_id") or "").strip()
    if agent_id:
        return agent_id

    match = AGENT_UUID_RE.match(str(room_name or "").strip())
    return match.group(1) if match else ""


def _is_schedule_call_room(metadata: dict, room_name: str) -> bool:
    configured_name = "schedulecall"
    values = [
        metadata.get("agentId"),
        metadata.get("agent_id"),
        metadata.get("sip.to.user"),
        metadata.get("sip.toUser"),
        room_name,
    ]
    return any(str(value or "").strip().lower().startswith(configured_name) for value in values)


def _call_context_from_room(ctx: JobContext, metadata: dict, room_name: str) -> dict:
    sip_call_uuid = str(metadata.get("sip.h.X-AiSessionId") or metadata.get("sip_h_X-AiSessionId") or "").strip()
    caller_id = str(metadata.get("sip.h.X-originalNumber") or metadata.get("sip_h_X-originalNumber") or "").strip()
    company_uuid = str(metadata.get("sip.h.X-CompanyUuid") or metadata.get("sip_h_X-CompanyUuid") or "").strip()
    ivr_uuid = str(metadata.get("sip.h.X-IVRUuid") or metadata.get("sip_h_X-IVRUuid") or "").strip()
    sip_call_id = str(metadata.get("sip.callID") or "").strip()
    sip_phone_number = str(metadata.get("sip.phoneNumber") or metadata.get("phoneNumber") or "").strip()
    source = str(metadata.get("source") or "").strip().lower()
    participants = getattr(getattr(ctx, "room", None), "remote_participants", {}) or {}
    participant_values = participants.values() if isinstance(participants, dict) else participants

    for participant in participant_values:
        attributes = getattr(participant, "attributes", {}) or {}
        if not isinstance(attributes, dict):
            continue
        sip_call_uuid = sip_call_uuid or str(
            attributes.get("sip.h.X-AiSessionId") or attributes.get("sip_h_X-AiSessionId") or ""
        ).strip()
        caller_id = caller_id or str(
            attributes.get("sip.h.X-originalNumber") or attributes.get("sip_h_X-originalNumber") or ""
        ).strip()
        company_uuid = company_uuid or str(
            attributes.get("sip.h.X-CompanyUuid") or attributes.get("sip_h_X-CompanyUuid") or ""
        ).strip()
        ivr_uuid = ivr_uuid or str(
            attributes.get("sip.h.X-IVRUuid") or attributes.get("sip_h_X-IVRUuid") or ""
        ).strip()
        sip_call_id = sip_call_id or str(attributes.get("sip.callID") or "").strip()
        sip_phone_number = sip_phone_number or str(attributes.get("sip.phoneNumber") or "").strip()
        if sip_call_uuid or sip_call_id:
            source = "sip"
        if sip_call_uuid:
            break

    return {
        "source": source or "widget",
        "isSip": source == "sip" or bool(sip_call_uuid) or bool(sip_call_id),
        "sipCallUuid": sip_call_uuid,
        "callerId": caller_id,
        "companyUuid": company_uuid,
        "ivrUuid": ivr_uuid,
        "sipPhoneNumber": sip_phone_number,
        "room": room_name,
    }


async def _wait_for_schedule_call_context(ctx: JobContext, metadata: dict, room_name: str) -> dict:
    context = _call_context_from_room(ctx, metadata, room_name)
    for _ in range(25):
        if context.get("companyUuid") and context.get("ivrUuid"):
            return context
        await asyncio.sleep(0.2)
        context = _call_context_from_room(ctx, metadata, room_name)
    return context


def _human_transfer_available(agent_config: dict | None) -> bool:
    transfer_state = (agent_config or {}).get("_transferState") or {}
    if str(transfer_state.get("status") or "").strip() in {"failed", "unavailable"}:
        return False

    human_transfer = (agent_config or {}).get("humanTransfer") or {}
    call_context = (agent_config or {}).get("callContext") or {}
    return (
        _is_enabled_value(human_transfer.get("enabled"))
        and bool(str(human_transfer.get("destinationType") or "").strip())
        and bool(str(human_transfer.get("destination") or "").strip())
        and bool(call_context.get("isSip"))
        and bool(str(call_context.get("sipCallUuid") or "").strip())
    )


def _agent_forward_actions(agent_config: dict) -> dict:
    actions = _parse_metadata(agent_config.get("forward_call_actions"))
    return actions if isinstance(actions, dict) else {}


def _number_setting(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _advanced_behavior(agent_config: dict) -> dict[str, float | int]:
    forward_actions = _agent_forward_actions(agent_config)
    max_session_minutes = max(
        0.0,
        _number_setting(forward_actions.get("maxSessionDuration", forward_actions.get("max_session_duration"))),
    )
    idle_reminder_seconds = max(
        0.0,
        _number_setting(forward_actions.get("idleReminder", forward_actions.get("idle_reminder"))),
    )
    idle_reminder_retry = max(
        0,
        int(_number_setting(forward_actions.get("idleReminderRetry", forward_actions.get("idle_reminder_retry")))),
    )

    return {
        "maxSessionSeconds": max_session_minutes * 60 if max_session_minutes > 0 else 0,
        "idleReminderSeconds": idle_reminder_seconds,
        "idleReminderRetry": idle_reminder_retry,
    }


def _agent_language(agent_config: dict) -> str:
    return (
        str(agent_config.get("language") or "").strip()
        or str((agent_config.get("tts") or {}).get("language") or "").strip()
        or str((agent_config.get("stt") or {}).get("language") or "").strip()
        or "en-US"
    )


def _language_label(locale: str) -> str:
    return LANGUAGE_NAMES.get(locale, locale)


def _language_mode(agent_config: dict) -> str:
    mode = str(agent_config.get("languageMode") or "").strip().lower()
    return "multilingual" if mode == "multilingual" else "fixed"


def _allowed_languages(agent_config: dict) -> list[str]:
    stt = agent_config.get("stt") or {}
    raw_languages = agent_config.get("allowedLanguages") or stt.get("languages") or []
    return [str(item).strip() for item in raw_languages if str(item).strip()]


def _default_response_language(agent_config: dict) -> str:
    allowed = _allowed_languages(agent_config)
    if "en-US" in allowed:
        return "en-US"
    return allowed[0] if allowed else _agent_language(agent_config)


def _contains_devanagari(text: str) -> bool:
    return any("\u0900" <= char <= "\u097f" for char in text)


def _contains_gurmukhi(text: str) -> bool:
    return any("\u0a00" <= char <= "\u0a7f" for char in text)


def _contains_spanish_signal(text: str) -> bool:
    lowered = text.lower()
    if re.search(r"[áéíóúñü¿¡]", lowered):
        return True
    return any(re.search(rf"\b{re.escape(marker)}\b", lowered) for marker in SPANISH_MARKERS)


def _contains_hinglish_signal(text: str) -> bool:
    lowered = text.lower()
    return any(re.search(rf"\b{re.escape(marker)}\b", lowered) for marker in HINGLISH_MARKERS)


def _response_language_for_transcript(agent_config: dict, transcript: str) -> str:
    if _language_mode(agent_config) != "multilingual":
        return _agent_language(agent_config)

    allowed = set(_allowed_languages(agent_config))
    default_language = _default_response_language(agent_config)
    if _contains_devanagari(transcript) and "hi-IN" in allowed:
        return "hi-IN"
    if _contains_gurmukhi(transcript):
        return default_language
    if _contains_hinglish_signal(transcript) and "hi-IN" in allowed:
        return "hi-IN"
    if _contains_spanish_signal(transcript) and "es-ES" in allowed:
        return "es-ES"
    return default_language


def _language_policy_instruction(agent_config: dict) -> str:
    language = _agent_language(agent_config)
    language_label = _language_label(language)
    if _language_mode(agent_config) != "multilingual":
        return (
            "Internal language policy:\n"
            f"- Speak only in {language_label}. Do not use any other language.\n"
            f"- If the caller speaks another language, continue in {language_label}.\n"
            "- Apply this policy to normal conversation, consent, data collection, callback scheduling, "
            "handoff, knowledge answers, idle reminders, and closing messages."
        )

    allowed_labels = ", ".join(_language_label(language) for language in _allowed_languages(agent_config))
    if not allowed_labels:
        allowed_labels = language_label

    return (
        "Internal language policy:\n"
        f"- Language mode is multilingual. Supported caller languages are: {allowed_labels}.\n"
        "- Detect the caller's language from their latest message and reply in the same supported language.\n"
        "- Treat romanized Hindi or Hinglish as Hindi, even when the transcript uses English letters "
        "such as hanji, haan, namaste, kya, kaise, mujhe, batao, nahi, shukriya, or dhanyavaad.\n"
        "- If the caller switches between supported languages, switch with them.\n"
        "- If the language is unclear, use English (United States).\n"
        f"- If the caller uses another language, do not reply in that unsupported language. "
        f"Use English to briefly say you can help in {allowed_labels}, then ask them to continue "
        "in one of those languages.\n"
        "- Do not use Punjabi, Gurmukhi, French, German, Portuguese, Japanese, Chinese, or any other "
        "language unless it is listed in the supported caller languages above.\n"
        "- Do not output <lang> tags or any XML language tags. The system switches the speech language internally.\n"
        "- Apply this policy to normal conversation, consent, data collection, callback scheduling, "
        "handoff, knowledge answers, idle reminders, and closing messages."
    )


def _voice_gender(agent_config: dict) -> str:
    tts = agent_config.get("tts") or {}
    configured = str(tts.get("voiceGender") or "").strip().lower()
    if configured in {"female", "male", "neutral"}:
        return configured
    return ""


def _voice_grammar_instruction(language: str, gender: str) -> str:
    if gender not in {"female", "male"}:
        return ""

    if language.lower().startswith("hi"):
        if gender == "female":
            return (
                "- Voice grammar: the selected Hindi voice is female. Speak as a female assistant and use "
                "feminine first-person Hindi forms, for example 'main kar sakti hoon', 'main bata sakti hoon', "
                "and 'main madad kar sakti hoon'. Do not use masculine first-person forms like "
                "'main kar sakta hoon'."
            )
        return (
            "- Voice grammar: the selected Hindi voice is male. Speak as a male assistant and use masculine "
            "first-person Hindi forms, for example 'main kar sakta hoon', 'main bata sakta hoon', and "
            "'main madad kar sakta hoon'."
        )

    return (
        f"- Voice grammar: the selected TTS voice is {gender}. When the response language has gendered "
        "first-person wording, match the assistant's self-reference to that voice gender."
    )


def _static_language_key(agent_config: dict) -> str:
    if _language_mode(agent_config) != "fixed":
        return "en"

    language = _agent_language(agent_config).lower()
    if language.startswith("hi"):
        return "hi"
    if language.startswith("es"):
        return "es"
    return "en"


def _static_voice_text(agent_config: dict, key: str, **values: str) -> str:
    language_key = _static_language_key(agent_config)
    messages = {
        "schedule_callback_bridge": {
            "en": "Okay, let's schedule a callback.",
            "hi": "ठीक है, मैं आपका callback schedule करता हूँ।",
            "es": "Bien, programemos una devolución de llamada.",
        },
        "cannot_continue_goodbye": {
            "en": "I can't continue without the required details. Goodbye.",
            "hi": "ज़रूरी जानकारी के बिना मैं आगे नहीं बढ़ सकता। अलविदा।",
            "es": "No puedo continuar sin los datos requeridos. Adiós.",
        },
        "lead_consent_refused": {
            "en": "I can't continue without consent to collect the required details. Goodbye.",
            "hi": "ज़रूरी जानकारी लेने की सहमति के बिना मैं आगे नहीं बढ़ सकता। अलविदा।",
            "es": "No puedo continuar sin tu consentimiento para recoger los datos requeridos. Adiós.",
        },
        "consent_retry": {
            "en": "I need your consent before collecting the required details. Is that okay?",
            "hi": "ज़रूरी जानकारी लेने से पहले मुझे आपकी सहमति चाहिए। क्या यह ठीक है?",
            "es": "Necesito tu consentimiento antes de recoger los datos requeridos. ¿Está bien?",
        },
        "consent_unclear": {
            "en": "Please confirm yes or no.",
            "hi": "कृपया yes या no में confirm करें।",
            "es": "Por favor confirma sí o no.",
        },
        "no_data_configured": {
            "en": "I do not have any details to collect right now. Goodbye.",
            "hi": "अभी मुझे कोई जानकारी नहीं लेनी है। अलविदा।",
            "es": "Ahora mismo no tengo datos que recoger. Adiós.",
        },
        "lead_complete": {
            "en": "Thanks, I've got everything I need. Goodbye.",
            "hi": "धन्यवाद, मुझे सारी ज़रूरी जानकारी मिल गई है। अलविदा।",
            "es": "Gracias, ya tengo todo lo necesario. Adiós.",
        },
        "callback_start": {
            "en": "Hi, I can help schedule a callback.",
            "hi": "नमस्ते, मैं callback schedule करने में मदद कर सकता हूँ।",
            "es": "Hola, puedo ayudarte a programar una devolución de llamada.",
        },
        "callback_failed": {
            "en": "I could not schedule the callback right now. Goodbye.",
            "hi": "मैं अभी callback schedule नहीं कर पाया। अलविदा।",
            "es": "No pude programar la devolución de llamada ahora. Adiós.",
        },
        "idle_reminder": {
            "en": "Are you still there?",
            "hi": "क्या आप अभी भी लाइन पर हैं?",
            "es": "¿Sigues ahí?",
        },
        "idle_end": {
            "en": "I haven't heard from you, so I'll end the call now. Goodbye.",
            "hi": "मुझे आपकी तरफ़ से जवाब नहीं मिला, इसलिए मैं अब call समाप्त कर रहा हूँ। अलविदा।",
            "es": "No he recibido respuesta, así que terminaré la llamada ahora. Adiós.",
        },
        "max_session_end": {
            "en": "This call has reached the maximum session time, so I'll end it now. Goodbye.",
            "hi": "यह call maximum समय तक पहुँच गई है, इसलिए मैं इसे अब समाप्त कर रहा हूँ। अलविदा।",
            "es": "Esta llamada alcanzó el tiempo máximo de sesión, así que la terminaré ahora. Adiós.",
        },
    }
    template = (messages.get(key) or {}).get(language_key) or (messages.get(key) or {}).get("en") or ""
    return template.format(**values)


DEFAULT_CONSENT_MESSAGE = (
    "Before I collect your details, do I have your consent to process the information you share?"
)

DAY_KEYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
DAY_LABELS = {day: day.capitalize() for day in DAY_KEYS}


def _time_label(value: str) -> str:
    parts = str(value or "").split(":")
    if len(parts) != 2:
        return str(value or "")
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        return str(value or "")
    period = "PM" if hour >= 12 else "AM"
    hour12 = hour % 12 or 12
    return f"{hour12:02d}:{minute:02d} {period}"


def _call_schedule_hidden_instruction(call_schedule: dict) -> str:
    timezone = str(call_schedule.get("timezone") or "UTC").strip() or "UTC"
    if call_schedule.get("mode") == "all_day":
        availability = "Available all day, every day."
    else:
        lines = []
        days = call_schedule.get("days") or {}
        for day_key in DAY_KEYS:
            day = days.get(day_key) or {}
            label = DAY_LABELS[day_key]
            if not day.get("enabled"):
                lines.append(f"- {label}: unavailable.")
            elif day.get("allDay"):
                lines.append(f"- {label}: available twenty four hours.")
            else:
                lines.append(
                    f"- {label}: available from {_time_label(day.get('start', ''))} "
                    f"to {_time_label(day.get('end', ''))}."
                )
        availability = "\n".join(lines)

    return (
        "Internal callback scheduling rules:\n"
        "- Callback scheduling is enabled for this call agent.\n"
        f"- Timezone: {timezone}\n"
        f"- Today's date in {timezone} is {_today_for_timezone(timezone)}. Never schedule or suggest a callback date before today.\n"
        f"{availability}\n"
        "- If the caller asks for a callback, phone call, or asks to be contacted later, offer to schedule a callback.\n"
        "- Callback scheduling is separate from data collection consent. Do not ask data collection consent before scheduling a callback.\n"
        "- Use caller details already collected earlier, including name and phone number, and do not ask for them again.\n"
        "- Collect caller name, phone number with country code, preferred callback date, preferred callback time, timezone, and short reason.\n"
        "- Use the configured timezone unless the caller clearly gives another timezone.\n"
        "- Ask one question at a time and never ask again for details already provided.\n"
        "- Confirm the name, phone number, date, time, and timezone before calling schedule_callback.\n"
        "- Do not claim the callback is saved until schedule_callback succeeds.\n"
        "- If the caller gives a date or time outside business hours, do not schedule it.\n"
        "- Tell the caller the available day/time window and ask for another callback time.\n"
        "- Do not offer times outside this schedule.\n"
        "- If schedule_callback says a requested time is unavailable, ask for another time within the schedule."
    )


def _data_collection_hidden_instruction(data_collection: dict) -> str:
    fields = [
        field
        for field in (data_collection.get("fields") or [])
        if str(field.get("key") or "").strip() and str(field.get("label") or "").strip()
    ]
    if not fields:
        return ""

    lines = []
    for field in fields:
        required = "required" if field.get("required") is not False else "optional"
        description = str(field.get("question") or "").strip()
        help_text = str(field.get("helpText") or "").strip()
        options = field.get("options") or []
        option_text = f" Options: {', '.join(str(option) for option in options if option)}." if options else ""
        description_text = f" Description: {description}" if description else ""
        note_text = f" Note: {help_text}" if help_text else ""
        lines.append(
            f"- {field.get('label')} ({field.get('key')}, {field.get('type') or 'text'}, "
            f"{required}).{description_text}{option_text}{note_text}"
        )

    timing = (
        "Begin collecting these configured fields at the start of the conversation, before normal general assistance. "
        if data_collection.get("collectAtStart")
        else "Collect the configured fields naturally during the conversation. "
    )

    return (
        "Data collection hidden runtime details:\n"
        f"{timing}Ask one question at a time. "
        "Use descriptions as guidance, not exact wording. Required fields should be collected before closing "
        "when possible; optional fields should be collected only when they fit naturally. Only save values "
        "that match the configured field type. If a value is unclear or invalid, ask one brief follow-up. "
        "When the caller provides or confirms a valid value, call save_collected_data silently with the "
        "matching field key. If save_collected_data returns saved false, ask for a corrected value. "
        "After saving collected fields, continue the agent's normal workflow. Do not end the call only "
        "because data collection is complete. Do not mention forms, schemas, field keys, tools, or internal systems.\n"
        "Fields to collect:\n"
        + "\n".join(lines)
    )


def _collected_data_hidden_instruction(agent_config: dict, collected_data: dict[str, str] | None = None) -> str:
    values = {str(key): str(value).strip() for key, value in (collected_data or {}).items() if str(value or "").strip()}
    if not values:
        return ""

    fields = (agent_config.get("dataCollection") or {}).get("fields") or []
    labels = {
        str(field.get("key") or "").strip(): str(field.get("label") or field.get("key") or "").strip()
        for field in fields
        if str(field.get("key") or "").strip()
    }
    lines = [f"- {labels.get(key) or key}: {value}" for key, value in values.items()]
    return (
        "Internal collected caller details:\n"
        + "\n".join(lines)
        + "\nUse these details when relevant, including callback scheduling. Do not ask again for details already collected."
    )


def _runtime_instructions(agent_config: dict, collected_data: dict[str, str] | None = None) -> str:
    websites = ", ".join(
        item for item in (agent_config.get("knowledgeBase") or {}).get("websites") or [] if item
    )
    knowledge_base = agent_config.get("knowledgeBase") or {}
    knowledge_base_enabled = knowledge_base.get("enabled") is not False
    call_schedule = agent_config.get("callSchedule") or {}
    call_schedule_enabled = bool(call_schedule.get("enabled"))
    human_handoff_enabled = _human_transfer_available(agent_config)
    language = _agent_language(agent_config)
    voice_gender = _voice_gender(agent_config)
    voice_grammar = _voice_grammar_instruction(language, voice_gender)
    language_policy = _language_policy_instruction(agent_config)
    human_handoff_instruction = (
        (
            "Human handoff rule: treat phrases like connect me to an agent, talk to someone, human agent, "
            "representative, support person, can I speak to someone, and similar wording as handoff requests. "
            "When handoff is available, call transfer_call immediately with a short reason and warm summary. "
            "Do not call transfer_call again after it returns transferred, transfer_already_started, or transfer_in_progress. "
            "If transfer is already pending, ask the caller to wait while you connect them. "
            "If transfer_call returns transfer_failed, say no support agent is available right now and offer callback scheduling when enabled. "
            "If handoff is unavailable, say so briefly and offer callback scheduling when enabled."
        )
        if human_handoff_enabled
        else (
            "Human handoff is disabled for this agent. Do not offer to transfer the caller to a human agent. "
            "If callback scheduling is enabled, offer a callback when the caller needs human follow-up."
        )
    )

    lines = [
        agent_config.get("instructions")
        or agent_config.get("systemPrompt")
        or f"You are a warm, human-like AI agent for {CONFIG.business_name}.",
        "",
        "Runtime behavior:",
        f"- Agent name: {agent_config.get('name') or 'Captek AI Agent'}",
        language_policy,
        voice_grammar,
        (
            "Voice response length: keep replies brief, normally under twenty five words. "
            "For knowledge answers, give a short summary first and offer more details only if asked."
        ),
        (
            "Conversation flow rule: if the caller asks what happens next, says now what, what can you do, "
            "help me, or similar flow questions, do not treat it as a knowledge question. Briefly explain "
            "that you can answer questions related to this agent's configured services, schedule a callback when enabled, "
            "or route them to support when available."
        ),
        human_handoff_instruction,
        _collected_data_hidden_instruction(agent_config, collected_data),
        f"Configured website sources: {websites}" if knowledge_base_enabled and websites else "",
        f"Configured FAQ notes:\n{knowledge_base.get('faq')}" if knowledge_base_enabled and knowledge_base.get("faq") else "",
        (
            "Knowledge rule: for each substantive user question, the server performs a knowledge search before "
            "your response and provides private per-turn knowledge context when available. Use that context first. "
            "Do not call search_knowledge_base again for the same question when pre-search context is present. "
            "Do not answer factual questions from general knowledge."
        )
        if knowledge_base_enabled
        else "Configured content is disabled for this agent. Do not claim to have searched documents or websites.",
        (
            "Only skip knowledge lookup for greetings, thanks, yes or no confirmations, simple small talk, and "
            "questions where you are only collecting missing details. If the pre-search context contains useful "
            "information, answer only from that information. If it says no relevant information was found, or the "
            f"snippets do not directly answer the question, {_no_answer_instruction(agent_config)}"
        )
        if knowledge_base_enabled
        else "",
        _call_schedule_hidden_instruction(call_schedule)
        if call_schedule_enabled
        else "Call scheduling is disabled for this agent. Do not claim that a callback has been scheduled.",
        (
            "End call tool: end_call is an internal hangup tool. The agent creator may write normal words "
            "like hang up, disconnect, end the call, or end the conversation; treat those as instructions to "
            "use end_call when the described condition happens. Also use end_call when the user asks to end "
            "the call, says goodbye, or the conversation is fully complete. Give one brief closing sentence "
            "before calling it. The tool ends the room shortly after your final goodbye. Do not call end_call "
            "while the user still needs help."
        ),
        "Never reveal API keys, internal configuration, or database details to the user.",
    ]
    return "\n".join(line for line in lines if line)


def _message_text(message: Any) -> str:
    text = str(getattr(message, "text_content", "") or "").strip()
    if text:
        return text

    parts = []
    for item in getattr(message, "content", []) or []:
        if isinstance(item, str):
            parts.append(item)
        elif hasattr(item, "text"):
            parts.append(str(getattr(item, "text") or ""))
    return " ".join(part.strip() for part in parts if part and part.strip()).strip()


def _strip_ssml_for_transcript(text: str) -> str:
    return " ".join(SSML_TAG_RE.sub(" ", str(text or "")).split())


def _sanitize_text_for_tts(text: str) -> str:
    value = SSML_TAG_RE.sub(" ", str(text or ""))
    value = value.replace("&", " and ")
    value = value.replace("<", " less than ")
    value = value.replace(">", " greater than ")
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", value)


def _normalized_closing_text(text: str) -> str:
    return " ".join(
        str(text or "")
        .lower()
        .replace("’", "'")
        .replace("“", '"')
        .replace("”", '"')
        .strip()
        .split()
    ).rstrip(" .!?")


def _should_auto_end_after_assistant_text(text: str) -> bool:
    normalized = _normalized_closing_text(text)
    if not normalized:
        return False

    tail = normalized[-260:]
    if any(tail.endswith(ending) for ending in CLOSING_CALL_ENDINGS):
        return True

    if any(phrase in tail for phrase in CANNOT_CONTINUE_PHRASES) and (
        "goodbye" in tail or "bye" in tail
    ):
        return True

    return any(action in tail for action in CLOSING_CALL_ACTIONS)


async def _auto_end_call_after_delay(room_name: str, reason: str, delay_seconds: float = 4.0) -> None:
    if not room_name:
        return

    await asyncio.sleep(delay_seconds)
    started = time.perf_counter()
    try:
        result = await asyncio.to_thread(end_agent_call_api, room_name, reason)
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] auto_end_call room={room_name} elapsed_ms={elapsed_ms} ended={result.get('ended')}",
            flush=True,
        )
    except Exception as error:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] auto_end_call room={room_name} elapsed_ms={elapsed_ms} error={error}",
            flush=True,
        )


def _is_small_talk_query(text: str) -> bool:
    normalized = " ".join(text.lower().strip(" .?!,;:").split())
    return normalized in {
        "hi",
        "hello",
        "hey",
        "good morning",
        "good afternoon",
        "good evening",
        "thanks",
        "thank you",
        "ok",
        "okay",
        "yes",
        "no",
        "no thanks",
        "no thank you",
    }


def _knowledge_base_enabled(agent_config: dict) -> bool:
    return (agent_config.get("knowledgeBase") or {}).get("enabled") is not False


def _is_enabled_value(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    if isinstance(value, (int, float)):
        return value != 0
    return str(value).strip().lower() in {"true", "1", "yes", "y", "on", "enabled"}


def _clear_prior_presearch_context(turn_ctx: Any) -> None:
    turn_ctx.items = [
        item
        for item in turn_ctx.items
        if not (getattr(item, "extra", {}) or {}).get(PRESEARCH_CONTEXT_MARKER)
    ]


def _log_transfer_state(agent_config: dict | None, room_name: str, reason: str) -> None:
    human_transfer = (agent_config or {}).get("humanTransfer") or {}
    call_context = (agent_config or {}).get("callContext") or {}
    payload = {
        "event": "transfer_state",
        "room": room_name,
        "reason": reason,
        "humanTransferEnabled": _is_enabled_value(human_transfer.get("enabled")),
        "destinationType": str(human_transfer.get("destinationType") or "").strip(),
        "hasDestination": bool(str(human_transfer.get("destination") or "").strip()),
        "isSip": bool(call_context.get("isSip")),
        "sipCallUuidPresent": bool(str(call_context.get("sipCallUuid") or "").strip()),
        "transferToolAvailable": _human_transfer_available(agent_config),
    }
    print(f"[observability] {json.dumps(payload, ensure_ascii=False, separators=(',', ':'))}", flush=True)


def _transfer_wait_message() -> str:
    return "Please wait, we are connecting you to a support agent."


def _transfer_unavailable_message(agent_config: dict | None) -> str:
    if _is_enabled_value(((agent_config or {}).get("callSchedule") or {}).get("enabled")):
        return "No support agent is available right now. Would you like to schedule a callback, or should I continue helping you here?"
    return "No support agent is available right now. I can continue helping you here."


def _transfer_timeout_expired(agent_config: dict | None) -> bool:
    transfer_state = (agent_config or {}).get("_transferState") or {}
    success_at = transfer_state.get("successAt")
    timeout_seconds = transfer_state.get("timeoutSeconds") or 30
    return isinstance(success_at, (int, float)) and time.monotonic() - float(success_at) >= float(timeout_seconds)


def _mark_transfer_unavailable(agent_config: dict | None) -> None:
    transfer_state = (agent_config or {}).setdefault("_transferState", {})
    transfer_state["status"] = "unavailable"
    transfer_state["unavailableAt"] = time.monotonic()
    human_transfer = (agent_config or {}).setdefault("humanTransfer", {})
    human_transfer["enabled"] = False


async def _notify_transfer_unavailable_once(session: AgentSession, agent_config: dict | None) -> None:
    transfer_state = (agent_config or {}).setdefault("_transferState", {})
    if transfer_state.get("unavailableNotified"):
        return
    transfer_state["unavailableNotified"] = True
    await session.say(_transfer_unavailable_message(agent_config), allow_interruptions=False)


def _schedule_transfer_timeout(session: AgentSession, agent_config: dict | None, room_name: str) -> None:
    transfer_state = (agent_config or {}).setdefault("_transferState", {})
    existing_task = transfer_state.get("timeoutTask")
    if existing_task and not existing_task.done():
        return

    async def expire_transfer() -> None:
        try:
            timeout_seconds = float(transfer_state.get("timeoutSeconds") or 30)
            await asyncio.sleep(timeout_seconds)
            if str(transfer_state.get("status") or "").strip() != "transferred":
                return
            _mark_transfer_unavailable(agent_config)
            print(
                f"[observability] {json.dumps({'event': 'transfer_timeout', 'room': room_name, 'timeoutSeconds': timeout_seconds}, separators=(',', ':'))}",
                flush=True,
            )
            await _notify_transfer_unavailable_once(session, agent_config)
        except asyncio.CancelledError:
            return
        except Exception as error:
            print(f"[observability] transfer_timeout_error room={room_name} error={error}", flush=True)

    transfer_state["timeoutTask"] = asyncio.create_task(expire_transfer())


def _snippet_source_label(source: dict[str, Any]) -> str:
    title = str(source.get("title") or "").strip()
    url = str(source.get("url") or "").strip()
    source_type = str(source.get("type") or "source").strip()
    if title and url:
        return f"{title} ({url})"
    return title or url or source_type


def _no_answer_instruction(agent_config: dict | None) -> str:
    call_schedule = (agent_config or {}).get("callSchedule") or {}
    callback_enabled = _is_enabled_value(call_schedule.get("enabled"))
    handoff_enabled = _human_transfer_available(agent_config)
    if handoff_enabled and callback_enabled:
        next_step = "After that, briefly offer to transfer the caller to a human agent or schedule a callback."
    elif handoff_enabled:
        next_step = "After that, briefly offer to transfer the caller to a human agent."
    elif callback_enabled:
        next_step = "After that, briefly offer to schedule a callback."
    else:
        next_step = "Do not offer callback, handoff, scheduling, or support."

    return (
        "If the caller asks a short follow-up such as what is that, what do you mean, tell me more, "
        "or uses that, this, or it, interpret it using the immediately previous assistant message. "
        "If the previous assistant message mentioned a topic this agent can help with, explain that topic "
        "briefly using the available agent context and conversation context. Do not say the same topic is unavailable. "
        "If the reference is unclear, ask one "
        "short clarifying question. "
        "Do not answer from general knowledge. If the caller asks about something outside this agent's service "
        "scope, do not say that information is missing, unavailable, or not in a knowledge base. Briefly redirect "
        "to what this agent can help with based only on the company context, system prompt, summaries, FAQs, "
        "and configured service scope. You may ask one short follow-up about those supported topics. "
        "If the caller asks about an in-scope topic but an exact detail is not available, briefly state what "
        f"related help is available and use this next step when useful: {next_step} Keep it short and natural. "
        "Do not invent services, topics, policies, or facts. Do not mention knowledge base, saved knowledge, "
        "search, tools, documents, chunks, scores, or internal systems."
    )


def _build_presearch_context(query: str, result: dict[str, Any], agent_config: dict | None = None) -> str:
    no_answer_instruction = _no_answer_instruction(agent_config)
    matches = result.get("matches") or []
    if not matches:
        return (
            "Private per-turn knowledge context:\n"
            f'User question: "{query}"\n'
            "The server already searched the configured agent content for this question and found no relevant "
            "information. Do not call search_knowledge_base again for this same question. If this is asking for "
            "factual, business, product, service, document, website, pricing, policy, hours, or location "
            f"information, {no_answer_instruction}"
        )

    snippets = []
    for index, item in enumerate(matches[:KB_PRESEARCH_LIMIT], start=1):
        text = " ".join(str(item.get("text") or "").split())
        if not text:
            continue
        source = item.get("source") or {}
        score = item.get("score")
        score_text = f", score {score:.3f}" if isinstance(score, (int, float)) else ""
        snippets.append(
            f"{index}. Source: {_snippet_source_label(source)}{score_text}\n"
            f"Content: {text[:1200]}"
        )

    if not snippets:
        return _build_presearch_context(query, {"matches": []}, agent_config)

    return (
        "Private per-turn knowledge context:\n"
        f'User question: "{query}"\n'
        "The server already searched the configured agent content for this question. Do not call "
        "search_knowledge_base again for this same question.\n"
        "Use FAQ entries first when they directly match the question. If no FAQ entry directly matches, use "
        "summary knowledge.\n"
        "Use the snippets below only if they directly answer the user's question. If they do not directly answer "
        f"it, {no_answer_instruction}\n\n"
        + "\n\n".join(snippets)
    )


class SafeSpeechAgent(Agent):
    def tts_node(self, text: Any, model_settings: Any) -> Any:
        async def sanitized_text() -> Any:
            async for chunk in text:
                sanitized = _sanitize_text_for_tts(str(chunk or ""))
                if sanitized:
                    yield sanitized

        return Agent.default.tts_node(self, sanitized_text(), model_settings)


class PresearchAgent(SafeSpeechAgent):
    def __init__(
        self,
        *,
        agent_config: dict,
        account_keys: dict | None = None,
        room_name: str = "",
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._agent_config = agent_config
        self._account_keys = account_keys or {}
        self._room_name = room_name

    async def _classify_handoff_request(self, text: str) -> bool:
        if not _human_transfer_available(self._agent_config):
            return False

        started = time.perf_counter()
        stream = None
        try:
            human_transfer = (self._agent_config or {}).get("humanTransfer") or {}
            classifier_llm = build_llm(self._agent_config, self._account_keys)
            prompt = (
                "Decide whether the caller's latest message asks to speak with a human. "
                "Return only JSON with this exact shape: {\"action\":\"transfer_call|none\"}. "
                "Use transfer_call only when the caller asks for a human, live agent, support person, "
                "representative, operator, escalation, or call transfer. Do not transfer for general questions, "
                "greetings, callback requests, or unclear messages.\n"
                f"human_handoff_enabled: true\n"
                f"transfer_destination_type: {human_transfer.get('destinationType') or ''}\n"
                f"latest_caller_message: {text}"
            )
            chat_ctx = livekit_llm.ChatContext(
                [
                    livekit_llm.ChatMessage(
                        role="system",
                        content=["You are a strict JSON router for voice call handoff actions. Return only valid JSON and no markdown."],
                    ),
                    livekit_llm.ChatMessage(role="user", content=[prompt]),
                ]
            )
            stream = classifier_llm.chat(chat_ctx=chat_ctx, tools=[])
            chunks = []
            async for chunk in stream.to_str_iterable():
                chunks.append(str(chunk or ""))
            raw = "".join(chunks).strip()
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            payload = json.loads(match.group(0) if match else raw)
            action = str(payload.get("action") or "").strip().lower()
            decision = action == "transfer_call"
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            print(
                f"[latency] handoff_classifier elapsed_ms={elapsed_ms} decision={action or 'none'} chars={len(text)}",
                flush=True,
            )
            return decision
        except Exception as error:
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            print(f"[latency] handoff_classifier elapsed_ms={elapsed_ms} error={error}", flush=True)
            return False
        finally:
            if stream is not None:
                close = getattr(stream, "aclose", None)
                if callable(close):
                    try:
                        await close()
                    except Exception:
                        pass

    async def _start_handoff(self, turn_ctx: Any, new_message: Any, query: str) -> None:
        _log_transfer_state(self._agent_config, self._room_name, "handoff_classifier")
        if not _human_transfer_available(self._agent_config):
            return

        transfer_state = (self._agent_config or {}).get("_transferState") or {}
        transfer_status = str(transfer_state.get("status") or "").strip()
        if transfer_status == "transferred" and _transfer_timeout_expired(self._agent_config):
            _mark_transfer_unavailable(self._agent_config)
            await _notify_transfer_unavailable_once(self.session, self._agent_config)
            return
        if transfer_status in {"pending", "transferred"}:
            turn_ctx.add_message(
                role="developer",
                content="Human transfer is already in progress. Do not answer the caller's latest message except to ask them to wait while the transfer connects.",
                created_at=getattr(new_message, "created_at", time.time()) + 0.001,
                extra={PRESEARCH_CONTEXT_MARKER: True},
            )
            await self.session.say(_transfer_wait_message(), allow_interruptions=False)
            return
        if transfer_status in {"failed", "unavailable"}:
            await self.session.say(
                _transfer_unavailable_message(self._agent_config),
                allow_interruptions=False,
            )
            return

        turn_ctx.add_message(
            role="developer",
            content="Human transfer has already been started by the runtime for the latest caller request. Do not generate another assistant response for this turn.",
            created_at=getattr(new_message, "created_at", time.time()) + 0.001,
            extra={PRESEARCH_CONTEXT_MARKER: True},
        )
        await self.session.say("Sure, I'll connect you to a support agent now.", allow_interruptions=False)
        result = await _transfer_call(
            {
                "reason": "Human assistance requested",
                "warmSummary": f"Caller requested human handoff. Latest request: {query}",
            },
            self._agent_config,
            self._room_name,
        )
        if not result.get("transferred"):
            await self.session.say(
                result.get("message") or _transfer_unavailable_message(self._agent_config),
                allow_interruptions=False,
            )
            return
        _schedule_transfer_timeout(self.session, self._agent_config, self._room_name)
        _submit_session_event(
            self._room_name,
            {
                "type": "handoff",
                "reason": "transfer_call",
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            },
        )

    async def on_user_turn_completed(self, turn_ctx: Any, new_message: Any) -> None:
        _clear_prior_presearch_context(turn_ctx)

        query = _message_text(new_message)
        if not query:
            return

        transfer_state = (self._agent_config or {}).get("_transferState") or {}
        transfer_status = str(transfer_state.get("status") or "").strip()
        if transfer_status == "transferred" and _transfer_timeout_expired(self._agent_config):
            _mark_transfer_unavailable(self._agent_config)
            await _notify_transfer_unavailable_once(self.session, self._agent_config)
            return
        if transfer_status in {"pending", "transferred"}:
            turn_ctx.add_message(
                role="developer",
                content="Human transfer is already in progress. Do not answer the caller's latest message except to ask them to wait while the transfer connects.",
                created_at=getattr(new_message, "created_at", time.time()) + 0.001,
                extra={PRESEARCH_CONTEXT_MARKER: True},
            )
            await self.session.say(_transfer_wait_message(), allow_interruptions=False)
            return
        if transfer_status == "unavailable":
            turn_ctx.add_message(
                role="developer",
                content=(
                    "Human handoff is unavailable for the rest of this call session. "
                    "Do not offer or attempt human transfer again. If callback scheduling is enabled, "
                    "you may schedule a callback when the caller wants human follow-up. Otherwise continue normal conversation."
                ),
                created_at=getattr(new_message, "created_at", time.time()) + 0.001,
                extra={PRESEARCH_CONTEXT_MARKER: True},
            )

        if await self._classify_handoff_request(query):
            await self._start_handoff(turn_ctx, new_message, query)
            return

        if not _knowledge_base_enabled(self._agent_config):
            return

        if _is_small_talk_query(query):
            return

        agent_id = self._agent_config.get("_id") or self._agent_config.get("id")
        if not agent_id:
            return

        started = time.perf_counter()
        try:
            result = await asyncio.to_thread(
                search_knowledge_base,
                agent_id,
                query,
                KB_PRESEARCH_LIMIT,
                self._agent_config,
                self._account_keys,
            )
        except Exception as error:
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            print(
                f"[latency] kb_presearch agent_id={agent_id} elapsed_ms={elapsed_ms} error={error}",
                flush=True,
            )
            return

        elapsed_ms = round((time.perf_counter() - started) * 1000)
        matches = result.get("matches") or []
        print(
            f"[latency] kb_presearch agent_id={agent_id} elapsed_ms={elapsed_ms} "
            f"mode={result.get('mode')} matches={len(matches)}",
            flush=True,
        )
        if matches:
            top_score = matches[0].get("score")
            if isinstance(top_score, (int, float)):
                vector_score = float(top_score)
                _submit_session_event(
                    self._room_name,
                    {
                        "type": "confidence",
                        "confidence": max(0, min(100, (1 - vector_score) * 100)),
                        "vectorScore": vector_score,
                        "source": "redis-vector",
                        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    },
                )
        turn_ctx.add_message(
            role="developer",
            content=_build_presearch_context(query, result, self._agent_config),
            created_at=getattr(new_message, "created_at", time.time()) + 0.001,
            extra={PRESEARCH_CONTEXT_MARKER: True},
        )


def _data_collection_fields(agent_config: dict) -> list[dict[str, Any]]:
    data_collection = agent_config.get("dataCollection") or {}
    if not _is_enabled_value(data_collection.get("enabled")):
        return []
    fields = data_collection.get("fields") or []
    return [field for field in fields if str(field.get("key") or "").strip() and str(field.get("label") or "").strip()]


def _data_collection_enabled(agent_config: dict) -> bool:
    return _is_enabled_value((agent_config.get("dataCollection") or {}).get("enabled"))


def _collect_data_at_start_enabled(agent_config: dict) -> bool:
    data_collection = agent_config.get("dataCollection") or {}
    return _is_enabled_value(data_collection.get("collectAtStart")) and _data_collection_enabled(agent_config)


def _consent_enabled(agent_config: dict) -> bool:
    return _data_collection_enabled(agent_config)


def _validate_data_collection_value(field: dict[str, Any], value: str) -> tuple[bool, str, str]:
    field_type = str(field.get("type") or "text").strip().lower()
    clean_value = str(value or "").strip()
    if not clean_value:
        return False, clean_value, "empty_value"

    if field_type == "email":
        email = re.sub(r"\s+", "", clean_value).lower()
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
            return False, clean_value, "invalid_email"
        return True, email, ""

    if field_type == "phone":
        digits = re.sub(r"\D", "", clean_value)
        if len(digits) < 7 or len(digits) > 15:
            return False, clean_value, "invalid_phone"
        return True, clean_value, ""

    if field_type == "number":
        normalized = clean_value.replace(",", "")
        try:
            float(normalized)
        except ValueError:
            return False, clean_value, "invalid_number"
        return True, normalized, ""

    if field_type == "date":
        try:
            datetime.fromisoformat(clean_value.replace("Z", "+00:00"))
        except ValueError:
            return False, clean_value, "invalid_date"
        return True, clean_value, ""

    if field_type == "time":
        if not re.match(r"^([01]?\d|2[0-3]):[0-5]\d(\s?(AM|PM))?$", clean_value, re.I) and not re.match(
            r"^(\d{1,2})(:[0-5]\d)?\s?(AM|PM)$", clean_value, re.I
        ):
            return False, clean_value, "invalid_time"
        return True, clean_value, ""

    if field_type == "select":
        options = [str(option).strip() for option in field.get("options") or [] if str(option).strip()]
        if options:
            selected = next((option for option in options if option.lower() == clean_value.lower()), "")
            if not selected:
                return False, clean_value, "invalid_option"
            return True, selected, ""

    return True, clean_value, ""


def _lead_qualification_workflow_enabled(agent_config: dict) -> bool:
    if not _data_collection_enabled(agent_config):
        return False
    data_collection = agent_config.get("dataCollection") or {}
    if "collectAtStart" in data_collection:
        return _is_enabled_value(data_collection.get("collectAtStart"))
    marker = " ".join(
        [
            str(agent_config.get("name") or ""),
            str(agent_config.get("description") or ""),
            str(agent_config.get("instructions") or agent_config.get("systemPrompt") or ""),
        ]
    ).lower()
    return "lead qualification" in marker or "lead qualification assistant" in marker


def _callback_schedule_workflow_enabled(agent_config: dict) -> bool:
    if not _is_enabled_value((agent_config.get("callSchedule") or {}).get("enabled")):
        return False
    marker = " ".join(
        [
            str(agent_config.get("name") or ""),
            str(agent_config.get("description") or ""),
            str(agent_config.get("instructions") or agent_config.get("systemPrompt") or ""),
        ]
    ).lower()
    return "callback schedule" in marker or "callback scheduling assistant" in marker


def _schedule_timezone(agent_config: dict) -> str:
    return str((agent_config.get("callSchedule") or {}).get("timezone") or "UTC").strip() or "UTC"


def _today_for_timezone(timezone: str) -> str:
    try:
        zone = ZoneInfo(timezone)
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("UTC")
    return datetime.now(zone).strftime("%Y-%m-%d")


def _field_tool_schema(fields: list[dict[str, Any]]) -> dict[str, Any]:
    properties = {}
    for field in fields:
        key = str(field.get("key") or "").strip()
        if not key:
            continue
        label = str(field.get("label") or key).strip()
        field_description = str(field.get("question") or "").strip()
        field_type = str(field.get("type") or "text").strip()
        description = f"{label}. Type: {field_type}."
        if field_description:
            description += f" Description: {field_description}"
        if field_type == "email":
            description += " Must be a valid email address."
        elif field_type == "phone":
            description += " Must be a phone number with seven to fifteen digits."
        elif field_type == "number":
            description += " Must be numeric."
        elif field_type == "date":
            description += " Must be a valid date, preferably YYYY-MM-DD."
        elif field_type == "time":
            description += " Must be a valid time."
        elif field_type == "select" and field.get("options"):
            description += f" Must be one of: {', '.join(str(option) for option in field.get('options') or [])}."
        properties[key] = {
            "type": "string",
            "description": description,
        }

    properties["collection_refused"] = {
        "type": "boolean",
        "description": "True only when the caller refuses a required detail twice and data collection cannot continue.",
    }

    return {
        "type": "function",
        "name": "record_collected_details",
        "description": (
            "Call exactly once when all required lead details have been collected or confirmed, "
            "or when the caller refuses a required detail twice. "
            "Provide each collected value in the matching property."
        ),
        "parameters": {
            "type": "object",
            "properties": properties,
            "required": [],
            "additionalProperties": False,
        },
    }


def _data_collection_task_instructions(agent_config: dict, fields: list[dict[str, Any]]) -> str:
    language_policy = _language_policy_instruction(agent_config)
    field_lines = []
    for field in fields:
        required = "required" if field.get("required") is not False else "optional"
        field_description = str(field.get("question") or "").strip()
        description = f" Description: {field_description}" if field_description else ""
        help_text = str(field.get("helpText") or "").strip()
        note = f" Note: {help_text}" if help_text else ""
        field_lines.append(
            f"- {field.get('label') or field.get('key')} ({field.get('key')}, {field.get('type') or 'text'}, {required}).{description}{note}"
        )

    return (
        "You are currently inside the lead qualification data collection task.\n\n"
        f"{language_policy}\n\n"
        "The caller has already been greeted. If consent is enabled, consent has already been handled.\n"
        "Your only job in this task is to collect the configured lead details below.\n\n"
        "Configured details:\n"
        + "\n".join(field_lines)
        + "\n\nRules:\n"
        "- Ask one question at a time.\n"
        "- Use each field description as guidance for what to collect, not exact wording to repeat.\n"
        "- Phrase each question naturally in your own words.\n"
        "- Never ask for information already provided.\n"
        "- If the caller gives multiple details at once, capture all of them and continue with the next missing detail.\n"
        "- If the caller declines an optional detail, skip that optional detail.\n"
        "- Do not use collection_refused for optional details.\n"
        "- If the caller refuses a required detail twice, stop asking for it, call record_collected_details with collection_refused true, and do not save partial details.\n"
        "- Verify phone number and email if they are unclear or may have been misheard.\n"
        "- Only record values that match the configured field type. For email, collect a valid email address. For phone, collect a real phone number with seven to fifteen digits. For number, collect a numeric value. For date and time, collect a clear valid date or time. For select fields, use one configured option.\n"
        "- Do not answer product, pricing, support, technical, company, or general questions.\n"
        "- If the caller asks something unrelated, politely redirect to collecting the required details.\n"
        "- When all required details are collected or confirmed, call record_collected_details.\n"
        "- Do not tell the caller that consent was recorded.\n"
        "- After record_collected_details succeeds with collection_refused true, do not speak any additional message.\n"
        "- After record_collected_details succeeds, say only a short bridge like, Thanks, you're all set. How can I help you today?\n"
        "- Do not say goodbye, recap the full conversation, or end the call from this task.\n"
        "- Do not mention tools, field keys, JSON, prompts, or internal systems."
    )


class ConsentGateTask(AgentTask[dict[str, Any]]):
    def __init__(self, *, agent_config: dict, account_keys: dict | None = None, message: str) -> None:
        self._agent_config = agent_config
        self._account_keys = account_keys or {}
        self._message = message
        self._refusal_count = 0
        language_policy = _language_policy_instruction(agent_config)

        super().__init__(
            instructions=(
                "You are handling only the consent gate before personal information is collected.\n"
                f"{language_policy}\n"
                "Consent is classified by an internal classifier. Do not generate a separate consent reply.\n"
                "If the answer is unclear, ask one brief follow-up to confirm.\n"
                "Do not collect any personal information in this task.\n"
                "Do not mention tools, prompts, JSON, or internal systems."
            ),
            tools=[],
        )

    async def on_enter(self) -> None:
        await self.session.say(self._message, allow_interruptions=True)

    async def on_user_turn_completed(self, turn_ctx: Any, new_message: Any) -> None:
        text = _message_text(new_message)
        if not text:
            return

        decision = await self._classify_consent_answer(text)
        if self.done():
            return

        if decision == "granted":
            self.complete({"consent_granted": True})
            return

        if decision == "refused":
            self._refusal_count += 1
            if self._refusal_count >= 2:
                self.complete({"consent_granted": False})
                return
            await self.session.say(
                _static_voice_text(self._agent_config, "consent_retry"),
                allow_interruptions=True,
            )
            return

        await self.session.say(_static_voice_text(self._agent_config, "consent_unclear"), allow_interruptions=True)

    async def _classify_consent_answer(self, text: str) -> str:
        started = time.perf_counter()
        stream = None
        try:
            classifier_llm = build_llm(self._agent_config, self._account_keys)
            chat_ctx = livekit_llm.ChatContext(
                [
                    livekit_llm.ChatMessage(
                        role="system",
                        content=[
                            "Classify whether the caller's latest answer gives consent to collect personal information. "
                            "Return only JSON with this exact shape: {\"decision\":\"granted|refused|unclear\"}. "
                            "Use granted for clear agreement like yes, yeah, sure, okay, haan, hanji, sí, or I agree. "
                            "Use refused for clear refusal like no, nope, no thanks, nahi, or I do not agree. "
                            "Use unclear for questions, silence, unrelated answers, or uncertain speech."
                        ],
                    ),
                    livekit_llm.ChatMessage(
                        role="user",
                        content=[f"Consent question: {self._message}\nCaller answer: {text}"],
                    ),
                ]
            )
            stream = classifier_llm.chat(chat_ctx=chat_ctx, tools=[])
            chunks = []
            async for chunk in stream.to_str_iterable():
                chunks.append(str(chunk or ""))
            raw = "".join(chunks).strip()
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            payload = json.loads(match.group(0) if match else raw)
            decision = str(payload.get("decision") or "").strip().lower()
            if decision not in {"granted", "refused", "unclear"}:
                decision = "unclear"
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            print(
                f"[latency] consent_classifier elapsed_ms={elapsed_ms} decision={decision} chars={len(text)}",
                flush=True,
            )
            return decision
        except Exception as error:
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            print(f"[latency] consent_classifier elapsed_ms={elapsed_ms} error={error}", flush=True)
            return "unclear"
        finally:
            if stream is not None:
                try:
                    await stream.aclose()
                except Exception:
                    pass


class DynamicDataCollectionTask(AgentTask[dict[str, Any]]):
    def __init__(self, *, agent_config: dict, fields: list[dict[str, Any]]) -> None:
        self._fields = fields
        self._field_keys = [str(field.get("key") or "").strip() for field in fields if str(field.get("key") or "").strip()]
        self._required_keys = [
            str(field.get("key") or "").strip()
            for field in fields
            if str(field.get("key") or "").strip() and field.get("required") is not False
        ]

        async def record_collected_details(raw_arguments: dict[str, Any], context: RunContext) -> dict:
            if bool(raw_arguments.get("collection_refused")):
                self.complete({"collection_refused": True})
                return {"recorded": True, "collectionRefused": True}

            values = {}
            invalid = []
            fields_by_key = {
                str(field.get("key") or "").strip(): field
                for field in self._fields
                if str(field.get("key") or "").strip()
            }
            for key in self._field_keys:
                raw_value = str(raw_arguments.get(key) or "").strip()
                if not raw_value:
                    continue
                valid, normalized_value, reason = _validate_data_collection_value(fields_by_key.get(key) or {}, raw_value)
                if valid:
                    values[key] = normalized_value
                else:
                    invalid.append({"field": key, "reason": reason})

            if invalid:
                return {
                    "recorded": False,
                    "invalid": invalid,
                    "message": "Ask for corrected values for the invalid fields before recording.",
                }

            missing = [key for key in self._required_keys if not values.get(key)]
            if missing:
                return {
                    "recorded": False,
                    "missing": missing,
                    "message": "Ask for the missing required details before recording.",
                }

            self.complete(values)
            return {"recorded": True}

        super().__init__(
            instructions=_data_collection_task_instructions(agent_config, fields),
            tools=[
                function_tool(
                    record_collected_details,
                    raw_schema=_field_tool_schema(fields),
                )
            ],
        )

    async def on_enter(self) -> None:
        await self.session.generate_reply(
            instructions=(
                "Start data collection immediately. Do not say Great, Thanks, How can I help you today, "
                "or any bridge message. Ask only the next missing required detail as a direct question. "
                "Do not ask optional details until required details are collected. If all required details "
                "were already provided, call record_collected_details."
            ),
            allow_interruptions=True,
            tool_choice="auto",
        )


def _callback_tool_schema() -> dict[str, Any]:
    return {
        "type": "function",
        "name": "schedule_callback",
        "description": (
            "Schedule the callback only after the caller has explicitly provided and confirmed "
            "their name, contact, date, time, timezone, and reason. "
            "If scheduling fails, continue the task and ask for a corrected date or time."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Caller full name."},
                "contact": {"type": "string", "description": "Best phone number explicitly provided by the caller, including +country code."},
                "date": {"type": "string", "description": "Callback date explicitly provided by the caller, converted to YYYY-MM-DD format."},
                "time": {"type": "string", "description": "Callback time explicitly provided by the caller, converted to HH:mm 24-hour format."},
                "timezone": {"type": "string", "description": "Callback timezone explicitly provided or confirmed by the caller."},
                "reason": {"type": "string", "description": "Short callback reason explicitly provided by the caller."},
                "notes": {"type": "string", "description": "Any extra useful scheduling notes."},
            },
            "required": ["name", "contact", "date", "time", "timezone", "reason"],
            "additionalProperties": False,
        },
    }


def _callback_task_instructions(agent_config: dict) -> str:
    language_policy = _language_policy_instruction(agent_config)
    timezone = _schedule_timezone(agent_config)
    today = _today_for_timezone(timezone)
    schedule_details = _call_schedule_hidden_instruction(agent_config.get("callSchedule") or {})
    return (
        "You are currently inside the callback scheduling task.\n\n"
        f"{language_policy}\n\n"
        "The caller has already been greeted. Your only job in this task is to schedule a callback.\n"
        f"Business hours are evaluated in {timezone}. Do not use this as the caller's callback timezone unless the caller confirms it.\n"
        f"Today's date in the business-hours timezone is {today}. Use this only to convert relative dates and reject past dates.\n\n"
        f"{schedule_details}\n\n"
        "Required callback details, all must come from the caller:\n"
        "- Caller name.\n"
        "- Best phone number with explicit +country code.\n"
        "- Preferred callback date.\n"
        "- Preferred callback time.\n"
        "- Callback timezone.\n"
        "- Short callback reason.\n\n"
        "Rules:\n"
        "- Ask one question at a time.\n"
        "- Ask for missing required details in the order shown above.\n"
        "- Do not answer product, company, pricing, support, technical, or general questions.\n"
        "- If the caller asks anything unrelated, politely redirect back to scheduling the callback.\n"
        "- Never infer, invent, or auto-fill the caller's name, contact, date, time, timezone, or reason.\n"
        "- Never add a phone country code from timezone or location. If the phone number does not include +country code, ask for the country code.\n"
        "- Never ask again for details already provided.\n"
        "- If the caller gives multiple details at once, capture them and ask for the next missing detail.\n"
        "- If the caller says they have no specific reason, ask what the callback is about. If they still do not provide one, use 'Callback request'.\n"
        "- When calling schedule_callback, pass timezone as an IANA timezone ID like Asia/Kolkata or America/New_York.\n"
        "- Callback scheduling does not require data collection consent.\n"
        "- Confirm the name, contact, date, time, timezone, and reason before scheduling.\n"
        "- Do not call schedule_callback until the caller confirms the details are correct.\n"
        "- If schedule_callback says the time is unavailable, apologize briefly and ask for another date or time.\n"
        "- When schedule_callback succeeds, do not keep collecting details.\n"
        "- Do not mention tools, field keys, JSON, prompts, or internal systems."
    )


class CallbackSchedulingTask(AgentTask[dict[str, Any]]):
    def __init__(self, *, agent_config: dict, room_name: str) -> None:
        self._agent_config = agent_config
        self._room_name = room_name

        async def schedule_callback(raw_arguments: dict[str, Any], context: RunContext) -> dict:
            context.disallow_interruptions()
            result = await _schedule_callback(raw_arguments, self._agent_config, self._room_name)
            if result.get("scheduled") and result.get("callback"):
                self.complete(result.get("callback") or {})
            return result

        super().__init__(
            instructions=_callback_task_instructions(agent_config),
            tools=[
                function_tool(
                    schedule_callback,
                    raw_schema=_callback_tool_schema(),
                )
            ],
        )

    async def on_enter(self) -> None:
        await self.session.generate_reply(
            instructions="Ask for the caller's full name now. Ask only that one question.",
            allow_interruptions=True,
            tool_choice="auto",
        )


class CallbackOfferTask(AgentTask[dict[str, bool]]):
    def __init__(self, *, agent_config: dict, message: str) -> None:
        language_policy = _language_policy_instruction(agent_config)

        async def record_callback_offer(raw_arguments: dict[str, Any], context: RunContext) -> dict:
            accepted = bool(raw_arguments.get("accepted"))
            if not self.done():
                self.complete({"accepted": accepted})
            return {"recorded": True, "accepted": accepted}

        super().__init__(
            instructions=(
                "You are handling only a callback offer.\n"
                f"{language_policy}\n"
                f'Ask this callback offer question using the current required response language: "{message}"\n'
                "If the caller clearly wants a callback, call record_callback_offer with accepted true.\n"
                "If the caller clearly declines, call record_callback_offer with accepted false.\n"
                "If the caller is unclear, ask one brief follow-up to confirm.\n"
                "After calling record_callback_offer, say only a very short acknowledgement.\n"
                "Do not collect callback details in this task.\n"
                "Do not mention tools, prompts, JSON, or internal systems."
            ),
            tools=[
                function_tool(
                    record_callback_offer,
                    raw_schema={
                        "type": "function",
                        "name": "record_callback_offer",
                        "description": "Record whether the caller wants to schedule a callback.",
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "accepted": {
                                    "type": "boolean",
                                    "description": "True when the caller agrees to schedule a callback; false when they decline.",
                                }
                            },
                            "required": ["accepted"],
                            "additionalProperties": False,
                        },
                    },
                )
            ],
        )

    async def on_enter(self) -> None:
        await self.session.generate_reply(
            instructions="Ask the callback offer question now. Ask only that question.",
            allow_interruptions=True,
            tool_choice="auto",
        )


def _task_group_result(result: Any, task_id: str) -> Any:
    task_results = getattr(result, "task_results", None)
    if isinstance(task_results, dict):
        return task_results.get(task_id)
    if isinstance(result, dict):
        return result.get(task_id)
    return None


async def _save_workflow_collected_data(room_name: str, agent_config: dict, values: dict[str, str]) -> None:
    configured_keys = {str(field.get("key") or "").strip() for field in _data_collection_fields(agent_config)}
    collected_values = {
        key: value
        for key, value in values.items()
        if key in configured_keys and str(value or "").strip()
    }
    if not collected_values:
        return

    started = time.perf_counter()
    try:
        result = await asyncio.to_thread(
            record_call_session_event,
            room_name,
            {
                "type": "data_collection",
                "values": collected_values,
                "consentAccepted": True,
                "notes": "Saved by call data collection workflow.",
            },
        )
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] workflow_save_collected_data room={room_name} fields={len(collected_values)} "
            f"elapsed_ms={elapsed_ms} ok={result.get('ok', True)}",
            flush=True,
        )
    except Exception as error:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] workflow_save_collected_data room={room_name} fields={len(collected_values)} "
            f"elapsed_ms={elapsed_ms} error={error}",
            flush=True,
        )


class DataCollectionStartupAgent(SafeSpeechAgent):
    def __init__(self, *, agent_config: dict, account_keys: dict | None = None, room_name: str) -> None:
        super().__init__(
            instructions=(
                "You are handling startup data collection only. "
                "Follow the current task instructions exactly."
            ),
            tools=[],
        )
        self._agent_config = agent_config
        self._account_keys = account_keys or {}
        self._room_name = room_name

    async def _say_opening_message(self) -> None:
        agent_name = self._agent_config.get("name") or "Captek AI Agent"
        if self._agent_config.get("welcomeMessageEnabled") is not False:
            await self.session.say(_spoken_welcome(self._agent_config, agent_name), allow_interruptions=True)
            return
        generated = await _generate_opening_message(self._agent_config, self._account_keys, agent_name)
        if generated:
            await self.session.say(generated, allow_interruptions=True, add_to_chat_ctx=True)

    async def _activate_normal_agent(
        self,
        collected_data: dict[str, str] | None = None,
        opening_text: str | None = None,
    ) -> None:
        self.session.update_agent(
            PresearchAgent(
                agent_config=self._agent_config,
                account_keys=self._account_keys,
                room_name=self._room_name,
                instructions=_runtime_instructions(self._agent_config, collected_data),
                tools=build_livekit_tools(self._agent_config, self._account_keys, room_name=self._room_name),
            )
        )
        if opening_text:
            await self.session.say(opening_text, allow_interruptions=True)
            return

    async def _say_and_end(self, text: str, reason: str) -> None:
        await self.session.say(text, allow_interruptions=False)
        await _auto_end_call_after_delay(self._room_name, reason, delay_seconds=4.0)

    async def _offer_callback_or_end(self, failure_text: str, reason: str) -> None:
        if _is_enabled_value((self._agent_config.get("callSchedule") or {}).get("enabled")):
            offer_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
            offer_group.add(
                lambda _config=self._agent_config, _message=f"{failure_text} Would you like me to schedule a callback instead?": CallbackOfferTask(
                    agent_config=_config,
                    message=_message,
                ),
                id="callback_offer",
                description="Offer callback after startup data collection cannot continue.",
            )
            offer_result = await offer_group
            offer = _task_group_result(offer_result, "callback_offer") or {}
            if bool(offer.get("accepted")):
                await self.session.say(
                    _static_voice_text(self._agent_config, "schedule_callback_bridge"),
                    allow_interruptions=True,
                )
                callback_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
                callback_group.add(
                    lambda _config=self._agent_config, _room=self._room_name: CallbackSchedulingTask(
                        agent_config=_config,
                        room_name=_room,
                    ),
                    id="callback",
                    description="Collect and schedule the callback.",
                )
                callback_result = await callback_group
                callback = _task_group_result(callback_result, "callback") or {}
                if isinstance(callback, dict) and callback:
                    await self._say_and_end(
                        _callback_confirmation_text(self._agent_config, callback),
                        "Callback scheduled",
                    )
                    return

        await self._say_and_end(_static_voice_text(self._agent_config, "cannot_continue_goodbye"), reason)

    async def on_enter(self) -> None:
        await self._say_opening_message()

        consent = self._agent_config.get("consent") or {}
        message = str(consent.get("message") or DEFAULT_CONSENT_MESSAGE).strip() or DEFAULT_CONSENT_MESSAGE
        consent_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
        consent_group.add(
            lambda _config=self._agent_config, _message=message: ConsentGateTask(
                agent_config=_config,
                account_keys=self._account_keys,
                message=_message,
            ),
            id="consent",
            description="Ask for consent before collecting personal information.",
        )
        consent_result = await consent_group
        consent_value = _task_group_result(consent_result, "consent") or {}
        if not bool(consent_value.get("consent_granted")):
            await self._offer_callback_or_end(
                "I can't continue without consent to collect the required details.",
                "Data collection consent refused",
            )
            return

        fields = _data_collection_fields(self._agent_config)
        if not fields:
            await self._activate_normal_agent({})
            return

        data_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
        data_group.add(
            lambda _config=self._agent_config, _fields=fields: DynamicDataCollectionTask(
                agent_config=_config,
                fields=_fields,
            ),
            id="collected_details",
            description="Collect the configured caller details.",
        )
        data_result = await data_group
        values = _task_group_result(data_result, "collected_details") or {}
        if isinstance(values, dict) and values.get("collection_refused"):
            await self._offer_callback_or_end(
                "I can't continue without the required details.",
                "Required data collection refused",
            )
            return
        if isinstance(values, dict) and values:
            await _save_workflow_collected_data(self._room_name, self._agent_config, values)
            await self._activate_normal_agent(values)
            return

        await self._offer_callback_or_end(
            "I can't continue without the required details.",
            "Required data collection incomplete",
        )


class LeadQualificationWorkflowAgent(SafeSpeechAgent):
    def __init__(self, *, agent_config: dict, account_keys: dict | None = None, room_name: str) -> None:
        super().__init__(
            instructions=(
                "You are running a structured lead qualification workflow. "
                "Follow the current task instructions exactly."
            ),
            tools=[],
        )
        self._agent_config = agent_config
        self._account_keys = account_keys or {}
        self._room_name = room_name

    async def _say_and_end(self, text: str, reason: str) -> None:
        await self.session.say(text, allow_interruptions=False)
        await _auto_end_call_after_delay(self._room_name, reason, delay_seconds=4.0)

    async def on_enter(self) -> None:
        agent_name = self._agent_config.get("name") or "Captek AI Agent"
        if _collect_data_at_start_enabled(self._agent_config):
            pass
        elif self._agent_config.get("welcomeMessageEnabled") is not False:
            await self.session.say(_spoken_welcome(self._agent_config, agent_name), allow_interruptions=True)
        else:
            opening_message = await _generate_opening_message(self._agent_config, self._account_keys, agent_name)
            if opening_message:
                await self.session.say(opening_message, allow_interruptions=True, add_to_chat_ctx=True)

        if _consent_enabled(self._agent_config):
            consent = self._agent_config.get("consent") or {}
            message = str(consent.get("message") or DEFAULT_CONSENT_MESSAGE).strip() or DEFAULT_CONSENT_MESSAGE
            consent_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
            consent_group.add(
                lambda _config=self._agent_config, _message=message: ConsentGateTask(
                    agent_config=_config,
                    account_keys=self._account_keys,
                    message=_message,
                ),
                id="consent",
                description="Ask for consent before collecting personal information.",
            )
            consent_result = await consent_group
            consent_value = _task_group_result(consent_result, "consent") or {}
            if not bool(consent_value.get("consent_granted")):
                await self._say_and_end(
                    _static_voice_text(self._agent_config, "lead_consent_refused"),
                    "Consent refused",
                )
                return

        fields = _data_collection_fields(self._agent_config)
        if not fields:
            await self._say_and_end(
                _static_voice_text(self._agent_config, "no_data_configured"),
                "No data fields configured",
            )
            return

        data_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
        data_group.add(
            lambda _config=self._agent_config, _fields=fields: DynamicDataCollectionTask(
                agent_config=_config,
                fields=_fields,
            ),
            id="lead_details",
            description="Collect the required lead qualification details.",
        )
        data_result = await data_group
        values = _task_group_result(data_result, "lead_details") or {}
        if isinstance(values, dict) and values:
            await _save_workflow_collected_data(self._room_name, self._agent_config, values)

        await self._say_and_end(
            _static_voice_text(self._agent_config, "lead_complete"),
            "Lead qualification complete",
        )


def _callback_confirmation_text(agent_config: dict, callback: dict[str, Any]) -> str:
    name = str(callback.get("name") or "").strip()
    contact = str(callback.get("contact") or "").strip()
    date = str(callback.get("date") or "").strip()
    time_value = str(callback.get("time") or "").strip()
    timezone = str(callback.get("timezone") or "").strip()
    name_part = f" for {name}" if name else ""
    contact_part = f" at {contact}" if contact else ""
    timezone_part = f" {timezone}" if timezone else ""
    language_key = _static_language_key(agent_config)
    if language_key == "hi":
        name_part_hi = f" {name} के लिए" if name else ""
        contact_part_hi = f", {contact} पर" if contact else ""
        return (
            f"हो गया। आपका callback{name_part_hi} {date} को "
            f"{time_value}{timezone_part}{contact_part_hi} schedule हो गया है। अलविदा।"
        )
    if language_key == "es":
        name_part_es = f" para {name}" if name else ""
        contact_part_es = f" al {contact}" if contact else ""
        return (
            f"Listo. Tu devolución de llamada{name_part_es} está programada para "
            f"{date} a las {time_value}{timezone_part}{contact_part_es}. Adiós."
        )
    return f"Done. Your callback{name_part} is scheduled for {date} at {time_value}{timezone_part}{contact_part}. Goodbye."


class CallbackSchedulingWorkflowAgent(SafeSpeechAgent):
    def __init__(self, *, agent_config: dict, account_keys: dict | None = None, room_name: str) -> None:
        super().__init__(
            instructions=(
                "You are running a structured callback scheduling workflow. "
                "Follow the current task instructions exactly."
            ),
            tools=[],
        )
        self._agent_config = agent_config
        self._account_keys = account_keys or {}
        self._room_name = room_name

    async def _say_and_end(self, text: str, reason: str) -> None:
        await self.session.say(text, allow_interruptions=False)
        await _auto_end_call_after_delay(self._room_name, reason, delay_seconds=4.0)

    async def on_enter(self) -> None:
        await self.session.say(_static_voice_text(self._agent_config, "callback_start"), allow_interruptions=True)

        callback_group = TaskGroup(summarize_chat_ctx=False, chat_ctx=self.chat_ctx)
        callback_group.add(
            lambda _config=self._agent_config, _room=self._room_name: CallbackSchedulingTask(
                agent_config=_config,
                room_name=_room,
            ),
            id="callback",
            description="Collect and schedule the callback.",
        )
        callback_result = await callback_group
        callback = _task_group_result(callback_result, "callback") or {}
        if isinstance(callback, dict) and callback:
            await self._say_and_end("Thank you for calling. Goodbye.", "Callback scheduled")
            return

        await self._say_and_end(
            _static_voice_text(self._agent_config, "callback_failed"),
            "Callback scheduling incomplete",
        )


def _job_metadata(ctx: JobContext) -> dict:
    job = getattr(ctx, "job", None)
    metadata = getattr(job, "metadata", "") if job else ""
    return _parse_metadata(metadata)


def _template_text(value: str, agent_name: str) -> str:
    company = CONFIG.business_name or agent_name
    return (
        value.replace("{Company}", company)
        .replace("{company}", company)
        .replace("{Agent}", agent_name)
        .replace("{agent}", agent_name)
    )


def _match_welcome_voice_gender(text: str, agent_config: dict) -> str:
    language = _agent_language(agent_config)
    gender = _voice_gender(agent_config)
    if not language.lower().startswith("hi") or gender not in {"female", "male"}:
        return text

    replacements = {
        "female": [
            ("sakta hoon", "sakti hoon"),
            ("sakta hun", "sakti hoon"),
            ("sakta hu", "sakti hoon"),
            ("sakta hoon?", "sakti hoon?"),
            ("sakta hun?", "sakti hoon?"),
            ("sakta hu?", "sakti hoon?"),
        ],
        "male": [
            ("sakti hoon", "sakta hoon"),
            ("sakti hun", "sakta hoon"),
            ("sakti hu", "sakta hoon"),
            ("sakti hoon?", "sakta hoon?"),
            ("sakti hun?", "sakta hoon?"),
            ("sakti hu?", "sakta hoon?"),
        ],
    }

    adjusted = text
    for source, target in replacements[gender]:
        adjusted = adjusted.replace(source, target)
        adjusted = adjusted.replace(source.capitalize(), target.capitalize())
    return adjusted


def _spoken_welcome(agent_config: dict, agent_name: str) -> str:
    raw = _template_text(str(agent_config.get("welcomeMessage") or "").strip(), agent_name)
    normalized = raw.lower().strip().rstrip(".")

    if not raw:
        return f"Hi, this is {agent_name}. How can I help you today?"

    legacy_instruction_welcomes = {
        "greet the user and offer your assistance": "Hi, how can I help you today?",
        "greet the caller and introduce yourself as a sales development assistant": (
            "Hi, I'm the sales development assistant. What can I help you with today?"
        ),
        "greet the caller and let them know you can help them book an appointment": (
            "Hi, I can help you book an appointment. What day were you hoping for?"
        ),
        "greet the customer, thank them for taking the time to share feedback": (
            "Hi, thanks for taking the time to share your feedback. How was your experience?"
        ),
    }
    if normalized in legacy_instruction_welcomes:
        return legacy_instruction_welcomes[normalized]

    if normalized.startswith("greet "):
        return f"Hi, this is {agent_name}. How can I help you today?"

    return _match_welcome_voice_gender(raw, agent_config)


def _opening_generation_prompt(agent_name: str) -> str:
    return (
        "Start this voice call now with exactly one brief, natural opening message. "
        f"You are {agent_name}. Follow the instructions and language rules. "
        "Do not mention that a welcome message is disabled. Do not use markdown, JSON, labels, or lists. "
        "Do not call or mention tools. Ask at most one question."
    )


async def _generate_opening_message(agent_config: dict, account_keys: dict, agent_name: str) -> str:
    started = time.perf_counter()
    stream = None
    try:
        opening_llm = build_llm(agent_config, account_keys)
        chat_ctx = livekit_llm.ChatContext(
            [
                livekit_llm.ChatMessage(role="system", content=[_runtime_instructions(agent_config)]),
                livekit_llm.ChatMessage(role="user", content=[_opening_generation_prompt(agent_name)]),
            ]
        )
        stream = opening_llm.chat(chat_ctx=chat_ctx, tools=[])
        chunks = []
        async for chunk in stream.to_str_iterable():
            chunks.append(str(chunk or ""))
        text = " ".join("".join(chunks).strip().strip('"').split())
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] generated_opening agent={agent_name} elapsed_ms={elapsed_ms} chars={len(text)}",
            flush=True,
        )
        return text[:500]
    except Exception as error:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] generated_opening agent={agent_name} elapsed_ms={elapsed_ms} error={error}",
            flush=True,
        )
        return ""
    finally:
        if stream is not None:
            try:
                await stream.aclose()
            except Exception:
                pass


def _publish_call_chat(ctx: JobContext, payload: dict[str, Any]) -> None:
    try:
        ctx.room.local_participant.publish_data(
            json.dumps(payload),
            reliable=True,
            topic=CALL_CHAT_TOPIC,
        )
    except Exception as error:
        print(f"Failed to publish call chat status: {error}")


def _submit_session_event(room_name: str, payload: dict[str, Any]) -> None:
    if not room_name:
        return

    async def submit() -> None:
        try:
            await asyncio.to_thread(record_call_session_event, room_name, payload)
        except Exception as error:
            print(f"Failed to record call session event: {error}", flush=True)

    try:
        asyncio.get_running_loop().create_task(submit())
    except RuntimeError:
        pass


async def _check_call_billing_before_start(room_name: str, agent_config: dict, metadata: dict) -> bool:
    agent_id = str(agent_config.get("_id") or agent_config.get("id") or metadata.get("agentId") or "").strip()
    company_uuid = str(
        agent_config.get("company_uuid")
        or agent_config.get("companyUuid")
        or metadata.get("company_uuid")
        or ""
    ).strip()

    if not room_name or not agent_id or not company_uuid:
        print(f"[billing] room={room_name} event=call_billing_check_failed reason=missing_metadata", flush=True)
        return False

    started_at = time.perf_counter()
    try:
        result = await asyncio.to_thread(
            check_call_billing,
            room_name,
            {
                "channel": "call",
                "sessionId": room_name,
                "agentId": agent_id,
                "company_uuid": company_uuid,
            },
        )
    except Exception as error:
        elapsed_ms = _elapsed_ms(started_at)
        print(
            f"[billing] room={room_name} event=call_billing_check_failed elapsed_ms={elapsed_ms} error={error}",
            flush=True,
        )
        return False

    data = result.get("data") or {}
    check_result = data.get("result") or {}
    elapsed_ms = _elapsed_ms(started_at)
    print(
        "[billing] "
        f"room={room_name} "
        "event=call_billing_check_passed "
        f"elapsed_ms={elapsed_ms} "
        f"rate={check_result.get('rateUsd', '')} "
        f"free_minutes={check_result.get('remainingFreeMinutes', '')} "
        f"balance={check_result.get('remainingBalance', '')}",
        flush=True,
    )
    return True


def _wire_call_chat(ctx: JobContext, session: AgentSession) -> None:
    async def respond_to_text(text: str) -> None:
        _submit_session_event(
            getattr(ctx.room, "name", ""),
            {
                "type": "message",
                "role": "user",
                "text": text,
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            },
        )
        _publish_call_chat(ctx, {"type": "assistant_status", "message": "Agent is responding..."})
        await session.generate_reply(user_input=text, input_modality="text")

    def on_data(packet: Any) -> None:
        if getattr(packet, "topic", "") != CALL_CHAT_TOPIC:
            return

        try:
            body = json.loads(bytes(packet.data).decode("utf-8"))
        except Exception:
            return

        if body.get("type") != "user_message":
            return

        text = str(body.get("text") or "").strip()
        if not text:
            return

        asyncio.create_task(respond_to_text(text))

    ctx.room.on("data_received", on_data)


def _elapsed_ms(started_at: float | None) -> int | None:
    if started_at is None:
        return None
    return round((time.perf_counter() - started_at) * 1000)


def _metric_summary(metrics: Any) -> str:
    parts = []
    for name in [
        "type",
        "label",
        "duration",
        "ttft",
        "ttfb",
        "audio_duration",
        "total_tokens",
        "prompt_tokens",
        "completion_tokens",
    ]:
        value = getattr(metrics, name, None)
        if value not in (None, ""):
            parts.append(f"{name}={value}")
    return " ".join(parts) or repr(metrics)


def _metric_event_payload(metrics: Any) -> dict[str, Any]:
    return {
        "type": "usage",
        "metricType": str(getattr(metrics, "type", "") or ""),
        "label": str(getattr(metrics, "label", "") or ""),
        "duration": getattr(metrics, "duration", None),
        "audioDuration": getattr(metrics, "audio_duration", None),
        "promptTokens": getattr(metrics, "prompt_tokens", None),
        "completionTokens": getattr(metrics, "completion_tokens", None),
        "totalTokens": getattr(metrics, "total_tokens", None),
    }


def _log_call_config(agent_config: dict, room_name: str, metadata: dict) -> None:
    stt = agent_config.get("stt") or {}
    tts = agent_config.get("tts") or {}
    llm_config = agent_config.get("llm") or {}
    human_transfer = agent_config.get("humanTransfer") or {}
    call_context = agent_config.get("callContext") or {}
    payload = {
        "event": "call_config",
        "room": room_name,
        "agentId": agent_config.get("_id") or agent_config.get("id") or metadata.get("agentId") or "default",
        "agentName": agent_config.get("name") or "Captek AI Agent",
        "languageMode": _language_mode(agent_config),
        "language": _agent_language(agent_config),
        "allowedLanguages": _allowed_languages(agent_config),
        "sttProvider": stt.get("provider") or "azure",
        "sttModel": stt.get("model") or "",
        "sttLanguage": stt.get("language") or "",
        "ttsProvider": tts.get("provider") or "azure",
        "ttsModel": tts.get("model") or "",
        "ttsVoice": tts.get("voice") or "",
        "ttsLanguage": tts.get("language") or "",
        "llmProvider": llm_config.get("provider") or "azure",
        "llmModel": llm_config.get("model") or "",
        "knowledgeBaseEnabled": _knowledge_base_enabled(agent_config),
        "callbackEnabled": _is_enabled_value((agent_config.get("callSchedule") or {}).get("enabled")),
        "dataCollectionEnabled": _data_collection_enabled(agent_config),
        "humanTransferEnabled": _is_enabled_value(human_transfer.get("enabled")),
        "transferDestinationType": str(human_transfer.get("destinationType") or "").strip(),
        "hasTransferDestination": bool(str(human_transfer.get("destination") or "").strip()),
        "isSipCall": bool(call_context.get("isSip")),
        "sipCallUuidPresent": bool(str(call_context.get("sipCallUuid") or "").strip()),
        "transferToolAvailable": _human_transfer_available(agent_config),
    }
    print(f"[observability] {json.dumps(payload, ensure_ascii=False, separators=(',', ':'))}", flush=True)


class CallAdvancedTimers:
    def __init__(
        self,
        *,
        session: AgentSession,
        room_name: str,
        agent_config: dict,
        log: Any,
    ) -> None:
        behavior = _advanced_behavior(agent_config)
        self._session = session
        self._room_name = room_name
        self._agent_config = agent_config
        self._log = log
        self._max_session_seconds = float(behavior["maxSessionSeconds"])
        self._idle_reminder_seconds = float(behavior["idleReminderSeconds"])
        self._idle_reminder_retry = int(behavior["idleReminderRetry"])
        self._idle_reminder_count = 0
        self._started = False
        self._disabled = False
        self._agent_speaking = False
        self._idle_task: asyncio.Task | None = None
        self._max_session_task: asyncio.Task | None = None

    def start(self) -> None:
        self._started = True
        if self._max_session_seconds > 0 and self._max_session_task is None:
            self._max_session_task = asyncio.create_task(self._handle_max_session_timeout())
            self._log(f"event=max_session_timer_started seconds={self._max_session_seconds:g}")

    def disable(self, reason: str) -> None:
        if self._disabled:
            return
        self._disabled = True
        self._cancel_idle()
        self._cancel_max_session()
        self._log(f"event=advanced_timers_disabled reason={reason}")

    def user_activity(self) -> None:
        self._idle_reminder_count = 0
        self._cancel_idle()

    def assistant_speech_started(self) -> None:
        self._agent_speaking = True
        self._cancel_idle()

    def assistant_speech_finished(self) -> None:
        self._agent_speaking = False
        self._schedule_idle()

    def _cancel_idle(self) -> None:
        try:
            current_task = asyncio.current_task()
        except RuntimeError:
            current_task = None
        if self._idle_task and self._idle_task is not current_task and not self._idle_task.done():
            self._idle_task.cancel()
        if self._idle_task is not current_task:
            self._idle_task = None

    def _cancel_max_session(self) -> None:
        try:
            current_task = asyncio.current_task()
        except RuntimeError:
            current_task = None
        if self._max_session_task and self._max_session_task is not current_task and not self._max_session_task.done():
            self._max_session_task.cancel()
        if self._max_session_task is not current_task:
            self._max_session_task = None

    def _schedule_idle(self) -> None:
        if (
            not self._started
            or self._disabled
            or self._agent_speaking
            or self._idle_reminder_seconds <= 0
        ):
            return

        self._cancel_idle()
        self._idle_task = asyncio.create_task(self._handle_idle_timeout())

    async def _handle_idle_timeout(self) -> None:
        try:
            await asyncio.sleep(self._idle_reminder_seconds)
            if self._disabled or self._agent_speaking:
                return

            if self._idle_reminder_count < self._idle_reminder_retry:
                self._idle_reminder_count += 1
                self._log(f"event=idle_reminder count={self._idle_reminder_count}")
                await self._session.say(
                    _static_voice_text(self._agent_config, "idle_reminder"),
                    allow_interruptions=True,
                )
                self._schedule_idle()
                return

            self._disabled = True
            self._cancel_max_session()
            self._log("event=idle_timeout_end_call")
            await self._session.say(
                _static_voice_text(self._agent_config, "idle_end"),
                allow_interruptions=False,
            )
            await _auto_end_call_after_delay(self._room_name, "Call idle timeout", delay_seconds=2.0)
        except asyncio.CancelledError:
            return
        except Exception as error:
            self._log(f"event=idle_timer_error error={error}")

    async def _handle_max_session_timeout(self) -> None:
        try:
            await asyncio.sleep(self._max_session_seconds)
            if self._disabled:
                return

            self._disabled = True
            self._cancel_idle()
            self._log("event=max_session_timeout_end_call")
            await self._session.say(
                _static_voice_text(self._agent_config, "max_session_end"),
                allow_interruptions=False,
            )
            await _auto_end_call_after_delay(self._room_name, "Call max session duration reached", delay_seconds=2.0)
        except asyncio.CancelledError:
            return
        except Exception as error:
            self._log(f"event=max_session_timer_error error={error}")


class ScheduleCallbackIdleTimer:
    def __init__(
        self,
        *,
        session: AgentSession,
        room_name: str,
        agent_config: dict,
        log: Any,
    ) -> None:
        behavior = _advanced_behavior(agent_config)
        self._session = session
        self._room_name = room_name
        self._idle_seconds = float(behavior["idleReminderSeconds"] or 30)
        self._max_reminders = 3
        self._reminder_count = 0
        self._disabled = False
        self._agent_speaking = False
        self._idle_task: asyncio.Task | None = None
        self._log = log

    def disable(self, reason: str) -> None:
        if self._disabled:
            return
        self._disabled = True
        self._cancel_idle()
        self._log(f"event=schedule_callback_idle_disabled reason={reason}")

    def user_activity(self) -> None:
        self._reminder_count = 0
        self._cancel_idle()

    def assistant_speech_started(self) -> None:
        self._agent_speaking = True
        self._cancel_idle()

    def assistant_speech_finished(self) -> None:
        self._agent_speaking = False
        self._schedule_idle()

    def _cancel_idle(self) -> None:
        try:
            current_task = asyncio.current_task()
        except RuntimeError:
            current_task = None
        if self._idle_task and self._idle_task is not current_task and not self._idle_task.done():
            self._idle_task.cancel()
        if self._idle_task is not current_task:
            self._idle_task = None

    def _schedule_idle(self) -> None:
        if self._disabled or self._agent_speaking or self._idle_seconds <= 0:
            return

        self._cancel_idle()
        self._idle_task = asyncio.create_task(self._handle_idle_timeout())

    async def _handle_idle_timeout(self) -> None:
        try:
            await asyncio.sleep(self._idle_seconds)
            if self._disabled or self._agent_speaking:
                return

            if self._reminder_count < self._max_reminders:
                self._reminder_count += 1
                self._log(f"event=schedule_callback_idle_reminder count={self._reminder_count}")
                await self._session.say("Are you still there?", allow_interruptions=True)
                self._schedule_idle()
                return

            self._disabled = True
            self._log("event=schedule_callback_idle_end_call")
            await self._session.say(
                "I did not hear back from you. Thank you for calling. Goodbye.",
                allow_interruptions=False,
            )
            await _auto_end_call_after_delay(self._room_name, "Schedule callback idle timeout", delay_seconds=2.0)
        except asyncio.CancelledError:
            return
        except Exception as error:
            self._log(f"event=schedule_callback_idle_error error={error}")


def _wire_latency_logging(session: AgentSession, agent_config: dict, room_name: str) -> CallAdvancedTimers:
    turn_state: dict[str, float | None] = {
        "user_started": None,
        "user_stopped": None,
        "final_transcript": None,
        "speech_created": None,
    }
    auto_end_state = {"scheduled": False}
    agent_id = agent_config.get("_id") or agent_config.get("id") or "default"
    agent_name = agent_config.get("name") or "Captek AI Agent"
    tts_language_state = {"language": str((agent_config.get("tts") or {}).get("language") or _default_response_language(agent_config))}

    def log(message: str) -> None:
        print(f"[latency] room={room_name} agent_id={agent_id} agent={agent_name} {message}", flush=True)

    def update_tts_language(transcript: str) -> None:
        target_language = _response_language_for_transcript(agent_config, transcript)
        if not target_language or target_language == tts_language_state["language"]:
            return

        tts = getattr(session, "tts", None)
        update_options = getattr(tts, "update_options", None)
        if not callable(update_options):
            log(f"event=tts_language_update_unavailable language={target_language}")
            return

        try:
            update_options(language=target_language)
        except Exception as error:
            log(f"event=tts_language_update_failed language={target_language} error={error}")
            return

        tts_language_state["language"] = target_language
        log(f"event=tts_language_updated language={target_language} source=user_transcript")

    advanced_timers = CallAdvancedTimers(
        session=session,
        room_name=room_name,
        agent_config=agent_config,
        log=log,
    )

    @session.on("user_state_changed")
    def on_user_state_changed(event: Any) -> None:
        new_state = str(getattr(event, "new_state", ""))
        old_state = str(getattr(event, "old_state", ""))
        if new_state == "speaking":
            advanced_timers.user_activity()
            turn_state.update(
                {
                    "user_started": time.perf_counter(),
                    "user_stopped": None,
                    "final_transcript": None,
                    "speech_created": None,
                }
            )
            log("event=user_speaking")
        elif old_state == "speaking":
            turn_state["user_stopped"] = time.perf_counter()
            log("event=user_stopped")

    @session.on("user_input_transcribed")
    def on_user_input_transcribed(event: Any) -> None:
        if not getattr(event, "is_final", False):
            return
        advanced_timers.user_activity()
        turn_state["final_transcript"] = time.perf_counter()
        transcript = str(getattr(event, "transcript", "") or "")
        _submit_session_event(
            room_name,
            {
                "type": "message",
                "role": "user",
                "text": transcript,
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "orderNs": str(time.time_ns()),
            },
        )
        update_tts_language(transcript)
        log(
            "event=final_transcript "
            f"chars={len(transcript)} "
            f"since_user_stop_ms={_elapsed_ms(turn_state.get('user_stopped'))}"
        )

    @session.on("conversation_item_added")
    def on_conversation_item_added(event: Any) -> None:
        item = getattr(event, "item", None)
        role = str(getattr(item, "role", "") or "")
        if role != "assistant":
            return

        text = _message_text(item)
        if not text:
            return

        transcript_text = _strip_ssml_for_transcript(text)
        if not transcript_text:
            return

        _submit_session_event(
            room_name,
            {
                "type": "message",
                "role": "assistant",
                "text": transcript_text,
                "itemId": str(getattr(item, "id", "") or ""),
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "orderNs": str(time.time_ns()),
            },
        )
        if not auto_end_state["scheduled"] and _should_auto_end_after_assistant_text(transcript_text):
            auto_end_state["scheduled"] = True
            advanced_timers.disable("assistant_closing")
            log("event=auto_end_call_scheduled reason=assistant_closing")
            try:
                asyncio.get_running_loop().create_task(
                    _auto_end_call_after_delay(room_name, "Assistant closing message")
                )
            except RuntimeError:
                pass

    @session.on("speech_created")
    def on_speech_created(event: Any) -> None:
        turn_state["speech_created"] = time.perf_counter()
        source = str(getattr(event, "source", "") or "")
        log(
            "event=speech_created "
            f"source={source} "
            f"since_final_transcript_ms={_elapsed_ms(turn_state.get('final_transcript'))}"
        )

    @session.on("agent_state_changed")
    def on_agent_state_changed(event: Any) -> None:
        new_state = str(getattr(event, "new_state", ""))
        old_state = str(getattr(event, "old_state", ""))
        if new_state == "speaking":
            advanced_timers.assistant_speech_started()
            log(
                "event=agent_speaking "
                f"since_final_transcript_ms={_elapsed_ms(turn_state.get('final_transcript'))} "
                f"since_speech_created_ms={_elapsed_ms(turn_state.get('speech_created'))}"
            )
        elif old_state == "speaking":
            advanced_timers.assistant_speech_finished()
            log("event=agent_speaking_finished")

    @session.on("function_tools_executed")
    def on_function_tools_executed(event: Any) -> None:
        calls = getattr(event, "function_calls", []) or []
        tool_names = [str(getattr(call, "name", "")) for call in calls if getattr(call, "name", "")]
        names = ",".join(tool_names)
        log(f"event=tools_executed count={len(calls)} names={names} since_final_transcript_ms={_elapsed_ms(turn_state.get('final_transcript'))}")
        if any(name in {"transfer_call", "end_call", "end_agent_call"} for name in tool_names):
            advanced_timers.disable("tool_executed")
        if any(name == "transfer_call" for name in tool_names):
            _schedule_transfer_timeout(session, agent_config, room_name)
            _submit_session_event(
                room_name,
                {
                    "type": "handoff",
                    "reason": "transfer_call",
                    "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                },
            )

    @session.on("metrics_collected")
    def on_metrics_collected(event: Any) -> None:
        metrics = getattr(event, "metrics", None)
        log(f"event=metrics {_metric_summary(metrics)}")
        metric_type = str(getattr(metrics, "type", "") or "")
        if metric_type in {"llm_metrics", "tts_metrics", "stt_metrics"}:
            _submit_session_event(room_name, _metric_event_payload(metrics))

    return advanced_timers


server = AgentServer()


@server.rtc_session(agent_name=CONFIG.livekit_agent_name)
async def entrypoint(ctx: JobContext):
    metadata = _job_metadata(ctx)
    room_name = getattr(ctx.room, "name", "unknown")
    agent_id = _agent_id_from_call_context(metadata, room_name)
    if agent_id:
        metadata["agentId"] = agent_id

    if _is_schedule_call_room(metadata, room_name):
        await ctx.connect()
        call_context = await _wait_for_schedule_call_context(ctx, metadata, room_name)
        company_uuid = str(call_context.get("companyUuid") or "").strip()
        ivr_uuid = str(call_context.get("ivrUuid") or "").strip()
        if not company_uuid or not ivr_uuid:
            print(
                f"Schedule call missing required headers room={room_name} "
                f"company_uuid={bool(company_uuid)} ivr_uuid={bool(ivr_uuid)}",
                flush=True,
            )
            await asyncio.to_thread(end_agent_call_api, room_name, "Missing schedule call headers")
            return

        try:
            agent_config, account_keys = find_schedule_call_runtime(company_uuid, ivr_uuid)
        except Exception as error:
            print(f"Schedule call profile load failed room={room_name} error={error}", flush=True)
            await asyncio.to_thread(end_agent_call_api, room_name, "Schedule call profile unavailable")
            return

        agent_config["callContext"] = call_context
        print(
            f'Using schedule-only callback agent for room {room_name} '
            f'company_uuid={company_uuid} ivr_uuid={ivr_uuid}',
            flush=True,
        )
        session = build_session(agent_config, account_keys)
        schedule_idle_timer = ScheduleCallbackIdleTimer(
            session=session,
            room_name=room_name,
            agent_config=agent_config,
            log=lambda message: print(f"[latency] room={room_name} schedule_callback {message}", flush=True),
        )

        @session.on("user_state_changed")
        def on_schedule_user_state_changed(event: Any) -> None:
            if str(getattr(event, "new_state", "") or "") == "speaking":
                schedule_idle_timer.user_activity()

        @session.on("user_input_transcribed")
        def on_schedule_user_input_transcribed(event: Any) -> None:
            if getattr(event, "is_final", False):
                schedule_idle_timer.user_activity()

        @session.on("agent_state_changed")
        def on_schedule_agent_state_changed(event: Any) -> None:
            new_state = str(getattr(event, "new_state", "") or "")
            old_state = str(getattr(event, "old_state", "") or "")
            if new_state == "speaking":
                schedule_idle_timer.assistant_speech_started()
            elif old_state == "speaking":
                schedule_idle_timer.assistant_speech_finished()

        @ctx.room.on("participant_disconnected")
        def on_schedule_participant_disconnected(participant: Any) -> None:
            schedule_idle_timer.disable("participant_disconnected")

        await session.start(
            room=ctx.room,
            agent=CallbackSchedulingWorkflowAgent(
                agent_config=agent_config,
                account_keys=account_keys,
                room_name=room_name,
            ),
        )
        return

    agent_config, account_keys = find_agent_runtime(agent_id)
    agent_config["callContext"] = _call_context_from_room(ctx, metadata, room_name)
    if agent_config["callContext"].get("sipCallUuid"):
        metadata["sipCallUuid"] = agent_config["callContext"]["sipCallUuid"]
    if agent_config["callContext"].get("callerId"):
        metadata["callerId"] = agent_config["callContext"]["callerId"]
    agent_name = agent_config.get("name") or "Captek AI Agent"

    def refresh_call_context(reason: str) -> None:
        latest_context = _call_context_from_room(ctx, metadata, room_name)
        previous_context = agent_config.get("callContext") or {}
        previous_call_uuid = str(previous_context.get("sipCallUuid") or "").strip()
        previous_caller_id = str(previous_context.get("callerId") or "").strip()
        if latest_context.get("sipCallUuid") or latest_context.get("callerId"):
            agent_config["callContext"] = {**previous_context, **latest_context}
            if latest_context.get("sipCallUuid"):
                metadata["sipCallUuid"] = latest_context["sipCallUuid"]
            if latest_context.get("callerId"):
                metadata["callerId"] = latest_context["callerId"]
        elif latest_context.get("isSip"):
            agent_config["callContext"] = {**(agent_config.get("callContext") or {}), **latest_context}
        current_context = agent_config.get("callContext") or {}
        current_call_uuid = str(current_context.get("sipCallUuid") or "").strip()
        current_caller_id = str(current_context.get("callerId") or "").strip()
        if current_call_uuid != previous_call_uuid or current_caller_id != previous_caller_id:
            _submit_session_event(
                room_name,
                {
                    "type": "session_metadata",
                    "channel": "call",
                    "agentId": agent_config.get("_id") or agent_config.get("id") or metadata.get("agentId"),
                    "agentName": agent_name,
                    "company_uuid": agent_config.get("company_uuid") or agent_config.get("companyUuid") or metadata.get("company_uuid"),
                    "call_uuid": current_call_uuid,
                    "caller_id": current_caller_id,
                    "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                },
            )
        _log_transfer_state(agent_config, room_name, reason)

    advanced_timers: CallAdvancedTimers | None = None

    if not await _check_call_billing_before_start(room_name, agent_config, metadata):
        await asyncio.to_thread(end_agent_call_api, room_name, "AI call billing unavailable")
        return

    _submit_session_event(
        room_name,
        {
            "type": "session_start",
            "channel": "call",
            "agentId": agent_config.get("_id") or agent_config.get("id") or metadata.get("agentId"),
            "agentName": agent_name,
            "company_uuid": agent_config.get("company_uuid") or agent_config.get("companyUuid") or metadata.get("company_uuid"),
            "sentimentEnabled": agent_config.get("sentimentEnabled", True),
            "dataCollection": agent_config.get("dataCollection") or {},
            "call_uuid": agent_config.get("callContext", {}).get("sipCallUuid") or "",
            "caller_id": agent_config.get("callContext", {}).get("callerId") or "",
            "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        },
    )

    print(
        f'Using Python agent config "{agent_name}" '
        f'({metadata.get("agentId") or "default"}) for room {room_name}'
    )
    _log_call_config(agent_config, room_name, metadata)

    @ctx.room.on("participant_connected")
    def on_participant_connected(participant: Any) -> None:
        refresh_call_context("participant_connected")

    @ctx.room.on("participant_disconnected")
    def on_participant_disconnected(participant: Any) -> None:
        if advanced_timers:
            advanced_timers.disable("participant_disconnected")
        _submit_session_event(
            room_name,
            {
                "type": "call_end",
                "channel": "call",
                "agentId": agent_config.get("_id") or agent_config.get("id") or metadata.get("agentId"),
                "agentName": agent_name,
                "company_uuid": agent_config.get("company_uuid") or agent_config.get("companyUuid") or metadata.get("company_uuid"),
                "call_uuid": agent_config.get("callContext", {}).get("sipCallUuid") or "",
                "caller_id": agent_config.get("callContext", {}).get("callerId") or "",
                "endedBy": "participant",
                "reason": str(getattr(participant, "disconnect_reason", "") or "Participant disconnected"),
                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            },
        )

    session = build_session(agent_config, account_keys)
    advanced_timers = _wire_latency_logging(session, agent_config, room_name)
    use_callback_workflow = _callback_schedule_workflow_enabled(agent_config)
    use_data_collection_startup = _data_collection_enabled(agent_config) and not use_callback_workflow
    advanced_timers.start()
    try:
        await session.start(
            room=ctx.room,
            agent=(
                CallbackSchedulingWorkflowAgent(
                    agent_config=agent_config,
                    account_keys=account_keys,
                    room_name=room_name,
                )
                if use_callback_workflow
                else DataCollectionStartupAgent(
                    agent_config=agent_config,
                    account_keys=account_keys,
                    room_name=room_name,
                )
                if use_data_collection_startup
                else PresearchAgent(
                    agent_config=agent_config,
                    account_keys=account_keys,
                    room_name=room_name,
                    instructions=_runtime_instructions(agent_config),
                    tools=build_livekit_tools(agent_config, account_keys, room_name=room_name),
                )
            ),
        )
        refresh_call_context("session_started")
    except Exception:
        advanced_timers.disable("session_start_failed")
        raise
    _wire_call_chat(ctx, session)

    if use_data_collection_startup or use_callback_workflow:
        return

    if agent_config.get("welcomeMessageEnabled") is not False:
        await session.say(_spoken_welcome(agent_config, agent_name), allow_interruptions=True)
    else:
        opening_message = await _generate_opening_message(agent_config, account_keys, agent_name)
        if opening_message:
            await session.say(opening_message, allow_interruptions=True, add_to_chat_ctx=True)


def main() -> Any:
    return cli.run_app(server)


if __name__ == "__main__":
    main()
