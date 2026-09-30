# Live end-to-end proof for the monitor patch (ran green 10 Sep 2026 17:03 UTC, all 4 modes).
# Needs: the SIP harness at /root/mcm-patches-10sep/kamailio-bye/tests (ua.py/run.py), room-phone
# fixtures 2002_p1 + temporary 2003_p1/2004_p1 in sip_devices (see run.py CREDS), and nats_req.cjs
# copied to $MCM_TARGET_HOST:/root/mcm-patches-10sep/monitor/. Run from the harness directory.
"""End-to-end: A(2002) calls B(2003), then supervisor C(2004) is attached by the
call manager (esl-manager MonitorController over NATS) in each mode.
Proof = `show channels` on the switch shows C's leg running eavesdrop/intercept
against A's uuid, and the supervisor channel carries monitor_mode=<mode>."""
import json, os, subprocess, sys, time

# 17 Sep 2026: this harness used to ssh to mcm-new (142.93.121.121), which is the PBX
# box and not a unified target. Name the box running esl-manager.
NATS_HOST = os.environ.get("MCM_TARGET_HOST", "")
if not NATS_HOST:
    sys.exit("set MCM_TARGET_HOST to the box running esl-manager - 142.93.121.121 is the PBX box")
sys.path.insert(0, "/root/mcm-patches-10sep/kamailio-bye/tests")
from run import phones, hangup_all, call, fs, EXT, REALM

def nats(subj, payload):
    out = subprocess.run(["ssh", NATS_HOST, "node /root/mcm-patches-10sep/monitor/nats_req.cjs %s '%s'" % (subj, json.dumps(payload))],
                         capture_output=True, text=True, timeout=40).stdout.strip()
    try: return json.loads(out).get("response", json.loads(out))
    except Exception: return {"raw": out}

def chans():
    out = fs("show channels as json")
    try: rows = json.loads(out).get("rows", [])
    except Exception: rows = []
    return [r for r in rows if any(x in r.get("name", "") for x in ("2002_p1", "2003_p1", "2004_p1"))]

def show(label):
    rows = chans()
    print("   [%s] %d channel(s)" % (label, len(rows)))
    for r in rows:
        print("      %-52s %-8s app=%s(%s)" % (r["name"], r.get("callstate"), r.get("application"), (r.get("application_data") or "")[:36]))
    return rows

ps, allp = phones()
results = {}
try:
    da, db = call(ps, allp, "A", "B")
    assert db, "A->B call did not connect"
    from run import pump, wait_until
    pump(allp, 1)
    rows = show("A and B talking")
    a = next(r for r in rows if "2002_p1" in r["name"])
    print("   A uuid =", a["uuid"])

    # negative: another tenant asking for this call must be refused
    r = nats("callcenter.monitor", {"mode": "listen", "domain": "9999999999999.mycountrymobile.com", "supervisor_extension": "2004", "call_uuid": a["uuid"], "endpoint": "user/2004_p1@9999999999999.mycountrymobile.com"})
    print("   cross-tenant ->", r); results["cross_tenant_refused"] = (r.get("ok") is False)
    # negative: monitoring your own call
    r = nats("callcenter.monitor", {"mode": "listen", "domain": REALM, "supervisor_extension": "2002", "call_uuid": a["uuid"], "endpoint": "user/2002_p1@" + REALM})
    print("   self-monitor ->", r); results["self_refused"] = (r.get("ok") is False)

    for mode in ("listen", "whisper", "barge"):
        print("\n=== %s" % mode.upper())
        r = nats("callcenter.monitor", {"mode": mode, "domain": REALM, "supervisor_extension": "2004", "call_uuid": a["uuid"], "endpoint": "user/2004_p1@" + REALM, "requested_by": "e2e-test"})
        print("   request ->", {k: r.get(k) for k in ("ok", "error", "mode", "target_uuid", "command")})
        ok = wait_until(allp, lambda: ps["C"].ringing_dialog() is not None, 15, "C ringing (%s)" % mode)
        if ok:
            dc = ps["C"].ringing_dialog(); ps["C"].answer(dc)
            wait_until(allp, lambda: dc.state == "confirmed", 8, "C confirmed")
            pump(allp, 3)
            rows = show("supervisor attached: " + mode)
            c = next((x for x in rows if "2004_p1" in x["name"]), None)
            mm = fs("uuid_getvar %s monitor_mode" % c["uuid"]).strip() if c else "?"
            print("   C app=%s data=%s monitor_mode=%s" % (c and c.get("application"), c and (c.get("application_data") or "")[:40], mm))
            results[mode] = bool(c and c.get("application") == "eavesdrop" and a["uuid"] in (c.get("application_data") or "") and mm == mode)
            ps["C"].bye(dc); pump(allp, 2)
            show("supervisor left")
            # A and B must still be talking
            results[mode + "_call_survived"] = len([x for x in chans() if x.get("callstate") == "ACTIVE" and ("2002_p1" in x["name"] or "2003_p1" in x["name"])]) == 2
        else:
            results[mode] = False

    print("\n=== TAKEOVER (intercept: C takes over A's partner B; A is dropped)")
    r = nats("callcenter.monitor", {"mode": "takeover", "domain": REALM, "supervisor_extension": "2004", "call_uuid": a["uuid"], "endpoint": "user/2004_p1@" + REALM, "requested_by": "e2e-test"})
    print("   request ->", {k: r.get(k) for k in ("ok", "error", "mode", "target_uuid", "command")})
    ok = wait_until(allp, lambda: ps["C"].ringing_dialog() is not None, 15, "C ringing (takeover)")
    if ok:
        dc = ps["C"].ringing_dialog(); ps["C"].answer(dc)
        wait_until(allp, lambda: dc.state == "confirmed", 8, "C confirmed")
        pump(allp, 4)
        rows = show("after takeover")
        names = [x["name"] for x in rows if x.get("callstate") == "ACTIVE"]
        # target = the agent leg (A, 2002); takeover hands A's partner (B, 2003) to the supervisor and drops A
        results["takeover"] = any("2004_p1" in n for n in names) and any("2003_p1" in n for n in names) and not any("2002_p1" in n for n in names)
    else:
        results["takeover"] = False
finally:
    hangup_all(ps, allp)
    time.sleep(1)
    show("after cleanup")
print("\nRESULTS:", json.dumps(results, indent=1))
