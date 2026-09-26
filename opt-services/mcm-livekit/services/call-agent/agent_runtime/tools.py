from __future__ import annotations

import asyncio
import re
import time
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from livekit.agents import RunContext, function_tool

from .config import CONFIG
from .db import end_call as end_agent_call_api
from .db import record_call_session_event
from .db import schedule_callback as schedule_agent_callback_api
from .db import search_knowledge_base as search_agent_knowledge_base_api
from .db import transfer_call as transfer_agent_call_api


CUSTOMERS = [
    {
        "id": "lead_1001",
        "name": "Raman",
        "phone": "+910000000000",
        "email": "raman@example.com",
        "status": "new lead",
        "lastTopic": "Voice agent",
    }
]

BOOKINGS: list[dict[str, Any]] = []

ORDERS = [
    {
        "id": "order_1001",
        "customer": "Raman",
        "status": "scheduled",
        "eta": "2026-06-15 10:00 Asia/Kolkata",
        "summary": "Voice agent discovery call",
    }
]

DAY_KEYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
DAY_LABELS = {day: day.capitalize() for day in DAY_KEYS}
TIMEZONE_ALIASES = {
    "india": "Asia/Kolkata",
    "india time": "Asia/Kolkata",
    "indian time": "Asia/Kolkata",
    "indian standard time": "Asia/Kolkata",
    "indian standard time ist": "Asia/Kolkata",
    "india standard time": "Asia/Kolkata",
    "ist": "Asia/Kolkata",
    "kolkata": "Asia/Kolkata",
    "delhi": "Asia/Kolkata",
    "mumbai": "Asia/Kolkata",
    "asia kolkata": "Asia/Kolkata",
    "asia/kolkata": "Asia/Kolkata",
    "new york": "America/New_York",
    "america new york": "America/New_York",
    "america/new york": "America/New_York",
    "america/new_york": "America/New_York",
    "ny": "America/New_York",
    "est": "America/New_York",
    "edt": "America/New_York",
    "central": "America/Chicago",
    "cst": "America/Chicago",
    "cdt": "America/Chicago",
    "mountain": "America/Denver",
    "mst": "America/Denver",
    "mdt": "America/Denver",
    "pacific": "America/Los_Angeles",
    "pst": "America/Los_Angeles",
    "pdt": "America/Los_Angeles",
    "london": "Europe/London",
    "uk": "Europe/London",
    "gmt": "Europe/London",
    "utc": "UTC",
}


def _normalize_timezone(value: str) -> str:
    timezone_value = str(value or "").strip()
    if not timezone_value:
        return ""
    alias_key = re.sub(r"[^a-z0-9/+ -]+", "", timezone_value.lower().replace("_", " "))
    alias_key = re.sub(r"\b(timezone|time zone)\b", "", alias_key)
    alias_key = re.sub(r"\s+", " ", alias_key).strip()
    if alias_key.endswith(" time"):
        alias_key = alias_key[:-5].strip()
    return TIMEZONE_ALIASES.get(alias_key, timezone_value)


def _has_phone_country_code(value: str) -> bool:
    phone = re.sub(r"[\s().-]+", "", str(value or "").strip())
    return bool(re.match(r"^\+\d{8,15}$", phone))


def _time_minutes(value: str) -> int | None:
    match = re.match(r"^\s*(\d{1,2})(?::([0-5]\d))?\s*(AM|PM)?\s*$", str(value or ""), re.I)
    if not match:
        return None
    hour = int(match.group(1))
    minute = int(match.group(2) or "0")
    period = (match.group(3) or "").upper()
    if period:
        if hour < 1 or hour > 12:
            return None
        if period == "AM":
            hour = 0 if hour == 12 else hour
        else:
            hour = 12 if hour == 12 else hour + 12
    if hour < 0 or hour > 23:
        return None
    return hour * 60 + minute


