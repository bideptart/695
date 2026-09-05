"""Make the rotating strategies actually rotate.

THE BUG. "Round robin" always rang the first agent, exactly like "top to
bottom". So did "longest idle" and "fewest calls". Three different settings,
one behaviour.

WHY. order_agents() sorts on the figure that defines each strategy:

    round-robin   -> last_offered_call
    longest-idle  -> last_bridge_end
    fewest-calls  -> calls_answered

and every one of those is zero for every agent on the live system. When the
sort key ties, the tie-break is tier_key - the configured order - so all three
strategies quietly collapse into top-down and the first agent takes everything.

last_offered_call was written in exactly one place: the `no-answer` report.
Nothing recorded that somebody had been OFFERED a call, so an agent who
answered was never marked as having had their turn, and came straight back to
the top of the rotation.

THE FIX. Write it down at the moment the decision is actually made. This
service is what chooses who rings, so it is the one component that always
knows - no event has to arrive from the switch, and nothing can be missed.

Only for the sequential strategies. When everyone rings together there is no
turn-taking to record.

Stamped once per agent per call, not on every poll: the switch asks this
question every couple of seconds for a waiting caller, and re-stamping would
keep pushing the ringing agent to the back of a queue they have not finished
being offered yet.

NOT FIXED HERE: longest-idle and fewest-calls need last_bridge_end and
calls_answered, which come from the switch's call-start/call-end reports.
Those never arrive - the esl-manager call site that would send them is
commented out - so those two strategies still behave as top-down. That is a
separate fault in a different service.
"""

import io
import sys

TARGET_DEFAULT = "/opt/queue-agent-service/queue_agent_service.py"

OLD = '''        if not decision["rings_together"] and chosen:
            remember_offer(call_uuid, [chosen[0].get("name")], started)
'''

NEW = '''        if not decision["rings_together"] and chosen:
            offered_name = chosen[0].get("name")
            # Whether this is a NEW offer, or the same caller polling again for
            # the agent who is already ringing. Checked before remember_offer,
            # because that is what records it.
            is_new_offer = bool(offered_name) and offered_name not in (entry.get("tried") or {})
            remember_offer(call_uuid, [offered_name], started)

            # Rotation is only possible if taking a turn is written down. Without
            # this, round-robin sorts every agent on a last_offered_call of 0,
            # ties, falls back to the configured order, and rings the first
            # person every time - which is top-down wearing a different name.
            if is_new_offer:
                try:
                    update_agent(
                        offered_name,
                        str((queue or {}).get("_id") or queue_key or ""),
                        {"last_offered_call": now},
                    )
                    # The roster is cached for a couple of seconds. Left alone,
                    # the very next poll would sort on the figure this just
                    # replaced and could pick the same person again.
                    with _cache_lock:
                        _agent_cache.clear()
                except Exception as e:
                    # Never worth failing a routing decision over. The caller is
                    # on hold; a missed stamp costs one turn of the rotation.
                    log("warn", "could not record the offer", agent=offered_name, error=str(e))
'''


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8").read()

    if "could not record the offer" in text:
        raise SystemExit("already applied")

    if text.count(OLD) != 1:
        raise SystemExit("offer anchor matched %d times, expected 1" % text.count(OLD))

    for needed in ("def update_agent(", "_agent_cache", "_cache_lock"):
        if needed not in text:
            raise SystemExit("expected %r in the file" % needed)

    io.open(target, "w", encoding="utf-8").write(text.replace(OLD, NEW))
    print("patched %s" % target)


if __name__ == "__main__":
    main()
