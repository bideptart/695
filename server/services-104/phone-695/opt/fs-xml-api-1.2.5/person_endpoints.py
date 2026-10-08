"""Which of a person's devices ring on a direct call, in what order, for how
long - read from the rows the My Phone / Call Rules screens already save.

Pure: no database, no switch. dialplan_service.py hands in the person's stored
`call_forwarding` block and gets back a plan it can render into one bridge.

What the screen stores (call_forwarding.incoming_calls):

    type            "simultaneously" (all at once) or "sequential" (in order)
    device_options  rows in the order the person dragged them:
                    {type: web|mobile|pstn, status: on/off, value: extension,
                     timeout: seconds, name, label, isDefault}

Until today the switch read one thing out of that - the longest timeout - and
dialled a fixed pair, browser plus desk phone. These rules read all of it.

The rules, in the order they matter:

1. Nothing stored, or nothing stored for this person, means TODAY'S behaviour
   exactly: browser and desk phone together for the company ring time. Nobody
   sees a change until they touch their own screen.
2. A row that is switched off does not ring. Order is the row order.
3. A person saved before the screen listed desk phones has no "desk" row.
   Then the desk phone rides with the browser row: same ring time, placed
   right after it, and switched ON regardless of the browser's switch - a
   person who turns the browser off wants the desk phone to ring, not
   silence. Once "desk" rows exist (one per phone, from 8 Sep 2026) they take
   over. Every desk phone of a person registers as the same SIP user, so the
   switch dials ONE desk leg: it sits where the first switched-on desk row
   sits and rings for the longest of their times. All desk rows off means no
   desk leg.
   From 8 Sep 2026 each handset has a SIP login of its own ("1000_p1") and a
   desk row carries it as `login`; such a row becomes its own leg
   (user/1000_p1@realm), so one phone can be off while another rings. Rows
   without a login keep the old shared desk leg. The router expands that
   leg into one leg per handset login (render_bridge's `logins`), because
   the directory's own fan-out for the bare login is only honoured when the
   user/ leg stands alone in a bridge: inside a browser-plus-desk bridge
   FreeSWITCH dials it "no-block" and keeps the first element only, the bare
   login, which no handset registers any more (proved 9 Sep 2026: colleague
   calls never reached a desk phone in either direction).
4. A pstn row is an outside number - the person's mobile, usually. Switched
   on and carrying a usable number (7 to 15 digits) it becomes a carrier leg
   that the switch dials with a press-1 confirmation, so a mobile network's
   voicemail can never answer on the person's behalf (from 8 Sep 2026). The
   dial string itself is the router's business: render_bridge takes an
   `external(number, seconds)` callback and skips the leg when none is given.
   A pstn row without a number, and any mobile-app row, are recorded as
   `skipped`: nothing registers as a mobile endpoint on this switch today.
   The confirmation needs time of its own: the switch keeps counting the
   leg's timer while the prompt plays (proved 8 Sep: a mobile answered at
   19.6 s on a 20 s leg was cut off one second later). So an outside leg gets
   CONFIRM_SECONDS on top of its ring time, and so does the call's total and
   the company ceiling, for that leg only.
5. Rows for a colleague's extension (value != this person) are not this
   person's devices and are ignored here.
6. Ring times: each leg keeps its own, held to RING_SECONDS_MIN..MAX. All at
   once: the call lasts as long as the longest leg. In order: the legs add up.
   Either way the company ring time is the ceiling - the owner's decision, so
   that four devices at thirty seconds cannot turn into two minutes of
   ringing.
7. Every device switched off is a decision, not an error: the plan carries no
   legs and the caller goes to the person's after-ring rule (voicemail by
   default), the same way Do not disturb does.
"""

RING_SECONDS_MIN = 5
RING_SECONDS_MAX = 120

MODE_ALL = "all"
MODE_ORDER = "order"

# Per-leg bridge options. The desk-phone leg carries an explicit codec list:
# a browser caller already on opus would otherwise be passed through as an
# opus-only offer, which a desk phone refuses (488). See 8 Sep 2026 notes.
_WEB_OPTS = "suppress_cng=true"
# rtp_secure_media=optional: the switch offers SRTP to the handset and takes
# plain RTP from one that cannot do it. Without it FreeSWITCH never offers
# encryption on a leg it originates (its outbound default is "forbidden"), so
# a phone provisioned for TLS/SRTP would still take every INCOMING call in the
# clear. The SPA900 phones, which have no SRTP, simply answer plain. 9 Sep 2026.
_DESK_OPTS = "suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional"