def _time_label(value: str) -> str:
    minutes = _time_minutes(value)
    if minutes is None:
        return str(value or "")
    hour = minutes // 60
    minute = minutes % 60
    period = "PM" if hour >= 12 else "AM"
    hour12 = hour % 12 or 12
    return f"{hour12:02d}:{minute:02d} {period}"


def _is_enabled_value(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    if isinstance(value, (int, float)):
        return value != 0
    return str(value).strip().lower() in {"true", "1", "yes", "y", "on", "enabled"}


def _callback_business_hours_error(agent_config: dict | None, callback: dict[str, str]) -> dict | None:
    call_schedule = (agent_config or {}).get("callSchedule") or {}
    if call_schedule.get("mode") == "all_day":
        return None

    days = call_schedule.get("days") or {}
    if not days:
        return None

    requested_minutes = _time_minutes(callback["time"])
    if requested_minutes is None:
        return {"scheduled": False, "reason": "invalid_time", "message": "Callback time must be a valid time."}

    business_timezone = str(call_schedule.get("timezone") or "UTC").strip() or "UTC"
    callback_timezone = _normalize_timezone(str(callback.get("timezone") or ""))
    try:
        callback_zone = ZoneInfo(callback_timezone)
        business_zone = ZoneInfo(business_timezone)
        requested_date = datetime.strptime(callback["date"], "%Y-%m-%d")
    except (ValueError, ZoneInfoNotFoundError):
        return {
            "scheduled": False,
            "reason": "invalid_date_or_timezone",
            "message": "Callback date must be in YYYY-MM-DD format and timezone must be valid.",
        }

    requested_business_time = datetime(
        requested_date.year,
        requested_date.month,
        requested_date.day,
        requested_minutes // 60,
        requested_minutes % 60,
        tzinfo=callback_zone,
    ).astimezone(business_zone)

    requested_minutes = requested_business_time.hour * 60 + requested_business_time.minute
    day_key = DAY_KEYS[requested_business_time.weekday()]
    day = days.get(day_key) or {}
    day_label = DAY_LABELS[day_key]
    if not day.get("enabled"):
        return {
            "scheduled": False,
            "reason": "outside_business_hours",
            "message": f"We are not available on {day_label}. Please choose a callback time during our business hours.",
        }
    if day.get("allDay"):
        return None

    start = _time_minutes(str(day.get("start") or ""))
    end = _time_minutes(str(day.get("end") or ""))
    if start is None or end is None:
        return None

    if requested_minutes < start or requested_minutes > end:
        return {
            "scheduled": False,
            "reason": "outside_business_hours",
            "message": f"We are available on {day_label} from {_time_label(str(day.get('start') or ''))} to {_time_label(str(day.get('end') or ''))}. Please choose a time in that window.",
        }

    return None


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


def _normalize(value: object = "") -> str:
    return str(value or "").lower().strip()


def _schema(name: str, description: str, properties: dict[str, Any], required: list[str] | None = None) -> dict:
    return {
        "type": "function",
        "name": name,
        "description": description,
        "parameters": {
            "type": "object",
            "properties": properties,
            "required": required or [],
            "additionalProperties": False,
        },
    }


async def _search_stored_knowledge_base(
    query: str, agent_config: dict | None, account_keys: dict | None
) -> dict | None:
    agent_id = (agent_config or {}).get("_id")
    if not agent_id:
        return None

    started = time.perf_counter()
    result = await asyncio.to_thread(search_agent_knowledge_base_api, agent_id, query, 5, agent_config, account_keys)
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    matches = result.get("matches") or []
    print(
        f"[latency] tool=search_knowledge_base agent_id={agent_id} "
        f"elapsed_ms={elapsed_ms} mode={result.get('mode')} matches={len(matches)}",
        flush=True,
    )
    if not matches:
        return None

    return {
        "query": query,
        "mode": result.get("mode"),
        "results": matches,
        "answerHint": (
            "Use FAQ entries first when they directly match the question. If no FAQ entry directly matches, "
            "use summary knowledge.\n\n"
        )
        + "\n\n".join(
            f"{index + 1}. {item.get('text')}" for index, item in enumerate(matches[:3]) if item.get("text")
        ),
    }


async def _search_knowledge_base(
    input_data: dict[str, Any], agent_config: dict | None = None, account_keys: dict | None = None
) -> dict:
    query = str(input_data.get("query") or "").strip()
    stored = await _search_stored_knowledge_base(query, agent_config, account_keys)
    if stored:
        return stored

    return {
        "query": query,
        "mode": "none",
        "results": [],
        "answerHint": "",
    }


async def _lookup_customer(input_data: dict[str, Any]) -> dict:
    phone = _normalize(input_data.get("phone"))
    email = _normalize(input_data.get("email"))
    customer = next(
        (
            item
            for item in CUSTOMERS
            if (phone and _normalize(item["phone"]) == phone) or (email and _normalize(item["email"]) == email)
        ),
        None,
    )

    return {
        "found": bool(customer),
        "customer": {
            "id": customer["id"],
            "name": customer["name"],
            "status": customer["status"],
            "lastTopic": customer["lastTopic"],
        }
        if customer
        else None,
    }


async def _create_booking(input_data: dict[str, Any]) -> dict:
    parsed = {
        "name": str(input_data.get("name") or "").strip(),
        "contact": str(input_data.get("contact") or "").strip(),
        "date": str(input_data.get("date") or "").strip(),
        "time": str(input_data.get("time") or "").strip(),
        "notes": str(input_data.get("notes") or "").strip(),
    }

    missing = [key for key in ["name", "contact", "date", "time"] if not parsed[key]]
    if missing:
        return {"error": f"Missing required booking fields: {', '.join(missing)}"}

    booking = {
        "id": f"booking_{str(uuid4())[:8]}",
        "timezone": CONFIG.booking_timezone,
        "status": "confirmed",
        **parsed,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    BOOKINGS.append(booking)

    return {
        "booking": booking,
        "spokenConfirmation": (
            f"Done. I booked {parsed['name']} for {parsed['date']} at "
            f"{parsed['time']} {CONFIG.booking_timezone}."
        ),
    }


async def _get_order_status(input_data: dict[str, Any]) -> dict:
    order_id = _normalize(input_data.get("orderId"))
    order = next((item for item in ORDERS if _normalize(item["id"]) == order_id), None) or ORDERS[0]

    return {
        "found": bool(order),
        "order": {
            "id": order["id"],
            "status": order["status"],
            "eta": order["eta"],
            "summary": order["summary"],
        }
        if order
        else None,
    }


def _call_transfer_enabled(agent_config: dict | None) -> bool:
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


async def _transfer_call(
    input_data: dict[str, Any],
    agent_config: dict | None = None,
    room_name: str | None = None,
) -> dict:
    transfer_state = (agent_config or {}).setdefault("_transferState", {})
    status = str(transfer_state.get("status") or "").strip()
    wait_message = "Please wait, we are connecting you to a support agent."
    unavailable_message = (
        "No support agent is available right now. Would you like to schedule a callback, or should I continue helping you here?"
        if _is_enabled_value(((agent_config or {}).get("callSchedule") or {}).get("enabled"))
        else "No support agent is available right now. I can continue helping you here."
    )

    if status in {"pending", "transferred"}:
        return {
            "transferred": status == "transferred",
            "reason": "transfer_already_started" if status == "transferred" else "transfer_in_progress",
            "message": wait_message,
        }
    if status == "failed":
        return {"transferred": False, "reason": "transfer_failed", "message": unavailable_message}
    if status == "unavailable":
        return {"transferred": False, "reason": "transfer_unavailable_for_session", "message": unavailable_message}

    if not _call_transfer_enabled(agent_config):
        return {"transferred": False, "reason": "transfer_unavailable"}

    human_transfer = (agent_config or {}).get("humanTransfer") or {}
    call_context = (agent_config or {}).get("callContext") or {}
    call_uuid = str(call_context.get("sipCallUuid") or "").strip()
    transfer_type = str(human_transfer.get("destinationType") or "").strip()
    transfer_value = str(human_transfer.get("destination") or "").strip()
    started = time.perf_counter()
    transfer_state["status"] = "pending"
    try:
        result = await asyncio.to_thread(transfer_agent_call_api, call_uuid, transfer_type, transfer_value)
    except Exception as error:
        transfer_state["status"] = "failed"
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] tool=transfer_call room={room_name or ''} elapsed_ms={elapsed_ms} "
            f"type={transfer_type} value={transfer_value} success=false error={error}",
            flush=True,
        )
        return {
            "transferred": False,
            "reason": "transfer_failed",
            "message": unavailable_message,
            "destinationType": transfer_type,
            "destination": transfer_value,
        }
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    transferred = result.get("success") is True
    print(
        f"[latency] tool=transfer_call room={room_name or ''} elapsed_ms={elapsed_ms} "
        f"type={transfer_type} value={transfer_value} success={transferred} "
        f"request={{\"uuid\":\"{call_uuid}\",\"type\":\"{transfer_type}\",\"value\":\"{transfer_value}\"}}",
        flush=True,
    )
    if not transferred:
        transfer_state["status"] = "failed"
        return {
            "transferred": False,
            "reason": "transfer_failed",
            "message": unavailable_message,
            "apiResult": result,
            "destinationType": transfer_type,
            "destination": transfer_value,
        }
    transfer_state["status"] = "transferred"
    transfer_state["successAt"] = time.monotonic()
    transfer_state["timeoutSeconds"] = 30
    transfer_state["unavailableNotified"] = False
    return {
        "transferred": True,
        "apiResult": result,
        "destinationType": transfer_type,
        "destination": transfer_value,
        "reason": str(input_data.get("reason") or "Human assistance requested").strip(),
        "warmSummary": str(input_data.get("warmSummary") or "Caller requested a human handoff.").strip(),
    }


