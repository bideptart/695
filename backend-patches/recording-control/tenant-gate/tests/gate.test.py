#!/usr/bin/env python3
"""Behavioural test of the patched recording_control.py, driven over loopback
through the REAL Handler, with only the two boundaries stubbed: FreeSWITCH
(fs_x / fs_script) and MySQL (pymysql). The unpatched file runs the same
requests as the CONTROL and must let the cross-tenant request through.

  python3 gate.test.py <patched recording_control.py> <unpatched recording_control.py>
"""
import base64, hashlib, hmac, importlib.util, io, json, os, sys, threading, time, types, urllib.request
from http.server import ThreadingHTTPServer

SECRET = "test-secret-not-real"
CALL_A = "call-a@tenantA"  # channel owned by user A1 of company A
CALL_X = "call-x@nocompany"  # channel with neither company_uuid nor user_uuid
USERS = {"A1": "company-A", "A2": "company-A", "B1": "company-B", "Z9": None}  # Z9 = no row
FAIL_LOOKUP = {"on": False}


def token(uuid):
    h = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()).rstrip(b"=")
    p = base64.urlsafe_b64encode(json.dumps({"uuid": uuid, "exp": time.time() + 600}).encode()).rstrip(b"=")
    sig = base64.urlsafe_b64encode(hmac.new(SECRET.encode(), h + b"." + p, hashlib.sha256).digest()).rstrip(b"=")
    return (h + b"." + p + b"." + sig).decode()


def load(path, name):
    """Import the file as a module with JWT_SECRET forced and the boundaries stubbed."""
    fake_pymysql = types.ModuleType("pymysql")

    class Cur:
        def __init__(self): self.row = None
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def execute(self, q, params):
            if FAIL_LOOKUP["on"]:
                raise RuntimeError("db down")
            c = USERS.get(params[0])
            self.row = (c,) if c is not None else None
        def fetchone(self): return self.row

    class Conn:
        def cursor(self): return Cur()
        def close(self): pass

    fake_pymysql.connect = lambda **kw: Conn()
    sys.modules["pymysql"] = fake_pymysql
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.JWT_SECRET = SECRET
    mod.read_env = lambda key: ""
    calls = {"writes": []}
    mod.fs_x = lambda cmd: json.dumps({"rows": [{"uuid": "uuid-a"}, {"uuid": "uuid-x"}]}) if cmd.startswith("show channels") else ""

    def fs_script(script):
        if "uuid_getvar" in script and "sip_call_id" in script:
            # the batched identity read; answer both shapes (3 or 4 columns)
            four = "user_uuid" in script
            a = "uuid-a|%s|company-A%s" % (CALL_A, "|A1" if four else "")
            x = "uuid-x|%s|_undef_%s" % (CALL_X, "|_undef_" if four else "")
            return a + "\n" + x + "\n"
        if "uuid_record" in script or "uuid_broadcast" in script:
            calls["writes"].append(script)
            return ""
        if "RFT=" in script:
            return "RFT=true\nOD=true\n"
        return ""

    mod.fs_script = fs_script
    return mod, calls


def serve(mod):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), mod.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def post(port, tok, body):
    req = urllib.request.Request("http://127.0.0.1:%d/api/internal/recording-control/toggle" % port,
                                 data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + tok} if tok else {})})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


class Log:
    def __init__(self): self.lines = []
    def write(self, s):
        if s.strip(): self.lines.append(s.strip())
    def flush(self): pass
    def last(self):
        for l in reversed(self.lines):
            try:
                d = json.loads(l)
                if d.get("kind") == "recording-control-gate": return d
            except Exception: pass
        return None


passed = failed = 0
def check(name, cond, detail=""):
    global passed, failed
    if cond: passed += 1; print("  ok   ", name)
    else: failed += 1; print("  FAIL ", name, detail)


