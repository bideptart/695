/* What the patched call-control bytes DO when somebody asks to move, merge,
 * park, separate or transfer a call.
 *
 * The sibling of verify-hangup-tenant.cjs, and built on the same lesson: assert
 * on the COMMANDS ACTUALLY ISSUED, not on a verdict. Every handler here is
 * lifted out of the REAL patched bundle and run with a recording ESL stub, so
 * what is checked is the list of `{command, arg}` objects FreeSWITCH would
 * really have been handed.
 *
 * One section per row of the sweep table in ../RESCUE-HANGUP-EVIDENCE.md.
 * Every refusal has an ALLOWED control of the same shape: a guard that refuses
 * everybody looks identical to a guard that works.
 *
 * Nothing here touches 104.194.8.181. It reads local replicas of the live
 * bytes, joins no call, moves no channel and emits no socket event.
 *
 * Run: node verify-callctl-tenant.cjs <lifecycle-work-dir>
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-callctl-tenant.cjs <work-dir>"); process.exit(2); }
const PKG = path.resolve(__dirname, "..");
const LIVE = path.join(PKG, "live-bytes", "20260921-1403");

let pass = 0, fail = 0;
const check = (label, want, got) => {
    if (JSON.stringify(want) === JSON.stringify(got)) { pass += 1; console.log("    PASS  " + label); }
    else { fail += 1; console.log("    FAIL  " + label + "  expected " + JSON.stringify(want) + ", got " + JSON.stringify(got)); }
};
const applyTo = (script, root) => {
    try { execFileSync("bash", [path.join(PKG, script), "--apply", "--root", root], { stdio: "pipe" }); return 0; }
    catch (e) { return e.status === undefined ? 1 : e.status; }
};

/* --------------------------------------------------------------- fixtures */
/* The same shapes the hang-up harness uses, measured in the live journal on 181. */
const QA = "a1a1a1a1a1a1a1a1a1a1a1a1";
const QB = "b2b2b2b2b2b2b2b2b2b2b2b2";
const QC = "c3c3c3c3c3c3c3c3c3c3c3c3";
const DOMAIN_A = "1789455782231.mycountrymobile.com";
const DOMAIN_B = "1789462060143.mycountrymobile.com";
const AGENT_EXT = "3640";
const OTHER_EXT = "9717";
const SUPER_EXT = "4251";
const BETA_EXT = "5208";

const OWN_UUID = "702226f0-a40b-42cb-8548-20388dadf504";
const PARTNER_UUID = "dac2f6af-565a-483d-8201-872f45aeda86";
const COLLEAGUE_UUID = "184bd1cf-58cc-4d70-9205-b61852b1d3e7";
const VICTIM_UUID = "582facd8-2d16-1240-78a5-d05099d2b693";

const CHANNELS = {};
CHANNELS[OWN_UUID] = { ext: AGENT_EXT, domain: DOMAIN_A, queue: QA };
CHANNELS[PARTNER_UUID] = { ext: AGENT_EXT, domain: DOMAIN_A, queue: QA };
CHANNELS[COLLEAGUE_UUID] = { ext: OTHER_EXT, domain: DOMAIN_A, queue: QB };
CHANNELS[VICTIM_UUID] = { ext: BETA_EXT, domain: DOMAIN_B, queue: QC };

/* The ESL stub. It RECORDS: `issued` is what the switch would really be told. */
function makeEsl(opts) {
    const o = opts || {};
    const known = o.channels === undefined ? CHANNELS : o.channels;
    const st = { issued: [], asked: [] };
    st.api = async (cmd, arg, fsServer) => {
        st.asked.push(cmd + " " + arg);
        if (cmd === "show channels as json") {
            if (known === null) return "";
            const rows = Object.keys(known).map((u) => ({
                uuid: u, call_uuid: u,
                name: "sofia/internal/" + known[u].ext + "@" + known[u].domain,
                direction: "inbound", state: "CS_EXECUTE", callstate: "ACTIVE",
                context: "default", cid_num: known[u].ext, dest: "", accountcode: "",
            }));
            return JSON.stringify({ row_count: rows.length, rows: rows });
        }
        if (cmd === "uuid_getvar") {
            const bits = String(arg).split(" ");
            const row = known && known[bits[0]];
            if (bits[1] === "sip_h_X-Domain") return row ? row.domain : "";
            if (bits[1] === "cc_queue_id") return row && row.queue ? row.queue : "_undef_";
        }
        if (cmd === "uuid_setvar") { st.issued.push({ command: "uuid_setvar", arg: String(arg) }); return "+OK"; }
        if (cmd === "valet_info") return "<lot name=\"x\"></lot>";
        return "";
    };
    st.event = (payload) => { st.issued.push({ command: payload.command, arg: String(payload.arg) }); return true; };
    st.execute = (app, arg, uuid) => { st.issued.push({ command: app, arg: String(arg) + " " + uuid }); };
    return st;
}

/* ------------------------------------------ lift the real patched guards out */
const HG_HEAD = "const __mcmHangup=(function(){";
const HG_TAIL = "varValue:varValue,identity:identity};})();";
const CC_HEAD = "const __mcmCallCtl=(function(){";
const CC_TAIL = "safeArg:safeArg,varAllowed:varAllowed,SETVAR_ALLOW:SETVAR_ALLOW};})();";
const MON_HEAD = "/*MCM_MONITOR_SNIPPET_START*/const __mcmMonitor=(function(t){";
const MON_TAIL = "snapshotStatus:snapshotStatus};})(t);";

function slice(text, head, tail) {
    const i = text.indexOf(head), j = text.indexOf(tail);
    if (i === -1 || j === -1 || j < i) throw new Error("could not find " + head.slice(0, 30) + " in the bundle");
    return text.slice(i + head.length, j);
}

/* Both guards, the monitor helpers and the module bindings they reach lazily
 * (`o` the ESL module, `c` the monitor module, `Le` the conference member list)
 * are built in ONE sandbox, exactly as module 551 holds them. That is the whole
 * point: if __mcmCallCtl reached for a name its module does not have - the
 * defect the other lane's patch carries - this would throw here. */
function loadGuards(bundleText, opts) {
    const o = opts || {};
    const logs = [];
    const esl = o.esl || makeEsl({});
    const sandbox = {
        console: {
            log: (...a) => logs.push(a.map(String).join(" ")),
            warn: (...a) => logs.push(a.map(String).join(" ")),
            error: (...a) => logs.push(a.map(String).join(" ")),
        },
        process: { env: {} },
    };
    vm.createContext(sandbox);
    const monSrc = "(function(t){" + slice(bundleText, MON_HEAD, MON_TAIL) + MON_TAIL.slice(0, -"(t);".length);
    const MON = vm.runInNewContext(monSrc, sandbox, { timeout: 5000 })(() => ({ fsServer: "fs-test", ESLController: null }));

    const src =
        "(function(o, c, Le){" +
        HG_HEAD + slice(bundleText, HG_HEAD, HG_TAIL) + HG_TAIL +
        CC_HEAD + slice(bundleText, CC_HEAD, CC_TAIL) + CC_TAIL +
        "return { hangup: __mcmHangup, callctl: __mcmCallCtl };})";
    const make = vm.runInNewContext(src, sandbox, { timeout: 5000 });
    const mods = make(
        { ESLController: { api: esl.api, event: esl.event, execute: esl.execute }, fsServer: "127.0.0.1" },
        { __mcmMonitor: MON },
        (id) => (o.members || {})[id] || []);
    return { mod: mods.callctl, hangup: mods.hangup, MON, logs, sandbox, esl };
}

