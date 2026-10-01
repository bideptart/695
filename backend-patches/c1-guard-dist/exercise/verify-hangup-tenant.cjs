/* What the patched hang-up bytes DO when somebody asks to end a call.
 *
 * V2, after the independent security audit of 21 Sep 2026 bounced V1 as OPEN.
 * The audit's diagnosis is the design of this file: V1 was tested against the
 * uuid the request NAMED, not against every uuid the handler can KILL. So this
 * harness lifts the REAL patched `hangupUuid` target derivation out of the REAL
 * patched bundle - `t = e.uuid||e.call_uuid||e.callUuid||e.uniqueId`,
 * `a = ye(t)||t`, `i = e.b_leg_uuid||e.bLegUuid||ge(a,r)` and the inserted
 * decision - and asserts on the KILL LIST, not on a verdict.
 *
 * The payload it is handed is built by running the REAL patched socket-api
 * bytes through JSON.
 *
 * Every refusal has an ALLOWED control of the same shape. A guard that refuses
 * everybody looks identical to a guard that works, and that failure mode has
 * already cost this project one deploy.
 *
 * Four mutants must be caught.
 *
 * Nothing here touches 104.194.8.181. It reads local replicas of the live
 * bytes, joins no call, kills no channel and emits no socket event.
 *
 * Run: node verify-hangup-tenant.cjs <lifecycle-work-dir>
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-hangup-tenant.cjs <work-dir>"); process.exit(2); }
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
/* Domains and extensions are the shapes measured in the live journal on 181:
   `Monitor takeover: supervisor=9717 target=... (3640) domain=1789455782231.mycountrymobile.com`
   and `"rescue-action" ... "supervisor_extension":"4251"`. Queue ids are
   24-hex ObjectIds because the contract says 24-hex ObjectIds. */
const QA = "a1a1a1a1a1a1a1a1a1a1a1a1";   /* SALES   in company A */
const QB = "b2b2b2b2b2b2b2b2b2b2b2b2";   /* SUPPORT in company A */
const QC = "c3c3c3c3c3c3c3c3c3c3c3c3";
const DOMAIN_A = "1789455782231.mycountrymobile.com";
const DOMAIN_B = "1789462060143.mycountrymobile.com";
const AGENT_EXT = "3640";      /* G, an agent in SALES, company A       */
const OTHER_EXT = "9717";      /* T, an agent in SUPPORT, company A     */
const SUPER_EXT = "4251";      /* S, supervisor of SALES only, company A */
const BETA_EXT = "5208";       /* X, an agent in company B              */

const OWN_UUID = "702226f0-a40b-42cb-8548-20388dadf504";      /* A, G's call      */
const PARTNER_UUID = "dac2f6af-565a-483d-8201-872f45aeda86";  /* A, its other leg */
const COLLEAGUE_UUID = "184bd1cf-58cc-4d70-9205-b61852b1d3e7";/* A, T's call      */
const VICTIM_UUID = "582facd8-2d16-1240-78a5-d05099d2b693";   /* B, X's call      */

/* One row per live channel, in the shape parseShowChannels produces. */
const CHANNELS = {};
CHANNELS[OWN_UUID] = { ext: AGENT_EXT, domain: DOMAIN_A, queue: QA };
CHANNELS[PARTNER_UUID] = { ext: AGENT_EXT, domain: DOMAIN_A, queue: QA };
CHANNELS[COLLEAGUE_UUID] = { ext: OTHER_EXT, domain: DOMAIN_A, queue: QB };
CHANNELS[VICTIM_UUID] = { ext: BETA_EXT, domain: DOMAIN_B, queue: QC };

/* The ESL stub. ESLController.api NEVER throws on the real box: it RESOLVES ""
   on a dead connection or a foreign fsServer, so "" is the real failure shape
   and `throws` is the rarer one. Both are exercised. */
function makeApi(opts) {
    const o = opts || {};
    const state = { asked: [] };
    const known = o.channels === undefined ? CHANNELS : o.channels;
    state.api = async (cmd, arg, fsServer) => {
        state.asked.push(cmd + " " + arg);
        if (cmd === "show channels as json") {
            if (o.channelsThrow) throw new Error("ESL request timed out");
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
            const uuid = bits[0], name = bits[1];
            const row = known && known[uuid];
            if (name === "sip_h_X-Domain") {
                if (o.xdomainThrows) throw new Error("ESL request timed out");
                if (o.xdomain !== undefined) return o.xdomain;
                return row ? row.domain : "";
            }
            if (name === "cc_queue_id") {
                if (o.queueThrows) throw new Error("ESL request timed out");
                if (o.queue !== undefined) return o.queue;
                return row && row.queue ? row.queue : "_undef_";
            }
        }
        return "";
    };
    return state;
}

/* ------------------------------------------ lift the real patched guard out */
const HEAD = "const __mcmHangup=(function(){";
const TAIL = "varValue:varValue,identity:identity};})();";

function loadHangupGuard(bundleText) {
    const i = bundleText.indexOf(HEAD);
    const j = bundleText.indexOf(TAIL);
    if (i === -1 || j === -1 || j < i) throw new Error("could not find the hang-up guard in the bundle");
    const body = bundleText.slice(i + HEAD.length, j);
    const source = "(function(){" + body + TAIL.slice(0, TAIL.length - "();".length);
    const logs = [];
    const sandbox = {
        console: {
            log: (...a) => logs.push(a.map(String).join(" ")),
            warn: (...a) => logs.push(a.map(String).join(" ")),
            error: (...a) => logs.push(a.map(String).join(" ")),
        },
        process: { env: {} },
    };
    vm.createContext(sandbox);
    const mod = vm.runInNewContext(source, sandbox, { timeout: 5000 })();
    return { mod, logs, sandbox };
}

/* The audited monitor helpers, lifted from the SAME bundle so the
   normalisation the guard uses is the real one, not a re-implementation. */
const MON_HEAD = "/*MCM_MONITOR_SNIPPET_START*/const __mcmMonitor=(function(t){";
const MON_TAIL = "snapshotStatus:snapshotStatus};})(t);";
function loadMonitorHelpers(bundleText) {
    const i = bundleText.indexOf(MON_HEAD);
    const j = bundleText.indexOf(MON_TAIL);
    const body = bundleText.slice(i + MON_HEAD.length, j);
    const source = "(function(t){" + body + MON_TAIL.slice(0, MON_TAIL.length - "(t);".length);
    const sandbox = { console: { log: () => {}, warn: () => {}, error: () => {} }, process: { env: {} } };
    vm.createContext(sandbox);
    return vm.runInNewContext(source, sandbox, { timeout: 5000 })(() => ({ fsServer: "fs-test", ESLController: null }));
}

