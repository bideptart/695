#!/usr/bin/env python3
"""MCM_CAMPAIGN_SESSION_MODE_V1 - dialplan part (fs-xml-api, dialplan_service.py).

    python3 patch_dialplan.py <dialplan_service.py> --check
    python3 patch_dialplan.py <dialplan_service.py> --apply
    python3 patch_dialplan.py <dialplan_service.py> --revert

Two edits, each anchored on text that must appear exactly once, each marked;
--revert takes out exactly these two and nothing else.

  glue  a guarded import of campaign_session.py (installed next to
        dialplan_service.py) and a never-raising wrapper, inserted just above
        `def person_call_plan(`. A missing or broken module means "no rule",
        logged once.
  rule  inside person_call_plan, after the presence checks (Do not disturb /
        Busy) and before the per-user block list: an OUTSIDE caller (caller
        set: the DID path), not a colleague (internal), not on the priority
        list, while the person's Protected campaign session is current, goes
        to the person's own voicemail. Rule name "protected campaign session".
"""
import sys
from pathlib import Path

MARK = "MCM_CAMPAIGN_SESSION_MODE_V1"

GLUE_ANCHOR = (
    "def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None, domain=None,\n"
)
GLUE = '''# MCM_CAMPAIGN_SESSION_MODE_V1 (17 Oct 2026): a Protected campaign session sends
# outside callers to the agent's own voicemail while it lasts. The judge lives in
# campaign_session.py; a missing module is "no rule" (logged once), never an error.
try:
    from campaign_session import protected_session_active as _mcm_csm_active
    _mcm_csm_import_error = ""
except Exception as _mcm_csm_exc:  # MCM_CAMPAIGN_SESSION_MODE_V1
    _mcm_csm_active = None
    _mcm_csm_import_error = str(_mcm_csm_exc)[:160]
_mcm_csm_warned = False


def _mcm_csm_protected(forwarding):
    """True while the person's Protected campaign session is current. Never raises."""
    global _mcm_csm_warned
    if _mcm_csm_active is None:
        if not _mcm_csm_warned:
            _mcm_csm_warned = True
            try:
                log("warn", "protected campaign session rule is off: campaign_session.py not loaded",
                    mark="MCM_CAMPAIGN_SESSION_MODE_V1", error=_mcm_csm_import_error)
            except Exception:
                pass
        return False
    try:
        return bool(_mcm_csm_active(forwarding))
    except Exception:
        return False


'''

RULE_ANCHOR = (
    "    # 0.5 Per-user block list. A caller this person has blocked goes to their own\n"
)
RULE = (
    "    # 0.4 MCM_CAMPAIGN_SESSION_MODE_V1 - a Protected campaign session. While the\n"
    "    # person works a campaign in Protected mode, OUTSIDE callers to their own\n"
    "    # number go to their own voicemail. `caller` is set on the DID path only;\n"
    "    # colleagues (internal), transfers (no caller) and priority callers still\n"
    "    # ring. Queue and campaign deliveries never come through here. The session\n"
    "    # ends by itself when the portal stops renewing it.\n"
    "    if caller and not internal and not priority and _mcm_csm_protected(forwarding):\n"
    "        plan[\"reroute\"], plan[\"rule\"] = _own_voicemail(own_ext), \"protected campaign session\"\n"
    "        return plan\n"
    "\n"
)

EDITS = [
    ("glue", GLUE_ANCHOR, GLUE + GLUE_ANCHOR),
    ("rule", RULE_ANCHOR, RULE + RULE_ANCHOR),
]

# What the inserted code relies on already being in dialplan_service.py, in
# the order the rule needs it (forwarding / priority are set above the anchor).
REQUIRED = [
    "def log(",
    "def _own_voicemail(own_ext):",
    "    forwarding = _person_dict(record.get(\"call_forwarding\"))\n",
    "    priority = is_priority_caller(forwarding, caller or priority_from)\n",
    "    if presence == PRESENCE_BUSY and internal:\n",
]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    text = path.read_text(encoding="utf-8")

    if mode == "--revert":
        if MARK not in text:
            print("   dialplan_service.py: not patched - nothing to revert")
            return 0
        out = text
        for name, anchor, new in EDITS:
            if out.count(new) != 1:
                print("STOPPING: edit '%s' is not there exactly once - cannot take it out" % name)
                return 1
            out = out.replace(new, anchor, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        path.write_text(out, encoding="utf-8")
        print("   dialplan_service.py: reverted (2 edits)")
        return 0

    if MARK in text:
        print("   dialplan_service.py: already patched (%s present) - refusing to patch again" % MARK)
        return 0 if mode == "--check" else 3
    missing = [r.strip() for r in REQUIRED if r not in text]
    if missing:
        print("STOPPING: dialplan_service.py lacks %s - not the build this patch was written for" % "; ".join(missing))
        return 1
    # The rule must sit inside person_call_plan, after the presence checks.
    start = text.find(GLUE_ANCHOR)
    busy = text.find(REQUIRED[4], start)
    rule_at = text.find(RULE_ANCHOR)
    nxt = text.find("\ndef ", start + 1)
    if not (start >= 0 and start < busy < rule_at < nxt):
        print("STOPPING: the block-list step is not right after the presence checks of person_call_plan")
        return 1
    out = text
    for name, anchor, new in EDITS:
        n = out.count(anchor)
        if n != 1:
            print("STOPPING: anchor '%s' found %d times, expected 1 - not the build this patch was written for" % (name, n))
            return 1
        out = out.replace(anchor, new, 1)
    try:
        compile(out, str(path), "exec")
    except SyntaxError as e:
        print("STOPPING: the patched file does not compile: %s" % e)
        return 1
    if mode == "--check":
        print("   dialplan_service.py: would patch (2 edits: glue above person_call_plan, rule before the block list; compiles)")
        return 0
    path.write_text(out, encoding="utf-8")
    print("   dialplan_service.py: patched (2 edits)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