/* THE PIECE THAT MATTERS. Lift a whole patched handler body out of the bundle
 * and run it, so what is asserted on is the command list the switch would get.
 *
 * The bundle is one minified line and these handlers are adjacent members of
 * the same class, so the end of one is the start of the next. That is a
 * deterministic boundary; brace counting over minified code with template
 * literals and regex literals in it is not. `close` is asserted unique.
 *
 * The parameter names are the bundle's own minified free names. They have to
 * be: the body calls `E(e)`, `A(t)`, `T(l,...)`, `ye`, `O`, `Te`, `xn`, `Qe`,
 * `y`, `w`, `l` and `o` by those names. Every one of them is a stub; NONE of
 * them is the guard. */
function loadHandler(bundleText, open, close, params) {
    const from = bundleText.indexOf(open);
    const to = bundleText.indexOf(close, from);
    if (from === -1 || to === -1 || to < from) throw new Error("could not bound " + open.slice(0, 40));
    let body = bundleText.slice(from + open.length, to);
    body = body.replace(/\}\s*$/, "");          /* the handler's own closing brace */
    return "(async function(" + params + "){" + body + "})";
}
/* Bounding each handler by the next one, and asserting each boundary is unique. */
const NEXT = {
    transfer: ["static async transferUuid(e){", "static async parkCall(e){", "o,ye,O,ge,Te,c,E,V,A,T,__mcmCallCtl,e"],
    separate: ["static async seperateCall(e){", "static async transferUuid(e){", "o,xn,__mcmCallCtl,e"],
    merge: ["static async mergeCall(e){", "static async seperateCall(e){", "o,l,xn,__mcmCallCtl,e"],
    park: ["static async parkCall(e){", "static async hangupUuid(e){", "o,l,y,w,Qe,__mcmCallCtl,e"],
};

/* `E` and `A` in the bundle are NOT free-form: N() admits exactly ten words and
   returns "" for anything else, and A() maps those ten to eight fixed dialplan
   contexts. The stubs have to behave the same way or the sweep would report a
   browser-named context the real code cannot produce. Asserted against the
   bundle in section 0. */
const TRANSFER_TYPES = ["EXTENSION", "QUEUE", "IVR", "DEPARTMENT", "GROUP", "PHONE", "NUMBER",
    "VOICEMAIL", "VOICEMAILGROUP", "AI"];
const N_STUB = (v) => (TRANSFER_TYPES.indexOf(String(v || "").trim().toUpperCase()) !== -1
    ? String(v).trim().toUpperCase() : "");
const E_STUB = (d) => N_STUB(d.transfer_type || d.transferType || d.target_type || d.targetType ||
    d.forward_type || d.forwardType) || (N_STUB(d.type) ||
    (String(d.type || "").toLowerCase() === "call-transfer" && d.value ? "EXTENSION" : ""));
const A_STUB = (ty) => ({ EXTENSION: "extension", QUEUE: "queue", IVR: "ivr", DEPARTMENT: "department",
    GROUP: "department", PHONE: "number", NUMBER: "number", VOICEMAIL: "voicemail",
    VOICEMAILGROUP: "voicemailgroup", AI: "ai" })[ty] || String(ty).toLowerCase();

const REPORT = { tenant: "", reach: "" };
const TENANT_ON = { tenant: "enforce", reach: "" };
const BOTH_ON = { tenant: "enforce", reach: "enforce" };

const STAMP = (ext, domain, by) => ({
    tenant_proof: "socket-api", domain: domain || DOMAIN_A,
    requested_by: by || "user-uuid-G", requested_extension: ext,
    supervisor_extension: ext, extension: ext,
});
const asG = STAMP(AGENT_EXT, DOMAIN_A, "user-uuid-G");
const asS = STAMP(SUPER_EXT, DOMAIN_A, "user-uuid-S");