/* THE PIECE V1'S HARNESS DID NOT HAVE.
 *
 * Lift the REAL patched `hangupUuid` prologue - every line from the function's
 * opening brace to the tracker call - and run it. That is the code that derives
 * `t`, `a` and `i` from the payload and then calls the guard, so the thing under
 * test is the KILL LIST the switch would really be handed, not a verdict about
 * one uuid. Free variables are stubbed; none of them is the guard. */
function loadKillList(bundleText, rt, MON) {
    const open = "static async hangupUuid(e){";
    const from = bundleText.indexOf(open);
    const to = bundleText.indexOf("Ne(l,...mcmKill)", from);
    if (from === -1 || to === -1) throw new Error("could not find the patched hangupUuid prologue");
    const body = bundleText.slice(from + open.length, to);
    /* `ye` maps a sip-call-id to a tracked uuid; `ge` derives the partner leg
       from server state. Both are server-side and are stubbed as identity /
       lookup so the derivation shape is preserved exactly. */
    const src = "(async function(o,ye,O,ge,Te,c,__mcmHangup,e){" + body + "return mcmKill;})";
    const sandbox = {
        console: { log: () => {}, warn: (...a) => rt.logs.push(a.map(String).join(" ")) },
        process: rt.sandbox.process,
    };
    vm.createContext(sandbox);
    const fn = vm.runInNewContext(src, sandbox, { timeout: 5000 });
    return async function (payload, apiOpts, tracked, serverPartner) {
        const esl = makeApi(apiOpts);
        const o = { ESLController: { api: esl.api, event: () => {} }, fsServer: "127.0.0.1" };
        const O = new Map();
        if (tracked) O.set(payload.uuid || payload.call_uuid || "", tracked);
        const killed = await fn(
            o,
            (u) => u,                                  /* ye: identity        */
            O,
            () => serverPartner || "",                 /* ge: server partner  */
            () => ({}),                                /* Te: tracker payload */
            { __mcmMonitor: MON },
            rt.mod,
            payload);
        /* `undefined` means the REAL patched code took its own
           `if(!mcmKill.length)return;` exit before the tracker call and the kill
           loop - the strongest possible "nothing was killed". */
        return { killed: killed === undefined ? [] : killed, earlyReturn: killed === undefined,
                 asked: esl.asked };
    };
}

/* One hang-up decision on one uuid. */
async function ask(rt, monitor, data, apiOpts, env) {
    rt.logs.length = 0;
    rt.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
    rt.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
    const esl = makeApi(apiOpts);
    const payload = Object.assign({
        type: "call-hangup", uuid: COLLEAGUE_UUID, domain: DOMAIN_A, tenant_proof: "socket-api",
        requested_by: "user-uuid-S", requested_extension: SUPER_EXT, supervisor_extension: SUPER_EXT,
        extension: SUPER_EXT,
    }, data);
    const result = await rt.mod.decide({
        data: payload, requestedUuid: payload.uuid, tracked: (apiOpts && apiOpts.tracked) || null,
        api: esl.api, fsServer: "127.0.0.1", monitor: monitor,
    });
    return { result, logs: rt.logs.slice(), asked: esl.asked, payload };
}

const allowed = (r) => r.result.allow === true;
const denied = (r) => r.result.allow === false;
const field = (r, name) => {
    const line = (r.logs || []).find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
    const m = line.match(new RegExp('"' + name + '":"([^"]*)"'));
    return m ? m[1] : "";
};
const reasonOf = (r) => field(r, "reason");
const decisionOf = (r) => field(r, "decision");

const REPORT = { tenant: "", reach: "" };
const TENANT_ON = { tenant: "enforce", reach: "" };
const BOTH_ON = { tenant: "enforce", reach: "enforce" };

