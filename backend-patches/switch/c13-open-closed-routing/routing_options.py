"""C13: open and closed as two routing configurations, for the call router.

This module is the switch's half of `src/lib/routing-options.ts`. The two are
kept deliberately parallel so the "test as if it were 2am" preview on the screen
and the decision the switch makes at 2am cannot drift apart.

It deliberately does NOT contain a clock of its own. `business_hours_state` in
`dialplan_service.py` already owns every hours rule - holidays beating the
timetable, split periods, overnight ranges, and the rule that carries the
weight, that anything uncertain answers "unknown" and never diverts a call - so
that function is passed in. This module only answers "which of the two
configurations is in force, and what does it say to do".

Backward compatible by construction: an object with no `routing_options` gets
`configuration = None`, and every caller reads that as "behave exactly as the
platform does today".
"""

OPEN = "open"
CLOSED = "closed"
DEFAULT_RING_STRATEGY = "ring_all"
FIRST_ACTION_MENU = "MENU"
FIRST_ACTION_OPERATORS = "RING_OPERATORS"


def _object(value):
    return value if isinstance(value, dict) else {}


def _destination(value):
    """A routing target, or None. Both halves must be present to be usable."""
    node = _object(value)
    kind = str(node.get("type") or "").strip().upper()
    target = str(node.get("value") or "").strip()
    if not kind or not target:
        return None
    label = str(node.get("label") or node.get("name") or "").strip()
    return {"type": kind, "value": target, "label": label}


def _operators(value):
    """Extensions, which is what a bridge needs, from either shape the editors save."""
    if not isinstance(value, list):
        return []
    out = []
    for item in value:
        if isinstance(item, dict):
            raw = item.get("value", item.get("extension"))
        else:
            raw = item
        if raw is None:
            continue
        text = str(raw).strip()
        if text and text not in out:
            out.append(text)
    return out


def read_configuration(raw):
    """One half of routing_options, or None when nothing is configured for it."""
    node = _object(raw)
    if not node:
        return None
    menu = _destination(node.get("menu"))
    fallback = _destination(node.get("fallback"))
    operators = _operators(node.get("operators"))
    declared = str(node.get("first_action") or "").strip().upper()
    first = FIRST_ACTION_MENU if declared == FIRST_ACTION_MENU else FIRST_ACTION_OPERATORS

    if first == FIRST_ACTION_MENU and not menu and not fallback:
        return None
    if first == FIRST_ACTION_OPERATORS and not operators and not fallback:
        return None

    return {
        "first_action": first,
        "menu": menu,
        "operators": operators,
        "ring_strategy": str(node.get("ring_strategy") or "").strip() or DEFAULT_RING_STRATEGY,
        "fallback": fallback,
    }


def read_routing_options(raw):
    """The stored field, or None. None is what keeps today's behaviour."""
    node = _object(raw)
    if not node:
        return None
    open_config = read_configuration(node.get(OPEN))
    closed_config = read_configuration(node.get(CLOSED))
    if open_config is None and closed_config is None:
        return None
    follow = str(node.get("holidays_follow") or "").strip().lower()
    return {
        OPEN: open_config,
        CLOSED: closed_config,
        "holidays_follow": OPEN if follow == OPEN else CLOSED,
    }


def resolve_routing(object_type, object_id, hours, routing,
                    hours_state, holiday_of=None, override=None):
    """Which configuration is in force, and why.

    `hours_state(hours) -> "open"|"closed"|"unknown"` and the optional
    `holiday_of(hours) -> entry or None` are passed in so the clock rules stay
    in the one place that already owns them.

    Returns (state, reason, configuration, log_kwargs). `configuration` is None
    whenever this object has nothing configured for the state it is in, and the
    caller must then route the call exactly as it does today.
    """
    options = read_routing_options(routing)
    holiday = None

    if override in (OPEN, CLOSED):
        state, reason = override, "override"
    else:
        try:
            holiday = holiday_of(hours) if holiday_of else None
        except Exception:
            holiday = None
        if holiday:
            state = OPEN if (options or {}).get("holidays_follow") == OPEN else CLOSED
            reason = "holiday"
        else:
            try:
                judged = hours_state(hours)
            except Exception:
                judged = "unknown"
            # unknown never diverts: no hours set means always open.
            state = CLOSED if judged == CLOSED else OPEN
            reason = "hours"

    configuration = (options or {}).get(state)
    return state, reason, configuration, {
        "object": "%s:%s" % (object_type, object_id),
        "state": state,
        "reason": reason,
        "configured": configuration is not None,
    }


def log_line(object_type, object_id, state, reason):
    """The one line per decision the brief asks the generator to write."""
    return "routing-config resolved object=%s:%s state=%s reason=%s" % (
        object_type, object_id, state, reason)