# Extra seconds an outside leg gets for the person to hear "to accept, press
# one" and press it, after their phone has answered.
CONFIRM_SECONDS = 12

# Device types the screen writes today, and the two it does not yet.
KIND_WEB, KIND_DESK, KIND_MOBILE, KIND_PSTN = "web", "desk", "mobile", "pstn"
_DIALLED_NOW = (KIND_WEB, KIND_DESK)


def _clamp_seconds(value, fallback):
    try:
        seconds = int(str(value).strip())
    except (TypeError, ValueError):
        return fallback
    if RING_SECONDS_MIN <= seconds <= RING_SECONDS_MAX:
        return seconds
    return fallback


def outside_number(value):
    """Digits only, 7 to 15 of them, or "". A leading + is dropped; spaces,
    dashes and brackets are ignored. Anything shorter or longer is not a
    number the carrier can dial, so it is treated as not set."""
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    return digits if 7 <= len(digits) <= 15 else ""


def _own_rows(incoming, own_ext):
    rows = incoming.get("device_options") if isinstance(incoming, dict) else None
    if not isinstance(rows, list):
        return []
    out = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        if str(row.get("value") or "").strip() != str(own_ext):
            continue  # a colleague's device, rule 5
        kind = str(row.get("type") or "").strip().lower()
        if not kind:
            continue
        out.append(row)
    return out


def _default_plan(company_seconds):
    seconds = _clamp_seconds(company_seconds, RING_SECONDS_MAX)
    return {
        "source": "default",
        "mode": MODE_ALL,
        "legs": [
            {"kind": KIND_WEB, "seconds": seconds},
            {"kind": KIND_DESK, "seconds": seconds},
        ],
        "ring_seconds": seconds,
        "skipped": [],
        "all_off": False,
    }


def person_endpoints(forwarding, own_ext, company_seconds):
    """The ring plan for one person. Never raises on bad data: anything
    unreadable falls back to the default plan (rule 1)."""
    company = _clamp_seconds(company_seconds, RING_SECONDS_MAX)
    try:
        incoming = forwarding.get("incoming_calls") if isinstance(forwarding, dict) else None
        incoming = incoming if isinstance(incoming, dict) else {}
        rows = _own_rows(incoming, own_ext)
    except Exception:
        return _default_plan(company)
    if not rows:
        return _default_plan(company)

    mode = MODE_ORDER if str(incoming.get("type") or "").strip().lower() == "sequential" else MODE_ALL

    legs, skipped = [], []
    has_desk_row = any(str(r.get("type") or "").lower() == KIND_DESK for r in rows)
    web_seen = False
    desk_leg = None  # rule 3b: every desk phone registers as the same SIP user,
    #                  so the switch dials one desk leg; it takes the place of the
    #                  first desk row that is on, and the longest of their times.
    for row in rows:
        kind = str(row.get("type") or "").strip().lower()
        on = bool(row.get("status"))
        seconds = _clamp_seconds(row.get("timeout"), company)
        if kind == KIND_WEB:
            web_seen = True
            if on:
                legs.append({"kind": KIND_WEB, "seconds": seconds})
            if not has_desk_row:
                legs.append({"kind": KIND_DESK, "seconds": seconds})  # rule 3
            continue
        if kind == KIND_DESK:
            login = str(row.get("login") or "").strip()
            if on and login:
                legs.append({"kind": KIND_DESK, "seconds": seconds, "login": login})
            elif on:
                if desk_leg is None:
                    desk_leg = {"kind": KIND_DESK, "seconds": seconds}
                    legs.append(desk_leg)
                else:
                    desk_leg["seconds"] = max(desk_leg["seconds"], seconds)
            continue
        if kind == KIND_PSTN:
            number = outside_number(row.get("number"))
            if on and number:
                legs.append({"kind": KIND_PSTN, "seconds": seconds, "number": number,
                             "confirm": CONFIRM_SECONDS})
            elif on:
                skipped.append("pstn (no number)")
            continue
        if kind == KIND_MOBILE:
            if on:
                skipped.append(kind)  # rule 4
            continue
        # unknown kind: recorded, ignored
    if not web_seen and not has_desk_row:
        # rows exist (mobile/pstn only) but no browser row: the two devices
        # that can ring today still ring, as they always have.
        legs.insert(0, {"kind": KIND_DESK, "seconds": company})
        legs.insert(0, {"kind": KIND_WEB, "seconds": company})

    if not legs:
        return {"source": "rows", "mode": mode, "legs": [], "ring_seconds": 0,
                "skipped": skipped, "all_off": True}

    span = lambda l: l["seconds"] + l.get("confirm", 0)
    ceiling = company + (CONFIRM_SECONDS if any(l["kind"] == KIND_PSTN for l in legs) else 0)
    if mode == MODE_ORDER:
        total = min(sum(span(l) for l in legs), ceiling)
    else:
        total = min(max(span(l) for l in legs), ceiling)
    return {"source": "rows", "mode": mode, "legs": legs, "ring_seconds": total,
            "skipped": skipped, "all_off": False}