/* ====================================================================== */
(async function main() {

console.log("\n  esl-manager lib/index.js: the hang-up guard, applied");
const root = path.join(work, "apply-esl-hangup-tenant", "root");
check("re-applied for this check", 0, applyTo("apply-esl-hangup-tenant.sh", root));
const patchedText = fs.readFileSync(path.join(root, "index.js"), "utf8");
check("the bundle carries the marker", true, patchedText.indexOf("MCM_HANGUP_TENANT_ESL_V2") !== -1);
check("it is still one line", 1, patchedText.split("\n").filter((l) => l.length).length);
{
    const at = patchedText.indexOf("static async hangupUuid(e){");
    check("hangupUuid was found", true, at !== -1);
    check("the decision is taken BEFORE the kill", true,
        patchedText.indexOf("mcmKill", at) < patchedText.indexOf('command:"uuid_kill"', at));
    check("  and Ne() is told only about the legs that passed", true,
        patchedText.indexOf("Ne(l,...mcmKill)", at) !== -1 && patchedText.indexOf("Ne(l,...s)", at) === -1);
    check("  and the kill loop iterates the filtered list, not the raw one", true,
        patchedText.indexOf("for(const e of mcmKill){", at) !== -1);
    // CA-Q6, 23 Sep 2026: removeCallToConf is NOT re-gated here any more.
    // Section 7's confMemberControl already refuses a tenant mismatch before
    // any switch command, so a second gate would be a second source of truth
    // for the same decision. Proven instead: the forward is real, and the old
    // ungated body is unreachable dead code, not silently missing.
    check("removeCallToConf forwards to the other lane's gated confMemberControl", true,
        patchedText.indexOf("static async removeCallToConf(e){return this.confMemberControl(") !== -1);
    check("  and the old ungated body survives, unreachable, not silently dropped", true,
        patchedText.indexOf("removeCallToConf_UNGATED_DO_NOT_CALL") !== -1);
    check("  and decideConfRemoval is NOT wired into removeCallToConf any more", false,
        patchedText.indexOf("decideConfRemoval({data:e") !== -1);
}

const rt = loadHangupGuard(patchedText);
check("the patched guard loads and exports all three decisions",
    ["function", "function", "function"],
    [typeof rt.mod.decide, typeof rt.mod.decideTargets, typeof rt.mod.decideConfRemoval]);
console.log("    NOTE: decideConfRemoval is exported but UNUSED on the patched bundle" +
    " (CA-Q6) - tested below as a standalone unit, not as something the" +
    " bundle calls.");
const MON = loadMonitorHelpers(patchedText);
check("the audited monitor helpers load beside it", ["function", "function"],
    [typeof MON.parseShowChannels, typeof MON.findAgentChannel]);
const killList = loadKillList(patchedText, rt, MON);
check("the REAL patched hangupUuid prologue loads", "function", typeof killList);

const STAMPED = { tenant_proof: "socket-api", domain: DOMAIN_A, requested_by: "user-uuid-G" };
const asG = Object.assign({}, STAMPED, { requested_extension: AGENT_EXT, supervisor_extension: AGENT_EXT, extension: AGENT_EXT });
const asS = Object.assign({}, STAMPED, { requested_extension: SUPER_EXT, supervisor_extension: SUPER_EXT, extension: SUPER_EXT, requested_by: "user-uuid-S" });
const setEnv = (env) => {
    rt.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
    rt.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
};

/* ------------------------------------------------------------------ 01 */
console.log("\n  1. D-A1, THE ATTACK THAT BOUNCED V1: a second uuid in b_leg_uuid");
{
    setEnv(BOTH_ON);
    rt.logs.length = 0;
    const attack = await killList(
        Object.assign({ uuid: OWN_UUID, b_leg_uuid: VICTIM_UUID, allowed_queue_uuids: [] }, asG));
    check("the attack payload still ends the attacker's OWN call", true,
        attack.killed.indexOf(OWN_UUID) !== -1);
    check("  and company B's call is NOT in the kill list", -1,
        attack.killed.indexOf(VICTIM_UUID));
    check("  the whole kill list is the attacker's own leg only", [OWN_UUID], attack.killed);

    const camel = await killList(
        Object.assign({ uuid: OWN_UUID, bLegUuid: VICTIM_UUID, allowed_queue_uuids: [] }, asG));
    check("the camelCase spelling is refused too", -1, camel.killed.indexOf(VICTIM_UUID));

    /* CONTROL 1: the same victim uuid in the field the request is ABOUT. */
    const direct = await killList(
        Object.assign({ uuid: VICTIM_UUID, allowed_queue_uuids: null }, asG));
    check("CONTROL: the same victim uuid named in `uuid` is refused", [], direct.killed);
    check("  and the real code returned before the tracker call and the kill loop", true, direct.earlyReturn);

    /* CONTROL 2: a SERVER-derived partner of a call that passed is still killed. */
    const derived = await killList(
        Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: [] }, asG),
        undefined, null, PARTNER_UUID);
    check("CONTROL: a server-derived partner leg IS still killed", true,
        derived.killed.indexOf(PARTNER_UUID) !== -1 && derived.killed.indexOf(OWN_UUID) !== -1);
    check("  so the guard has not simply stopped killing anything", 2, derived.killed.length);

    /* CONTROL 3: a browser naming the SAME partner explicitly gets checked, and
       passes, because it really is in the caller's tenant and is their own leg. */
    const explicit = await killList(
        Object.assign({ uuid: OWN_UUID, b_leg_uuid: PARTNER_UUID, allowed_queue_uuids: [] }, asG));
    check("CONTROL: a browser-named partner in the SAME tenant and own leg passes", true,
        explicit.killed.indexOf(PARTNER_UUID) !== -1);
}

/* ------------------------------------------------------------------ 02 */
console.log("\n  2. the generative sweep: every key of the payload, one foreign uuid at a time");
{
    setEnv(BOTH_ON);
    /* Every key a real payload carries, plus the four uuid aliases hangupUuid
       reads. Each one is given company B's live call uuid in turn, and no
       arrangement of them may put that uuid in the kill list. */
    const base = Object.assign({
        type: "call-hangup", uuid: OWN_UUID, call_uuid: OWN_UUID, callUuid: "", uniqueId: "",
        b_leg_uuid: "", bLegUuid: "", sipCallId: "", rescue: false, hangup_cause: "NORMAL_CLEARING",
        talk_time_sec: 0, fsServer: "127.0.0.1", allowed_queue_uuids: [],
        agent_extension: AGENT_EXT, caller_number: "1000", called_number: "2000",
    }, asG);
    const keys = Object.keys(base);
    let leaked = [];
    for (const k of keys) {
        const p = Object.assign({}, base);
        p[k] = VICTIM_UUID;
        let r;
        try { r = await killList(p); } catch (e) { leaked.push(k + " THREW " + e.message); continue; }
        if (r.killed.indexOf(VICTIM_UUID) !== -1) leaked.push(k);
    }
    check("no key of the payload can put a foreign-tenant uuid in the kill list", [], leaked);
    check("  the sweep really covered every key (positive control on the count)", true, keys.length >= 18);

    /* The same sweep with the victim uuid replaced by a uuid in the caller's
       OWN tenant must produce kills - otherwise the sweep above would pass on a
       guard that refuses everything. */
    let everKilled = false;
    for (const k of ["uuid", "call_uuid", "callUuid", "uniqueId"]) {
        const p = Object.assign({}, base, { uuid: "", call_uuid: "", callUuid: "", uniqueId: "" });
        p[k] = OWN_UUID;
        const r = await killList(p);
        if (r.killed.indexOf(OWN_UUID) !== -1) everKilled = true;
    }
    check("CONTROL: an own-tenant uuid in any of the four target aliases IS killed", true, everKilled);
}

