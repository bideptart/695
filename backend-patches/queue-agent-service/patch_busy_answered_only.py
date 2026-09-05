"""Only count agents who have ANSWERED, not agents whose phone is ringing.

FOLLOW-UP TO patch_live_busy_agents.py, fixing a fault in it.

That patch asked FreeSWITCH which agents were on a call and skipped them. It
asked with `show channels`, which lists every channel - including the ones
that are still ringing and have not been answered.

Under Ring All that is badly wrong. Offering a call to three agents creates
three channels immediately. While those phones are ringing, all three agents
look "on a call", so a second caller arriving in that window is told nobody is
free and never rings anyone. The more agents a queue has, the wider the window
where the queue appears fully occupied while in fact nobody has picked up.

It also mis-handles the losing legs of a normal Ring All: when one agent
answers, the others' channels linger briefly in LOSE_RACE teardown and keep
those agents looking busy for a moment after they are free.

The fix is to count a channel only once it is genuinely up - ACTIVE or HELD.
RINGING and EARLY mean a phone is ringing, which is precisely the state an
agent should still be interruptible in... no: it means they have not answered,
so they remain eligible, and whichever agent picks up first wins the race the
way Ring All is meant to work.

A channel with no callstate at all is still counted, so that an unexpected
FreeSWITCH build cannot quietly disable the busy check entirely.
"""

import io
import sys

TARGET_DEFAULT = "/opt/queue-agent-service/queue_agent_service.py"

OLD = '''    names = set()
    try:
        data = json.loads(raw)
        for chan in (data.get("rows") or []):
            for field in ("name", "presence_id", "cid_num", "dest", "callee_num"):
                names |= _endpoint_keys(chan.get(field))
'''

NEW = '''    names = set()
    try:
        data = json.loads(raw)
        for chan in (data.get("rows") or []):
            # Answered only. A ringing phone is not a busy agent - under Ring
            # All every offered agent has a channel within milliseconds, and
            # counting those would tell the next caller that a queue full of
            # ringing, unanswered phones has nobody free.
            if not _channel_is_answered(chan):
                continue
            for field in ("name", "presence_id", "cid_num", "dest", "callee_num"):
                names |= _endpoint_keys(chan.get(field))
'''

HELPER_ANCHOR = '''def busy_agent_names(now=None):'''

HELPER = '''# Channel states that mean somebody is actually on a call. RINGING and EARLY
# are deliberately absent: those are phones ringing, not conversations.
ANSWERED_CALL_STATES = ("active", "held")


def _channel_is_answered(chan):
    """True when this channel is a call in progress rather than one ringing.

    A channel with no state at all is treated as answered: an unfamiliar
    FreeSWITCH build must not silently switch the busy check off and bring back
    the original bug of ringing agents who are mid-conversation.
    """
    state = str(chan.get("callstate") or "").strip().lower()
    if not state:
        return True
    return state in ANSWERED_CALL_STATES


'''


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8").read()

    if "_channel_is_answered" in text:
        raise SystemExit("already applied - _channel_is_answered is present")

    if text.count(OLD) != 1:
        raise SystemExit("channel loop matched %d times, expected 1" % text.count(OLD))
    if text.count(HELPER_ANCHOR) != 1:
        raise SystemExit("busy_agent_names anchor matched %d times, expected 1"
                         % text.count(HELPER_ANCHOR))

    text = text.replace(HELPER_ANCHOR, HELPER + HELPER_ANCHOR)
    text = text.replace(OLD, NEW)

    io.open(target, "w", encoding="utf-8").write(text)
    print("patched %s" % target)


if __name__ == "__main__":
    main()