/* ====================================================================== */
(async function main() {

console.log("\n  esl-manager lib/index.js: the call-control guard, applied");
const root = path.join(work, "apply-esl-callctl-tenant", "root");
check("re-applied for this check", 0, applyTo("apply-esl-callctl-tenant.sh", root));
const T = fs.readFileSync(path.join(root, "index.js"), "utf8");
check("the bundle carries the marker", true, T.indexOf("MCM_CALLCTL_TENANT_ESL_V1") !== -1);
check("it is still one line", 1, T.split("\n").filter((l) => l.length).length);
check("the hang-up guard is still there and is the one being reused", true,
    T.indexOf("MCM_HANGUP_TENANT_ESL_V2") !== -1 && T.indexOf("__mcmHangup.decideTargets") !== -1);

const socketRoot = path.join(work, "apply-socket-callctl-identity", "root");
check("socket-api re-applied for these checks", 0, applyTo("apply-socket-callctl-identity.sh", socketRoot));
const SOCK = fs.readFileSync(path.join(socketRoot, "src", "index.js"), "utf8");
check("the carrier carries its marker", true, SOCK.indexOf("MCM_CALLCTL_IDENTITY_V1") !== -1);

/* ------------------------------------------------------------------ 00 */
console.log("\n  0. STATIC: every browser-reachable channel command now sits behind a gate");
{
    const gated = [
        ["transferUuid   -> uuid_transfer", "static async transferUuid(e){", "__mcmCallCtl.gateTransfer"],
        ["seperateCall   -> uuid_setvar + uuid_transfer", "static async seperateCall(e){", "__mcmCallCtl.gateSeparate"],
        ["addCallToConf  -> conference dial", "static async addCallToConf(e){", "__mcmCallCtl.gateConfAdd"],
        ["mergeCall      -> uuid_transfer + conference dial", "static async mergeCall(e){", "__mcmCallCtl.gateMerge"],
        ["parkCall       -> valet_park", "static async parkCall(e){", "__mcmCallCtl.gatePark"],
        ["hangupUuid     -> uuid_kill", "static async hangupUuid(e){", "__mcmHangup.decideTargets"],
    ];
    for (const [name, open, gate] of gated) {
        const at = T.indexOf(open);
        const gateAt = T.indexOf(gate, at);
        check(name + ": gated", true, at !== -1 && gateAt !== -1 && gateAt - at < 4000);
    }
    // CA-Q6, 23 Sep 2026: removeCallToConf is NOT gated by this lane. It
    // forwards to the other lane's confMemberControl, whose own gate already
    // refuses a tenant mismatch before any switch command. Proven, not assumed.
    check("removeCallToConf forwards to the other lane's gated confMemberControl", true,
        T.indexOf("static async removeCallToConf(e){return this.confMemberControl(") !== -1);
    /* The decision must come BEFORE the command, in every one of them. */
    for (const [name, open, gate, cmd] of [
        ["transferUuid", "static async transferUuid(e){", "gateTransfer", 'command:"uuid_transfer"'],
        ["seperateCall", "static async seperateCall(e){", "gateSeparate", 'command:"uuid_setvar"'],
        ["parkCall", "static async parkCall(e){", "gatePark", "valet_park"],
    ]) {
        const at = T.indexOf(open);
        check(name + ": the decision is taken BEFORE the command", true,
            T.indexOf(gate, at) < T.indexOf(cmd, at));
    }
    /* The transfer TYPE the browser sends cannot name a dialplan context: N()
       admits ten words and returns "" for anything else. This is what lets the
       sweep's E/A stubs be trusted. */
    check("the transfer type is restricted to a closed list in the bundle", true,
        T.indexOf('new Set(["EXTENSION","QUEUE","IVR","DEPARTMENT","GROUP","PHONE","NUMBER","VOICEMAIL","VOICEMAILGROUP","AI"])') !== -1);
    check("  CONTROL: a word that is not on it is not in that set", false,
        T.indexOf('"ZZQQNOTATYPE"') !== -1);

    /* THE SETVAR ALLOWLIST, asserted statically. Every uuid_setvar arg in the
       bundle names a LITERAL variable, and every one of those literals is on
       the list. A browser never names a variable, and this is what proves it. */
    const allow = JSON.parse("[" + T.slice(T.indexOf("const SETVAR_ALLOW=[") + "const SETVAR_ALLOW=".length + 1,
        T.indexOf("];", T.indexOf("const SETVAR_ALLOW=["))) + "]");
    check("the allowlist was read out of the patched bundle", true, allow.length === 9);
    const setvars = [];
    for (let i = T.indexOf("uuid_setvar"); i !== -1; i = T.indexOf("uuid_setvar", i + 1)) {
        const seg = T.slice(i, i + 200);
        const m = seg.match(/arg:\s*`\$\{[^}]*\}\s+([A-Za-z_][A-Za-z0-9_:\-]*)\s/) ||
                  seg.match(/api\("uuid_setvar",\s*`\$\{[^}]*\}\s+\$\{([a-zA-Z]+)\}/);
        if (m) setvars.push(m[1]);
    }
    check("every uuid_setvar in the bundle names a literal or a server-chosen name", true, setvars.length >= 3);
    const named = setvars.filter((v) => /^[a-zA-Z]$/.test(v) === false);
    const offList = named.filter((v) => allow.indexOf(v) === -1);
    check("  and every literal it names is on the allowlist", [], offList);
    check("  CONTROL: a name that is NOT on the list is reported by the same test",
        ["not_on_the_list"], ["not_on_the_list"].filter((v) => allow.indexOf(v) === -1));
}

/* ------------------------------------------------------------------ 01 */
console.log("\n  1. the guards load together, with no hidden module dependency");
let rt = loadGuards(T, {});
check("both guards build in one module scope", ["object", "object"], [typeof rt.mod, typeof rt.hangup]);
check("the call-control guard exports every gate the handlers call",
    ["function", "function", "function", "function", "function", "function"],
    ["gateTransfer", "gateSeparate", "gateConfAdd", "gateConfCreate", "gateMerge", "gatePark"].map((k) => typeof rt.mod[k]));
check("it reuses the hang-up guard's decision rather than writing a second one", true,
    T.indexOf("__mcmHangup.decideTargets({data:data,targets:targets") !== -1);
check("it names __mcmConfCtl nowhere", 0,
    (slice(T, CC_HEAD, CC_TAIL).match(/__mcmConfCtl/g) || []).length);
check("  CONTROL: the bundle DOES still contain __mcmConfCtl, so that zero can be seen", true,
    T.indexOf("__mcmConfCtl") !== -1);

/* THE OTHER LANE'S DEFECT, re-verified with a control. Not fixed here. */
console.log("\n  1b. §2.6 re-verified: the conference-control lane's __mcmConfCtl is out of scope");
{
    const declared = (T.match(/const __mcmConfCtl/g) || []).length;
    check("__mcmConfCtl is declared exactly once", 1, declared);
    check("and the module that declares it EXPORTS it zero times", 0, (T.match(/n\.__mcmConfCtl/g) || []).length);
    check("  CONTROL: __mcmMonitor, which works, IS exported once", 1,
        (T.match(/n\.__mcmMonitor=__mcmMonitor/g) || []).length);
    check("  CONTROL: and module 551 imports it as c.__mcmMonitor", 1, (T.match(/const h=c\.__mcmMonitor;/g) || []).length);
    /* confMemberControl references it bare, and there is no `c.__mcmConfCtl`
       or any other import of it inside that module. */
    check("confMemberControl still references it BARE", true,
        T.indexOf("__mcmConfCtl.decide(") !== -1 && T.indexOf("c.__mcmConfCtl") === -1);
}

/* ------------------------------------------------------- the four handlers */
for (const k of Object.keys(NEXT)) {
    check("boundary for " + k + " is unique in the bundle", [1, 1],
        [T.split(NEXT[k][0]).length - 1, T.split(NEXT[k][1]).length - 1]);
}
const HANDLERS = {};
for (const k of Object.keys(NEXT)) HANDLERS[k] = loadHandler(T, NEXT[k][0], NEXT[k][1], NEXT[k][2]);
check("each lifted handler still carries its gate", true,
    HANDLERS.transfer.indexOf("gateTransfer") !== -1 && HANDLERS.separate.indexOf("gateSeparate") !== -1 &&
    HANDLERS.merge.indexOf("gateMerge") !== -1 && HANDLERS.park.indexOf("gatePark") !== -1);

/* Run one patched handler with stubs for everything that is not the guard. */
async function run(which, payload, env, opts) {
    const o = opts || {};
    const esl = makeEsl(o);
    const guards = loadGuards(T, { esl: esl, members: o.members });
    guards.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
    guards.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
    const box = {
        console: { log: () => {}, warn: (...a) => guards.logs.push(a.map(String).join(" ")) },
        process: guards.sandbox.process,
        JSON: JSON, Object: Object, String: String, Array: Array, Boolean: Boolean,
        Date: Date, Map: Map, Set: Set, RegExp: RegExp, Promise: Promise, Error: Error, Number: Number,
    };
    vm.createContext(box);
    const o_ = { ESLController: { api: esl.api, event: esl.event, execute: esl.execute }, fsServer: "127.0.0.1" };
    const tracked = new Map();
    if (o.tracked) tracked.set(o.trackedKey || payload.uuid || payload.uniqueId || "", o.tracked);
    const store = { getState: () => ({ bridgeCalls: o.bridgeCalls || [], conferenceMembers: o.conferenceMembers || [] }) };

    if (which === "transfer") {
        const fn = vm.runInNewContext(HANDLERS.transfer, box, { timeout: 5000 });
        await fn(o_, (u) => u, tracked, () => "", () => ({}),
            { NatsController: { publishCallcenterEvents: () => {} } },
            E_STUB, (v) => String(v || ""), A_STUB,
            async (uuid, n) => { await esl.api("uuid_setvar", uuid + " forward_name " + n.name); },
            guards.mod, payload);
    } else if (which === "separate") {
        const fn = vm.runInNewContext(HANDLERS.separate, box, { timeout: 5000 });
        await fn(o_, async () => {}, guards.mod, payload);
    } else if (which === "merge") {
        const fn = vm.runInNewContext(HANDLERS.merge, box, { timeout: 5000 });
        await fn(o_, { store: store }, async () => {}, guards.mod, payload);
    } else if (which === "park") {
        const fn = vm.runInNewContext(HANDLERS.park, box, { timeout: 5000 });
        await fn(o_, { store: store }, () => o.leg || "", new Map(), (v) => String(v || ""), guards.mod, payload);
    }
    return { issued: esl.issued, logs: guards.logs.slice() };
}

const reasonIn = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"call-control"') !== -1) || "";
    const m = line.match(/"reason":"([^"]*)"/);
    return m ? m[1] : "";
};
const decisionIn = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"call-control"') !== -1) || "";
    const m = line.match(/"decision":"([^"]*)"/);
    return m ? m[1] : "";
};
const innerReason = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
    const m = line.match(/"reason":"([^"]*)"/);
    return m ? m[1] : "";
};
const innerDecision = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
    const m = line.match(/"decision":"([^"]*)"/);
    return m ? m[1] : "";
};
/* The reason, from whichever of the two lines actually took the decision. */
const whyAnywhere = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) ||
                 logs.find((l) => l.indexOf('"kind":"call-control"') !== -1) || "";
    const m = line.match(/"reason":"([^"]*)"/);
    return m ? m[1] : "";
};
const decidedAnywhere = (logs) => {
    const line = logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) ||
                 logs.find((l) => l.indexOf('"kind":"call-control"') !== -1) || "";
    const m = line.match(/"decision":"([^"]*)"/);
    return m ? m[1] : "";
};
const argsFor = (issued, cmd) => issued.filter((c) => c.command === cmd).map((c) => c.arg);
/* THE DETECTOR THAT MATTERS. A uuid_* command acts on the channel named by the
   FIRST token of its argument; a `conference` command acts on the conference
   named by its first token. A foreign uuid appearing later is a DESTINATION -
   a dialplan lookup that will simply fail - not an action on somebody's call,
   and calling those the same thing would make this test lie in both directions. */