def main():
    patched_path, control_path = sys.argv[1], sys.argv[2]
    os.environ.pop("RECORDING_CONTROL_TENANT_GATE", None)
    log = Log(); real_err = sys.stderr; sys.stderr = log

    mod, calls = load(patched_path, "rc_patched")
    srv, port = serve(mod)
    print("== PATCHED, report mode (env unset)")
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "start"})
    d = log.last()
    check("cross-tenant start PROCEEDS in report mode (200)", st == 200 and body.get("success") is True, (st, body))
    check("  ...and logs would-refuse / cross-tenant", d and d["decision"] == "would-refuse" and d["rule"] == "cross-tenant", d)
    check("  ...naming both companies, never the token", d and d["caller_company"] == "company-B" and d["channel_company"] == "company-A" and "eyJ" not in json.dumps(d), d)
    check("  ...and FreeSWITCH was written to (report mode)", any("uuid_record" in w for w in calls["writes"]), calls["writes"])
    calls["writes"].clear()
    st, body = post(port, token("A1"), {"sip_call_id": CALL_A, "action": "start"})
    d = log.last()
    check("own call allowed, rule own-call (no DB needed)", st == 200 and d["decision"] == "allow" and d["rule"] == "own-call", d)
    st, body = post(port, token("A2"), {"sip_call_id": CALL_A, "action": "stop"})
    d = log.last()
    check("same company, different user: allow via company rule", st == 200 and d["decision"] == "allow" and d["rule"] == "company", d)
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "status"})
    d = log.last()
    check("status is gated too: cross-tenant status logs would-refuse", d["action"] == "status" and d["decision"] == "would-refuse", d)
    st, body = post(port, token("A1"), {"sip_call_id": CALL_X, "action": "start"})
    d = log.last()
    check("channel with no company and no user: would-refuse / channel-tenant-unknown", d["decision"] == "would-refuse" and d["rule"] == "channel-tenant-unknown", d)
    st, body = post(port, token("Z9"), {"sip_call_id": CALL_A, "action": "start"})
    d = log.last()
    check("caller with no users row: would-refuse / cross-tenant (company '' != A)", d["decision"] == "would-refuse" and d["rule"] == "cross-tenant", d)
    FAIL_LOOKUP["on"] = True
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "start"})
    d = log.last()
    check("DB down: would-unresolved / caller-company-lookup-failed, request still proceeds", st == 200 and d["decision"] == "would-unresolved", d)
    st, body = post(port, token("A1"), {"sip_call_id": CALL_A, "action": "start"})
    d = log.last()
    check("DB down: OWN call still allow / own-call (no DB on that rule)", st == 200 and d["decision"] == "allow" and d["rule"] == "own-call", d)
    FAIL_LOOKUP["on"] = False
    st, body = post(port, "", {"sip_call_id": CALL_A, "action": "start"})
    check("no token still 401 (unchanged)", st == 401, (st, body))
    st, body = post(port, token("A1") + "x", {"sip_call_id": CALL_A, "action": "start"})
    check("bad signature still 401 (unchanged)", st == 401, (st, body))
    st, body = post(port, token("A1"), {"sip_call_id": "no-such-call", "action": "start"})
    check("unknown call still 404 (unchanged)", st == 404, (st, body))
    srv.shutdown()

    print("== PATCHED, enforce mode")
    os.environ["RECORDING_CONTROL_TENANT_GATE"] = "enforce"
    srv, port = serve(mod); calls["writes"].clear()
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "start"})
    check("cross-tenant start REFUSED 403 code tenant", st == 403 and body.get("code") == "tenant", (st, body))
    check("  ...and FreeSWITCH was NOT written to", not calls["writes"], calls["writes"])
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "status"})
    check("cross-tenant status REFUSED 403", st == 403, (st, body))
    st, body = post(port, token("A1"), {"sip_call_id": CALL_A, "action": "start"})
    check("own call still allowed 200", st == 200, (st, body))
    st, body = post(port, token("A1"), {"sip_call_id": CALL_X, "action": "start"})
    check("unknown channel tenant REFUSED 403 in enforce", st == 403, (st, body))
    FAIL_LOOKUP["on"] = True
    st, body = post(port, token("A2"), {"sip_call_id": CALL_A, "action": "start"})
    check("DB down in enforce: 503 tenant-unresolved (fail-safe, said plainly)", st == 503 and body.get("code") == "tenant-unresolved", (st, body))
    st, body = post(port, token("A1"), {"sip_call_id": CALL_A, "action": "start"})
    check("DB down in enforce: OWN call still 200 — own-call never touches the DB", st == 200, (st, body))
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "start"})
    check("DB down in enforce: cross-tenant is 503, not 200", st == 503, (st, body))
    FAIL_LOOKUP["on"] = False
    srv.shutdown(); os.environ.pop("RECORDING_CONTROL_TENANT_GATE")

    print("== CONTROL: the UNPATCHED file")
    ctl, ccalls = load(control_path, "rc_control")
    log.lines.clear()
    srv, port = serve(ctl)
    st, body = post(port, token("B1"), {"sip_call_id": CALL_A, "action": "start"})
    check("unpatched: cross-tenant start goes through 200 and records", st == 200 and any("uuid_record" in w for w in ccalls["writes"]), (st, ccalls["writes"]))
    check("unpatched: no gate log line at all", log.last() is None, log.lines)
    srv.shutdown()

    sys.stderr = real_err
    print("\n%d passed, %d failed" % (passed, failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