/* ------------------------------------------------------------------ 03 */
console.log("\n  3. D-A5: remove-call-conf, the second kill path");
console.log("     CA-Q6, 23 Sep 2026: decideConfRemoval is UNUSED on the patched");
console.log("     bundle (the other lane's confMemberControl gates removeCallToConf");
console.log("     for real now). This is a standalone unit test of the function's");
console.log("     own correctness, kept because it is tested and may be needed again,");
console.log("     not a test of anything the bundle currently calls.");
{
    const members = [
        { uniqueId: OWN_UUID, confId: "conf-1", domain: DOMAIN_A, userNumber: AGENT_EXT, memberId: "1", fsServer: "127.0.0.1" },
        { uniqueId: COLLEAGUE_UUID, confId: "conf-1", domain: DOMAIN_A, userNumber: OTHER_EXT, memberId: "2", fsServer: "127.0.0.1" },
        { uniqueId: VICTIM_UUID, confId: "conf-1", domain: DOMAIN_B, userNumber: BETA_EXT, memberId: "3", fsServer: "127.0.0.1" },
    ];
    const conf = async (data, list, env) => {
        rt.logs.length = 0;
        setEnv(env);
        const r = await rt.mod.decideConfRemoval({
            data: Object.assign({ confId: "conf-1" }, data),
            members: list === undefined ? members : list, monitor: MON,
        });
        return { result: r, logs: rt.logs.slice() };
    };

    const self = await conf(Object.assign({ uniqueId: OWN_UUID }, asG), undefined, TENANT_ON);
    check("removing YOURSELF from your own conference -> ALLOWED", true, allowed(self));
    check("  reason", "own-membership", self.result.reason);

    const peer = await conf(Object.assign({ uniqueId: COLLEAGUE_UUID }, asG), undefined, TENANT_ON);
    check("CONTROL: removing a colleague from a conference you are in -> ALLOWED", true, allowed(peer));

    const cross = await conf(Object.assign({ uniqueId: VICTIM_UUID }, asG), undefined, TENANT_ON);
    check("removing company B's member -> REFUSED", true, denied(cross));
    check("  reason", "tenant-mismatch", reasonOf(cross));

    const outsider = await conf(Object.assign({ uniqueId: COLLEAGUE_UUID }, STAMPED,
        { requested_extension: "7777", supervisor_extension: "7777", extension: "7777" }), undefined, TENANT_ON);
    check("somebody not in the conference at all -> REFUSED", true, denied(outsider));
    check("  reason", "requester-not-in-conference", reasonOf(outsider));

    const ghost = await conf(Object.assign({ uniqueId: "11111111-2222-3333-4444-555555555555" }, asG), undefined, TENANT_ON);
    check("a uuid that is not a member of that conference -> REFUSED", true, denied(ghost));
    check("  reason", "not-a-member", reasonOf(ghost));

    const empty = await conf(Object.assign({ uniqueId: OWN_UUID }, asG), [], TENANT_ON);
    check("an unreadable conference -> REFUSED in enforce", true, denied(empty));
    check("  reason", "conference-unreadable", reasonOf(empty));

    const unstamped = await conf({ uniqueId: COLLEAGUE_UUID, domain: DOMAIN_A, requested_extension: AGENT_EXT },
        undefined, TENANT_ON);
    check("a payload with no server stamp -> REFUSED", true, denied(unstamped));
    check("  reason", "no-tenant-on-request", reasonOf(unstamped));

    /* report allows everything and writes it down */
    for (const [name, data] of [["company B's member", { uniqueId: VICTIM_UUID }],
                                ["an outsider's request", { uniqueId: COLLEAGUE_UUID }]]) {
        const r = await conf(Object.assign({}, data, asG, name.indexOf("outsider") !== -1
            ? { requested_extension: "7777", supervisor_extension: "7777", extension: "7777" } : {}), undefined, REPORT);
        check("report: " + name + " is ALLOWED and logged", [true, "would-refuse"],
            [allowed(r), decisionOf(r)]);
    }
}

/* ------------------------------------------------------------------ 04 */
console.log("\n  4. D-A4: only a SERVER stamp counts as a tenant");
{
    /* The either-half case V1 never tried: the browser SETS domain to the
       victim's, rather than leaving it undefined. */
    const forged = await ask(rt, MON,
        { uuid: VICTIM_UUID, domain: DOMAIN_B, tenant_proof: undefined, allowed_queue_uuids: null },
        {}, TENANT_ON);
    check("browser names the victim's own domain, no stamp -> REFUSED", true, denied(forged));
    check("  reason is the missing stamp, not a tenant match", "no-tenant-on-request", reasonOf(forged));

    const forgedProof = await ask(rt, MON,
        { uuid: VICTIM_UUID, domain: DOMAIN_B, tenant_proof: "browser-says-so", allowed_queue_uuids: null },
        {}, TENANT_ON);
    check("a browser-invented tenant_proof value is not the stamp", true, denied(forgedProof));
    check("  reason", "no-tenant-on-request", reasonOf(forgedProof));

    /* CONTROL: the identical request WITH the real stamp behaves as the tenant
       rule says - refused for being another company, not for being unstamped. */
    const stampedCross = await ask(rt, MON,
        { uuid: VICTIM_UUID, domain: DOMAIN_A, tenant_proof: "socket-api", allowed_queue_uuids: null },
        {}, TENANT_ON);
    check("CONTROL: stamped, but company A asking about company B -> tenant-mismatch", true, denied(stampedCross));
    check("  reason", "tenant-mismatch", reasonOf(stampedCross));

    /* CONTROL: stamped and in your own company -> allowed. */
    check("CONTROL: stamped, own company, in reach -> ALLOWED", true,
        allowed(await ask(rt, MON, { uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QB] }, {}, BOTH_ON)));
}

/* ------------------------------------------------------------------ 05 */
console.log("\n  5. D-A3: own-leg comes only from the stamped extension");
{
    /* The audit's payload: a token with no extension, a browser-chosen one. */
    const attack = await ask(rt, MON, {
        uuid: COLLEAGUE_UUID, domain: DOMAIN_A, tenant_proof: "socket-api",
        requested_extension: "", supervisor_extension: "", extension: OTHER_EXT,
        allowed_queue_uuids: [],
    }, {}, BOTH_ON);
    check("browser-chosen `extension` no longer wins own-leg -> REFUSED", true, denied(attack));
    check("  reason is the reach, so it fell through to step 5", "reach-empty", reasonOf(attack));

    /* CONTROL, the auditor's own: the same payload with extension:"" . */
    const blank = await ask(rt, MON, {
        uuid: COLLEAGUE_UUID, domain: DOMAIN_A, tenant_proof: "socket-api",
        requested_extension: "", supervisor_extension: "", extension: "",
        allowed_queue_uuids: [],
    }, {}, BOTH_ON);
    check("CONTROL: the same payload with extension blank -> REFUSED", true, denied(blank));

    /* CONTROL: the STAMPED extension does win own-leg. */
    const real = await ask(rt, MON, {
        uuid: COLLEAGUE_UUID, domain: DOMAIN_A, tenant_proof: "socket-api",
        requested_extension: OTHER_EXT, supervisor_extension: OTHER_EXT, extension: OTHER_EXT,
        allowed_queue_uuids: [],
    }, {}, BOTH_ON);
    check("CONTROL: the STAMPED extension does win own-leg -> ALLOWED", true, allowed(real));
    check("  reason", "own-leg", real.result.reason);
}