const actsOn = (issued, id) => issued.some((c) => String(c.arg).trim().split(/\s+/)[0] === id);
/* A tenant leak of the other kind: the caller's own channel carrying somebody
   else's domain into a channel variable, a park lot or a conference. */
const carries = (issued, domain) => issued.some((c) =>
    c.arg.indexOf("X-Domain=" + domain) !== -1 || c.arg.indexOf("park-" + domain) !== -1 ||
    c.arg.indexOf("sip_h_X-Domain " + domain) !== -1);
const mentions = (issued, id) => issued.some((c) => c.arg.indexOf(id) !== -1);

/* ------------------------------------------------------------------ 02 */
console.log("\n  2. call-transfer -> uuid_transfer  (the denial-of-service path)");
{
    /* FIRST, the reading this lane owes: socket-api forces the destination to
       the caller's OWN extension, so this is DoS, not redirection. */
    const sockLive = fs.readFileSync(path.join(LIVE, "socket-api", "dist", "src", "index.js"), "utf8");
    check("VERIFIED: socket-api overwrites the transfer destination with the token's extension", true,
        sockLive.indexOf("data.value = String(u.extension ") !== -1);
    check("  and refuses a blank one", true, sockLive.indexOf("[take-call] refused: no extension/domain") !== -1);
    check("  CONTROL: it does NOT overwrite the target uuid", false,
        sockLive.indexOf("data.uuid = String(u.") !== -1);

    const own = await run("transfer", Object.assign({ uuid: OWN_UUID, value: AGENT_EXT, type: "call-transfer",
        allowed_queue_uuids: [] }, asG), BOTH_ON);
    check("CONTROL: your own call is transferred, enforce -> uuid_transfer issued", 1,
        argsFor(own.issued, "uuid_transfer").length);
    check("  and it is your own leg", true, argsFor(own.issued, "uuid_transfer")[0].indexOf(OWN_UUID) === 0);

    const cross = await run("transfer", Object.assign({ uuid: VICTIM_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: null }, asS), TENANT_ON);
    check("company A transferring company B's call, enforce -> NO command issued", [], cross.issued);
    check("  the action is refused as a whole", ["refused", "target-not-yours"],
        [decisionIn(cross.logs), reasonIn(cross.logs)]);
    check("  and the per-target line underneath says why", ["refused", "tenant-mismatch"],
        [innerDecision(cross.logs), innerReason(cross.logs)]);

    const crossRep = await run("transfer", Object.assign({ uuid: VICTIM_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: null }, asS), REPORT);
    check("the same in report -> the command IS issued, so enforce is what refused", true,
        argsFor(crossRep.issued, "uuid_transfer").length > 0);
    check("  and logged as would-refuse", ["would-refuse", "tenant-mismatch"],
        [innerDecision(crossRep.logs), innerReason(crossRep.logs)]);

    const inReach = await run("transfer", Object.assign({ uuid: COLLEAGUE_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: [QB] }, asS), BOTH_ON);
    check("CONTROL: a supervisor of that queue, same call -> issued", true,
        argsFor(inReach.issued, "uuid_transfer").length > 0);
    const outReach = await run("transfer", Object.assign({ uuid: COLLEAGUE_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: [QA] }, asS), BOTH_ON);
    check("a supervisor of ANOTHER queue, same call -> NO command", [], outReach.issued);

    /* The ESL wire. `r=V(name)` decodes percent-escapes before it is written. */
    const inject = await run("transfer", Object.assign({ uuid: OWN_UUID, value: AGENT_EXT, type: "call-transfer",
        name: "bob\nbgapi uuid_kill " + VICTIM_UUID, allowed_queue_uuids: [] }, asG), TENANT_ON);
    check("a newline in the transfer NAME -> NO command issued at all", [], inject.issued);
    check("  reason", "unsafe-argument", reasonIn(inject.logs));
    const brace = await run("transfer", Object.assign({ uuid: OWN_UUID, value: "1000,sip_h_X-Domain=" + DOMAIN_B,
        type: "call-transfer", allowed_queue_uuids: [] }, asG), TENANT_ON);
    check("a comma in the transfer VALUE -> NO command issued", [], brace.issued);
    check("  CONTROL: the same request with a plain extension IS issued", true,
        (await run("transfer", Object.assign({ uuid: OWN_UUID, value: "1000", type: "call-transfer",
            allowed_queue_uuids: [] }, asG), TENANT_ON)).issued.length > 0);
}