async def _schedule_callback(
    input_data: dict[str, Any],
    agent_config: dict | None = None,
    room_name: str | None = None,
) -> dict:
    agent_id = (agent_config or {}).get("_id") or (agent_config or {}).get("id")
    callback = {
        "name": str(input_data.get("name") or "").strip(),
        "contact": str(input_data.get("contact") or "").strip(),
        "date": str(input_data.get("date") or "").strip(),
        "time": str(input_data.get("time") or "").strip(),
        "timezone": _normalize_timezone(str(input_data.get("timezone") or "")),
        "reason": str(input_data.get("reason") or "").strip(),
        "notes": str(input_data.get("notes") or "").strip(),
    }

    missing = [key for key in ["name", "contact", "date", "time", "timezone", "reason"] if not callback[key]]
    if missing:
        return {"scheduled": False, "reason": "missing_fields", "message": f"Missing required callback fields: {', '.join(missing)}"}

    if not _has_phone_country_code(callback["contact"]):
        return {
            "scheduled": False,
            "reason": "missing_country_code",
            "message": "Phone number must include the caller's country code, for example +91 9988002989.",
        }

    if re.match(r"^\d{4}-\d{2}-\d{2}$", callback["date"]):
        try:
            today = datetime.now(ZoneInfo(callback["timezone"])).strftime("%Y-%m-%d")
        except ZoneInfoNotFoundError:
            today = datetime.now(ZoneInfo("UTC")).strftime("%Y-%m-%d")
        if callback["date"] < today:
            return {
                "scheduled": False,
                "reason": "past_date",
                "message": "Callback date must be today or a future date.",
            }

    business_hours_error = _callback_business_hours_error(agent_config, callback)
    if business_hours_error:
        return business_hours_error

    started = time.perf_counter()
    result = await asyncio.to_thread(schedule_agent_callback_api, agent_id, callback, agent_config, room_name)
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    print(
        f"[latency] tool=schedule_callback agent_id={agent_id or 'unknown'} "
        f"elapsed_ms={elapsed_ms} scheduled={result.get('scheduled')}",
        flush=True,
    )
    if room_name and agent_id and result.get("scheduled") and result.get("callback"):
        session_payload = {
            "type": "scheduled_callback",
            "callback": {
                **(result.get("callback") or {}),
                "reason": callback.get("reason"),
                "notes": callback.get("notes"),
            },
        }
        try:
            await asyncio.to_thread(record_call_session_event, room_name, session_payload)
        except Exception as error:
            print(f"Failed to record scheduled callback on session: {error}", flush=True)
    return result


