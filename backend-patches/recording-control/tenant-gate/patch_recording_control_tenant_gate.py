#!/usr/bin/env python3
"""CA-Q29 (b): a per-tenant gate on /opt/recording-control/recording_control.py.

HOST 104.131.68.96 ONLY. Pinned to the live file's md5 d40cf81a (7,761 B, read
26 Sep 2026); refuses any other base. NOT AUTHORIZED TO APPLY - build, prove
on a copy, hand the pin over; the owner decides.

THE DEFECT (docs/audits/CALL-CONTROL-PATH-104131-2026-09-26.md): do_POST calls
verify_jwt(token) as a boolean and DISCARDS the claims - it never learns who is
asking. find_call() then reads the CHANNEL's company_uuid and records on it.
So any holder of any valid login token, from any tenant, can start/stop
recording on any live call on the platform given its sip_call_id, and
action:"status" reads recording state for any id. This edits the only handler
on the host that can hold both identities.

WHAT IT ADDS
  1. `claims = verify_jwt(token)` is kept, not discarded.
  2. find_call() also reads the channel's `user_uuid` (the dialplan sets
     company_uuid AND user_uuid on user legs - build_user_dialplan 4167-4168,
     build_inbound_dialplan; blocked_caller_actions sets company_uuid alone).
  3. tenant_gate(): decides BEFORE any fs_cli write and BEFORE status is read.
       allow   own-call   claims.uuid == channel user_uuid
       allow   company    caller's company (users.company_uuid by claims.uuid,
                          pymysql, DB_* from the same .env this file already
                          reads JWT_SECRET from) == channel company_uuid
       refuse  cross-tenant   both known and different
       refuse  unknown        channel company AND user empty, or the caller's
                              company could not be resolved
     UNKNOWN IS REFUSED, deliberately. `find_call` maps `_undef_` to "" and the
     orchestrator's warning stands: a naive compare would refuse every channel
     without a company variable. The choice: the person this control exists
     for is the one being recorded, and the file's own docstring rule is
     "uncertainty means do not". A leg with neither variable is one the
     dialplan did not build for a known person; we do not prove it is the
     caller's, so we do not act on it. In REPORT mode that is a log line and
     nothing else, which is how the size of that class gets measured before
     anyone flips enforce.
  4. Mode: RECORDING_CONTROL_TENANT_GATE, read from the process environment
     first, then the same .env, UNSET = "report": the decision is logged and
     the request proceeds exactly as today. "enforce" answers 403
     {code:"tenant"} (or 503 {code:"tenant-unresolved"} when the caller's
     company lookup failed). Nothing on this host is authorized to enforce.
  5. One JSON line per decision on stderr (pm2 recording-control-error.log):
     kind=recording-control-gate, decision, rule, action, sip_call_id, the
     two uuids and two companies. Never the token, never a secret.
  All three actions (start, stop, status) are gated.

USAGE
  patch_recording_control_tenant_gate.py <dir holding recording_control.py>            dry run
  patch_recording_control_tenant_gate.py <dir> --apply                                  edit + backup
  patch_recording_control_tenant_gate.py <dir> --rollback [--apply] [--accept-md5 X]... restore
  Restart afterwards is `pm2 restart recording-control` (pm2 fork, restarts 0
  as of 26 Sep) - done by whoever applies, never by this script.
"""
import hashlib
import glob
import os
import py_compile
import shutil
import sys
import time

MARKER = "MCM_RECORDING_CONTROL_TENANT_GATE_V1"
EDITED_FILE = "recording_control.py"
# md5 of /opt/recording-control/recording_control.py on 104.131.68.96, 26 Sep 2026.
EXPECTED_PRE = "d40cf81ac3bdab7d868a7273becd7504"

# ---- edit 1: keep the claims -------------------------------------------------
E1_OLD = '''        if not token or verify_jwt(token) is None:
            return self._send(401, {"success": False, "message": "unauthorized"})
'''
E1_NEW = '''        claims = verify_jwt(token) if token else None  # %s
        if not token or claims is None:
            return self._send(401, {"success": False, "message": "unauthorized"})
''' % MARKER

