#!/usr/bin/env python3
"""CC-1 (part 3 of 3) - stop the CDR merge throwing away the queue agent.

THE DEFECT

`queue_fields()` gets this right and says so in its own comment:

    # extension means "which of our people was on this call". On the
    # caller's leg it was being filled with the caller's own number, so an
    # abandoned queue call counted an outside caller as one of the agents.
    # Only an agent who actually picked up belongs here.
    "extension": cut(agent, 16),

That value survives on a SOLO row. It does not survive a merge. `merge_fields()`
ends with:

    extension = (user["caller_id_number"] or "").replace("_web", "") or None

which is right for a direct call and wrong for a queue call: the queue bridges
to the agent presenting the CALLER's id, so the merged row is filed against the
caller's number and the agent who actually took the call disappears.

MEASURED ON 181 (104.194.8.181, hostname reliablesite), 1-19 Sep, every tenant:

    answered inbound QUEUE rows where extension = caller_id_number : 141 (11,519s)
    answered inbound QUEUE rows where extension is somebody else    :  37 ( 3,160s)

  Control that the same query can tell the difference: answered inbound
  EXTENSION rows come back as 80 "ext=other" and 3 "ext=dest", i.e. the
  comparison is doing real work and is not simply labelling everything
  "ext=caller".

  Control that the data is recoverable: of the 12 answered queue calls in
  tenant mcm_1789455782231 on 18 Sep, all 12 carry `agent_extension` AND
  `cc_agent` in their archived CDR XML, on BOTH legs (checked on the pair
  a_d524e47e-3a80-4e17-91d8-e70d293cd9b5.cdr.xml and
  efb9fd15-fae8-4a02-9c54-ffcab4fd664a.cdr.xml, both = 1000). The fact was
  never missing; the merge discarded it.

WHY THIS BLOCKS CC-1

campaign-api's agent-day report can only attribute a call to a person through
that `extension` column. Add `call_history` to the report without this, and 79%
of answered queue talk time is attributed to an outside caller - which is to
say, to nobody - and a queue agent's occupancy stays near zero. This is the
part that actually makes the headline number right.

THE FIX

Prefer the agent the queue already identified, exactly as `campaign_merge_fields`
already does for the dialler one function earlier:

    for candidate in (other.get("_agent_extension"), other.get("caller_id_number"), ...)

Only for a leg the ingest itself typed as QUEUE. Every other call keeps the
existing rule byte for byte.

SCOPE, AND WHAT IT DOES NOT DO

  * Forward-looking only. Rows already written keep the caller's number until
    somebody runs `backfill_queue_attribution.py --apply`, which already exists
    in this directory, already lists `extension` in its FIELDS, and already
    says it "corrects ... the agent on rows that were left with the caller's
    number". That is a WRITE to live customer history and needs the owner's
    approval on its own. The CDR archive on 181 holds 19,669 processed files
    back to 29 August, so the repair is possible for that whole window.
  * `is_missed`, `waitsec`, `forward_*` and every other column are untouched.
  * This changes an offline ingest run by a timer. It is not on the call path;
    nothing about routing, audio or billing moves.

USAGE

    python3 patch_queue_agent_extension.py [--check] [/opt/cdr-ingest.py]

Idempotent: marker checked first, anchors asserted to appear exactly once, a
second run prints ALREADY APPLIED with an unchanged md5. Backs up in the same
operation that rewrites.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_QUEUE_AGENT_EXTENSION_V1"

TARGET = "/opt/cdr-ingest.py"

ANCHOR = '    extension = (user["caller_id_number"] or "").replace("_web", "") or None\n'

REPLACEMENT = ANCHOR + '''    # ''' + MARKER + '''
    # ...unless this is a queue call. The line above takes the extension from
    # the user leg's own caller id, which is correct for a direct call and
    # wrong for a queue one: the queue bridges to the agent presenting the
    # CALLER's id, so the merged row named the caller and lost the agent.
    # Measured on 181 for 1-19 Sep, 141 of 178 answered inbound QUEUE rows
    # (11,519 of 14,679 talk seconds) had extension = caller_id_number.
    # queue_fields() already put the right value on whichever leg entered the
    # queue, and both legs carry agent_extension / cc_agent, so prefer those -
    # the same order of preference campaign_merge_fields() already uses for a
    # dialler pair. Everything that is not a queue call is untouched.
    _queued_leg = (carrier if carrier.get("forward_type") == "QUEUE"
                   else (user if user.get("forward_type") == "QUEUE" else None))
    if _queued_leg is not None:
        for _candidate in (_queued_leg.get("extension"),
                           carrier.get("_agent_extension"),
                           user.get("_agent_extension")):
            _candidate = re.sub(r"_web$|_hw$", "", str(_candidate or "")).split("@")[0].strip()
            if re.match(r"^\\d{2,7}$", _candidate):
                extension = _candidate
                break
'''

REQUIRED_SYMBOLS = {
    "def merge_fields(carrier, user):": "the merge whose extension rule is being narrowed",
    "def queue_fields(g):": "the reader that already identifies the queue agent",
    'row["_agent_extension"] = g("agent_extension") or g("cc_agent")':
        "the per-leg agent extension this fix prefers - it must already be parsed",
    "def campaign_merge_fields(carrier, user):":
        "the dialler merge whose preference order this copies",
    "^import re|^import re$": None,  # replaced below; kept out of the loop
}
REQUIRED_SYMBOLS.pop("^import re|^import re$")


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    path = pathlib.Path(args[0] if args else TARGET)
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))
    if "import re" not in source:
        raise SystemExit("ABORT: the module does not import re; the fix needs it")

    n = source.count(ANCHOR)
    if n != 1:
        raise SystemExit(
            "ABORT: expected the merge_fields extension rule exactly once, found %d - "
            "the file has drifted; re-read it before patching" % n
        )

    # The one thing this must not do is change a non-queue call. Count the
    # other places `extension` is decided and require them to stay put.
    guards = {
        '"extension": cut(agent, 16),': source.count('"extension": cut(agent, 16),'),
        '"extension": cut(agent, 16) if bridged else None,':
            source.count('"extension": cut(agent, 16) if bridged else None,'),
        '"extension": cut(caller_id_number, 16),':
            source.count('"extension": cut(caller_id_number, 16),'),
    }

    patched = source.replace(ANCHOR, REPLACEMENT, 1)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    if patched.count(MARKER) != 1:
        raise SystemExit("ABORT: the marker must appear exactly once")
    for needle, before in guards.items():
        if patched.count(needle) != before:
            raise SystemExit("ABORT: this patch moved %r and it must not" % needle)

    compile(patched, str(path), "exec")  # syntax, before anything is written

    if check_only:
        print("CHECK ONLY: anchor found once, the patch fits and compiles. Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-queueagentext-" + stamp)
    shutil.copy2(str(path), str(backup))
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: python3 -m py_compile %s, then the next timer run picks it up." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
