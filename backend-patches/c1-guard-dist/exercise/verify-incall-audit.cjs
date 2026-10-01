/* What e31's patched bytes DO for the in-call audit hop.
 *
 * Two things are proved against the REAL patched bundle, not a re-typed copy:
 * (1) the action-name map is exactly the six loop verbs this edit covers, by
 *     lifting `mcmIncallActionMap` out of the real bytes and running it;
 * (2) the record-control handler's SHAPE checks - refuse `reason-required`
 *     in both report and enforce mode, regardless of INCALL_AUDIT_FAILCLOSED -
 *     by lifting the handler body out of the real bytes and driving it with a
 *     stubbed SocketController/NatsController/axios, so nothing here needs a
 *     real socket, a real call or a real network request. The bearer is
 *     checked never to appear in anything the stub captured.
 *
 * Run: node verify-incall-audit.cjs <lifecycle-work-dir-containing-the-patched-file>
 * (the file path checked is <work-dir>/e31-socket-incall-audit-only.js, built
 * by this script from ../live-bytes/20260921-1403 through the socket ladder
 * up to and including e31, so it is independent of run-lifecycle.sh's own
 * naming of that step)
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2] || path.join(__dirname, ".work-incall-audit");
const PKG = path.resolve(__dirname, "..");
const LIVE = path.join(PKG, "live-bytes", "20260921-1403");

let pass = 0, fail = 0;
const check = (label, cond) => {
    if (cond) { pass += 1; console.log("    PASS  " + label); }
    else { fail += 1; console.log("    FAIL  " + label); }
};

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const root = path.join(work, "root");
fs.mkdirSync(path.join(root, "src"), { recursive: true });
fs.cpSync(path.join(LIVE, "socket-api", "dist"), root, { recursive: true });

const chain = [
    "apply-socket-monitor-scope.sh",
    "apply-socket-hangup-identity.sh",
    "apply-socket-callctl-identity.sh",
    "apply-socket-transcript-identity.sh",
    "apply-socket-incall-audit.sh",
];
for (const step of chain) {
    execFileSync("bash", [path.join(PKG, step), "--apply", "--root", root], { stdio: "pipe" });
}
const bundle = fs.readFileSync(path.join(root, "src", "index.js"), "utf8");
check("e31 marker is on the real patched bytes", bundle.includes("MCM_INCALL_AUDIT_V1"));

/* --------------------------------------------------- (a) action name map */
const mapMatch = bundle.match(/static mcmIncallActionMap\(event\) \{ return \(\{([\s\S]*?)\}\)\[event\] \|\| null; \}/);
check("mcmIncallActionMap lifted from the real bytes", !!mapMatch);
if (mapMatch) {
    const fn = new Function("event", "return ({" + mapMatch[1] + "})[event] || null;");
    check("call-hangup -> call.hangup.other", fn("call-hangup") === "call.hangup.other");
    check("call-transfer -> call.transfer", fn("call-transfer") === "call.transfer");
    check("park-call -> call.park", fn("park-call") === "call.park");
    check("add-call-conf -> call.conference.add", fn("add-call-conf") === "call.conference.add");
    check("remove-call-conf -> call.conference.remove", fn("remove-call-conf") === "call.conference.remove");
    check("conf-member-control -> call.conference.member", fn("conf-member-control") === "call.conference.member");
    check("merge-call -> null (out of contract scope)", fn("merge-call") === null);
    check("presence -> null (out of contract scope)", fn("presence") === null);
}