/* ------------------------------------------------------------------ 06 */
console.log("\n  6. own leg allowed in every mode, colleague by role, cross-company");
{
    const own = { uuid: OWN_UUID, allowed_queue_uuids: [] };
    for (const [name, env] of [["report", REPORT], ["tenant enforce", TENANT_ON], ["both enforce", BOTH_ON]]) {
        const r = await ask(rt, MON, Object.assign({}, own, asG), {}, env);
        check("agent ends their own call, " + name + " -> ALLOWED", true, allowed(r));
        check("  reason", "own-leg", r.result.reason);
    }
    check("  and it never asks which contact centre the call is in", false,
        (await ask(rt, MON, Object.assign({}, own, asG), {}, BOTH_ON)).asked.some((a) => a.indexOf("cc_queue_id") !== -1));

    const colleague = Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [] }, asG);
    const rep = await ask(rt, MON, colleague, {}, REPORT);
    check("an agent ends a colleague's call, report -> ALLOWED and logged", true, allowed(rep));
    check("  decision / reason", ["would-refuse", "reach-empty"], [decisionOf(rep), reasonOf(rep)]);
    check("the same agent, reach enforce -> REFUSED", true, denied(await ask(rt, MON, colleague, {}, BOTH_ON)));

    check("THEIR OWN queue's supervisor ends that call -> ALLOWED", true,
        allowed(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QB] }, asS), {}, BOTH_ON)));
    const wrong = await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS), {}, BOTH_ON);
    check("a supervisor of another queue, same call -> REFUSED", true, denied(wrong));
    check("  reason", "queue-not-in-reach", reasonOf(wrong));
    check("CONTROL: the owner, reach null -> ALLOWED", true,
        allowed(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: null }, asS), {}, BOTH_ON)));

    const cross = Object.assign({ uuid: VICTIM_UUID, allowed_queue_uuids: null }, asS);
    const crossRep = await ask(rt, MON, cross, {}, REPORT);
    check("company A -> company B, report: allowed and written down", [true, "would-refuse", "tenant-mismatch"],
        [allowed(crossRep), decisionOf(crossRep), reasonOf(crossRep)]);
    const crossEnf = await ask(rt, MON, cross, {}, TENANT_ON);
    check("company A -> company B, tenant enforce: REFUSED", [true, "refused", "tenant-mismatch"],
        [denied(crossEnf), decisionOf(crossEnf), reasonOf(crossEnf)]);
    check("  and the tenant switch is what refused it", "HANGUP_TENANT_ENFORCE", field(crossEnf, "gate"));
    check("CONTROL: company B's own supervisor ends that same call -> ALLOWED", true,
        allowed(await ask(rt, MON, { uuid: VICTIM_UUID, domain: DOMAIN_B, tenant_proof: "socket-api",
            requested_extension: BETA_EXT, supervisor_extension: BETA_EXT, extension: BETA_EXT,
            allowed_queue_uuids: null }, {}, TENANT_ON)));
}

/* ------------------------------------------------------------------ 07 */
console.log("\n  7. D-A7 and the getvar failure matrix");
{
    const blind = { channels: null, xdomain: "" };
    const rep = await ask(rt, MON, Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: null }, asS), blind, REPORT);
    check("nothing readable, report -> ALLOWED and logged", [true, "would-refuse", "channel-unreadable"],
        [allowed(rep), decisionOf(rep), reasonOf(rep)]);

    const enf = await ask(rt, MON, Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: null }, asS), blind, TENANT_ON);
    check("nothing readable, enforce, somebody ELSE's call -> REFUSED", true, denied(enf));

    const good = Object.assign({ tracked: { agent_extension: AGENT_EXT, domain: DOMAIN_A } }, blind);
    check("nothing readable, YOUR own call, tracked row carries YOUR domain -> ALLOWED", true,
        allowed(await ask(rt, MON, Object.assign({ uuid: OWN_UUID }, asG), good, TENANT_ON)));

    /* D-A7: the tracked row with NO domain must no longer be an escape hatch. */
    const noDom = Object.assign({ tracked: { agent_extension: AGENT_EXT } }, blind);
    const spoof = await ask(rt, MON, Object.assign({ uuid: OWN_UUID }, asG), noDom, TENANT_ON);
    check("D-A7: a tracked row with NO domain is no longer accepted -> REFUSED", true, denied(spoof));
    check("  reason", "channel-unreadable", reasonOf(spoof));
    const wrongDom = Object.assign({ tracked: { agent_extension: AGENT_EXT, domain: DOMAIN_B } }, blind);
    check("a tracked row from ANOTHER company is refused too", true,
        denied(await ask(rt, MON, Object.assign({ uuid: OWN_UUID }, asG), wrongDom, TENANT_ON)));

    check("-ERR on X-Domain reads as unreadable", "channel-unreadable",
        reasonOf(await ask(rt, MON, Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: null }, asS),
            { channels: null, xdomain: "-ERR No such channel!" }, TENANT_ON)));
    check("a thrown ESL error reads as unreadable too", "channel-unreadable",
        reasonOf(await ask(rt, MON, Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: null }, asS),
            { channelsThrow: true, xdomainThrows: true }, TENANT_ON)));
    check("the queue read throwing -> queue-unreadable", "queue-unreadable",
        reasonOf(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS),
            { queueThrows: true }, BOTH_ON)));
    check("a direct extension-to-extension call -> not-a-queue-call", "not-a-queue-call",
        reasonOf(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS),
            { queue: "_undef_" }, BOTH_ON)));
    check("CONTROL: the same direct call with reach null -> ALLOWED", true,
        allowed(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: null }, asS),
            { queue: "_undef_" }, BOTH_ON)));
}

