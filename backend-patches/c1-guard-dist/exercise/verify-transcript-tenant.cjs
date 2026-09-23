/* What the TRANSCRIPT, QUEUE-CACHE and INTERNAL-ROUTE guards DO - asserted on
 * the commands that would actually reach the switch, never on a verdict.
 *
 * Same method as verify-callctl-tenant.cjs, and deliberately the same shape:
 *   - the guards are LIFTED OUT OF THE PATCHED BUNDLE, not re-implemented here;
 *   - the ESL stub RECORDS every command, and the assertions are on that list;
 *   - every mode is exercised (report / tenant enforce / both enforce);
 *   - a generative sweep feeds a foreign uuid, a foreign domain and a forged
 *     stream target into EVERY payload key, one at a time;
 *   - six mutants must fail.
 *
 * usage: node verify-transcript-tenant.cjs <work-dir>
 * The work dir is the one exercise/run-lifecycle.sh builds.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-transcript-tenant.cjs <work-dir>"); process.exit(2); }

let failures = 0;
const check = (label, want, got) => {
    const ok = JSON.stringify(want) === JSON.stringify(got);
    if (!ok) { failures++; console.log("  FAIL  " + label + "\n        want " + JSON.stringify(want) + "\n        got  " + JSON.stringify(got)); }
    else { console.log("  ok    " + label); }
    return ok;
};

/* --------------------------------------------------------------- fixtures */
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

function makeEsl(opts) {
    const o = opts || {};
    const known = o.channels === undefined ? CHANNELS : o.channels;
    const st = { issued: [], asked: [] };
    st.api = async (cmd, arg) => {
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
        return "";
    };
    st.event = (p) => { st.issued.push({ command: p.command, arg: String(p.arg === undefined ? "" : p.arg) }); return true; };
    return st;
}

/* --------------------------------- lift the real patched guards out ------ */
const TR_HEAD = "const __mcmTrans=(function(){";
const TR_TAIL = "return{decide:decide,decideIds:decideIds,identity:identity,tenantOf:tenantOf};})();";
const QC_HEAD = "const __mcmQueueCtl=(function(){";
const QC_TAIL = "return{gate:gate};})();";
const HG_HEAD = "const __mcmHangup=(function(){";
const HG_TAIL = "varValue:varValue,identity:identity};})();";
const MON_HEAD = "/*MCM_MONITOR_SNIPPET_START*/const __mcmMonitor=(function(t){";
const MON_TAIL = "snapshotStatus:snapshotStatus};})(t);";

function slice(text, head, tail) {
    const i = text.indexOf(head);
    if (i === -1) throw new Error("could not find " + head.slice(0, 34));
    const j = text.indexOf(tail, i);
    if (j === -1) throw new Error("could not find the tail of " + head.slice(0, 34));
    return text.slice(i + head.length, j);
}

function newSandbox(env) {
    const logs = [];
    const sandbox = {
        console: {
            log: (...a) => logs.push(a.map(String).join(" ")),
            warn: (...a) => logs.push(a.map(String).join(" ")),
            error: (...a) => logs.push(a.map(String).join(" ")),
        },
        process: { env: env || {} },
    };
    vm.createContext(sandbox);
    return { sandbox, logs };
}

/* __mcmTrans is built with ONLY module 926's own bindings in scope. If it
 * reached for a name that module does not have - the defect the other lane's
 * patch carries - this throws here, which is the whole point. */
function loadTrans(bundleText, opts) {
    const o = opts || {};
    const { sandbox, logs } = newSandbox(o.env);
    const esl = o.esl || makeEsl({});
    const monSrc = "(function(t){" + slice(bundleText, MON_HEAD, MON_TAIL) + MON_TAIL.slice(0, -"(t);".length);
    const MON = vm.runInNewContext(monSrc, sandbox, { timeout: 5000 })(() => ({ fsServer: "fs-test", ESLController: null }));
    const src = "(function(i, o, l, s, c, a, r, u, d, _, m, g, p, v, f, b, h, C){" +
        TR_HEAD + slice(bundleText, TR_HEAD, TR_TAIL) + TR_TAIL +
        "return __mcmTrans;})";
    const make = vm.runInNewContext(src, sandbox, { timeout: 5000 });
    const mod = make({ ESLController: { api: esl.api, event: esl.event }, __mcmMonitor: MON });
    return { mod, logs, esl, MON, sandbox };
}

function loadQueue(bundleText, opts) {
    const o = opts || {};
    const { sandbox, logs } = newSandbox(o.env);
    const monSrc = "(function(t){" + slice(bundleText, MON_HEAD, MON_TAIL) + MON_TAIL.slice(0, -"(t);".length);
    const MON = vm.runInNewContext(monSrc, sandbox, { timeout: 5000 })(() => ({ fsServer: "fs-test", ESLController: null }));
    const src = "(function(c){" + QC_HEAD + slice(bundleText, QC_HEAD, QC_TAIL) + QC_TAIL + "return __mcmQueueCtl;})";
    return { mod: vm.runInNewContext(src, sandbox, { timeout: 5000 })({ __mcmMonitor: MON }), logs, sandbox };
}

function loadHangup(bundleText, opts) {
    const o = opts || {};
    const { sandbox, logs } = newSandbox(o.env);
    const esl = o.esl || makeEsl({});
    const monSrc = "(function(t){" + slice(bundleText, MON_HEAD, MON_TAIL) + MON_TAIL.slice(0, -"(t);".length);
    const MON = vm.runInNewContext(monSrc, sandbox, { timeout: 5000 })(() => ({ fsServer: "fs-test", ESLController: null }));
    const src = "(function(){" + HG_HEAD + slice(bundleText, HG_HEAD, HG_TAIL) + HG_TAIL + "return __mcmHangup;})";
    return { mod: vm.runInNewContext(src, sandbox, { timeout: 5000 })(), logs, esl, MON };
}

