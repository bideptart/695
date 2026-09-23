"""Two decisions for a server-dialled campaign leg that has just been answered.

Both exist because of one measurement, taken off the switch's own log on
15 September 2026 across 49 campaign calls that reached an agent. Median time
from the customer saying hello to an agent actually being on the line: 9.70 s,
minimum 5.26 s, and not one call under 2 s - against a rule (the campaign's own
`compliance_abandon_seconds`, default 2) that says 2 s is the limit. The 9.70 s
broke down as:

    customer answer -> answering-machine verdict   3.50 s
    ... -> queue script                            0.02 s
    ... -> a free agent found                      0.14 s
    ... -> the agent's phone actually rung         1.20 s   <- fixed here
    ... -> the phone starts ringing                0.30 s
    ... -> the phone answers                       3.80 s   <- fixed here

1. THE 1.20 s. The queue script had already found the agent and then slept
   `cc_initial_waiting_media_ms` (default 1200) priming hold music before it
   would place the call. That priming is worth having for somebody who rang
   IN and is about to wait in a queue. It is not worth having for somebody
   the dialer rang OUT to, who has been on an answered leg for three and a
   half seconds already (the machine detector spent them listening to that
   leg's audio, so media is demonstrably flowing) and whose agent is about to
   be rung inside a second. So campaign legs prime for 0 ms. Inbound queue
   callers are untouched and keep their 1200.

2. THE 3.80 s. Every campaign on the box carries
   `dialerSetting.auto_answering {enable: true, timeout: 2}` and it was inert:
   esl-manager put `sip_h_X-AutoAnswer` on the CUSTOMER's leg, and the router
   and the queue script between them had zero references to it, so the agent's
   leg went out as a plain ringing INVITE with no answer instruction of any
   kind. The browser client has always looked for an `X-AutoAnswer` header
   first; it was never sent, so the browser fell back to fetching the campaign
   over HTTP (~1.5 s) and then waiting the stored `timeout` (2 s) before
   picking up. This carries the flag from the customer's leg onto the channel,
   where the queue script puts it on the agent's leg.

Nothing here decides whether auto-answer is on: that is the campaign's
setting, already resolved by esl-manager onto the customer's leg. This only
stops it being dropped on the floor.
"""

# The window is not a delay. The agent's phone answers at once; this is how
# long the leg may already have been ringing before the workspace gives up
# answering for them and leaves it to the agent by hand. Kept in step with
# AUTO_ANSWER_RANGE in the website's src/lib/campaign-timers.ts.
AUTO_ANSWER_DEFAULT_SECONDS = 2
AUTO_ANSWER_MIN_SECONDS = 2
AUTO_ANSWER_MAX_SECONDS = 30

TRUTHY = ("1", "true", "yes", "on")


def _setting(record, key):
    """One value off the campaign's queue record settings, or None."""
    try:
        return ((record or {}).get("settings") or {}).get(key)
    except AttributeError:
        return None


def auto_answer_seconds(record):
    """The auto-answer window for this campaign, clamped.

    Read from the campaign queue's `settings.auto_answer_seconds` when
    campaign-api has copied the campaign's `auto_answering.timeout` there.
    It does not do that yet, so today every campaign gets the default of 2 -
    which is what all of them have stored anyway. Written this way so the
    number starts being honoured the day campaign-api copies it, with no
    second change here.
    """
    try:
        value = int(float(str(_setting(record, "auto_answer_seconds")).strip()))
    except (TypeError, ValueError, AttributeError):
        return AUTO_ANSWER_DEFAULT_SECONDS
    if value <= 0:
        return AUTO_ANSWER_DEFAULT_SECONDS
    return max(AUTO_ANSWER_MIN_SECONDS, min(AUTO_ANSWER_MAX_SECONDS, value))


def campaign_auto_answer_actions(params, record):
    """`cc_auto_answer` / `cc_auto_answer_seconds` for the queue script, or []
    when this campaign did not ask for automatic answer."""
    raw = str((params or {}).get("variable_sip_h_X-AutoAnswer") or "").strip().lower()
    if raw not in TRUTHY:
        return []
    return [
        {"application": "set", "data": "cc_auto_answer=true"},
        {"application": "set", "data": "cc_auto_answer_seconds=%d" % auto_answer_seconds(record)},
    ]


def campaign_initial_media_actions(record):
    """`cc_initial_waiting_media_ms` for the queue script.

    0 for a campaign leg. A queue saved with its own
    `settings.initial_waiting_media_ms` keeps that number, so the behaviour
    can be put back per campaign without touching this file again.
    """
    try:
        value = int(float(str(_setting(record, "initial_waiting_media_ms")).strip()))
    except (TypeError, ValueError, AttributeError):
        value = 0
    if value < 0:
        value = 0
    return [{"application": "set", "data": "cc_initial_waiting_media_ms=%d" % value}]