/* ------------------------------------------------------------------ 08 */
console.log("\n  8. malformed and missing fields — every branch fails CLOSED under enforce");
{
    const bad = async (data) => await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID }, asS, data), {}, BOTH_ON);
    check("no tenant stamped -> refused", "no-tenant-on-request", reasonOf(await bad({ tenant_proof: undefined })));
    check("  and it never even reads the channel", false, (await bad({ tenant_proof: undefined })).asked.length > 0);
    check("no target uuid -> refused", "no-target-uuid", reasonOf(await bad({ uuid: "" })));
    check("reach absent -> refused", "no-reach-on-request", reasonOf(await bad({})));
    check("reach is a string -> refused", "reach-malformed", reasonOf(await bad({ allowed_queue_uuids: QA })));
    check("reach is an object -> refused", "reach-malformed", reasonOf(await bad({ allowed_queue_uuids: { q: QA } })));
    check("reach holds things that are not ids -> refused", "queue-not-in-reach",
        reasonOf(await bad({ allowed_queue_uuids: ["not-an-id", ""] })));
    check("the channel's queue is not an ObjectId -> refused", "queue-id-malformed",
        reasonOf(await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS),
            { queue: "sales" }, BOTH_ON)));
    check("case and whitespace are normalised on both sides -> ALLOWED", true,
        allowed(await bad({ allowed_queue_uuids: ["  " + QB.toUpperCase() + "  "] })));
    check("CONTROL: everything well formed -> ALLOWED", true, allowed(await bad({ allowed_queue_uuids: [QB] })));

    setEnv(BOTH_ON);
    let threw = false, junk = null;
    try { junk = await rt.mod.decide({ data: null, requestedUuid: "", api: null, monitor: MON }); }
    catch (e) { threw = true; }
    check("a payload with no data object at all does not throw", false, threw);
    check("  it returns a decision, and under enforce that decision is no", false, junk && junk.allow);
    let emptyTargets = null;
    try { emptyTargets = await rt.mod.decideTargets({ data: null, targets: null, monitor: MON }); }
    catch (e) { emptyTargets = "THREW"; }
    check("  decideTargets on junk returns an empty list rather than throwing", [], emptyTargets);
}

/* ------------------------------------------------------------------ 09 */
console.log("\n  9. report mode allows everything, and a typo cannot start refusing");
{
    const cases = [
        ["another company", Object.assign({ uuid: VICTIM_UUID, allowed_queue_uuids: null }, asS), "tenant-mismatch"],
        ["no stamp", Object.assign({ uuid: COLLEAGUE_UUID }, asS, { tenant_proof: undefined }), "no-tenant-on-request"],
        ["no reach", Object.assign({ uuid: COLLEAGUE_UUID }, asS), "no-reach-on-request"],
        ["an agent", Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [] }, asG), "reach-empty"],
        ["another queue", Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS), "queue-not-in-reach"],
    ];
    for (const [name, data, why] of cases) {
        const r = await ask(rt, MON, data, {}, REPORT);
        check("report: " + name + " is ALLOWED", true, allowed(r));
        check("  ... written down as would-refuse (" + why + ")", ["would-refuse", why], [decisionOf(r), reasonOf(r)]);
    }
    const cross = Object.assign({ uuid: VICTIM_UUID, allowed_queue_uuids: null }, asS);
    check("HANGUP_TENANT_ENFORCE=true is report, not enforce", true,
        allowed(await ask(rt, MON, cross, {}, { tenant: "true" })));
    check("ENFORCE in the wrong case is report too", true,
        allowed(await ask(rt, MON, cross, {}, { tenant: "ENFORCE" })));
    check("only the exact word refuses", true, denied(await ask(rt, MON, cross, {}, TENANT_ON)));
    check("  and with systemd's spaces around it", true,
        denied(await ask(rt, MON, cross, {}, { tenant: " enforce " })));
}

/* ------------------------------------------------------------------ 10 */
console.log("\n  10. the log line: who, target, reason, which switch — and no other queue");
{
    const r = await ask(rt, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA, QC] }, asS), {}, BOTH_ON);
    const line = r.logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
    check("one line was written", true, line.length > 0);
    check("  it names who asked", true, line.indexOf("user-uuid-S") !== -1);
    check("  it names their extension", true, line.indexOf(SUPER_EXT) !== -1);
    check("  it names the target call", true, line.indexOf(COLLEAGUE_UUID) !== -1);
    check("  it names the event", "call-hangup", field(r, "event"));
    check("  it names the queue the call IS in", true, line.indexOf(QB) !== -1);
    check("  it names which switch decided", "MONITOR_QUEUE_ENFORCE", field(r, "gate"));
    check("  it does NOT leak the contact centres the caller may reach", false,
        line.indexOf(QA) !== -1 || line.indexOf(QC) !== -1);
    check("  it is one line", 1, line.split("\n").length);
}