async def _save_collected_data(
    input_data: dict[str, Any], agent_config: dict | None = None, room_name: str | None = None
) -> dict:
    data_collection = (agent_config or {}).get("dataCollection") or {}
    fields = data_collection.get("fields") or []
    field_key = str(input_data.get("field_key") or input_data.get("fieldKey") or input_data.get("key") or "").strip()
    value = str(input_data.get("value") or "").strip()

    if not _is_enabled_value(data_collection.get("enabled")) or not fields:
        return {"saved": False, "reason": "data_collection_disabled"}
    if not room_name:
        return {"saved": False, "reason": "missing_room"}
    if not field_key or not value:
        return {"saved": False, "reason": "missing_field_or_value"}

    field = next((item for item in fields if str(item.get("key") or "") == field_key), None)
    if not field:
        return {"saved": False, "reason": "unknown_field", "field_key": field_key}

    valid, normalized_value, reason = _validate_data_collection_value(field, value)
    if not valid:
        response = {
            "saved": False,
            "reason": reason,
            "field_key": field_key,
            "field_label": field.get("label") or field_key,
            "field_type": field.get("type") or "text",
            "message": "The value does not match the configured field type. Ask the caller to provide or confirm it again.",
        }
        if reason == "invalid_option":
            response["options"] = field.get("options") or []
        return response

    payload = {
        "type": "data_collection",
        "fieldKey": field_key,
        "label": field.get("label") or field_key,
        "fieldType": field.get("type") or "text",
        "required": field.get("required") is not False,
        "value": normalized_value,
        "confidence": input_data.get("confidence", 1),
        "notes": str(input_data.get("notes") or "").strip(),
    }

    started = time.perf_counter()
    result = await asyncio.to_thread(record_call_session_event, room_name, payload)
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    print(
        f"[latency] tool=save_collected_data room={room_name} field_key={field_key} elapsed_ms={elapsed_ms}",
        flush=True,
    )

    return {
        "saved": bool(result.get("ok", True)),
        "field_key": field_key,
        "field_label": field.get("label") or field_key,
        "value": normalized_value,
    }