/* ------------------------------------------------------------------ 03 */
console.log("\n  3. call-seperate -> uuid_setvar + uuid_transfer  (the redirection path)");
{
    const CONF = OWN_UUID + "_" + PARTNER_UUID;
    const own = await run("separate", Object.assign({ uniqueId: OWN_UUID, confId: CONF, newcall: "1001",
        allowed_queue_uuids: [] }, asG), BOTH_ON);
    check("CONTROL: separating your own leg out of your own conference -> both commands issued",
        [1, 1], [argsFor(own.issued, "uuid_setvar").length, argsFor(own.issued, "uuid_transfer").length]);

    const cross = await run("separate", Object.assign({ uniqueId: VICTIM_UUID, confId: CONF, newcall: "1001",
        allowed_queue_uuids: null }, asS), TENANT_ON);
    check("company A separating company B's channel -> NO command issued", [], cross.issued);
    check("  and company B's uuid appears in nothing", false, mentions(cross.issued, VICTIM_UUID));

    const crossRep = await run("separate", Object.assign({ uniqueId: VICTIM_UUID, confId: CONF, newcall: "1001",
        allowed_queue_uuids: null }, asS), REPORT);
    check("the same in report -> issued, and logged", [2, "would-refuse", "tenant-mismatch"],
        [crossRep.issued.length, innerDecision(crossRep.logs), innerReason(crossRep.logs)]);

    /* The dial-string break-out: `newcall` is interpolated straight in. */
    const inject = await run("separate", Object.assign({ uniqueId: OWN_UUID, confId: CONF,
        newcall: "1001 XML public", allowed_queue_uuids: [] }, asG), TENANT_ON);
    check("a space in `newcall` -> NO command issued", [], inject.issued);
    check("  reason", "unsafe-argument", reasonIn(inject.logs));

    /* A conference in ANOTHER tenant, named by the browser. */
    const foreign = await run("separate", Object.assign({ uniqueId: OWN_UUID, confId: "theirconf",
        newcall: "1001", allowed_queue_uuids: [] }, asG), TENANT_ON,
        { members: { theirconf: [{ uniqueId: VICTIM_UUID, confId: "theirconf", domain: DOMAIN_B, userNumber: BETA_EXT }] } });
    check("a conference whose members are in another tenant -> NO command issued", [], foreign.issued);
    check("  reason", "conference-other-tenant", reasonIn(foreign.logs));
    const mine = await run("separate", Object.assign({ uniqueId: OWN_UUID, confId: "myconf",
        newcall: "1001", allowed_queue_uuids: [] }, asG), TENANT_ON,
        { members: { myconf: [{ uniqueId: OWN_UUID, confId: "myconf", domain: DOMAIN_A, userNumber: AGENT_EXT }] } });
    check("  CONTROL: the same shape in YOUR tenant is issued", 2, mine.issued.length);
    const guessed = await run("separate", Object.assign({ uniqueId: OWN_UUID, confId: "conf-1",
        newcall: "1001", allowed_queue_uuids: [] }, asG), TENANT_ON, { members: {} });
    check("a guessed conference name with no members and no uuid in it -> NO command", [], guessed.issued);
    check("  reason", "conference-unreadable", reasonIn(guessed.logs));
}

/* ------------------------------------------------------------------ 04 */
console.log("\n  4. add-call-conf -> conference ... dial");
{
    const guards = () => loadGuards(T, {});
    const ask = async (data, env, members) => {
        const g = loadGuards(T, { members: members || {} });
        g.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
        g.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
        const r = await g.mod.gateConfAdd({ data: data });
        return { r, logs: g.logs.slice() };
    };
    void guards;
    const CONF = OWN_UUID + "_" + PARTNER_UUID;

    const own = await ask(Object.assign({ confId: CONF, sipUser: AGENT_EXT, newcall: "1001",
        domain: DOMAIN_A, allowed_queue_uuids: [] }, asG), BOTH_ON);
    check("CONTROL: adding somebody to your OWN conference -> allowed", true, own.r.allow);

    const cross = await ask(Object.assign({ confId: VICTIM_UUID + "_" + VICTIM_UUID, sipUser: SUPER_EXT,
        newcall: "1001", domain: DOMAIN_A, allowed_queue_uuids: null }, asS), TENANT_ON);
    check("company A adding to a conference built from company B's legs -> refused", false, cross.r.allow);

    const crossRep = await ask(Object.assign({ confId: VICTIM_UUID + "_" + VICTIM_UUID, sipUser: SUPER_EXT,
        newcall: "1001", domain: DOMAIN_A, allowed_queue_uuids: null }, asS), REPORT);
    check("  the same in report -> allowed and logged", [true, "would-refuse"],
        [crossRep.r.allow, innerDecision(crossRep.logs)]);

    const brace = await ask(Object.assign({ confId: CONF, sipUser: AGENT_EXT,
        newcall: "1001}loopback/9999/internal,x=y{", domain: DOMAIN_A, allowed_queue_uuids: [] }, asG), TENANT_ON);
    check("a brace in `newcall` breaking out of the variable block -> refused", false, brace.r.allow);
    check("  reason", "unsafe-argument", reasonIn(brace.logs));
    const otherDomain = await ask(Object.assign({}, asG, { confId: CONF, sipUser: AGENT_EXT,
        newcall: "1001", domain: "a b", allowed_queue_uuids: [] }), TENANT_ON);
    check("a space in `domain` -> refused", false, otherDomain.r.allow);
    check("  CONTROL: the same payload with a normal domain is allowed", true,
        (await ask(Object.assign({ confId: CONF, sipUser: AGENT_EXT, newcall: "1001",
            domain: DOMAIN_A, allowed_queue_uuids: [] }, asG), TENANT_ON)).r.allow);

    /* Branch I: no confId, both legs named by the browser. */
    const create = await ask(Object.assign({ callerUniqueId: OWN_UUID, childUniqueId: PARTNER_UUID,
        allowed_queue_uuids: [] }, asG), BOTH_ON);
    check("CONTROL: creating a conference from two of YOUR OWN legs -> allowed", true, create.r.allow);
    const createCross = await ask(Object.assign({ callerUniqueId: OWN_UUID, childUniqueId: VICTIM_UUID,
        allowed_queue_uuids: [] }, asG), TENANT_ON);
    check("one of the two legs in company B -> refused, atomically", false, createCross.r.allow);
    check("  reason", "target-not-yours", createCross.r.reason);
}