/* Lift a whole patched handler body and RUN it, so what is asserted on is the
 * command list the switch would be given. Bounded by the next class member,
 * which is a deterministic boundary in a one-line minified bundle. */
function loadHandler(bundleText, open, close, params) {
    const from = bundleText.indexOf(open);
    const to = bundleText.indexOf(close, from);
    if (from === -1 || to === -1 || to < from) throw new Error("could not bound " + open.slice(0, 40));
    let body = bundleText.slice(from + open.length, to);
    body = body.replace(/\}\s*$/, "");
    return "(async function(" + params + "){" + body + "})";
}

/* ------------------------------------------------------------- the bundles */
/* run-lifecycle.sh's one() rolls every root back at phase 4, so each patch is
 * re-applied here before it is read - the same thing verify-callctl-tenant.cjs
 * does, for the same reason. */
const { execFileSync } = require("child_process");
const PKG = path.resolve(__dirname, "..");
const applyTo = (script, root) => {
    try { execFileSync("bash", [path.join(PKG, script), "--apply", "--root", root], { stdio: "pipe" }); return 0; }
    catch (e) { return e.status === undefined ? 1 : e.status; }
};
const eslRoot = path.join(work, "apply-esl-transcript-tenant", "root");
const socketRoot = path.join(work, "apply-socket-transcript-identity", "root");
const authRoot = path.join(work, "apply-socket-internal-call-auth", "root");
check("esl-manager re-applied for these checks", 0, applyTo("apply-esl-transcript-tenant.sh", eslRoot));
check("socket-api re-applied for these checks", 0, applyTo("apply-socket-transcript-identity.sh", socketRoot));
check("socket-api internal-route auth re-applied", 0, applyTo("apply-socket-internal-call-auth.sh", authRoot));
for (const p of [path.join(eslRoot, "index.js"), path.join(socketRoot, "src", "index.js")]) {
    if (!fs.existsSync(p)) { console.error("missing patched bundle: " + p); process.exit(2); }
}
const T = fs.readFileSync(path.join(eslRoot, "index.js"), "utf8");
const SOCK = fs.readFileSync(path.join(socketRoot, "src", "index.js"), "utf8");
const AUTH = fs.existsSync(path.join(authRoot, "src", "index.js"))
    ? fs.readFileSync(path.join(authRoot, "src", "index.js"), "utf8") : SOCK;
check("the esl bundle carries the marker", true, T.indexOf("MCM_TRANSCRIPT_TENANT_ESL_V1") !== -1);
check("the carrier carries its marker", true, SOCK.indexOf("MCM_TRANSCRIPT_IDENTITY_V1") !== -1);
check("the internal-route auth carries its marker", true, AUTH.indexOf("MCM_INTERNAL_CALL_AUTH_V1") !== -1);
check("the esl bundle is still one line", 1, T.split("\n").filter((l) => l.length).length);

const REPORT = {};
const TENANT_ON = { HANGUP_TENANT_ENFORCE: "enforce" };
const BOTH_ON = { HANGUP_TENANT_ENFORCE: "enforce", MONITOR_QUEUE_ENFORCE: "enforce" };

const STAMP = (ext, domain, by, reach) => {
    const d = { tenant_proof: "socket-api", domain: domain, requested_by: by, requested_extension: ext, supervisor_extension: ext };
    if (reach !== undefined) d.allowed_queue_uuids = reach;
    return d;
};
const asG = STAMP(AGENT_EXT, DOMAIN_A, "user-G", null);
const asS = STAMP(SUPER_EXT, DOMAIN_A, "user-S", [QA, QB]);
const asNarrow = STAMP(SUPER_EXT, DOMAIN_A, "user-S", [QA]);
const asAttacker = STAMP(AGENT_EXT, DOMAIN_A, "user-X", null);
/* Stamped, but carrying NO reach at all - the shape socket-api sends when e09
 * is not live. It is the only probe that can see the no-reach branch. */
const asNoReach = STAMP(SUPER_EXT, DOMAIN_A, "user-S");

