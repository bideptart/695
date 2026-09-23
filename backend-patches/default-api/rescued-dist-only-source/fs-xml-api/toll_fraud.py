"""What a stolen SIP password is allowed to cost.

Every control on the outbound path until now answered the question "is this
person permitted to call this country", and answered it from a list no company
has filled in - so the honest default, allow, was the only reading. That is
correct for ordinary countries and wrong for two things a stolen credential is
actually used for.

1. THE GLOBAL RANGES. +882, +883, +870 and their neighbours are not countries.
   They are satellite and "international network" ranges that pay the operator
   a share of what the call costs, which is the entire economics of toll fraud:
   the attacker owns the far end and bills the victim for reaching it. No
   ordinary business dials them, so refusing them by default takes nothing away
   from anybody, and a company that genuinely needs one can be allowed it.

2. HOW MANY AT ONCE. Fraud is not one expensive call, it is forty calls held
   open all weekend. Nothing counted outbound calls at all - the channel limit
   guards calls coming IN to a customer's numbers - so a single password could
   open as many carrier legs as the machine would carry. A ceiling on
   simultaneous international calls turns an unbounded loss into a bounded one.

Both are deliberately narrow. This module never decides that a country is
suspicious; it refuses ranges that are not countries, and it counts. Anything
broader belongs in the company's own allowed-country list, where a human has
made the decision.
"""

import re

# Ranges that are not a country. Each pays the terminating operator a share of
# the call charge, which is why fraud concentrates here. The names are the
# ITU's own. A company that needs one of these adds its prefix to the
# allowances below; nothing else unlocks them.
GLOBAL_RANGES = {
    "870": "Inmarsat satellite",
    "875": "maritime mobile satellite",
    "876": "maritime mobile satellite",
    "877": "maritime mobile satellite",
    "878": "universal personal telecommunications",
    "879": "national mobile satellite",
    "881": "global mobile satellite",
    "882": "international networks",
    "883": "international networks",
    "979": "international premium rate",
}

# The realm the outbound counters live under in mod_hash, alongside the inbound
# `company_channels`. Separate so one cannot exhaust the other.
INTERNATIONAL_REALM = "company_international"

# How many international calls one company may hold at once before the next is
# refused. Generous on purpose: this exists to bound a runaway, not to ration
# ordinary business, and a number low enough to argue about is a number that
# will block a real call one day. Raise it per company rather than lower it
# here. Campaign traffic is excluded by the caller, because a dialler is
# started by the server and is not reachable with a stolen handset password.
DEFAULT_INTERNATIONAL_LIMIT = 30

# Nothing legitimate reaches this. It stops a bad row turning into no limit.
MAX_INTERNATIONAL_LIMIT = 500


def digits(value):
    """The number as the carrier would see it: digits only, no + or spaces."""
    return re.sub(r"\D", "", str(value or ""))


def global_range_of(dest):
    """(prefix, what it is) when this number is in a non-country range, else
    None. The country code is read from the front of the number; a leading
    00 or 011 international prefix is stripped first, because a phone that
    dials 00882... means the same as +882..."""
    number = digits(dest)
    for trunk in ("011", "00"):
        if number.startswith(trunk) and len(number) > len(trunk) + 3:
            number = number[len(trunk):]
            break
    for prefix, what in GLOBAL_RANGES.items():
        if number.startswith(prefix):
            return prefix, what
    return None


def high_risk_refusal(dest, allowed_prefixes=None):
    """A reason to refuse this number, or None.

    `allowed_prefixes` is what this company has been permitted deliberately;
    anything in it is let through, so the block is a default rather than a
    rule nobody can undo.
    """
    found = global_range_of(dest)
    if not found:
        return None
    prefix, what = found
    allowed = {digits(p) for p in (allowed_prefixes or [])}
    if prefix in allowed:
        return None
    return "+%s is a %s range, blocked unless this company asks for it" % (prefix, what)


def international_allowance(configured):
    """The ceiling to apply, from the company's setting or the default.

    Unlike the inbound channel limit this never returns "do not limit": an
    unreadable setting falls back to the default rather than to unlimited,
    because the whole point here is that unlimited is the dangerous answer.
    Zero and negatives are treated as unset for the same reason - a limit of
    zero would silently stop every international call in the company.
    """
    try:
        value = int(str(configured).strip())
    except (TypeError, ValueError):
        return DEFAULT_INTERNATIONAL_LIMIT
    if value < 1:
        return DEFAULT_INTERNATIONAL_LIMIT
    return min(value, MAX_INTERNATIONAL_LIMIT)


def international_limit_actions(company_uuid, configured=None, busy="!USER_BUSY"):
    """The dialplan action that counts this international call against the
    company's ceiling. mod_hash releases the count when the channel hangs up,
    so nothing has to be tidied afterwards.

    An empty list when the company cannot be identified - a counter with no
    key would pool every customer together, which is worse than not counting.
    """
    uuid = str(company_uuid or "").strip()
    if not uuid or any(ch.isspace() for ch in uuid):
        return []
    allowance = international_allowance(configured)
    return [
        {
            "application": "limit",
            "data": "hash %s %s %d %s" % (INTERNATIONAL_REALM, uuid, allowance, busy),
        }
    ]