async def _end_call_after_delay(room_name: str, reason: str, delay_seconds: float) -> None:
    await asyncio.sleep(delay_seconds)
    started = time.perf_counter()
    try:
        result = await asyncio.to_thread(end_agent_call_api, room_name, reason)
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] tool=end_call room={room_name} elapsed_ms={elapsed_ms} ended={result.get('ended')}",
            flush=True,
        )
    except Exception as error:
        elapsed_ms = round((time.perf_counter() - started) * 1000)
        print(
            f"[latency] tool=end_call room={room_name} elapsed_ms={elapsed_ms} error={error}",
            flush=True,
        )


async def _end_call(input_data: dict[str, Any], room_name: str | None = None) -> dict:
    if not room_name:
        return {"ending": False, "reason": "missing_room"}

    reason = str(input_data.get("reason") or "Conversation complete.").strip()
    delay_seconds = input_data.get("delay_seconds", input_data.get("delaySeconds", 4))
    try:
        delay_seconds = float(delay_seconds)
    except (TypeError, ValueError):
        delay_seconds = 4
    delay_seconds = max(1, min(delay_seconds, 10))

    asyncio.create_task(_end_call_after_delay(room_name, reason, delay_seconds))
    return {
        "ending": True,
        "delay_seconds": delay_seconds,
        "message": "The call will end shortly.",
    }


