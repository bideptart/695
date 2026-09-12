#!/usr/bin/env python3
"""socket-api: relay supervisor monitoring and seed the live dashboard from the switch.

Applied to the DEPLOYED bundle on mcm-new:
    /var/www/prod/socket-api/dist/src/index.js      (pm2 socket-api)

That file is a webpack "eval" devtool build: every module is a JS string inside
eval("..."), so the anchors and insertions below are in ESCAPED form (\\n, \\").
The plain JS is written here readably and escaped with json.dumps, which uses
exactly the escapes webpack used.

What it adds (mirrors src/controllers/SocketController.ts + src/server.ts):
  * socket event "call-monitor"  {data:{mode, target_uuid | agent_extension}}
      -> NATS request callcenter.monitor (esl-manager) -> callback({status, ok, ...})
    The tenant domain and the supervisor's extension are taken from the
    verified token (socket.user), never from the browser.
  * POST /api/v1/monitor-call (internal hosts only, like transfer-call).
  * "campaign-live-calls": after campaign-api answers (its `live_calls`
    collection is empty everywhere, so its result is always []), ask esl-manager
    for callcenter.live.snapshot {domain} and re-emit "dash-live-calls-response"
    with those rows when there are any.

Usage
-----
    python3 patch_monitor_and_live_snapshot.py --check [BUNDLE]
    python3 patch_monitor_and_live_snapshot.py [BUNDLE]

Safe to re-run (no-op once applied); every anchor must match exactly once or
nothing is written. Backs up to <bundle>.bak-monitor-<stamp>, `node --check`s
the outer file AND syntax-checks every eval'd module string, restoring the
backup on any failure.

After applying:  pm2 restart socket-api   (single instance; clients reconnect)
Rollback:        cp <bundle>.bak-monitor-<stamp> <bundle> && pm2 restart socket-api
"""

import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/var/www/prod/socket-api/dist/src/index.js"
VALIDATED_MD5 = "c264fff560557003a559a286344fe538"  # rehearsed on this build (10 Sep 2026)
APPLIED_MARKER = "MCM_MONITOR_RELAY"


def esc(text):
    """Escape plain JS the way webpack's eval devtool does."""
    return json.dumps(text)[1:-1]


# ---- SocketController module ------------------------------------------------
A_TRANSCRIPT_LOOP = esc(
    '        for (let event of [\n'
    '            "transcript",\n'
    '            "transcript-stop",\n'
    '            "transcript-restart",\n'
    '            "transcript-prerecorded",\n'
    '        ]) {\n'
)
MONITOR_HANDLER = esc(
    '        /* MCM_MONITOR_RELAY: supervisor listen / whisper / barge / takeover.\n'
    '           Tenant + supervisor extension come from the verified token. */\n'
    '        socket.on("call-monitor", async (_event, callback) => {\n'
    '            const data = Object.assign({}, (_event && _event.data) || _event || {});\n'
    '            const user = (socket && socket.user) || {};\n'
    '            const trustedDomain = String(user.domain || "").trim();\n'
    '            const trustedExtension = String(user.extension || "").trim();\n'
    '            if (trustedDomain) data.domain = trustedDomain;\n'
    '            if (trustedExtension) data.supervisor_extension = trustedExtension;\n'
    '            data.requested_by = user.uuid || user.user_uuid || user.userUuid || "";\n'
    '            data.type = "call-monitor";\n'
    '            delete data.endpoint_override;\n'
    '            const resp = await NatsController_1.NatsController.publishEvent("callcenter.monitor", data, 10000);\n'
    '            const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, error: "call manager did not answer" };\n'
    '            if (typeof callback === "function") {\n'
    '                callback(Object.assign({ status: result.ok ? 200 : 422 }, result));\n'
    '            }\n'
    '        });\n'
)

A_LIVE_CALL_THEN = esc(
    '            NatsController_1.NatsController.publishEvent("callcampaign.live.call", doc).then((resp) => {\n'
    '                if (typeof callback === "function") {\n'
    '                    callback(resp);\n'
    '                }\n'
    '            });\n'
)
LIVE_CALL_THEN_NEW = esc(
    '            NatsController_1.NatsController.publishEvent("callcampaign.live.call", doc).then((resp) => {\n'
    '                if (typeof callback === "function") {\n'
    '                    callback(resp);\n'
    '                }\n'
    '                SocketController.emitSwitchLiveCalls(socket, doc, resp);\n'
    '            });\n'
)

A_EMIT_ROOM = esc('    static emitRoom(room, emitter, data) {\n')
EMIT_SWITCH = esc(
    '    /* MCM_MONITOR_RELAY: rows for the live dashboard from esl-manager\'s tracked calls. */\n'
    '    static async emitSwitchLiveCalls(socket, doc, campaignResp) {\n'
    '        try {\n'
    '            const domain = String((socket && socket.user && socket.user.domain) || (doc && doc.domain) || "").trim();\n'
    '            if (!domain) return;\n'
    '            const snap = await NatsController_1.NatsController.publishEvent("callcenter.live.snapshot", { domain }, 4000);\n'
    '            const rows = Array.isArray(snap && snap.rows) ? snap.rows : [];\n'
    '            if (rows.length === 0) return;\n'
    '            const summary = (campaignResp && campaignResp.data && campaignResp.data.result && campaignResp.data.result.summary)\n'
    '                || (campaignResp && campaignResp.data && campaignResp.data.summary) || null;\n'
    '            SocketController.emitSocketId(socket.id, "dash-live-calls-response", {\n'
    '                success: true,\n'
    '                data: {\n'
    '                    message: "Success",\n'
    '                    result: rows,\n'
    '                    summary,\n'
    '                    call_log_summary: {\n'
    '                        hold_calls: rows.filter((r) => r && r.status === "on_hold").length,\n'
    '                        ongoing_calls: rows.filter((r) => r && r.status === "answered").length,\n'
    '                        ringing_calls: rows.filter((r) => r && ["ringing", "connecting"].includes(r.status)).length,\n'
    '                    },\n'
    '                    source: "switch",\n'
    '                    verified: Boolean(snap && snap.verified),\n'
    '                },\n'
    '            });\n'
    '        } catch (error) {\n'
    '            console.warn("SocketController ~ emitSwitchLiveCalls failed:", (error && error.message) || error);\n'
    '        }\n'
    '    }\n'
)

