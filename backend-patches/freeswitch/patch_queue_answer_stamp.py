"""Make talk time and answered-call counts real.

Two of the queue's ring strategies sort on figures that were never written:

    agent-with-least-talk-time  -> agents.talk_time     (0 on all 114 agents)
    agent-with-fewest-calls     -> agents.calls_answered (0 on 106 of 114)

When every agent ties on zero the sort falls through to its tie-break, the
configured order - so both settings quietly behaved exactly like top-down.

TWO CAUSES, BOTH FIXED HERE.

talk_seconds_now() read `bridge_epoch`. That is a real FreeSWITCH variable, but
it is written as the channel tears down; by the time the queue script looked it
was empty, so every handled report went out as talk=0s. It now prefers
`cc_bridge_answer_epoch`, stamped at the actual moment of answer, and keeps
bridge_epoch as a fallback. If neither is present it still returns 0 - a
missing measurement must stay visibly missing rather than become a
plausible-looking wrong number.

`call-start` had never been sent even once in fourteen days, so calls_answered
could not move. It is now reported at the moment of answer.

Neither could be done from the queue script itself: session:execute("bridge")
blocks until the call is over, so when it regains control the answer moment has
long passed. Both are hung off api_on_answer on the agent's leg, which runs
cc_answer_stamp.lua at exactly the right instant.

Depends on patch_curl_supports_post.py - without it the call-start POST goes out
as an empty GET and is discarded.
"""

import io
import sys

TARGET_DEFAULT = "/etc/freeswitch/scripts/callcenter-queue.lua"

# ---- 1. prefer the stamp taken at the moment of answer ---------------------

OLD_TALK = '''local function talk_seconds_now()
  local joined = tonumber(session:getVariable("bridge_epoch")) or 0
  if joined <= 0 then
    return 0
  end'''

NEW_TALK = '''local function talk_seconds_now()
  -- cc_bridge_answer_epoch is stamped on this channel by cc_answer_stamp.lua
  -- the instant the agent answers. Preferred over bridge_epoch, which
  -- FreeSWITCH only writes while the channel is tearing down - by the time
  -- this is called it has been reliably empty, which is why every handled
  -- report carried talk=0s.
  local joined = tonumber(session:getVariable("cc_bridge_answer_epoch")) or 0
  if joined <= 0 then
    joined = tonumber(session:getVariable("bridge_epoch")) or 0
  end
  if joined <= 0 then
    -- Unknown, and it stays unknown. A guess here would quietly corrupt the
    -- ordering that "least talk time" depends on.
    return 0
  end'''

# ---- 2. run the stamp on the agent's leg when they pick up -----------------

OLD_HEADERS = '''  local queue_headers = string.format(
    "sip_h_X-ForwardType=QUEUE,sip_h_X-ForwardValue=%s,leg_timeout=%d",
    bridge_forward_value,
    leg_timeout
  )'''

NEW_HEADERS = '''  -- api_on_answer fires on THIS agent's leg the moment they pick up, which is
  -- the only point at which the answer time can be captured: the queue script
  -- is blocked inside bridge() until the call ends. Arguments are literal, so
  -- nothing depends on FreeSWITCH expanding ${...} at the right moment.
  -- Domain from the agent's own contact rather than queue_domain: that comes
  -- from the X-Domain SIP header and is empty on some paths, and a call-start
  -- with no domain names nobody and is discarded.
  local answer_domain = string.match(contact, "@([^@/]+)$") or tostring(queue_domain or "")

  local answer_hook = string.format(
    "api_on_answer='luarun /etc/freeswitch/scripts/cc_answer_stamp.lua %s %s %s %s'",
    tostring(caller_uuid or ""),
    tostring(agent_extension or ""),
    answer_domain,
    tostring(bridge_forward_value or "")
  )

  local queue_headers = string.format(
    "sip_h_X-ForwardType=QUEUE,sip_h_X-ForwardValue=%s,leg_timeout=%d,%s",
    bridge_forward_value,
    leg_timeout,
    answer_hook
  )'''


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8", errors="surrogateescape").read()

    if "cc_bridge_answer_epoch" in text:
        raise SystemExit("already applied")

    for old, label in ((OLD_TALK, "talk_seconds_now"), (OLD_HEADERS, "queue_headers")):
        if text.count(old) != 1:
            raise SystemExit("%s anchor matched %d times, expected 1" % (label, text.count(old)))

    text = text.replace(OLD_TALK, NEW_TALK)
    text = text.replace(OLD_HEADERS, NEW_HEADERS)

    io.open(target, "w", encoding="utf-8", errors="surrogateescape").write(text)
    print("patched %s" % target)


if __name__ == "__main__":
    main()