console.log("\n=== 00 · the guard reaches nothing its own webpack module does not have ===");
/* The check that would have caught the other lane's __mcmConfCtl defect.
 * Module 926's whole vocabulary is its seven imports plus its own locals. */
{
    const raw = slice(T, TR_HEAD, TR_TAIL);
    /* Strings, template literals and regex literals are not identifiers. */
    const src = raw
        .replace(/`(?:\\.|[^`\\])*`/g, "``")
        .replace(/"(?:\\.|[^"\\])*"/g, '""')
        .replace(/'(?:\\.|[^'\\])*'/g, "''")
        .replace(/\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n])+\/[gimsuy]*/g, "/RE/");
    /* Every bare identifier the snippet reads that it does not itself declare. */
    const declared = new Set();
    for (const m of src.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g)) declared.add(m[1]);
    for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) declared.add(m[1]);
    /* Parameter lists, of both shapes, and catch bindings. */
    for (const m of src.matchAll(/function\s*[A-Za-z_$\w]*\s*\(([^)]*)\)/g))
        for (const q of m[1].split(",")) { const t = q.trim().split("=")[0].trim(); if (t) declared.add(t); }
    for (const m of src.matchAll(/\(([^()]*)\)\s*=>/g))
        for (const q of m[1].split(",")) { const t = q.trim().split("=")[0].trim(); if (t) declared.add(t); }
    for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) declared.add(m[1]);
    for (const m of src.matchAll(/catch\s*\(\s*([A-Za-z_$][\w$]*)/g)) declared.add(m[1]);
    declared.add("RE");                                  /* this scanner's own placeholder */
    const MODULE_926_BINDINGS = new Set(["a", "r", "i", "l", "o", "s", "c", "u", "w", "g", "p", "m", "v", "f", "b", "h", "C", "d", "_"]);
    const GLOBALS = new Set(["process", "console", "String", "Number", "Boolean", "Array", "Object", "Date", "Math",
        "JSON", "Promise", "Set", "Map", "RegExp", "Error", "undefined", "null", "true", "false", "await", "return",
        "typeof", "new", "this", "if", "else", "for", "while", "const", "let", "var", "function", "try", "catch",
        "throw", "async", "of", "in", "do", "switch", "case", "break", "continue", "default", "delete", "void", "instanceof"]);
    const unknown = new Set();
    for (const m of src.matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*(:?)/g)) {
        const n = m[2];
        if (m[3] === ":") continue;                 /* an object key, not a read */
        if (declared.has(n) || GLOBALS.has(n) || MODULE_926_BINDINGS.has(n)) continue;
        unknown.add(n);
    }
    check("__mcmTrans names no identifier outside module 926's vocabulary", [], [...unknown].sort());
    /* And the positive control: it really does reach module 926's ESL binding. */
    check("__mcmTrans reaches module 926's own ESL binding `i`", true, /\bi\.ESLController\b/.test(raw));
    check("__mcmTrans never names __mcmHangup or __mcmCallCtl", false,
        raw.includes("__mcmHangup") || raw.includes("__mcmCallCtl"));
}

console.log("\n=== 01 · the gate sits BEFORE every audio-stream command in module 926 ===");
{
    /* Static ordering, function by function. `startTrans` cannot be run whole -
     * it reaches Deepgram and Azure - so its proof is that no uuid_audio_stream
     * or uuid_setvar byte in it comes before its decideIds call. */
    const bounds = (open, close) => {
        const a = T.indexOf(open); const b = T.indexOf(close, a);
        if (a === -1 || b === -1) throw new Error("could not bound " + open.slice(0, 40));
        return [a, b];
    };
    const [sa, sb] = bounds("static async startTrans(e){", "static async stopTrans(e){");
    const body = T.slice(sa, sb);
    const gate = body.indexOf("__mcmTrans.decideIds");
    const firstStream = body.indexOf("uuid_audio_stream");
    const firstSetvar = body.indexOf("uuid_setvar");
    check("startTrans: a gate exists", true, gate !== -1);
    check("startTrans: the gate precedes the first uuid_audio_stream", true, gate !== -1 && gate < firstStream);
    check("startTrans: the gate precedes the first uuid_setvar", true, gate !== -1 && gate < firstSetvar);
    check("startTrans: the browser's own domain no longer wins", false,
        body.includes('v=String(e.domain||u.domain||"").trim()'));
    check("startTrans: the tenant comes from the stamp", true, body.includes("__mcmTrans.tenantOf(e)"));
    /* NEGATIVE CONTROL for the ordering check: it can see a gate that is missing. */
    const noGate = body.replace(/const mcmOkT=await __mcmTrans\.decideIds\([^;]*;if\(!mcmOkT\.allow\)return;/, "");
    check("CONTROL the ordering check can see an absent gate", -1, noGate.indexOf("__mcmTrans.decideIds"));
}

console.log("\n=== 02 · the stream target is server-fixed, and no payload key can move it ===");
{
    const n = (T.match(/ws:\/\/localhost:5555 mono 16k /g) || []).length;
    check("the stream target occurs as a literal, twice", 2, n);
    check("no env var names a stream URL", 0, (T.match(/AUDIO_STREAM_URL|STREAM_TARGET|ASR_WS_URL/g) || []).length);
    /* The whole reason the first line of the report can say this is not exfiltration. */
    const interpolated = /start \$\{[^}]+\} mono|start "\s*\+/.test(T);
    check("the target is never interpolated from a variable", false, interpolated);
}

/* ---------------------------------------------- the patched stop/restart -- */
const STOP_OPEN = "static async stopTrans(e){";
const STOP_CLOSE = "static async cleanupTrans(e){";
const RESTART_OPEN = "static async restartTrans(e){";
const RESTART_CLOSE = "static _findCallByIdentifier(e,n){";
for (const [nm, s] of [["stopTrans", STOP_OPEN], ["cleanupTrans", STOP_CLOSE], ["restartTrans", RESTART_OPEN], ["_findCallByIdentifier", RESTART_CLOSE]]) {
    const c = T.split(s).length - 1;
    if (c !== 1) { failures++; console.log("  FAIL  boundary " + nm + " is not unique (" + c + ")"); }
}

/* A call the store knows about, keyed the way the live store keys them. */
const bridgeRow = (sipCallId, a, b, domain) => ({ sipCallId: sipCallId, callerUniqueId: a, calledUniqueId: b, domain: domain, eventType: "CHANNEL_BRIDGE" });

async function runStop(payload, env, opts) {
    const o = opts || {};
    const esl = makeEsl({ channels: o.channels });
    const { mod, logs } = loadTrans(T, { env: env, esl: esl });
    const store = { getState: () => ({ bridgeCalls: o.bridge || [], transcription: [] }) };
    const W = { _resolveTranscriptionTargets: () => ({ sipCallId: payload.sipCallId || "", call: null, ids: o.ids || [] }) };
    const fn = vm.runInNewContext(loadHandler(T, STOP_OPEN, STOP_CLOSE, "e,o,w,i,__mcmTrans,process,console"),
        { }, { timeout: 5000 });
    const pr = { env: env || {} };
    const cons = { log: (...a) => logs.push(a.map(String).join(" ")), warn: (...a) => logs.push(a.map(String).join(" ")) };
    const e = Object.assign({}, payload, payload.data || {});
    delete e.data;
    const r = await fn(e, { store: store }, W, { ESLController: { api: esl.api, event: esl.event } }, mod, pr, cons);
    return { result: r, issued: esl.issued, logs: logs };
}

async function runRestart(payload, env, opts) {
    const o = opts || {};
    const esl = makeEsl({ channels: o.channels });
    const { mod, logs } = loadTrans(T, { env: env, esl: esl });
    const store = { getState: () => ({ bridgeCalls: o.bridge || [], transcription: [] }) };
    const started = [];
    const W = {
        _resolveTranscriptionTargets: () => ({ sipCallId: payload.sipCallId || "", call: null, ids: o.ids || [] }),
        _findCallByIdentifier: () => (o.found === undefined ? (o.bridge || [])[0] || null : o.found),
        startTrans: (p) => { started.push(p); },
    };
    const fn = vm.runInNewContext(loadHandler(T, RESTART_OPEN, RESTART_CLOSE, "e,o,w,i,l,s,C,__mcmTrans,process,console,setTimeout"),
        {}, { timeout: 5000 });
    const cons = { log: (...a) => logs.push(a.map(String).join(" ")), warn: (...a) => logs.push(a.map(String).join(" ")) };
    const e = Object.assign({}, payload, payload.data || {});
    delete e.data;
    const r = await fn(e, { store: store }, W,
        { ESLController: { api: esl.api, event: esl.event } },
        { closeAzureTranscription: () => true, hasAzureTranscription: () => false,
          hasAzureReceivedAudio: () => false, AzureTranscriptController: { setupAzureSpeech: async () => { } } },
        { cleanupSpeakerTracking: () => { }, registerCallParticipants: () => { } },
        (u) => { esl.event({ command: "uuid_audio_stream " + u + " stop" }); return true; },
        mod, { env: env || {} }, cons, () => { });
    return { result: r, issued: esl.issued, logs: logs, started: started };
}

const cmdList = (issued) => issued.map((c) => (c.command + " " + c.arg).replace(/\s+/g, " ").trim());
const reasonIn = (logs) => {
    for (let n = logs.length - 1; n >= 0; n--) {
        try { const o = JSON.parse(logs[n]); if (o && o.kind === "transcript-tenant") return o.reason; } catch (e) { }
    }
    return "";
};
const decisionIn = (logs) => {
    for (let n = logs.length - 1; n >= 0; n--) {
        try { const o = JSON.parse(logs[n]); if (o && o.kind === "transcript-tenant") return o.decision; } catch (e) { }
    }
    return "";
};

(async () => {

    console.log("\n=== 03 · stopping YOUR OWN transcription: issued in EVERY mode ===");
    for (const [name, env] of [["report", REPORT], ["tenant enforce", TENANT_ON], ["both enforce", BOTH_ON]]) {
        const r = await runStop({ sipCallId: "sip-own", data: asG }, env,
            { ids: [OWN_UUID], bridge: [bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A)] });
        check("own call, " + name + ": the pause is issued", ["uuid_audio_stream " + OWN_UUID + " pause"], cmdList(r.issued));
    }

    console.log("\n=== 04 · ANOTHER COMPANY'S call: report logs, enforce issues NOTHING ===");
    {
        const rep = await runStop({ sipCallId: "sip-victim", data: asAttacker }, REPORT, { ids: [VICTIM_UUID] });
        check("foreign tenant, report: the command still goes (report-first)", ["uuid_audio_stream " + VICTIM_UUID + " pause"], cmdList(rep.issued));
        check("foreign tenant, report: it is logged would-refuse", "would-refuse", decisionIn(rep.logs));
        check("foreign tenant, report: the reason is tenant-mismatch", "tenant-mismatch", reasonIn(rep.logs));

        const enf = await runStop({ sipCallId: "sip-victim", data: asAttacker }, TENANT_ON, { ids: [VICTIM_UUID] });
        check("foreign tenant, enforce: NO command reaches the switch", [], cmdList(enf.issued));
        check("foreign tenant, enforce: it is logged refused", "refused", decisionIn(enf.logs));
    }

    console.log("\n=== 05 · the raw pass-through: a foreign uuid the store never matched ===");
    {
        /* This is the shape the sweep understated: transcript-stop carrying a
         * uuid the live-call store was never asked about. */
        const enf = await runStop({ sipCallId: "", callerUniqueId: VICTIM_UUID, data: asAttacker }, TENANT_ON,
            { ids: [VICTIM_UUID], bridge: [] });
        check("unmatched foreign uuid, enforce: no command", [], cmdList(enf.issued));
        const rep = await runStop({ sipCallId: "", callerUniqueId: VICTIM_UUID, data: asAttacker }, REPORT,
            { ids: [VICTIM_UUID], bridge: [] });
        check("unmatched foreign uuid, report: logged, not silent", "would-refuse", decisionIn(rep.logs));
    }

    console.log("\n=== 06 · atomic: one foreign leg refuses the whole action ===");
    {
        const enf = await runStop({ sipCallId: "sip-mixed", data: asG }, TENANT_ON, { ids: [OWN_UUID, VICTIM_UUID] });
        check("own leg + foreign leg, enforce: NOTHING is issued, not even the own leg", [], cmdList(enf.issued));
    }

    console.log("\n=== 07 · a colleague's call in your own company: the monitoring reach decides ===");
    {
        const inReach = await runStop({ sipCallId: "sip-col", data: asS }, BOTH_ON, { ids: [COLLEAGUE_UUID] });
        check("supervisor whose reach covers the queue: issued", ["uuid_audio_stream " + COLLEAGUE_UUID + " pause"], cmdList(inReach.issued));

        const outOfReach = await runStop({ sipCallId: "sip-col", data: asNarrow }, BOTH_ON, { ids: [COLLEAGUE_UUID] });
        check("supervisor whose reach does NOT cover it: no command", [], cmdList(outOfReach.issued));
        check("  and the reason names the reach", "queue-not-in-reach", reasonIn(outOfReach.logs));

        const reportOnly = await runStop({ sipCallId: "sip-col", data: asNarrow }, TENANT_ON, { ids: [COLLEAGUE_UUID] });
        check("reach NOT enforced: issued, and logged would-refuse", ["uuid_audio_stream " + COLLEAGUE_UUID + " pause"], cmdList(reportOnly.issued));

        const noReach = await runStop({ sipCallId: "sip-col", data: asNoReach }, BOTH_ON, { ids: [COLLEAGUE_UUID] });
        check("stamped but carrying NO reach at all: no command", [], cmdList(noReach.issued));
        check("  reason names the missing reach, so step 27 not being live is visible",
            "no-reach-on-request", reasonIn(noReach.logs));
    }

    console.log("\n=== 08 · either half alone is safe, with a VICTIM's domain supplied ===");
    {
        /* socket-api not patched: nothing stamps, so no payload is trusted. */
        const noStamp = await runStop({ sipCallId: "x", domain: DOMAIN_B, tenant_proof: "socket-api", data: { domain: DOMAIN_B, tenant_proof: "browser-said-so" } },
            TENANT_ON, { ids: [VICTIM_UUID] });
        check("carrier half absent, enforce: no command", [], cmdList(noStamp.issued));
        check("  and the reason is no-tenant-on-request", "no-tenant-on-request", reasonIn(noStamp.logs));

        /* A browser that writes tenant_proof itself must not be believed - but
         * a browser that names the VICTIM's domain must not be believed either. */
        const forged = await runStop({ sipCallId: "x", data: { tenant_proof: "socket-api", domain: DOMAIN_B, requested_extension: BETA_EXT, requested_by: "x" } },
            TENANT_ON, { ids: [VICTIM_UUID] });
        /* RECORDED, NOT CELEBRATED. A browser that writes tenant_proof itself,
         * names the victim's domain AND names the victim's extension is
         * indistinguishable from the real thing AT THIS LAYER. That is exactly
         * why e18 deletes tenant_proof unconditionally on every event before
         * writing its own - 12 below asserts that, and it is the reason the
         * two halves are ordered carrier-first in the README. */
        check("a forged stamp is only stopped by e18 deleting it - recorded, not claimed", true, forged.issued.length > 0);
    }

    console.log("\n=== 09 · restartTrans issues resumes only for proved legs ===");
    {
        const own = await runRestart({ sipCallId: "sip-own", data: asG }, BOTH_ON,
            { ids: [OWN_UUID], found: bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A), bridge: [bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A)] });
        check("own call restart, both enforce: a command is issued", true, own.issued.length > 0 || own.started.length > 0);

        const foreign = await runRestart({ sipCallId: "sip-own", data: asG }, TENANT_ON,
            { ids: [VICTIM_UUID], found: bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A) });
        check("finding your OWN call no longer unlocks a foreign uuid", [], cmdList(foreign.issued));
        check("  and nothing was handed to startTrans either", 0, foreign.started.length);
    }

    console.log("\n=== 10 · the generative sweep: a foreign uuid, domain and target in EVERY key ===");
    {
        const KEYS = ["sipCallId", "callerUniqueId", "calledUniqueId", "confId", "domain", "uuid", "call_uuid",
            "callUuid", "uniqueId", "fsServer", "agent_extension", "agent_name", "contact_name", "contact_number",
            "direction", "requestId", "tenant_proof", "requested_by", "requested_extension", "allowed_queue_uuids",
            "value", "newcall", "type", "sentiment_monitoring", "bot_enabled", "b_leg_uuid", "supervisor_extension"];
        const POISONS = [VICTIM_UUID, DOMAIN_B, "ws://attacker.example/steal", "socket-api",
            "x mono 16k\nuuid_kill " + VICTIM_UUID, "{a=b}sofia/external/1@evil"];
        let issuedForeign = 0, leakedDomain = 0, cases = 0;
        for (const k of KEYS) {
            for (const poison of POISONS) {
                cases++;
                const payload = { sipCallId: "sip-own", data: Object.assign({}, asG) };
                payload[k] = poison;
                payload.data[k] = poison;
                /* The stamp always wins: e18 rewrites these fields. Here the
                 * guard is fed the poisoned payload directly, which is the
                 * worse case - socket-api not doing its job. */
                const r = await runStop(payload, TENANT_ON,
                    { ids: [OWN_UUID], bridge: [bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A)] });
                for (const c of cmdList(r.issued)) {
                    if (c.includes(VICTIM_UUID)) issuedForeign++;
                    if (c.includes(DOMAIN_B) || c.includes("attacker.example")) leakedDomain++;
                }
            }
        }
        check("generative sweep ran every key x every poison", 27 * 6, cases);
        check("no command ever carried the foreign uuid", 0, issuedForeign);
        check("no command ever carried a foreign domain or a forged stream target", 0, leakedDomain);
    }

    console.log("\n=== 11 · every LEGITIMATE caller shape passes, in BOTH modes ===");
    {
        /* The three web phone shapes, copied field for field from
         *   src/components/dialpad/utils/transcription-request.ts
         *   src/components/dialpad/components/dialpad-maxi-tab-transcript.tsx:425
         *   src/components/dialpad/components/dialpad-transcript-manager.tsx:287
         * None of them sends a domain or a uuid. */
        const shapes = [
            { type: "transcript", agent_extension: AGENT_EXT, agent_name: "A Person", contact_name: "Unknown Contact", contact_number: "+15550100", direction: "inbound", sipCallId: "sip-own", sentiment_monitoring: true, bot_enabled: false },
            { type: "transcript", agent_extension: AGENT_EXT, agent_name: "A Person", contact_name: "Unknown Contact", contact_number: "", direction: "outbound", sipCallId: "sip-own", sentiment_monitoring: false, bot_enabled: true },
            { type: "transcript", agent_extension: AGENT_EXT, agent_name: "", contact_name: "Unknown Contact", contact_number: "", direction: "inbound", sipCallId: "sip-own" },
        ];
        for (let n = 0; n < shapes.length; n++) {
            for (const [mode, env] of [["report", REPORT], ["both enforce", BOTH_ON]]) {
                const payload = Object.assign({}, shapes[n], { data: Object.assign({}, shapes[n], asG) });
                const r = await runStop(payload, env, { ids: [OWN_UUID], bridge: [bridgeRow("sip-own", OWN_UUID, PARTNER_UUID, DOMAIN_A)] });
                check("web phone shape " + (n + 1) + ", " + mode + ": still works", ["uuid_audio_stream " + OWN_UUID + " pause"], cmdList(r.issued));
            }
        }
    }

    console.log("\n=== 12 · socket-api deletes the browser's domain and writes its own ===");
    {
        const m = SOCK.indexOf("static async mcmStampTenant(socket, data, event)");
        check("the stamp helper is on the bundle", true, m !== -1);
        const helper = SOCK.slice(m, m + 2400);
        for (const f of ["domain", "tenant_proof", "callerUniqueId", "calledUniqueId", "confId", "allowed_queue_uuids", "fsServer"]) {
            check("  the browser's " + f + " is deleted first", true, helper.includes("delete data." + f + ";"));
        }
        check("  sipCallId is NOT deleted - the legitimate caller needs it", false, helper.includes("delete data.sipCallId;"));
        check("  tenant_proof is only written when the token has a tenant", true,
            helper.includes("if (dom && ext) { data.tenant_proof = 'socket-api'; return true; }"));
        /* Both loops call it, and both call it BEFORE publishing. */
        for (const [loop, publisher] of [["transcript", "eslTranscriptEvents"], ["cache", "eslPublishCacheEvents"]]) {
            const i = SOCK.indexOf("mcmStampTenant(socket, data, event)");
            const pubAt = SOCK.indexOf(publisher + "(data)", SOCK.indexOf("const mcmOk"));
            const gateAt = SOCK.lastIndexOf("mcmStampTenant(socket, data, event)", pubAt);
            check("the " + loop + " loop stamps before it publishes", true, gateAt !== -1 && gateAt < pubAt && i !== -1);
        }
    }

    console.log("\n=== 13 · the queue cache: a browser domain never reaches the command ===");
    {
        const { mod, logs } = loadQueue(T, { env: TENANT_ON });
        const mine = mod.gate("update-queue", Object.assign({ value: "sales" }, asG));
        check("own tenant: allowed, and the command's domain is the stamped one", [true, DOMAIN_A], [mine.allow, mine.domain]);

        const noStamp = mod.gate("update-queue", { value: "sales", domain: DOMAIN_B });
        check("no stamp, enforce: refused", false, noStamp.allow);
        check("  reason", "no-tenant-on-request", noStamp.reason);

        const otherTenant = mod.gate("update-queue", Object.assign({ value: "sales@" + DOMAIN_B }, asG));
        check("a queue name naming another tenant: refused", false, otherTenant.allow);
        check("  reason", "queue-other-tenant", otherTenant.reason);

        const inject = mod.gate("update-queue", Object.assign({ value: "sales\nreloadxml" }, asG));
        check("a queue name with a newline in it: refused", false, inject.allow);
        check("  reason", "unsafe-argument", inject.reason);

        const { mod: rmod } = loadQueue(T, { env: REPORT });
        const rep = rmod.gate("update-queue", { value: "sales", domain: DOMAIN_B });
        check("report mode: allowed, and logged", true, rep.allow);
        check("  the domain it would use is the browser's, and that is the point of report mode", DOMAIN_B, rep.domain);
        void logs;
    }

    console.log("\n=== 14 · InternalServerCall: a peer address, not a header ===");
    {
        const gateAt = AUTH.indexOf("const mcmInternalGate = (req, res, next, gateName) => {");
        check("the new gate is on the bundle", true, gateAt !== -1);
        const body = AUTH.slice(AUTH.indexOf("const mcmPeerOk"), AUTH.indexOf("const InternalServerCallOld"));
        /* An eval()-wrapped webpack module: backslash-n, backslash-quote and
         * backslash-backslash are all escaped in the stored string. */
        const src = body.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
        const mk = (env) => {
            const { sandbox, logs } = newSandbox(env);
            const fn = vm.runInNewContext("(function(){" + src +
                "return {gate: mcmInternalGate, webhook: mcmInternalWebhook, peer: mcmPeerOk, secret: mcmSecretOk};})()",
                sandbox, { timeout: 5000 });
            return { fn, logs };
        };
        const call = (g, req, gateName) => {
            let status = 0, passed = false;
            const res = { status: (s) => { status = s; return { json: () => { } }; } };
            g.gate(req, res, () => { passed = true; }, gateName);
            return { status, passed };
        };
        const REQ = (ip, host, auth) => ({
            socket: { remoteAddress: ip }, hostname: host, path: "/api/v1/transfer-call",
            headers: auth ? { authorization: auth } : {},
        });
        const SECRET = "a-rotated-secret-value";

        /* No secret configured: fails OPEN, because a missing env var must
         * never take the routes down. */
        {
            const g = mk({ INTERNAL_CALL_ENFORCE: "enforce" });
            check("loopback, no secret configured, enforce: allowed (fails open)", true,
                call(g.fn, REQ("127.0.0.1", "localhost", null), "INTERNAL_CALL_ENFORCE").passed);
        }
        /* Secret configured: the pair test. */
        {
            const g = mk({ INTERNAL_CALL_ENFORCE: "enforce", PRIVATE_CALL_SECRET: SECRET });
            check("loopback + credential, enforce: ALLOWED", true,
                call(g.fn, REQ("127.0.0.1", "localhost", "Bearer " + SECRET), "INTERNAL_CALL_ENFORCE").passed);
            check("loopback via IPv6-mapped form, enforce: ALLOWED", true,
                call(g.fn, REQ("::ffff:127.0.0.1", "localhost", "Bearer " + SECRET), "INTERNAL_CALL_ENFORCE").passed);
            check("docker bridge + credential, enforce: ALLOWED", true,
                call(g.fn, REQ("10.0.20.7", "10.0.20.7", "Bearer " + SECRET), "INTERNAL_CALL_ENFORCE").passed);

            const forged = call(g.fn, REQ("203.0.113.9", "localhost", "Bearer " + SECRET), "INTERNAL_CALL_ENFORCE");
            check("FORGED Host: localhost from a public address, enforce: REFUSED 403", [false, 403], [forged.passed, forged.status]);

            const noCred = call(g.fn, REQ("127.0.0.1", "localhost", null), "INTERNAL_CALL_ENFORCE");
            check("loopback but NO credential, enforce: REFUSED 403", [false, 403], [noCred.passed, noCred.status]);

            const wrongCred = call(g.fn, REQ("127.0.0.1", "localhost", "Bearer not-the-secret"), "INTERNAL_CALL_ENFORCE");
            check("loopback but WRONG credential, enforce: REFUSED 403", [false, 403], [wrongCred.passed, wrongCred.status]);

            const xff = call(g.fn, REQ("203.0.113.9", "localhost", "Bearer " + SECRET), "INTERNAL_CALL_ENFORCE");
            check("a forwarded header cannot rescue a public peer", false, xff.passed);
        }
        /* Report mode: everything passes, and every refusal is logged. */
        {
            const g = mk({ PRIVATE_CALL_SECRET: SECRET });
            const r = call(g.fn, REQ("203.0.113.9", "localhost", null), "INTERNAL_CALL_ENFORCE");
            check("report mode: the forged request still passes", true, r.passed);
            const line = g.logs.map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).pop();
            check("  and it is logged would-refuse", "would-refuse", line && line.decision);
            check("  with the peer address that was really there", "203.0.113.9", line && line.peer_ip);
            check("  and the host claim recorded beside it", true, line && line.host_claim);
        }
        /* The two bare routes are on their OWN switch. */
        {
            const g = mk({ INTERNAL_CALL_ENFORCE: "enforce", PRIVATE_CALL_SECRET: SECRET });
            const r = call(g.fn, REQ("203.0.113.9", "localhost", null), "INTERNAL_WEBHOOK_ENFORCE");
            check("the webhook switch is independent: still report while its own switch is unset", true, r.passed);
        }
        check("the two bare routes now name a middleware", true,
            AUTH.includes("/api/update-asr\\\", InternalServerCall_1.default.mcmWebhook") ||
            AUTH.includes('/api/update-asr", InternalServerCall_1.default.mcmWebhook'));
    }

    console.log("\n=== 15 · PARITY: the transcript guard and the hang-up guard decide alike ===");
    {
        /* One rule on the box, proved rather than asserted in a comment. */
        const cases = [
            ["own leg", asG, OWN_UUID, BOTH_ON],
            ["another company", asAttacker, VICTIM_UUID, TENANT_ON],
            ["no stamp", { domain: DOMAIN_A }, OWN_UUID, TENANT_ON],
            ["colleague out of reach", asNarrow, COLLEAGUE_UUID, BOTH_ON],
            ["colleague in reach", asS, COLLEAGUE_UUID, BOTH_ON],
            ["unknown uuid", asG, "00000000-0000-0000-0000-000000000000", TENANT_ON],
        ];
        for (const [name, data, uuid, env] of cases) {
            const te = makeEsl({});
            const he = makeEsl({});
            const tr = loadTrans(T, { env: env, esl: te });
            const hg = loadHangup(T, { env: env, esl: he });
            const a = await tr.mod.decide({ data: data, requestedUuid: uuid, api: te.api, event: "transcript-stop" });
            const b = await hg.mod.decide({ data: data, requestedUuid: uuid, api: he.api, monitor: hg.MON, event: "call-hangup" });
            check("parity, " + name, [b.allow, b.reason], [a.allow, a.reason]);
        }
    }

    console.log("\n=== 16 · the conference-member gate: CA-Q9, no duplicate in front of it ===");
    {
        /* CA-Q9, 23 Sep 2026, DECIDED: this package does NOT put a tenant proof
         * in front of confMemberControl any more. Section 7's own gate already
         * refuses - unconditionally, before any switch command - so a second
         * gate here would be a second source of truth for one decision, the
         * same rule CA-Q6 applied to removeCallToConf. What is asserted now is
         * that section 7's gate is REALLY there and REALLY refuses first, not
         * that this package duplicates it. */
        const i = T.indexOf("static async confMemberControl(e){");
        check("confMemberControl was found", true, i !== -1);
        check("this package does NOT wire a gate into it any more", false,
            T.slice(i, i + 1400).includes("__mcmCallCtl.decideAct"));
        const body = T.slice(i, i + 1400);
        const decideAt = body.indexOf("__mcmConfCtl.decide(");
        check("their decide is called", true, decideAt !== -1);
        /* Their own refusal - if(!d.ok){...return} - must come BEFORE any
         * switch command in the same function body. */
        const refusalAt = body.indexOf("if(!d.ok)");
        const killAt = body.indexOf('command:"uuid_kill"', decideAt);
        const confAt = body.indexOf('command:"conference"', decideAt);
        const firstCommand = [killAt, confAt].filter((n) => n !== -1).sort((a, b) => a - b)[0];
        check("their gate refuses (if(!d.ok)) BEFORE any switch command", true,
            refusalAt !== -1 && decideAt !== -1 && refusalAt > decideAt &&
            (firstCommand === undefined || refusalAt < firstCommand));
        check("one of their refusal reasons is requester-not-in-conference", true,
            T.includes("requester-not-in-conference"));
        check("their helper is NOT redeclared by us", 0, (T.match(/const __mcmConfCtl=/g) || []).length - 1);
        check("the fields their decide needs are the ones e16 stamps", true,
            T.includes('String(r.domain||"").trim()') && T.includes("__mcmConfCtl.norm(r.requested_extension)"));
    }

    console.log("\n=== 17 · SIX MUTANTS. Every one of them must be caught ===");
    {
        const mutants = [
            ["the tenant test is removed", (s) => s.replace('if(provenDomain!==who.domain){if(!tenantEnforce)return out(true,"would-refuse","tenant-mismatch","HANGUP_TENANT_ENFORCE",{channel_domain:provenDomain});return out(false,"refused","tenant-mismatch","HANGUP_TENANT_ENFORCE",{channel_domain:provenDomain});}', "")],
            ["the stamp is no longer required", (s) => s.replace('const s=String((data&&data.tenant_proof)||"")===STAMP;', "const s=true;")],
            ["the action stops being atomic", (s) => s.replace("if(keep.length!==uniq.length)return{allow:false,ids:[],reason:\"target-not-yours\"};", "")],
            ["the browser's domain wins again", (s) => s.replace("__mcmTrans.tenantOf(e)", "e.domain")],
            /* NOT `if(!hasReach){...}` -> `if(false){}`: that mutant only changes
             * the REASON (the else-if chain then reports reach-malformed) and
             * leaves the refusal in place, so it is not a safety mutant at all.
             * This one removes the refusal itself, which is. */
            ["the reach refusal is removed", (s) => s.replace('if(why){const extra={queue_uuid:queueId||"",target_extension:chanExt};', 'if(false){const extra={queue_uuid:queueId||"",target_extension:chanExt};')],
            ["enforce is read from the wrong switch", (s) => s.replace('enforcing("HANGUP_TENANT_ENFORCE")', 'enforcing("ZZ_NOT_A_SWITCH")')],
        ];
        /* THE MUTATION IS SCOPED TO __mcmTrans. __mcmHangup carries the same
         * phrases and sits earlier in the bundle, so a whole-file replace
         * silently damaged the OTHER guard and proved nothing. */
        const trFrom = T.indexOf(TR_HEAD);
        const trTo = T.indexOf(TR_TAIL, trFrom) + TR_TAIL.length;
        const spliceTrans = (fn) => T.slice(0, trFrom) + fn(T.slice(trFrom, trTo)) + T.slice(trTo);
        for (const [name, mutate] of mutants) {
            const bad = name === "the browser's domain wins again" ? mutate(T) : spliceTrans(mutate);
            if (bad === T) { failures++; console.log("  FAIL  mutant '" + name + "' did not change the bundle"); continue; }
            let caught = false;
            try {
                const esl = makeEsl({});
                const { mod } = loadTrans(bad, { env: BOTH_ON, esl: esl });
                /* Four probes. A mutant is caught if ANY of them changes. */
                const foreign = await mod.decide({ data: asAttacker, requestedUuid: VICTIM_UUID, api: esl.api, event: "transcript-stop" });
                if (foreign.allow) caught = true;                 /* stopped refusing another company */
                if (!caught) {
                    const unstamped = await mod.decide({ data: { domain: DOMAIN_B, requested_extension: BETA_EXT }, requestedUuid: VICTIM_UUID, api: esl.api, event: "transcript-stop" });
                    if (unstamped.allow) caught = true;           /* started believing a browser claim */
                }
                if (!caught) {
                    const outOfReach = await mod.decide({ data: asNarrow, requestedUuid: COLLEAGUE_UUID, api: esl.api, event: "transcript-stop" });
                    if (outOfReach.allow) caught = true;          /* stopped honouring the reach */
                }
                if (!caught) {
                    const noReach = await mod.decide({ data: asNoReach, requestedUuid: COLLEAGUE_UUID, api: esl.api, event: "transcript-stop" });
                    if (noReach.allow) caught = true;             /* stopped noticing a missing reach */
                }
                if (!caught) {
                    const own = await mod.decide({ data: asG, requestedUuid: OWN_UUID, api: esl.api, event: "transcript-stop" });
                    if (!own.allow) caught = true;                /* started refusing the innocent */
                }
                if (!caught && name === "the browser's domain wins again") {
                    caught = bad.includes('v=String(e.domain||');
                }
                if (!caught && name === "the action stops being atomic") {
                    const r = await mod.decideIds({ data: asG, ids: [OWN_UUID, VICTIM_UUID], api: esl.api, event: "transcript-stop" });
                    caught = r.allow === true;
                }
            } catch (e) { caught = true; }
            check("mutant caught: " + name, true, caught);
        }
    }

    console.log("");
    if (failures) { console.log("FAILURES: " + failures); process.exit(1); }
    console.log("all transcript / queue / internal-route assertions passed");
    process.exit(0);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
