"""Priority callers and the Do Not Disturb schedule (My Phone, 5 Oct 2026).

The portal stores both on the person's call_forwarding record:

    priority_callers = {"enabled": bool, "list": [{"name": str, "number": str}, ...]}
    dnd_schedule     = {"enabled": bool, "days": ["mon", ...], "start": "HH:MM", "end": "HH:MM"}

`person_call_plan` in dialplan_service.py asks two questions of them:

    is_priority_caller(forwarding, caller)        -> this caller gets past Do not disturb
    dnd_schedule_active(forwarding, settings)     -> Do not disturb applies right now

Both are pure and never raise. Anything unreadable - a missing block, a bad
number, a timezone that will not resolve - answers False, which leaves the call
behaving exactly as it did before this module existed: nobody is let through
Do not disturb by accident, and no schedule sends a caller to voicemail when we
cannot be sure it is in force.
"""
import datetime
import json

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover - Python without zoneinfo
    ZoneInfo = None

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


def _obj(value):
    """A dict from a dict or a JSON string; {} for anything else."""
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _digits(value):
    return "".join(c for c in str(value or "") if c.isdigit())


def _same_number(a, b):
    """True when two numbers are the same line, whatever the formatting.

    Exact digits; or, for full numbers (10+ digits on both sides), the same last
    ten digits - carriers present one caller as +91..., 91..., 0091... or with a
    trunk prefix, and the last ten are the stable part. Short numbers
    (extensions) must match exactly.
    """
    da, db = _digits(a), _digits(b)
    if not da or not db:
        return False
    if da == db:
        return True
    if len(da) >= 10 and len(db) >= 10:
        return da[-10:] == db[-10:]
    return False


def is_priority_caller(forwarding, caller):
    """True when `caller` is on this person's priority list and the list is on."""
    try:
        block = _obj(_obj(forwarding).get("priority_callers"))
        if block.get("enabled") is not True:
            return False
        entries = block.get("list")
        if not isinstance(entries, list) or not entries or not _digits(caller):
            return False
        for entry in entries:
            number = entry.get("number") if isinstance(entry, dict) else entry
            if _same_number(number, caller):
                return True
        return False
    except Exception:
        return False


def _minutes(value):
    """'HH:MM' -> minutes after midnight, or None."""
    try:
        text = str(value or "").strip()
        hh, mm = text.split(":", 1)
        h, m = int(hh), int(mm[:2])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return None


def _person_timezone(settings):
    """The person's own timezone from Preferences > Regional, or None."""
    regional = _obj(_obj(_obj(settings).get("operational_hours")).get("regional"))
    tz = regional.get("timezone")
    name = str((_obj(tz).get("value") if isinstance(tz, dict) else tz) or "").strip()
    if not name or ZoneInfo is None:
        return None
    try:
        return ZoneInfo(name)
    except Exception:
        return None


def dnd_schedule_active(forwarding, settings, now_utc=None):
    """True when the person's Do Not Disturb schedule is in force right now.

    Days name the day a period STARTS: Mon 18:00 -> 08:00 covers Monday evening
    and the small hours of Tuesday. Judged in the person's own timezone; no
    timezone means we cannot know, and the answer is False.
    """
    try:
        block = _obj(_obj(forwarding).get("dnd_schedule"))
        if block.get("enabled") is not True:
            return False
        days = [d for d in (block.get("days") or []) if d in DAYS]
        start, end = _minutes(block.get("start")), _minutes(block.get("end"))
        if not days or start is None or end is None or start == end:
            return False
        tz = _person_timezone(settings)
        if tz is None:
            return False
        now = now_utc or datetime.datetime.now(datetime.timezone.utc)
        if now.tzinfo is None:
            now = now.replace(tzinfo=datetime.timezone.utc)
        local = now.astimezone(tz)
        minute = local.hour * 60 + local.minute
        today = DAYS[local.weekday()]
        yesterday = DAYS[(local.weekday() - 1) % 7]
        if start < end:
            return today in days and start <= minute < end
        # Overnight: tonight's period, or the tail of last night's.
        return (today in days and minute >= start) or (yesterday in days and minute < end)
    except Exception:
        return False