/* ------------------------------------------------------------------ 11 */
console.log("\n  11. END TO END: the exact payload the patched socket-api produces");
let payloadFor = null;
{
    const socketRoot = path.join(work, "apply-socket-hangup-identity", "root");
    check("socket-api re-applied for this check", 0, applyTo("apply-socket-hangup-identity.sh", socketRoot));
    const sockText = fs.readFileSync(path.join(socketRoot, "src", "index.js"), "utf8");

    const modules = [];
    for (let i = sockText.indexOf("eval("); i !== -1; i = sockText.indexOf("eval(", i + 1)) {
        let j = i + 5;
        while (j < sockText.length && /\s/.test(sockText[j])) j += 1;
        const quote = sockText[j];
        if (quote !== '"' && quote !== "'") continue;
        let k = j + 1;
        while (k < sockText.length) {
            if (sockText[k] === "\\") { k += 2; continue; }
            if (sockText[k] === quote) break;
            k += 1;
        }
        modules.push(vm.runInNewContext("(" + sockText.slice(j, k + 1) + ")", Object.create(null), { timeout: 2000 }));
    }
    const loopMod = modules.find((s) => s.indexOf("kind: 'hangup-identity'") !== -1);
    check("the patched socket-api loop was found", true, !!loopMod);

    const from = loopMod.indexOf("delete data.tenant_proof;");
    const to = loopMod.indexOf("if (event ===", loopMod.indexOf("if (event === 'call-hangup'") + 10);
    check("its inserted block was sliced out whole", true, from !== -1 && to !== -1);
    const block = loopMod.slice(from, loopMod.lastIndexOf("}", to) + 1);
    check("the slice is the new block and not the rescue branch", true,
        block.indexOf("hangup-identity") !== -1 && block.indexOf("rescue-action") === -1);

    payloadFor = async (user, monitorClaim, browserSent, env, event) => {
        let refused = null;
        const box = {
            console: { log: () => {}, warn: () => {} },
            process: { env: env || {} },
            SocketController: {
                ensureVerifiedUser: async () => user,
                mcmMonitorScopeNow: monitorClaim === undefined ? undefined : (async () => monitorClaim),
                mcmRefuseHangup: (s, ack, ev, d, status, reason) => { refused = { status, reason, via: typeof ack === "function" ? "ack" : "emit" }; },
            },
        };
        vm.createContext(box);
        const fn = vm.runInNewContext(
            "(async function (socket, data, event, _ack) {" + block + " return 'through'; })",
            box, { timeout: 5000 });
        const data = Object.assign({ type: event || "call-hangup" }, browserSent || {});
        let acked = null;
        const through = await fn({ user: user, emit: () => {} }, data, event || "call-hangup",
            (a) => { acked = a; });
        return { data: JSON.parse(JSON.stringify(data)), acked, refused, through };
    };

    const S = { uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT };
    const evil = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] }, {
        call_uuid: COLLEAGUE_UUID, domain: DOMAIN_B, requested_by: "somebody-else",
        supervisor_extension: "9999", extension: "9999", tenant_proof: "socket-api",
        allowed_queue_uuids: null, b_leg_uuid: VICTIM_UUID, bLegUuid: VICTIM_UUID,
    });
    check("a browser-chosen domain is OVERWRITTEN by the token's", DOMAIN_A, evil.data.domain);
    check("a browser-chosen requester is overwritten", "user-uuid-S", evil.data.requested_by);
    check("a browser-chosen supervisor_extension is overwritten", SUPER_EXT, evil.data.supervisor_extension);
    check("D-A3: a browser-chosen `extension` is overwritten", SUPER_EXT, evil.data.extension);
    check("D-A2: a browser-sent reach is replaced by the minted one", [QB], evil.data.allowed_queue_uuids);
    check("D-A1: a browser-sent b_leg_uuid is deleted", false, "b_leg_uuid" in evil.data);
    check("D-A1: bLegUuid is deleted too", false, "bLegUuid" in evil.data);
    check("D-A4: tenant_proof is the server's, on a verified token", "socket-api", evil.data.tenant_proof);
    check("the call uuid the browser named is NOT touched", COLLEAGUE_UUID, evil.data.call_uuid);

    const noRescue = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID });
    check("a hang-up WITHOUT rescue is stamped just the same", DOMAIN_A, noRescue.data.domain);
    const withRescue = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] }, { uuid: COLLEAGUE_UUID, rescue: true });
    check("a hang-up WITH rescue keeps the flag for the log line", true, withRescue.data.rescue);

    const conf = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] },
        { confId: "conf-1", uniqueId: COLLEAGUE_UUID, tenant_proof: "socket-api" }, {}, "remove-call-conf");
    check("D-A5: remove-call-conf is stamped too", [DOMAIN_A, SUPER_EXT, "socket-api"],
        [conf.data.domain, conf.data.requested_extension, conf.data.tenant_proof]);

    const otherEvent = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] },
        { uuid: COLLEAGUE_UUID, tenant_proof: "socket-api" }, {}, "park-call");
    check("D-A4: an event this edit does NOT stamp has tenant_proof STRIPPED", false,
        "tenant_proof" in otherEvent.data);

    const blankToken = await payloadFor({ uuid: "", domain: "", extension: "" },
        { may_monitor: false, queue_uuids: [] }, { call_uuid: COLLEAGUE_UUID }, {});
    check("a socket with no verified tenant, report: it still goes out", "through", blankToken.through);
    check("  and gets NO stamp, so esl-manager will not trust it", false, "tenant_proof" in blankToken.data);
    check("  and nothing was refused, because report refuses nothing", null, blankToken.refused);

    const blankEnforce = await payloadFor({ uuid: "", domain: "", extension: "" },
        { may_monitor: false, queue_uuids: [] }, { call_uuid: COLLEAGUE_UUID },
        { HANGUP_IDENTITY_ENFORCE: "enforce" });
    check("D-A6: the same socket under enforce is refused and TOLD", [401, "ack"],
        [blankEnforce.refused && blankEnforce.refused.status, blankEnforce.refused && blankEnforce.refused.via]);
    const goodEnforce = await payloadFor(S, { may_monitor: true, queue_uuids: [QB] },
        { call_uuid: COLLEAGUE_UUID }, { HANGUP_IDENTITY_ENFORCE: "enforce" });
    check("CONTROL: a signed-in person under the same enforce is NOT refused", null, goodEnforce.refused);
}

/* ------------------------------------------------------------------ 12 */
console.log("\n  12. every legitimate caller this product has, in BOTH modes");
{
    const S = { uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT };
    const O = { uuid: "user-uuid-O", domain: DOMAIN_A, extension: "1000" };
    const G = { uuid: "user-uuid-G", domain: DOMAIN_A, extension: AGENT_EXT };

    const callers = [
        ["monitoring/all-calls      supervisor of SUPPORT", S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID }],
        ["monitoring/all-users      supervisor of SUPPORT", S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID }],
        ["monitoring/department     supervisor of SUPPORT", S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID }],
        ["monitoring/call-queue     supervisor of SUPPORT", S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID }],
        ["dashboard/live-dashboard  the account owner", O, { may_monitor: true, queue_uuids: null }, { call_uuid: COLLEAGUE_UUID }],
        ["auto-dialer campaign rescue, the agent's own call", G, { may_monitor: false, queue_uuids: [] }, { uuid: OWN_UUID, sipCallId: "abc", rescue: true }],
        ["queue callback, supervisor cancelling a waiting call", S, { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID }],
    ];
    for (const [name, user, claim, sent] of callers) {
        const p = await payloadFor(user, claim, sent);
        for (const [mode, env] of [["report", REPORT], ["enforce", BOTH_ON]]) {
            setEnv(env);
            const r = await killList(p.data);
            check(name + " [" + mode + "] -> the call is ended", true, r.killed.length > 0);
        }
    }
    /* The conference member removal, the eighth legitimate caller. */
    const members = [
        { uniqueId: OWN_UUID, confId: "conf-1", domain: DOMAIN_A, userNumber: AGENT_EXT },
        { uniqueId: COLLEAGUE_UUID, confId: "conf-1", domain: DOMAIN_A, userNumber: SUPER_EXT },
    ];
    const confPayload = (await payloadFor({ uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT },
        { may_monitor: true, queue_uuids: [QB] },
        { confId: "conf-1", uniqueId: OWN_UUID }, {}, "remove-call-conf")).data;
    for (const [mode, env] of [["report", REPORT], ["enforce", BOTH_ON]]) {
        setEnv(env);
        const r = await rt.mod.decideConfRemoval({ data: confPayload, members: members, monitor: MON });
        check("dialpad conference member removal [" + mode + "] -> ALLOWED", true, r.allow === true);
    }
}