/* ------------------------------------------------------------------ 05 */
console.log("\n  5. merge-call -> uuid_transfer + conference ... dial");
{
    const rowA = { sipCallId: "sip-A", callerUniqueId: OWN_UUID, calledUniqueId: PARTNER_UUID,
        callerUser: AGENT_EXT, calledUser: OTHER_EXT, domain: DOMAIN_A, fsServer: "127.0.0.1" };
    const rowB = { sipCallId: "sip-B", callerUniqueId: VICTIM_UUID, calledUniqueId: VICTIM_UUID,
        callerUser: BETA_EXT, calledUser: BETA_EXT, domain: DOMAIN_B, fsServer: "127.0.0.1" };

    const own = await run("merge", Object.assign({ sipCallId: "sip-A", sipUser: AGENT_EXT, newcall: "1001",
        allowed_queue_uuids: [] }, asG), BOTH_ON, { bridgeCalls: [rowA, rowB] });
    check("CONTROL: merging your OWN bridged call -> commands issued", true, own.issued.length >= 2);

    const cross = await run("merge", Object.assign({ sipCallId: "sip-B", sipUser: BETA_EXT, newcall: "1001",
        allowed_queue_uuids: null }, asS), TENANT_ON, { bridgeCalls: [rowA, rowB] });
    check("company A naming company B's sipCallId -> NO command issued", [], cross.issued);
    check("  and company B's uuid appears nowhere", false, mentions(cross.issued, VICTIM_UUID));
    check("  reason", "tenant-mismatch", reasonIn(cross.logs));
    check("  and that is the row test, before any channel is read", true,
        cross.logs.some((l) => l.indexOf('"channel_domain":"' + DOMAIN_B + '"') !== -1));

    const crossRep = await run("merge", Object.assign({ sipCallId: "sip-B", sipUser: BETA_EXT, newcall: "1001",
        allowed_queue_uuids: null }, asS), REPORT, { bridgeCalls: [rowA, rowB] });
    check("the same in report -> issued and logged", [true, "would-refuse"],
        [crossRep.issued.length > 0, decisionIn(crossRep.logs)]);

    const inject = await run("merge", Object.assign({ sipCallId: "sip-A", sipUser: AGENT_EXT,
        newcall: "1001/internal,sip_h_X-Domain=" + DOMAIN_B, allowed_queue_uuids: [] }, asG), TENANT_ON,
        { bridgeCalls: [rowA] });
    check("a comma in `newcall` -> NO command issued", [], inject.issued);
    check("  reason", "unsafe-argument", reasonIn(inject.logs));
}

/* ------------------------------------------------------------------ 06 */
console.log("\n  6. park-call -> valet_park, and the lot is always your own tenant's");
{
    const own = await run("park", Object.assign({ sipCallId: "sip-A", conferenceOwner: AGENT_EXT,
        allowed_queue_uuids: [] }, asG), BOTH_ON, { leg: OWN_UUID,
        bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, domain: DOMAIN_A }] });
    check("CONTROL: parking your own call -> valet_park issued", 1, argsFor(own.issued, "valet_park").length);
    check("  and the lot carries YOUR domain", true,
        argsFor(own.issued, "valet_park")[0].indexOf("park-" + DOMAIN_A) === 0);

    /* THE LEAK: `i = e.domain || r.domain` lets a browser name the park lot, so
       a call can be parked into ANOTHER tenant's lot for their staff to pick up.
       It is closed in two places, and both are tested here. */
    check("1 · the CARRIER: park-call is one of the events whose domain is overwritten", true,
        SOCK.indexOf("'park-call'") !== -1 && SOCK.indexOf("data.domain = mcmDomain;") !== -1);
    check("2 · the SWITCH: the lot comes from the stamped tenant, not from the payload's domain", true,
        T.indexOf("const s=`park-${mcmOkP.domain||i}`") !== -1 &&
        T.indexOf("domain:(me.stamped&&me.domain)?me.domain:\"\"") !== -1);
    check("  and the lot gatePark hands back IS the stamped tenant", DOMAIN_A,
        (await (loadGuards(T, {})).mod.gatePark({ data: Object.assign({}, asG), uuid: OWN_UUID,
            domain: DOMAIN_B })).domain);

    /* An UNSTAMPED park - the old carrier - keeps whatever esl-manager resolved,
       and under enforce the whole park is refused before any lot is chosen. */
    const unstampedPark = await run("park", { sipCallId: "sip-A", conferenceOwner: AGENT_EXT,
        domain: DOMAIN_B, allowed_queue_uuids: null }, TENANT_ON, { leg: OWN_UUID,
        bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, domain: DOMAIN_A }] });
    check("old carrier + enforce: no lot is chosen at all", [], unstampedPark.issued);
    check("  reason", "no-tenant-on-request", whyAnywhere(unstampedPark.logs));

    const cross = await run("park", Object.assign({ sipCallId: "sip-X", conferenceOwner: SUPER_EXT,
        allowed_queue_uuids: null }, asS), TENANT_ON, { leg: VICTIM_UUID,
        bridgeCalls: [{ sipCallId: "sip-X", callerUniqueId: VICTIM_UUID, domain: DOMAIN_B }] });
    check("parking company B's call -> NO command issued", [], cross.issued);
    check("  reason", "tenant-mismatch", innerReason(cross.logs));
}

/* ------------------------------------------------------------------ 07 */
console.log("\n  7. the generative sweep: a foreign uuid, and a foreign conference name,");
console.log("     fed into EVERY payload key of EVERY event, one at a time");
{
    const CONF = OWN_UUID + "_" + PARTNER_UUID;
    const FOREIGN_CONF = VICTIM_UUID + "_" + VICTIM_UUID;
    const shapes = [
        ["call-transfer", "transfer", Object.assign({ uuid: OWN_UUID, call_uuid: "", callUuid: "", uniqueId: "",
            value: AGENT_EXT, type: "call-transfer", name: AGENT_EXT, transfer_type: "EXTENSION",
            fsServer: "127.0.0.1", allowed_queue_uuids: [] }, asG), {}],
        ["call-seperate", "separate", Object.assign({ uniqueId: OWN_UUID, confId: CONF, newcall: "1001",
            fsServer: "127.0.0.1", allowed_queue_uuids: [] }, asG), {}],
        ["merge-call", "merge", Object.assign({ sipCallId: "sip-A", sipUser: AGENT_EXT, newcall: "1001",
            fsServer: "127.0.0.1", allowed_queue_uuids: [] }, asG),
            { bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, calledUniqueId: PARTNER_UUID,
                callerUser: AGENT_EXT, calledUser: OTHER_EXT, domain: DOMAIN_A, fsServer: "127.0.0.1" }] }],
        ["park-call", "park", Object.assign({ sipCallId: "sip-A", conferenceOwner: AGENT_EXT,
            allowed_queue_uuids: [] }, asG),
            { leg: OWN_UUID, bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, domain: DOMAIN_A }] }],
    ];
    const leaked = [];
    let everIssued = false;
    for (const [name, which, base, opts] of shapes) {
        for (const poison of [VICTIM_UUID, FOREIGN_CONF, DOMAIN_B]) {
            for (const k of Object.keys(base)) {
                const p = Object.assign({}, base); p[k] = poison;
                let r;
                try { r = await run(which, p, BOTH_ON, opts); }
                catch (e) { leaked.push(name + "." + k + " THREW " + e.message); continue; }
                if (actsOn(r.issued, VICTIM_UUID) || actsOn(r.issued, FOREIGN_CONF) ||
                    carries(r.issued, DOMAIN_B)) leaked.push(name + "." + k + " <- " + poison);
            }
        }
        /* the control, unpoisoned */
        const clean = await run(which, base, BOTH_ON, opts);
        if (clean.issued.length > 0) everIssued = true;
    }
    check("no key of any payload can put a foreign uuid, conference or domain in a command", [], leaked);
    check("  CONTROL: the same four shapes unpoisoned DO issue commands, so the sweep means something",
        true, everIssued);
}