TOOL_SCHEMAS = {
    "search_knowledge_base": _schema(
        "search_knowledge_base",
        (
            "Search the saved PDFs, document text, and websites for this agent. Use this before answering "
            "factual, business, product, service, document, website, pricing, policy, hours, location, or "
            "'do you know about' questions."
        ),
        {
            "query": {
                "type": "string",
                "description": "The user's question or topic to search for.",
            }
        },
        ["query"],
    ),
    "lookup_customer": _schema(
        "lookup_customer",
        "Look up a customer or lead by phone number or email.",
        {
            "phone": {"type": "string", "description": "Customer phone number, if known."},
            "email": {"type": "string", "description": "Customer email address, if known."},
        },
    ),
    "create_booking": _schema(
        "create_booking",
        "Create a consultation booking after the user confirms name, contact, date, and time.",
        {
            "name": {"type": "string", "description": "Customer full name."},
            "contact": {"type": "string", "description": "Customer phone or email."},
            "date": {"type": "string", "description": "Booking date in YYYY-MM-DD format."},
            "time": {"type": "string", "description": "Booking time, including timezone if available."},
            "notes": {"type": "string", "description": "Short notes about what the customer wants."},
        },
        ["name", "contact", "date", "time"],
    ),
    "book_appointment": _schema(
        "book_appointment",
        "Book an appointment after the user confirms name, contact, date, and time.",
        {
            "name": {"type": "string", "description": "Customer full name."},
            "contact": {"type": "string", "description": "Customer phone or email."},
            "date": {"type": "string", "description": "Booking date in YYYY-MM-DD format."},
            "time": {"type": "string", "description": "Booking time, including timezone if available."},
            "notes": {"type": "string", "description": "Short notes about what the customer wants."},
        },
        ["name", "contact", "date", "time"],
    ),
    "get_order_status": _schema(
        "get_order_status",
        "Look up order or booking status by order ID, email, or phone number.",
        {
            "orderId": {"type": "string", "description": "Order or booking ID, if known."},
            "email": {"type": "string", "description": "Customer email, if known."},
            "phone": {"type": "string", "description": "Customer phone number, if known."},
        },
    ),
    "transfer_call": _schema(
        "transfer_call",
        "Transfer the active SIP call to the configured human handoff destination.",
        {
            "reason": {"type": "string", "description": "Why the call should be transferred."},
            "warmSummary": {"type": "string", "description": "Brief handoff summary for the human."},
        },
    ),
    "schedule_callback": _schema(
        "schedule_callback",
        "Schedule a callback after the caller confirms their name, contact, date, and time.",
        {
            "name": {"type": "string", "description": "Caller full name."},
            "contact": {"type": "string", "description": "Best phone number with country code for the callback."},
            "date": {"type": "string", "description": "Callback date in YYYY-MM-DD format."},
            "time": {"type": "string", "description": "Callback time in HH:mm 24-hour format, or a clear spoken time like 10:00 AM."},
            "timezone": {"type": "string", "description": "Timezone for the callback time."},
            "reason": {"type": "string", "description": "Short reason for the callback."},
            "notes": {"type": "string", "description": "Additional useful notes for the callback."},
        },
        ["name", "contact", "date", "time", "timezone"],
    ),
    "save_collected_data": _schema(
        "save_collected_data",
        "Save a collected data field for the current call session after the caller provides or confirms it.",
        {
            "field_key": {"type": "string", "description": "Configured field key from the Data Collection instructions."},
            "value": {"type": "string", "description": "The caller-provided value to save."},
            "confidence": {
                "type": "number",
                "description": "Confidence from 0 to 1 that the value is correct. Use 1 after confirmation.",
            },
            "notes": {"type": "string", "description": "Short internal note about how the value was captured."},
        },
        ["field_key", "value"],
    ),
    "end_call": _schema(
        "end_call",
        (
            "Internal hangup tool. Use this to end the current voice call shortly after a brief goodbye when "
            "the instructions or user say to hang up, disconnect, end the call, or end the conversation."
        ),
        {
            "reason": {"type": "string", "description": "Short internal reason for ending the call."},
            "delay_seconds": {
                "type": "number",
                "description": "Seconds to wait before disconnecting so the final goodbye can play. Use 4 by default.",
            },
        },
    ),
}


