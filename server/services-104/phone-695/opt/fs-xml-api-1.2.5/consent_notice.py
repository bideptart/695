"""When the recording notice may be skipped: the two-party-consent rule.

The recording notice ("your call may be recorded...") plays on every recorded
call. Companies in the US may prefer to play it only to callers from states
whose law requires every party's consent, and skip it for callers from
one-party-consent states. The reference products offer exactly that choice for
INBOUND calls, decided by the caller's area code, and treat a blocked, unknown
or non-US caller as two-party (the notice plays). This module is that rule and
nothing else; dialplan_service.py asks it one question per recorded call.

The default is unchanged behaviour: scope "all" plays the notice as before.
The area-code list is the reference product's published list of all-party
consent states (14 Sep 2026) and is a convenience, not legal advice - the
company chooses to turn the skip on.
"""
import re

# States whose law requires all parties' consent, by area code (reference list).
ALL_PARTY_AREA_CODES = frozenset(
    # California
    "209 213 279 310 323 341 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 "
    "707 714 747 760 805 818 820 831 840 858 909 916 925 949 951 "
    # Connecticut
    "203 475 860 959 "
    # Delaware
    "302 "
    # Florida
    "239 305 321 352 386 407 448 561 656 689 727 754 772 786 813 850 863 904 941 954 "
    # Illinois
    "217 309 312 630 331 618 708 773 815 779 847 224 872 "
    # Maryland
    "240 301 410 443 667 "
    # Massachusetts
    "339 351 508 617 774 781 857 978 413 "
    # Michigan
    "231 248 269 313 517 586 616 734 810 906 947 989 "
    # Montana
    "406 "
    # Nevada
    "702 725 775 "
    # New Hampshire
    "603 "
    # Pennsylvania
    "215 223 267 272 412 445 484 570 582 610 717 724 814 878 "
    # Washington
    "206 253 360 425 509 564".split()
)

SCOPE_ALL = "all"
SCOPE_TWO_PARTY = "two_party_only"


def us_area_code(number):
    """The 3-digit US area code of a caller number, or None when the number is
    not recognisably a US number: blocked/anonymous, too short, international,
    or a 10/11-digit string that does not look like NANP (area code 2-9)."""
    digits = re.sub(r"\D", "", str(number or ""))
    if len(digits) == 11 and digits[0] == "1":
        digits = digits[1:]
    if len(digits) != 10:
        return None
    if digits[0] < "2" or digits[3] < "2":
        return None
    return digits[:3]


def notice_scope(recording):
    """'two_party_only' only when the company stored exactly that; anything
    else - absent, misspelt, unreadable - is 'all', the behaviour before this."""
    try:
        value = str((recording or {}).get("announcement_scope") or "").strip().lower()
    except Exception:
        return SCOPE_ALL
    return SCOPE_TWO_PARTY if value == SCOPE_TWO_PARTY else SCOPE_ALL


def should_play_notice(scope, direction, caller_number):
    """(play?, why). Outbound calls always play - the rule is inbound-only, as
    in the reference. Unknown callers play - the safe failure is the notice."""
    if str(direction or "inbound") != "inbound":
        return True, "outbound"
    if notice_scope({"announcement_scope": scope}) != SCOPE_TWO_PARTY:
        return True, "scope all"
    code = us_area_code(caller_number)
    if code is None:
        return True, "caller unknown or non-US, treated as two-party"
    if code in ALL_PARTY_AREA_CODES:
        return True, "all-party consent state (area code %s)" % code
    return False, "one-party consent state (area code %s)" % code