/* ------------------------------------------------------------------ 08 */
console.log("\n  8. every legitimate caller this product has, in BOTH modes");
{
    /* Measured in this repository on 21 Sep 2026, with `call-hangup` (6) and
       `call-monitor` (1) as the positive controls and a made-up event (0) as
       the negative: `call-seperate`, `merge-call` and `conf-member-control`
       have NO emitter in the unified frontend at all. */
    const CONF = OWN_UUID + "_" + PARTNER_UUID;
    const callers = [
        ["dialpad-work-list.tsx:249      take a call to my phone", "transfer",
         Object.assign({ uuid: OWN_UUID, sipCallId: OWN_UUID, value: AGENT_EXT, type: "call-transfer",
             allowed_queue_uuids: [] }, asG), {}],
        ["stage-column.tsx:1145          park my call", "park",
         Object.assign({ type: "park-call", sipCallId: "sip-A", conferenceOwner: AGENT_EXT,
             allowed_queue_uuids: [] }, asG),
         { leg: OWN_UUID, bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, domain: DOMAIN_A }] }],
        ["dialpad-merge-list.tsx:158     merge two of my calls", "separate",
         Object.assign({ uniqueId: OWN_UUID, confId: CONF, newcall: "1001",
             allowed_queue_uuids: [] }, asG), {}],
    ];
    for (const [name, which, payload, opts] of callers) {
        for (const [mode, env] of [["report", REPORT], ["enforce", BOTH_ON]]) {
            const r = await run(which, payload, env, opts);
            check(name + " [" + mode + "] -> the command is issued", true, r.issued.length > 0);
        }
    }
    /* The two conference-add emitters, through the gate that guards them. */
    const g = loadGuards(T, {});
    g.sandbox.process.env.HANGUP_TENANT_ENFORCE = "enforce";
    g.sandbox.process.env.MONITOR_QUEUE_ENFORCE = "enforce";
    check("dialpad-add-user-list.tsx:225  add a colleague to my conference [enforce] -> allowed", true,
        (await g.mod.gateConfAdd({ data: Object.assign({ confId: CONF, sipUser: AGENT_EXT,
            newcall: "1001", domain: DOMAIN_A, allowed_queue_uuids: [] }, asG) })).allow);
    check("socket-events-context.tsx:3830 create a conference from two of my legs [enforce] -> allowed", true,
        (await g.mod.gateConfAdd({ data: Object.assign({ callerUniqueId: OWN_UUID,
            childUniqueId: PARTNER_UUID, allowed_queue_uuids: [] }, asG) })).allow);
    g.sandbox.process.env.HANGUP_TENANT_ENFORCE = "";
    g.sandbox.process.env.MONITOR_QUEUE_ENFORCE = "";
    check("  and the same two in report -> allowed", [true, true],
        [(await g.mod.gateConfAdd({ data: Object.assign({ confId: CONF, sipUser: AGENT_EXT,
            newcall: "1001", domain: DOMAIN_A, allowed_queue_uuids: [] }, asG) })).allow,
         (await g.mod.gateConfAdd({ data: Object.assign({ callerUniqueId: OWN_UUID,
            childUniqueId: PARTNER_UUID, allowed_queue_uuids: [] }, asG) })).allow]);
}

/* ------------------------------------------------------------------ 09 */
console.log("\n  9. either half ALONE must be safe, with a VICTIM's domain and uuid supplied");
{
    /* OLD socket-api + NEW esl-manager: no stamp arrives. The attack payload
       carries the victim's own domain, which is the case the first hang-up fix
       forgot. Report must allow everything; enforce must refuse. */
    const unstamped = { uuid: VICTIM_UUID, uniqueId: VICTIM_UUID, domain: DOMAIN_B, value: BETA_EXT,
        type: "call-transfer", confId: VICTIM_UUID + "_" + VICTIM_UUID, newcall: "1001",
        requested_extension: BETA_EXT, supervisor_extension: BETA_EXT, extension: BETA_EXT,
        allowed_queue_uuids: null };
    for (const which of ["transfer", "separate"]) {
        const rep = await run(which, unstamped, REPORT);
        check("old socket-api + " + which + ", report: the command still goes out", true, rep.issued.length > 0);
        check("  and it is written down", ["would-refuse", "no-tenant-on-request"],
            [decidedAnywhere(rep.logs), whyAnywhere(rep.logs)]);
        const enf = await run(which, unstamped, TENANT_ON);
        check("old socket-api + " + which + ", enforce: NO command issued", [], enf.issued);
        check("  reason is the missing stamp, not a tenant match", "no-tenant-on-request",
            whyAnywhere(enf.logs));
    }
    const forged = await run("transfer", Object.assign({}, unstamped, { tenant_proof: "browser-says-so" }), TENANT_ON);
    check("a browser-invented tenant_proof is not the stamp -> NO command", [], forged.issued);

    /* NEW socket-api + OLD esl-manager: the new carrier only ADDS fields. */
    const liveEsl = fs.readFileSync(path.join(LIVE, "esl-manager", "lib", "index.js"), "utf8");
    check("the live copy carries no call-control guard (CONTROL: it DOES carry uuid_transfer)",
        [false, true], [liveEsl.indexOf("MCM_CALLCTL_TENANT_ESL_V1") !== -1, liveEsl.indexOf("uuid_transfer") !== -1]);
    const readByOld = ["uuid", "call_uuid", "callUuid", "uniqueId", "confId", "newcall", "sipUser",
        "sipCallId", "callerUniqueId", "childUniqueId", "conferenceOwner", "value", "forward_value",
        "forwardValue", "extension", "name", "forward_name", "forwardName", "transfer_type", "transferType",
        "target_type", "targetType", "forward_type", "forwardType", "type", "fsServer", "server", "domain",
        "direction", "callerSipCallId", "childSipCallId", "owner"];
    const sockText = SOCK;
    check("the patched carrier stamps all eight acting events", true,
        sockText.indexOf("'call-hangup', 'remove-call-conf', 'call-transfer', 'call-seperate', 'merge-call', 'add-call-conf', 'park-call', 'conf-member-control'") !== -1);
    check("  and it deletes the browser-named transfer aliases", true,
        ["forward_value", "forwardValue", "forward_name", "forwardName"]
            .every((k) => sockText.indexOf("delete data." + k + ";") !== -1));
    check("  the fields it ADDS are ones the old bundle never reads",
        [], ["tenant_proof", "requested_by", "requested_extension", "allowed_queue_uuids"]
            .filter((k) => readByOld.indexOf(k) !== -1));
    check("  the old contract still exists: call-hangup-refused is still emitted", true,
        sockText.indexOf("socket.emit('call-hangup-refused', out)") !== -1);
    check("  and the new name is emitted beside it, not instead of it", true,
        sockText.indexOf("socket.emit('call-control-refused', out)") !== -1);
}

/* ------------------------------------------------------------------ 10 */
console.log("\n 10. report mode allows everything, and a typo cannot start refusing");
{
    const cross = Object.assign({ uuid: VICTIM_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: null }, asS);
    for (const [name, env] of [["HANGUP_TENANT_ENFORCE=true", { tenant: "true" }],
                               ["ENFORCE in the wrong case", { tenant: "ENFORCE" }],
                               ["unset", REPORT]]) {
        check("report: " + name + " -> the command still goes out", true,
            (await run("transfer", cross, env)).issued.length > 0);
    }
    check("only the exact word refuses", [], (await run("transfer", cross, TENANT_ON)).issued);
    check("  and with systemd's spaces around it", [],
        (await run("transfer", cross, { tenant: " enforce " })).issued);
}