# ---- server module -----------------------------------------------------------
A_EVENT_TASK_ROUTE = esc('router.post("/api/v1/event-task/update", InternalServerCall_1.default, (req, res) => {\n')
MONITOR_ROUTE = esc(
    '/* MCM_MONITOR_RELAY: server-side listen / whisper / barge / takeover (internal hosts only). */\n'
    'router.post("/api/v1/monitor-call", InternalServerCall_1.default, async (req, res) => {\n'
    '    const data = Object.assign({}, (req.body && req.body.data) || req.body || {}, { type: "call-monitor" });\n'
    '    const resp = await NatsController_1.NatsController.publishEvent("callcenter.monitor", data, 10000);\n'
    '    const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, error: "call manager did not answer" };\n'
    '    res.status(result.ok ? 200 : 422).json(result);\n'
    '});\n'
)

VERIFY_JS = r'''
const fs = require("fs"); const vm = require("vm");
const src = fs.readFileSync(process.argv[1], "utf8");
new vm.Script(src, { filename: "outer.js" });
const re = /eval\("((?:[^"\\]|\\.)*)"\)/g; let m, n = 0;
while ((m = re.exec(src))) {
  const inner = eval('"' + m[1] + '"');
  new vm.Script(inner, { filename: "module-" + n + ".js" });
  n += 1;
}
if (n < 5) { console.error("only " + n + " eval modules found"); process.exit(2); }
console.log("  eval modules syntax-checked: " + n);
'''


def read(path):
    with io.open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def write(path, text):
    with io.open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        h.update(fh.read())
    return h.hexdigest()


def once(src, needle, label):
    n = src.count(needle)
    if n != 1:
        raise SystemExit("ABORT: anchor %s expected exactly once, found %d" % (label, n))


def verify(path):
    try:
        subprocess.run(["node", "--check", path], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        subprocess.run(["node", "-e", VERIFY_JS, path], check=True, stdout=sys.stdout, stderr=subprocess.PIPE)
        return True
    except FileNotFoundError:
        print("  (node not on PATH; syntax check skipped)")
        return True
    except subprocess.CalledProcessError as exc:
        print("verification FAILED:\n%s" % exc.stderr.decode("utf-8", "replace"))
        return False


def build(src):
    if APPLIED_MARKER in src:
        return src, False
    for needle, label in [
        (A_TRANSCRIPT_LOOP, "transcript event loop"),
        (A_LIVE_CALL_THEN, "campaign-live-calls then-block"),
        (A_EMIT_ROOM, "static emitRoom"),
        (A_EVENT_TASK_ROUTE, "event-task/update route"),
    ]:
        once(src, needle, label)
    # the module strings must reference these names for the inserted code to resolve
    for needle, label in [
        (esc('SocketController.emitSocketId('), "SocketController.emitSocketId reference"),
        (esc('NatsController_1.NatsController.publishEvent('), "NatsController_1 reference"),
    ]:
        if src.count(needle) < 1:
            raise SystemExit("ABORT: %s not found" % label)

    out = src
    out = out.replace(A_TRANSCRIPT_LOOP, MONITOR_HANDLER + A_TRANSCRIPT_LOOP, 1)
    out = out.replace(A_LIVE_CALL_THEN, LIVE_CALL_THEN_NEW, 1)
    out = out.replace(A_EMIT_ROOM, EMIT_SWITCH + A_EMIT_ROOM, 1)
    out = out.replace(A_EVENT_TASK_ROUTE, MONITOR_ROUTE + A_EVENT_TASK_ROUTE, 1)
    if out.count(APPLIED_MARKER) != 3:
        raise SystemExit("ABORT: result should carry the marker 3 times, has %d" % out.count(APPLIED_MARKER))
    return out, True


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    bundle = args[0] if args else BUNDLE_DEFAULT
    if not os.path.isfile(bundle):
        raise SystemExit("ABORT: not found: %s" % bundle)
    current = md5(bundle)
    print(("CHECK " if check_only else "APPLY ") + bundle + "  md5=" + current)
    if current != VALIDATED_MD5:
        print("  note: bundle differs from the rehearsed build (%s); anchors decide" % VALIDATED_MD5)
    src = read(bundle)
    out, changed = build(src)
    if not changed:
        print("already applied, no-op")
        return
    if check_only:
        print("check ok: all anchors present, %d bytes would be added" % (len(out) - len(src)))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-monitor-%s" % (bundle, stamp)
    shutil.copy2(bundle, backup)
    write(bundle, out)
    if not verify(bundle):
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: restored %s from %s" % (bundle, backup))
    print("applied. backup: %s" % backup)
    print("next: pm2 restart socket-api")
    print("rollback: cp %s %s && pm2 restart socket-api" % (backup, bundle))


if __name__ == "__main__":
    main()