# ---- edit 2: find_call also returns the channel's user_uuid --------------------
E2_OLD = '''    # one exec: "uuid|sip_call_id|company_uuid" per channel
    parts = []
    for u in uuids:
        parts.append(
            "printf '%s|' '{u}'; fs_cli -x 'uuid_getvar {u} sip_call_id' | tr -d '\\\\n'; "
            "printf '|'; fs_cli -x 'uuid_getvar {u} company_uuid'".format(u=u)
        )
    out = fs_script(" ; ".join(parts))
    for line in out.splitlines():
        bits = line.split("|")
        if len(bits) >= 2 and bits[1].strip() == sip_call_id:
            company = bits[2].strip() if len(bits) >= 3 else ""
            if company in ("_undef_",):
                company = ""
            return bits[0].strip(), company
    return None, None
'''
E2_NEW = '''    # one exec: "uuid|sip_call_id|company_uuid|user_uuid" per channel (%s)
    parts = []
    for u in uuids:
        parts.append(
            "printf '%%s|' '{u}'; fs_cli -x 'uuid_getvar {u} sip_call_id' | tr -d '\\\\n'; "
            "printf '|'; fs_cli -x 'uuid_getvar {u} company_uuid' | tr -d '\\\\n'; "
            "printf '|'; fs_cli -x 'uuid_getvar {u} user_uuid'".format(u=u)
        )
    out = fs_script(" ; ".join(parts))
    for line in out.splitlines():
        bits = line.split("|")
        if len(bits) >= 2 and bits[1].strip() == sip_call_id:
            company = bits[2].strip() if len(bits) >= 3 else ""
            owner = bits[3].strip() if len(bits) >= 4 else ""
            if company in ("_undef_",):
                company = ""
            if owner in ("_undef_",):
                owner = ""
            CHANNEL_OWNER[bits[0].strip()] = owner
            return bits[0].strip(), company
    return None, None
''' % MARKER

# ---- edit 3: the gate, inserted before class Handler -------------------------
E3_OLD = '''class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
'''
E3_NEW = '''# ---- %s: who is asking, and is it their call? ----------------------
# find_call() is unchanged in shape (uuid, company); the channel's user_uuid is
# parked here by uuid so the two-tuple callers keep working.
CHANNEL_OWNER = {}
GATE_ENV = "RECORDING_CONTROL_TENANT_GATE"


def gate_mode():
    """unset -> report (log and proceed). 'enforce' -> refuse. Anything else -> report."""
    import os as _os
    value = (_os.environ.get(GATE_ENV) or read_env(GATE_ENV) or "report").strip().lower()
    return "enforce" if value == "enforce" else "report"


def caller_company(user_uuid):
    """users.company_uuid for the JWT's uuid, from the same DB default-api uses.
    Returns "" when the row has none and None when the lookup itself failed."""
    if not user_uuid:
        return None
    try:
        import pymysql
        conn = pymysql.connect(host=read_env("DB_HOST") or "127.0.0.1",
                               port=int(read_env("DB_PORT") or 3306),
                               user=read_env("DB_USER"), password=read_env("DB_PASSWORD"),
                               database=read_env("DB_NAME") or "mycountrymobile_db",
                               connect_timeout=3, read_timeout=3)
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT company_uuid FROM users WHERE uuid=%%s LIMIT 1", (user_uuid,))
                row = cur.fetchone()
        finally:
            conn.close()
        return (row[0] or "") if row else ""
    except Exception:
        return None


def tenant_gate(claims, uuid, channel_company, action, sip_call_id):
    """Returns (decision, rule, detail). decision: allow | refuse | unresolved."""
    caller_uuid = str((claims or {}).get("uuid") or "").strip()
    owner = CHANNEL_OWNER.get(uuid, "")
    company = None
    if caller_uuid and owner and caller_uuid == owner:
        decision, rule = "allow", "own-call"
    else:
        company = caller_company(caller_uuid)
        if company is None:
            decision, rule = "unresolved", "caller-company-lookup-failed"
        elif not channel_company and not owner:
            decision, rule = "refuse", "channel-tenant-unknown"
        elif company and channel_company and company == channel_company:
            decision, rule = "allow", "company"
        else:
            decision, rule = "refuse", "cross-tenant"
    line = {"kind": "recording-control-gate", "mode": gate_mode(), "decision": decision,
            "rule": rule, "action": action, "sip_call_id": sip_call_id, "channel": uuid,
            "caller_uuid": caller_uuid, "caller_company": company, "channel_company": channel_company,
            "channel_user": owner}
    if gate_mode() == "report" and decision != "allow":
        line["decision"] = "would-" + decision
    try:
        sys.stderr.write(json.dumps(line) + "\\n")
        sys.stderr.flush()
    except Exception:
        pass
    return decision, rule, line


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
''' % MARKER