(async () => {

/* ------------------------------------------------ (b) record-control body */
const startTok = "socket.on('record-control', async (_event, _ack) => {";
const s = bundle.indexOf(startTok);
check("record-control handler present in the real bytes", s !== -1);
if (s !== -1) {
    // Balance braces from the arrow function's own `{` to find its end.
    let i = bundle.indexOf("{", s + startTok.length - 1);
    let depth = 0, end = -1;
    for (; i < bundle.length; i++) {
        if (bundle[i] === "{") depth++;
        else if (bundle[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    check("handler body balances braces", end !== -1);
    check("the char right after the matched brace closes the .on() call", bundle[end + 1] === ")");
    const body = bundle.slice(s, end + 2); // "socket.on('record-control', async (_event, _ack) => { ... })"

    const STUB_SECRET = "stub-secret-do-not-log-me-0123456789";
    const logs = [];
    const pending = new Map();
    let published = 0;
    const sandbox = {
        console: { warn: (...a) => logs.push(a.map(String).join(" ")), log: (...a) => logs.push(a.map(String).join(" ")) },
        setTimeout: () => {},
        Date: Date, JSON: JSON, String: String, Math: Math, Object: Object,
        process: { env: { PRIVATE_CALL_SECRET: STUB_SECRET } },
        __webpack_require__: () => ({ default: { post: async () => { throw new Error("network stub: not reached in shape tests"); } } }),
        SocketController: {
            mcmIncallEnforce: () => sandbox.__mode || "report",
            mcmIncallUuid: () => "generated-uuid",
            mcmPendingPause: pending,
            mcmIncallActor: (sock) => ({ by: sock.user.uuid, ext: sock.user.extension, domain: sock.user.domain, company_uuid: "c1" }),
            mcmIncallWrite: async () => ({ ok: false, why: "network-stub" }),
            mcmIncallRetryPause: () => {},
        },
        NatsController_1: { NatsController: { eslPublishConfernceEvents: () => { published += 1; } } },
        socket: null,
    };
    vm.createContext(sandbox);
    // Wrap as `socket.on('record-control', H)` and capture H via a fake .on().
    const wrapped = "(function(){ var __h; var socket = { on: function(name, fn){ __h = fn; }, user: {}, emit: function(){} };"
        + " Object.defineProperty(socket, 'emit', { value: function(name, out) { if (typeof this.__onEmit === 'function') this.__onEmit(name, out); }, writable: true });"
        + " " + body + "; return function(sockUser, data, ack){ socket.user = sockUser; socket.__onEmit = ack.__onEmit; return __h({data: data}, ack); }; })()";
    let makeCall;
    try { makeCall = vm.runInContext(wrapped, sandbox); }
    catch (e) { check("handler compiles standalone", false); console.log("      " + e.message); }

    if (makeCall) {
        check("handler compiles standalone", true);
        let acked, refused;
        const run = async (data) => {
            published = 0; acked = undefined; refused = undefined; logs.length = 0;
            const ack = (out) => { acked = out; };
            ack.__onEmit = (name, out) => { if (name === "record-control-refused") refused = out; };
            await makeCall({ domain: "d1.example", extension: "100", uuid: "actor-1" }, data, ack);
        };

        await run({ call_uuid: "u1", action: "pause" }); // no reason_code
        check("(e) pause with no reason_code -> reason-required (report mode)", refused && refused.code === "reason-required");
        check("nothing published for a shape refusal", published === 0);

        sandbox.__mode = "enforce";
        await run({ call_uuid: "u1", action: "pause" });
        check("(e) pause with no reason_code -> reason-required (enforce mode too - shape check, not the switch)", refused && refused.code === "reason-required");
        sandbox.__mode = "report";

        await run({ call_uuid: "u2", action: "pause", reason_code: "PCI_CARD_ENTRY" });
        check("(g) a valid pause publishes before the audit write resolves", published === 1);
        check("(g) pause acks with an audit_id", !!acked && acked.ok === true && !!acked.audit_id);
        check("pending-pause map holds the call after a pause", pending.has("u2"));

        // (h) resume while pause unconfirmed
        await run({ call_uuid: "u2", action: "resume" });
        check("(h) resume allowed with a warn while pause unconfirmed (report mode)", published === 1 && logs.some((l) => l.includes("audit-unavailable")));
        sandbox.__mode = "enforce";
        await run({ call_uuid: "u2", action: "resume" });
        check("(h) resume refused audit-unavailable while pause unconfirmed (enforce mode)", refused && refused.code === "audit-unavailable" && published === 0);
        sandbox.__mode = "report";

        check("(f) the stub secret never appears in a captured log line", !logs.some((l) => l.includes(STUB_SECRET)));
    }
}

/* -------------------------------------------------------- (i) unreconciled */
/* The unreconciled-pause line is raised from the LOOP insertion (call-hangup
   branch), not from the record-control handler - checked for presence and
   shape against the real bytes; exercising the nine-event loop end to end
   needs the same socket/data fixtures verify-hangup-tenant.cjs already
   builds, which this file does not duplicate. */
check("the loop carries the unreconciled-pause decision line",
    bundle.includes("decision: 'unreconciled-pause'"));

console.log("");
console.log(fail === 0 ? "ALL PASS (" + pass + ")" : "FAIL (" + fail + " of " + (pass + fail) + ")");
process.exit(fail === 0 ? 0 : 1);

})();