def render_bridge(plan, own_ext, domain, external=None, logins=None):
    """The FreeSWITCH bridge string for a plan, or "" when nothing rings.

    All at once uses ",", in order uses "|". A leg only carries leg_timeout
    when it differs from the call's own ceiling, so the default plan renders
    byte-for-byte as the bridge the switch has always used.

    `external(number, seconds)` renders an outside-number leg (carrier, press-1
    confirmation, billing headers) and is the router's to supply; without it,
    or when it returns nothing, that leg is left out.

    `logins` are the SIP logins of the person's handsets ("1000_p1", ...),
    also the router's to supply. A desk leg that names no login of its own
    becomes one leg per handset login, all with the same options and ring
    time; with no logins known it stays the bare user/<ext> leg (rule 3)."""
    legs = plan.get("legs") or []
    if not legs:
        return ""
    total = int(plan.get("ring_seconds") or 0)
    sep = "|" if plan.get("mode") == MODE_ORDER else ","
    parts = []
    # A desk leg with no handset login can only be the bare user/<ext>, which
    # nothing registers, and as one leg of a forked bridge it also collapses the
    # browser leg's contact fan-out. Held back here; rendered after the loop only
    # if nothing else would have rendered at all.
    bare_desk = None
    for leg in legs:
        if leg["kind"] == KIND_PSTN:
            rendered = external(leg["number"], leg["seconds"] + leg.get("confirm", 0)) if external else None
            if rendered:
                parts.append(rendered)
            continue
        opts = _DESK_OPTS if leg["kind"] == KIND_DESK else _WEB_OPTS
        if leg["seconds"] != total or sep == "|":
            opts = "%s,leg_timeout=%d" % (opts, leg["seconds"])
        if leg["kind"] == KIND_DESK and leg.get("login"):
            targets = [leg["login"]]
        elif leg["kind"] == KIND_DESK:
            targets = [str(l) for l in (logins or []) if str(l or "").strip()]
            if not targets:
                if bare_desk is None:
                    bare_desk = "[%s]user/%s@%s" % (opts, own_ext, domain)
                continue
        else:
            targets = ["%s_web" % own_ext]
        for target in targets:
            parts.append("[%s]user/%s@%s" % (opts, target, domain))
    if not parts and bare_desk:
        # It was the only leg after all. Standing alone it is exactly what the
        # switch has always dialled, and the directory's fan-out is honoured.
        parts.append(bare_desk)
    return sep.join(parts)


def describe(plan):
    """One short line for the log."""
    if plan.get("all_off"):
        return "all devices switched off"
    legs = "+".join("%s:%ds" % (l["kind"] + ("(" + (l.get("login") or l["number"][-4:]) + ")" if (l.get("number") or l.get("login")) else ""), l["seconds"])
                    for l in plan.get("legs") or [])
    text = "%s %s %s total=%ds" % (plan.get("source"), plan.get("mode"), legs, plan.get("ring_seconds", 0))
    if plan.get("skipped"):
        text += " skipped=" + ",".join(plan["skipped"])
    return text
