"""python3 backend-patches/switch/test_call_waiting.py  - the on-call detection, no switch needed."""
import importlib.util, json, sys, os, socket, threading

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("call_waiting", os.path.join(here, "call_waiting.py"))
cw = importlib.util.module_from_spec(spec); spec.loader.exec_module(cw)

D = "1785851118409.mycountrymobile.com"
OTHER = "1785148080251.mycountrymobile.com"
def row(pid, state="ACTIVE"):
    return {"uuid": "x", "name": "sofia/internal/" + pid, "callstate": state, "presence_id": pid}
rows = [
    row("2002_p1@" + D),                 # desk phone, in a call
    row("2004_web@" + D, "HELD"),        # browser, on hold: still in a call
    row("2005_p1@" + D, "RINGING"),      # ringing only: not busy
    row("2006@" + D, "EARLY"),           # early media: not busy
    row("1000_web@" + OTHER),            # another tenant's 1000
    row("", "ACTIVE"),                   # carrier leg, no presence id
    {"callstate": "ACTIVE"},             # malformed row
]
fails = 0
def check(name, got, want):
    global fails
    ok = got == want
    print(("PASS" if ok else "FAIL"), name, "->", got)
    fails += (not ok)

check("login_extension web", cw.login_extension("1000_web@" + D, D), "1000")
check("login_extension desk", cw.login_extension("1000_p12@" + D, D), "1000")
check("login_extension bare", cw.login_extension("1000@" + D, D), "1000")
check("login_extension other domain", cw.login_extension("1000_web@" + OTHER, D), "")
check("login_extension case-insensitive host", cw.login_extension("1000_web@" + D.upper(), D), "1000")
check("login_extension junk", cw.login_extension("carrier-leg", D), "")
check("login_extension not digits", cw.login_extension("abc_web@" + D, D), "")
check("in-call set", cw.in_call_extensions(rows, D), {"2002", "2004"})
check("in-call other tenant", cw.in_call_extensions(rows, OTHER), {"1000"})
check("parse empty", cw.parse_channels('{"row_count": 0}'), [])
check("parse garbage", cw.parse_channels("nope"), [])
fake = lambda cmd: json.dumps({"row_count": len(rows), "rows": rows})
check("person_on_call desk", cw.person_on_call("2002", D, api=fake), True)
check("person_on_call held browser", cw.person_on_call("2004", D, api=fake), True)
check("person_on_call ringing only", cw.person_on_call("2005", D, api=fake), False)
check("person_on_call same ext other tenant", cw.person_on_call("1000", D, api=fake), False)
check("group filter", cw.on_call_extensions(["2002", "2004", "2005", "2009"], D, api=fake), {"2002", "2004"})
check("no domain -> nobody busy", cw.on_call_extensions(["2002"], "", api=fake), set())
logs = []
boom = lambda cmd: (_ for _ in ()).throw(RuntimeError("socket down"))
check("switch unreachable -> nobody busy", cw.on_call_extensions(["2002"], D, log=lambda *a, **k: logs.append(a), api=boom), set())
check("switch unreachable logged", any("could not ask" in l[1] for l in logs), True)

# The real socket reader against a fake event socket speaking ESL framing.
body = json.dumps({"row_count": 1, "rows": [row("2002_p1@" + D)]}).encode()
def serve(srv):
    conn, _ = srv.accept()
    conn.sendall(b"Content-Type: auth/request\n\n")
    conn.recv(4096)                                     # auth ...
    conn.sendall(b"Content-Type: command/reply\nReply-Text: +OK accepted\n\n")
    conn.recv(4096)                                     # api show channels as json
    conn.sendall(b"Content-Type: api/response\nContent-Length: %d\n\n" % len(body))
    for i in range(0, len(body), 7):                    # dribble it, to prove the length loop
        conn.sendall(body[i:i + 7])
    conn.close()
srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)
port = srv.getsockname()[1]
t = threading.Thread(target=serve, args=(srv,), daemon=True); t.start()
got = cw.esl_api("show channels as json", host="127.0.0.1", port=port, password="ClueCon", timeout=2)
check("esl_api body reassembled", json.loads(got)["row_count"], 1)
srv.close()
# Wrong password
def serve_bad(srv):
    conn, _ = srv.accept()
    conn.sendall(b"Content-Type: auth/request\n\n"); conn.recv(4096)
    conn.sendall(b"Content-Type: command/reply\nReply-Text: -ERR invalid\n\n"); conn.close()
srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1); port = srv.getsockname()[1]
threading.Thread(target=serve_bad, args=(srv,), daemon=True).start()
try:
    cw.esl_api("show channels as json", host="127.0.0.1", port=port, timeout=2); check("bad password raises", False, True)
except RuntimeError as e:
    check("bad password raises", "refused" in str(e), True)
srv.close()
print("ALL PASSED" if not fails else "%d FAILED" % fails); sys.exit(1 if fails else 0)
