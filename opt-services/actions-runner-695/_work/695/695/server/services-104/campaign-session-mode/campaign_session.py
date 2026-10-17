"""MCM_CAMPAIGN_SESSION_MODE_V1 (17 Oct 2026) - the Protected campaign session.

An agent who joins a campaign in "Protected" mode does not want customers
ringing their OWN number while they work the campaign: those callers go to
the agent's own voicemail until the session ends. The portal writes the
session onto the agent's own users.call_forwarding record through default-api
(POST /api/user/campaign-session):

    call_forwarding.campaign_session = {
        "mode": "protected", "campaign_id": "<id>",
        "until": <epoch seconds, now + 900>, "set_at": <epoch seconds>}

and repeats it every 5 minutes while the session lasts, so a browser that is
closed without saying goodbye stops protecting the agent by itself within
15 minutes. "off" removes the key.

This module only judges the stored block. Anything that is not exactly a
current Protected session - a missing key, a string, a wrong mode, a
non-numeric or expired `until`, or an `until` further ahead than any real
heartbeat writes - is "not protected": garbage never sends a call to
voicemail. Installed next to dialplan_service.py, which asks it from
person_call_plan.
"""
import math
import time

MARK = "MCM_CAMPAIGN_SESSION_MODE_V1"

# The gateway writes until = now + WINDOW_SECONDS. A value further ahead than
# this was not written by it (another screen saving call_forwarding wholesale,
# a hand edit): not trusted, so it can never pin somebody to voicemail.
WINDOW_SECONDS = 900
MAX_AHEAD_SECONDS = 3600


def protected_session_active(forwarding, now=None):
    """True only while `forwarding` carries a current Protected session."""
    try:
        if not isinstance(forwarding, dict):
            return False
        session = forwarding.get("campaign_session")
        if not isinstance(session, dict):
            return False
        if session.get("mode") != "protected":
            return False
        until = session.get("until")
        if isinstance(until, bool) or not isinstance(until, (int, float)):
            return False
        if not math.isfinite(until):
            return False
        if now is None:
            now = time.time()
        if until <= now:
            return False
        if until - now > MAX_AHEAD_SECONDS:
            return False
        return True
    except Exception:
        return False