# ---- edit 4: apply the gate to all three actions -------------------------------
E4_OLD = '''        if action == "status":
            return self._send(200, dict({"success": True}, **call_status(uuid)))
        result = start_recording(uuid, company) if action == "start" else stop_recording(uuid)
'''
E4_NEW = '''        decision, rule, _ = tenant_gate(claims, uuid, company, action, sip_call_id)  # %s
        if decision != "allow" and gate_mode() == "enforce":
            if decision == "unresolved":
                return self._send(503, {"success": False, "code": "tenant-unresolved", "message": "could not confirm this call is yours"})
            return self._send(403, {"success": False, "code": "tenant", "message": "this call is not yours to record"})
        if action == "status":
            return self._send(200, dict({"success": True}, **call_status(uuid)))
        result = start_recording(uuid, company) if action == "start" else stop_recording(uuid)
''' % MARKER

EDITS = [(E1_OLD, E1_NEW), (E2_OLD, E2_NEW), (E3_OLD, E3_NEW), (E4_OLD, E4_NEW)]
# `import sys` is needed by tenant_gate; the live file imports base64..time only.
E0_OLD = "import base64, hashlib, hmac, json, subprocess, time\n"
E0_NEW = "import base64, hashlib, hmac, json, subprocess, sys, time\n"
EDITS.insert(0, (E0_OLD, E0_NEW))


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def compiles(path):
    cfile = path + ".pyc-check"
    try:
        py_compile.compile(path, doraise=True, cfile=cfile)
        return True, "compiles"
    except Exception as e:
        return False, str(e)[:400]
    finally:
        if os.path.exists(cfile):
            os.remove(cfile)


def do_check(root):
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
        return 0
    now = md5(path)
    if now != EXPECTED_PRE:
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE, "- not the file this patch was written for")
        return 3
    for old, _ in EDITS:
        if text.count(old) != 1:
            say("REFUSED", "anchor not found exactly once (found %d):" % text.count(old), old.strip().splitlines()[0][:70])
            return 3
    say("WOULD EDIT", EDITED_FILE, "md5", now, "(%d edits)" % len(EDITS))
    say("CHECK ONLY: nothing written.")
    return 0


def do_apply(root):
    rc = do_check(root)
    if rc != 0:
        return rc
    path = os.path.join(root, EDITED_FILE)
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-%s-%s" % (MARKER, stamp)
    shutil.copy2(path, backup)
    out = text
    for old, new in EDITS:
        out = out.replace(old, new, 1)
    tmp = path + ".tmp-" + MARKER
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = compiles(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not compile:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, EXPECTED_PRE, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: restart is `pm2 restart recording-control`, by whoever applied this, after the gate is proven on the host.")
    return 0


def accept_md5_values():
    vals = []
    argv = sys.argv
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            vals.append(argv[i + 1].strip().lower())
    return vals


def do_rollback(root, apply_it):
    path = os.path.join(root, EDITED_FILE)
    backups = sorted(glob.glob(path + ".bak-%s-*" % MARKER))
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist")
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER not in text:
        if md5(path) == EXPECTED_PRE:
            say("OK", "already rolled back:", EDITED_FILE, "is", EXPECTED_PRE)
            return 0
        say("REFUSED", EDITED_FILE, "carries no", MARKER, "and is md5", md5(path), "- not ours to roll back")
        return 3
    if not backups:
        say("REFUSED", "no backup", path + ".bak-%s-*" % MARKER)
        return 3
    backup = backups[-1]
    # CA-Q13: refuse a live file that someone else edited after we did, unless told which md5 to accept.
    expected_post = None
    trial = open(backup, encoding="utf8").read()
    for old, new in EDITS:
        trial = trial.replace(old, new, 1)
    expected_post = hashlib.md5(trial.encode("utf8")).hexdigest()
    now = md5(path)
    if now != expected_post and now not in accept_md5_values():
        say("REFUSED", EDITED_FILE, "is md5", now, "but this patch would have left", expected_post,
            "- edited by someone else since; pass --accept-md5", now, "to override")
        return 3
    if not apply_it:
        say("WOULD RESTORE", backup, "->", EDITED_FILE, "(md5 %s)" % md5(backup))
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    shutil.copy2(backup, path)
    say("ROLLED BACK", EDITED_FILE, "-> md5", md5(path))
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in accept_md5_values()]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_recording_control_tenant_gate.py <dir> [--apply] [--rollback] [--accept-md5 <md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