async def search_knowledge_base(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    return await _search_knowledge_base(raw_arguments)


async def lookup_customer(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    return await _lookup_customer(raw_arguments)


async def create_booking(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    context.disallow_interruptions()
    return await _create_booking(raw_arguments)


async def book_appointment(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    context.disallow_interruptions()
    return await _create_booking(raw_arguments)


async def get_order_status(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    return await _get_order_status(raw_arguments)


async def schedule_callback(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    context.disallow_interruptions()
    return await _schedule_callback(raw_arguments)


async def save_collected_data(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    context.disallow_interruptions()
    return await _save_collected_data(raw_arguments)


async def end_call(raw_arguments: dict[str, Any], context: RunContext) -> dict:
    context.disallow_interruptions()
    return await _end_call(raw_arguments)


TOOL_FUNCTIONS = {
    "search_knowledge_base": search_knowledge_base,
    "lookup_customer": lookup_customer,
    "create_booking": create_booking,
    "book_appointment": book_appointment,
    "get_order_status": get_order_status,
    "schedule_callback": schedule_callback,
    "save_collected_data": save_collected_data,
    "end_call": end_call,
}


def knowledge_base_enabled(agent_config: dict) -> bool:
    return (agent_config.get("knowledgeBase") or {}).get("enabled") is not False


def call_schedule_enabled(agent_config: dict) -> bool:
    return _is_enabled_value((agent_config.get("callSchedule") or {}).get("enabled"))


def data_collection_enabled(agent_config: dict) -> bool:
    data_collection = agent_config.get("dataCollection") or {}
    return _is_enabled_value(data_collection.get("enabled"))


def build_livekit_tools(agent_config: dict, account_keys: dict | None = None, room_name: str | None = None) -> list[Any]:
    async def search_agent_knowledge_base(raw_arguments: dict[str, Any], context: RunContext) -> dict:
        return await _search_knowledge_base(raw_arguments, agent_config, account_keys)

    async def schedule_agent_callback(raw_arguments: dict[str, Any], context: RunContext) -> dict:
        context.disallow_interruptions()
        return await _schedule_callback(raw_arguments, agent_config, room_name)

    async def save_agent_collected_data(raw_arguments: dict[str, Any], context: RunContext) -> dict:
        context.disallow_interruptions()
        return await _save_collected_data(raw_arguments, agent_config, room_name)

    async def transfer_agent_call(raw_arguments: dict[str, Any], context: RunContext) -> dict:
        context.disallow_interruptions()
        return await _transfer_call(raw_arguments, agent_config, room_name)

    async def end_agent_call(raw_arguments: dict[str, Any], context: RunContext) -> dict:
        context.disallow_interruptions()
        return await _end_call(raw_arguments, room_name)

    tools = []
    if knowledge_base_enabled(agent_config):
        tools.append(function_tool(search_agent_knowledge_base, raw_schema=TOOL_SCHEMAS["search_knowledge_base"]))
    if call_schedule_enabled(agent_config):
        tools.append(function_tool(schedule_agent_callback, raw_schema=TOOL_SCHEMAS["schedule_callback"]))
    if _call_transfer_enabled(agent_config):
        tools.append(function_tool(transfer_agent_call, raw_schema=TOOL_SCHEMAS["transfer_call"]))
    tools.append(function_tool(end_agent_call, raw_schema=TOOL_SCHEMAS["end_call"]))
    return tools
