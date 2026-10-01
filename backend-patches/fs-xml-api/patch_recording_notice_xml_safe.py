#!/usr/bin/env python3
"""FOLLOW-UP TO MCM_RECORDING_NOTICE_ASYNC: the colon breaks the call record.

THE DEFECT I INTRODUCED
-----------------------
S8-2 set the channel variable `nolocal:execute_on_answer`. FreeSWITCH writes
channel variables into the CDR **as XML tag names**, and a colon in a tag name is
an XML namespace prefix. `nolocal:` is not a declared namespace, so the parser
rejects the whole document:

    xml.etree.ElementTree.ParseError: unbound prefix

Measured on 181, 24 Sep 2026, in /opt/call-recordings/cdr:
    22 CDR files · 22 contain <nolocal:execute_on_answer> · **0 parse**
    all 22 are `a_<uuid>` A-leg files, so **22 separate calls**, not 11 pairs
    12 answered (billsec > 0) · **10 never answered**
    first affected 2026-09-23 12:50, fourteen minutes after S8-2 deployed at 12:35:56

`cdr-ingest` then exits **status 0** while reporting `inserted: 0, unparsable: 22`.
It succeeds at doing nothing, which is why two days passed unnoticed.

**The blast radius is per outbound ATTEMPT, not per announced call.** The `export`
sets the variable at call setup; the playback only fires if the far end answers. So
ten calls that never connected, and never played a notice, still had their call
record destroyed. That is larger than "eleven announced calls".

THE FIX: `_nolocal_` INSTEAD OF `nolocal:`
------------------------------------------
Not a rename, and not a guess. FreeSWITCH accepts **both** spellings of this
prefix, at **both** sites that handle it, with identical effect
(`switch_channel.c` in 1.10.12, the build running on 181):

    if (!strncasecmp(var, "nolocal:", 8))        { var_name = var + 8;  local = 0; }
    else if (!strncasecmp(var, "_nolocal_", 9))  { var_name = var + 9;  local = 0; }

at line 1326 (the local set) and again at line 1282 (the strip on export to the
peer). So `_nolocal_execute_on_answer`:

  * still sets `local = 0` and exports the **clean** `execute_on_answer` to the
    carrier leg, so the notice still plays to the customer;
  * still keeps the prefixed name on the A-leg, and
    `switch_channel_execute_on()` matches its variable **from the start of the
    name** (`strncasecmp(var, prefix, strlen(prefix))`), so
    `_nolocal_execute_on_answer` cannot trigger the A-leg hook — the agent still
    does not hear it;
  * is a **valid XML tag name**, so the CDR parses.

Verified: `<_nolocal_execute_on_answer>` parses; `<nolocal:execute_on_answer>`
raises `unbound prefix`.

WHAT THIS DOES NOT DO
---------------------
* It does not repair the 22 CDRs already on disk. They are intact and unparsed;
  whether they can be rewritten and re-ingested is a separate, scoped question.
* It does not address `cdr-ingest` exiting 0 on total failure. **That is the more
  dangerous defect** and it is not mine — a fix here hides it again.
* It does not explain the larger recording-delivery gap (roughly 14% of calls that
  bridged to a person carry a recording). 22 CDRs over two days cannot account for
  ~54 missing in one day. **This is not that root cause.**

    python3 patch_recording_notice_xml_safe.py --check <dialplan_service.py>
    python3 patch_recording_notice_xml_safe.py --apply <dialplan_service.py>
"""
import hashlib, io, sys, time

MARK = "MCM_NOTICE_XML_SAFE"
REQUIRES = "MCM_RECORDING_NOTICE_ASYNC"

OLD = 'nolocal:execute_on_answer=playback::'
NEW = '_nolocal_execute_on_answer=playback::'

NOTE = '''            # MCM_NOTICE_XML_SAFE: "_nolocal_", not "nolocal:". FreeSWITCH accepts
            # both spellings identically (switch_channel.c:1282 and :1326), but the
            # colon form becomes an XML namespace prefix in the CDR and makes the
            # whole document unparsable - 22 call records were destroyed that way.
'''


def _md5(path):
    with io.open(path, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    mode, path = argv[1], argv[2]
    with io.open(path, encoding="utf-8") as f:
        text = f.read()

    print("target: %s bytes, md5 %s" % (len(text.encode("utf-8")), _md5(path)[:8]))

    if MARK in text:
        print("already applied")
        return 0
    if REQUIRES not in text:
        print("MCM_RECORDING_NOTICE_ASYNC is not in this file; there is nothing to correct")
        return 2

    n = text.count(OLD)
    if n != 2:
        print("found the colon form %d times, expected 2; not touching the file" % n)
        return 2
    if text.count(NEW):
        print("the underscore form is already present; refusing to double-apply")
        return 2

    if mode == "--check":
        print("check ok: the colon form occurs exactly twice; nothing written")
        return 0

    new = text.replace(OLD, NEW)
    # leave a breadcrumb so the next reader knows why, at the stock notice only
    anchor = '            {"application": "export",\n             "data": "_nolocal_execute_on_answer=playback::/etc'
    if anchor in new:
        new = new.replace(anchor, NOTE + anchor, 1)

    if new.count(NEW) != 2 or new.count(OLD) != 0:
        print("replacement count wrong; refusing to write")
        return 2

    bak = "%s.bak-notice-xml-safe-%s" % (path, time.strftime("%Y%m%d-%H%M%S"))
    with io.open(bak, "w", encoding="utf-8") as f:
        f.write(text)
    with io.open(path, "w", encoding="utf-8") as f:
        f.write(new)
    print("applied; backup: %s" % bak)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