/* ------------------------------------------------------------------ 11 */
console.log("\n 11. MUTANTS: each guard removed in turn must be DETECTED");
{
    const cross = Object.assign({ uuid: VICTIM_UUID, value: SUPER_EXT, type: "call-transfer",
        allowed_queue_uuids: null }, asS);
    const mutants = [
        ["the target proof removed",
         ["if(keep.length!==targets.length)", "if(false&&keep.length!==targets.length)"],
         async (text) => (await runOn(text, "transfer", cross, TENANT_ON)).issued.length > 0],
        ["the argument allowlist removed",
         ["if(!safeArg(a.value))return no(", "if(false)return no("],
         async (text) => {
             const r = await runOn(text, "transfer", Object.assign({}, asG, { uuid: OWN_UUID,
                 value: "1000,x=y", type: "call-transfer", allowed_queue_uuids: [] }), TENANT_ON);
             return r.issued.some((c) => c.arg.indexOf("1000,x=y") !== -1);
         }],
        ["the conference tenant test removed",
         ["if(d&&d!==me.domain)return{ok:false,reason:\"conference-other-tenant\"",
          "if(false)return{ok:false,reason:\"conference-other-tenant\""],
         async (text) => (await runOn(text, "separate", Object.assign({ uniqueId: OWN_UUID,
             confId: "theirconf", newcall: "1001", allowed_queue_uuids: [] }, asG), TENANT_ON,
             { members: { theirconf: [{ uniqueId: VICTIM_UUID, confId: "theirconf", domain: DOMAIN_B,
                 userNumber: BETA_EXT }] } })).issued.length > 0],
        ["the park decision ignored",
         ["return{allow:r.allow,decision:r.decision,reason:r.reason,", "return{allow:true,decision:r.decision,reason:r.reason,"],
         async (text) => {
             const r = await runOn(text, "park", Object.assign({}, asS, { sipCallId: "sip-X",
                 conferenceOwner: SUPER_EXT, allowed_queue_uuids: null }), TENANT_ON,
                 { leg: VICTIM_UUID, bridgeCalls: [{ sipCallId: "sip-X", callerUniqueId: VICTIM_UUID,
                     domain: DOMAIN_B }] });
             return argsFor(r.issued, "valet_park").length > 0;
         }],
        ["the park lot no longer forced to your own tenant",
         ["domain:(me.stamped&&me.domain)?me.domain:\"\"", "domain:\"zzqq-not-a-tenant\""],
         async (text) => {
             const r = await runOn(text, "park", Object.assign({}, asG, { sipCallId: "sip-A",
                 conferenceOwner: AGENT_EXT, allowed_queue_uuids: [] }), REPORT,
                 { leg: OWN_UUID, bridgeCalls: [{ sipCallId: "sip-A", callerUniqueId: OWN_UUID, domain: DOMAIN_A }] });
             return argsFor(r.issued, "valet_park").some((a) => a.indexOf("park-zzqq-not-a-tenant") === 0);
         }],
        ["the merge row's tenant test removed",
         ["if(me.stamped&&me.domain&&rowDomain&&rowDomain!==me.domain){", "if(false){"],
         async (text) => {
             const rows = [{ sipCallId: "sip-B", callerUniqueId: VICTIM_UUID, calledUniqueId: VICTIM_UUID,
                 callerUser: BETA_EXT, calledUser: BETA_EXT, domain: DOMAIN_B, fsServer: "127.0.0.1" }];
             /* the row test gone AND the target proof gone is what it takes to
                issue; the row test alone must still change the REASON */
             const r = await runOn(text, "merge", Object.assign({ sipCallId: "sip-B", sipUser: BETA_EXT,
                 newcall: "1001", allowed_queue_uuids: null }, asS), TENANT_ON, { bridgeCalls: rows });
             return reasonIn(r.logs) !== "tenant-mismatch";
         }],
        ["the stamp requirement removed",
         ["const stamped=String((data&&data.tenant_proof)||\"\")===STAMP;", "const stamped=true;"],
         async (text) => (await runOn(text, "transfer", { uuid: VICTIM_UUID, domain: DOMAIN_B,
             value: BETA_EXT, type: "call-transfer", requested_extension: BETA_EXT,
             allowed_queue_uuids: null }, TENANT_ON)).issued.length > 0],
    ];
    for (const [name, [find, repl], probe] of mutants) {
        const text = T.replace(find, repl);
        check("mutant differs from the patched bundle: " + name, true, text !== T);
        check("  the mutant lets the attack through, so the check above can go red", true, await probe(text));
    }
}

console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
process.exit(fail === 0 ? 0 : 1);

/* Run a handler against a MUTATED bundle rather than the patched one. */
async function runOn(text, which, payload, env, opts) {
    const saved = T;
    void saved;
    const o = opts || {};
    const esl = makeEsl(o);
    const guards = loadGuards(text, { esl: esl, members: o.members });
    guards.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
    guards.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
    const box = {
        console: { log: () => {}, warn: (...a) => guards.logs.push(a.map(String).join(" ")) },
        process: guards.sandbox.process,
        JSON: JSON, Object: Object, String: String, Array: Array, Boolean: Boolean,
        Date: Date, Map: Map, Set: Set, RegExp: RegExp, Promise: Promise, Error: Error, Number: Number,
    };
    vm.createContext(box);
    const o_ = { ESLController: { api: esl.api, event: esl.event, execute: esl.execute }, fsServer: "127.0.0.1" };
    const store = { getState: () => ({ bridgeCalls: o.bridgeCalls || [], conferenceMembers: [] }) };
    if (which === "transfer") {
        const fn = vm.runInNewContext(loadHandler(text, NEXT.transfer[0], NEXT.transfer[1],
            NEXT.transfer[2]), box, { timeout: 5000 });
        await fn(o_, (u) => u, new Map(), () => "", () => ({}),
            { NatsController: { publishCallcenterEvents: () => {} } },
            E_STUB, (v) => String(v || ""), A_STUB,
            async () => {}, guards.mod, payload);
    } else if (which === "separate") {
        const fn = vm.runInNewContext(loadHandler(text, NEXT.separate[0], NEXT.separate[1],
            NEXT.separate[2]), box, { timeout: 5000 });
        await fn(o_, async () => {}, guards.mod, payload);
    } else if (which === "merge") {
        const fn = vm.runInNewContext(loadHandler(text, NEXT.merge[0], NEXT.merge[1],
            NEXT.merge[2]), box, { timeout: 5000 });
        await fn(o_, { store: store }, async () => {}, guards.mod, payload);
    } else if (which === "park") {
        const fn = vm.runInNewContext(loadHandler(text, NEXT.park[0], NEXT.park[1],
            NEXT.park[2]), box, { timeout: 5000 });
        await fn(o_, { store: store }, () => o.leg || "", new Map(), (v) => String(v || ""), guards.mod, payload);
    }
    return { issued: esl.issued, logs: guards.logs.slice() };
}

})().catch((e) => { console.error("  HARNESS ERROR: " + (e && e.stack || e)); process.exit(2); });