/* ------------------------------------------------------------------ 13 */
console.log("\n  13. either half ALONE must be safe");
{
    /* Old socket-api + new esl-manager: no stamp on the payload. Report allows
       everybody. THE CASE V1 NEVER TRIED: the browser SETS the victim's domain. */
    setEnv(REPORT);
    const oldCarrierHonest = await ask(rt, MON,
        { uuid: COLLEAGUE_UUID, domain: undefined, tenant_proof: undefined }, {}, REPORT);
    check("old socket-api, report: nobody is refused", true, allowed(oldCarrierHonest));
    check("  and it is written down", ["would-refuse", "no-tenant-on-request"],
        [decisionOf(oldCarrierHonest), reasonOf(oldCarrierHonest)]);

    setEnv(TENANT_ON);
    const oldCarrierAttack = await killList({
        uuid: VICTIM_UUID, domain: DOMAIN_B, allowed_queue_uuids: null,
        requested_extension: BETA_EXT, supervisor_extension: BETA_EXT, extension: BETA_EXT,
    });
    check("old socket-api + enforce + browser naming the VICTIM's domain: no kill", [],
        oldCarrierAttack.killed);
    setEnv(REPORT);
    const oldCarrierReport = await killList({
        uuid: VICTIM_UUID, domain: DOMAIN_B, allowed_queue_uuids: null,
        requested_extension: BETA_EXT, supervisor_extension: BETA_EXT, extension: BETA_EXT,
    });
    check("  CONTROL: the same in report goes through, so enforce is what refused", [VICTIM_UUID],
        oldCarrierReport.killed);

    /* New socket-api + OLD esl-manager: every field the new carrier adds is a
       field the unpatched handler never reads. */
    const liveEsl = fs.readFileSync(path.join(LIVE, "esl-manager", "lib", "index.js"), "utf8");
    check("the live copy carries no hang-up guard (control: it DOES carry the monitor tenant proof)",
        [false, true],
        [liveEsl.indexOf("MCM_HANGUP_TENANT_ESL_V2") !== -1, liveEsl.indexOf("sip_h_X-Domain") !== -1]);
    check("  and hangupUuid on those bytes reads no domain at all — the finding", 0,
        (liveEsl.slice(liveEsl.indexOf("static async hangupUuid(e){"), liveEsl.indexOf('command:"uuid_kill"'))
            .match(/uuid_getvar|show channels/g) || []).length);
    const stamped = (await payloadFor({ uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT },
        { may_monitor: true, queue_uuids: [QB] }, { call_uuid: COLLEAGUE_UUID })).data;
    const readByOld = ["uuid", "call_uuid", "callUuid", "uniqueId", "b_leg_uuid", "bLegUuid",
        "hangup_cause", "hangupCause", "talk_time_sec", "talkTimeSec", "fsServer", "server", "domain"];
    const added = Object.keys(stamped).filter((k) => readByOld.indexOf(k) === -1);
    check("new socket-api adds only fields the old bundle never reads",
        ["allowed_queue_uuids", "extension", "requested_by", "requested_extension",
         "supervisor_extension", "tenant_proof", "type"].sort(), added.sort());
    check("  and the one field it overwrites, domain, it fills correctly", DOMAIN_A, stamped.domain);
}

/* ------------------------------------------------------------------ 14 */
console.log("\n  14. MUTANTS: four ways to break this, all of which must be detected");
{
    const mutants = [
        ["the tenant comparison removed",
         ["if(provenDomain!==who.domain){", "if(false&&provenDomain!==who.domain){"],
         async (m) => { setEnv(TENANT_ON);
             return (await ask(m, MON, Object.assign({ uuid: VICTIM_UUID, allowed_queue_uuids: null }, asS), {}, TENANT_ON)).result.allow === true; }],
        ["the reach refusal removed",
         ["if(why){const extra=", "if(false&&why){const extra="],
         async (m) => { setEnv(BOTH_ON);
             return (await ask(m, MON, Object.assign({ uuid: COLLEAGUE_UUID, allowed_queue_uuids: [QA] }, asS), {}, BOTH_ON)).result.allow === true; }],
        ["the server stamp no longer required",
         ["String((data&&data.tenant_proof)||\"\")===STAMP", "true"],
         async (m) => { setEnv(TENANT_ON);
             return (await ask(m, MON, { uuid: VICTIM_UUID, domain: DOMAIN_B, tenant_proof: undefined,
                 requested_extension: BETA_EXT, allowed_queue_uuids: null }, {}, TENANT_ON)).result.allow === true; }],
    ];
    for (const [name, [find, repl], probe] of mutants) {
        const text = patchedText.replace(find, repl);
        check("mutant differs from the patched bundle: " + name, true, text !== patchedText);
        const mrt = loadHangupGuard(text);
        check("  the mutant lets the attack through, so the check above can go red", true, await probe(mrt));
    }

    /* The fourth mutant is the one V1 actually was: decide on the request's
       uuid only, and kill everything. It is detected on the KILL LIST. */
    const v1ish = patchedText.replace(
        "{uuid:i,source:(mcmRawPartner&&i===mcmRawPartner)?\"browser\":\"derived\",from:t}",
        "{uuid:i,source:\"derived\",from:t}");
    check("mutant differs from the patched bundle: b_leg_uuid treated as derived", true, v1ish !== patchedText);
    const vrt = loadHangupGuard(v1ish);
    const vKill = loadKillList(v1ish, vrt, MON);
    vrt.sandbox.process.env.HANGUP_TENANT_ENFORCE = "enforce";
    vrt.sandbox.process.env.MONITOR_QUEUE_ENFORCE = "enforce";
    const vr = await vKill(Object.assign({ uuid: OWN_UUID, b_leg_uuid: VICTIM_UUID, allowed_queue_uuids: [] }, asG));
    check("  V1's exact defect reappears: company B's call is killed", true,
        vr.killed.indexOf(VICTIM_UUID) !== -1);
    check("  so check 1 can go red, and a green there means something", true,
        vr.killed.indexOf(VICTIM_UUID) !== -1);

    /* And a mutant that removes the own-leg allowance, so check 6 can go red. */
    const ownMutant = patchedText.replace(
        "if(mine&&chanExt&&chanExt===who.ext)return{allow:true,decision:\"allowed\",reason:\"own-leg\"", "if(false)return{allow:true,decision:\"allowed\",reason:\"own-leg\"");
    check("mutant differs from the patched bundle: own-leg removed", true, ownMutant !== patchedText);
    const ort = loadHangupGuard(ownMutant);
    check("  it strands the agent, so check 6 can go red", true,
        denied(await ask(ort, MON, Object.assign({ uuid: OWN_UUID, allowed_queue_uuids: [] }, asG), {}, BOTH_ON)));
}

console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
process.exit(fail === 0 ? 0 : 1);

})().catch((e) => { console.error("  HARNESS ERROR: " + (e && e.stack || e)); process.exit(2); });
