/* What the patched hang-up bytes DO when somebody asks to end a call.
 *
 * Not "does it parse" and not "does the string appear". The real patched
 * `__mcmHangup` guard is lifted out of the real patched esl-manager bundle and
 * run in a vm with a stubbed ESL, and the payload it is handed is built by
 * running the real patched socket-api bytes through JSON.
 *
 * Every refusal here has a control of the same shape that is ALLOWED. A test
 * that only ever sees refusals cannot tell a working guard from a guard that
 * refuses everybody, and that failure mode has already cost this project one
 * deploy.
 *
 * It also runs a MUTANT with the tenant comparison removed, which must be
 * detected.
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
/* 24-hex ObjectIds for queues, because the contract says 24-hex ObjectIds.
   Domains and extensions are the shapes measured in the live journal on 181:
   `Monitor takeover: supervisor=9717 target=... (3640) domain=1789455782231.mycountrymobile.com`
   and `"rescue-action" ... "supervisor_extension":"4251"`. */
const QA = "a1a1a1a1a1a1a1a1a1a1a1a1";   /* SALES   */
const QB = "b2b2b2b2b2b2b2b2b2b2b2b2";   /* SUPPORT */
const QC = "c3c3c3c3c3c3c3c3c3c3c3c3";
const DOMAIN_A = "1789455782231.mycountrymobile.com";
const DOMAIN_B = "1789462060143.mycountrymobile.com";
const AGENT_EXT = "3640";      /* G, an agent in SALES                 */
const OTHER_EXT = "9717";      /* T, an agent in SUPPORT               */
const SUPER_EXT = "4251";      /* S, supervisor of SALES only          */
const TARGET_UUID = "702226f0-a40b-42cb-8548-20388dadf504";
const COMPANION_UUID = "dac2f6af-565a-483d-8201-872f45aeda86";

/* One live agent channel, in the shape parseShowChannels produces. */
const channelRows = (ext, domain) => ([{
    uuid: TARGET_UUID, call_uuid: TARGET_UUID,
    name: "sofia/internal/" + (ext || AGENT_EXT) + "@" + (domain || DOMAIN_A),
    direction: "inbound", state: "CS_EXECUTE", callstate: "ACTIVE", context: "default",
    cid_num: ext || AGENT_EXT, dest: "", accountcode: "",
}]);

/* The ESL stub. ESLController.api NEVER throws on the real box: it RESOLVES ""
   on a dead connection or a foreign fsServer, so "" is the real failure shape
   and `throws` is the rarer one. Both are exercised. */
function makeApi(opts) {
    const o = opts || {};
    const state = { asked: [] };
    state.api = async (cmd, arg, fsServer) => {
        state.asked.push(cmd + " " + arg);
        if (cmd === "show channels as json") {
            if (o.channelsThrow) throw new Error("ESL request timed out");
            if (o.channels === null) return "";
            return JSON.stringify({ row_count: 1, rows: o.channels || channelRows(o.targetExt, o.targetDomain) });
        }
        if (cmd === "uuid_getvar") {
            const name = String(arg).split(" ")[1];
            if (name === "sip_h_X-Domain") {
                if (o.xdomainThrows) throw new Error("ESL request timed out");
                return o.xdomain === undefined ? (o.targetDomain || DOMAIN_A) : o.xdomain;
            }
            if (name === "cc_queue_id") {
                if (o.queueThrows) throw new Error("ESL request timed out");
                return o.queue === undefined ? "_undef_" : o.queue;
            }
        }
        return "";
    };
    return state;
}

/* ------------------------------------------ lift the real patched guard out */
const HEAD = "const __mcmHangup=(function(){";
const TAIL = "return{decide:decide,varValue:varValue};})();";

function loadHangupGuard(bundleText) {
    const i = bundleText.indexOf(HEAD);
    const j = bundleText.indexOf(TAIL);
    if (i === -1 || j === -1 || j < i) throw new Error("could not find the hang-up guard in the bundle");
    const body = bundleText.slice(i + HEAD.length, j);
    const source = "(function(){" + body + "return{decide:decide,varValue:varValue};})";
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

/* The monitor helpers the guard is handed, lifted from the SAME bundle so the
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

/* One hang-up request. */
async function ask(rt, monitor, data, apiOpts, env) {
    rt.logs.length = 0;
    rt.sandbox.process.env.HANGUP_TENANT_ENFORCE = (env && env.tenant) || "";
    rt.sandbox.process.env.MONITOR_QUEUE_ENFORCE = (env && env.reach) || "";
    const esl = makeApi(apiOpts);
    const payload = Object.assign({
        type: "call-hangup", uuid: TARGET_UUID, domain: DOMAIN_A,
        requested_by: "user-uuid-S", requested_extension: SUPER_EXT, supervisor_extension: SUPER_EXT,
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
    const line = r.logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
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
check("the bundle carries the marker", true, patchedText.indexOf("MCM_HANGUP_TENANT_ESL_V1") !== -1);
check("it is still one line", 1, patchedText.split("\n").filter((l) => l.length).length);
/* By byte offset INSIDE hangupUuid, because `uuid_kill` also appears in an
   earlier controller and indexOf on the whole file would find that one. */
{
    const at = patchedText.indexOf("static async hangupUuid(e){");
    check("hangupUuid was found", true, at !== -1);
    const decAt = patchedText.indexOf("mcmHangupDecision", at);
    const neAt = patchedText.indexOf("Ne(l,...s)", at);
    const killAt = patchedText.indexOf('command:"uuid_kill"', at);
    check("the decision is taken BEFORE the kill", true, decAt !== -1 && decAt < killAt);
    check("  and before Ne(), so a refused call is not marked ended", true,
        patchedText.indexOf("if(!mcmHangupDecision.allow)return;", at) < neAt);
}

const rt = loadHangupGuard(patchedText);
check("the patched guard loads and exports decide", "function", typeof rt.mod.decide);
const MON = loadMonitorHelpers(patchedText);
check("the audited monitor helpers load beside it", ["function", "function"],
    [typeof MON.parseShowChannels, typeof MON.findAgentChannel]);

/* ------------------------------------------------------------------ 01 */
console.log("\n  1. ending your OWN leg is allowed in every mode — the control that matters most");
{
    const own = { requested_extension: AGENT_EXT, supervisor_extension: AGENT_EXT, requested_by: "user-uuid-G" };
    for (const [name, env] of [["report", REPORT], ["tenant enforce", TENANT_ON], ["both enforce", BOTH_ON]]) {
        const r = await ask(rt, MON, Object.assign({ allowed_queue_uuids: [] }, own), { queue: QA }, env);
        check("agent ends their own call, " + name + " -> ALLOWED", true, allowed(r));
        check("  reason", "own-leg", r.result.reason);
    }
    check("an agent with NO reach at all still ends their own call", true,
        allowed(await ask(rt, MON, own, { queue: QA }, BOTH_ON)));
    check("  and never even asks which contact centre it is in", false,
        (await ask(rt, MON, own, { queue: QA }, BOTH_ON)).asked.some((a) => a.indexOf("cc_queue_id") !== -1));
}

/* ------------------------------------------------------------------ 02 */
console.log("\n  2. a colleague's call, inside your own company");
{
    const agent = { requested_extension: OTHER_EXT, supervisor_extension: OTHER_EXT,
                    requested_by: "user-uuid-T", allowed_queue_uuids: [] };
    const rep = await ask(rt, MON, agent, { queue: QA }, REPORT);
    check("an agent ends a colleague's call, report -> ALLOWED and logged", true, allowed(rep));
    check("  decision / reason", ["would-refuse", "reach-empty"], [decisionOf(rep), reasonOf(rep)]);

    const enf = await ask(rt, MON, agent, { queue: QA }, BOTH_ON);
    check("the same agent, reach enforce -> REFUSED", true, denied(enf));
    check("  decision / reason", ["refused", "reach-empty"], [decisionOf(enf), reasonOf(enf)]);

    const sup = { requested_extension: SUPER_EXT, supervisor_extension: SUPER_EXT,
                  requested_by: "user-uuid-S", allowed_queue_uuids: [QA] };
    check("THEIR OWN queue's supervisor ends that same call -> ALLOWED", true,
        allowed(await ask(rt, MON, sup, { queue: QA }, BOTH_ON)));
    const wrongQueue = await ask(rt, MON, sup, { queue: QB }, BOTH_ON);
    check("a supervisor of another queue, same call shape -> REFUSED", true, denied(wrongQueue));
    check("  reason", "queue-not-in-reach", reasonOf(wrongQueue));

    check("CONTROL: the owner, reach null, any queue -> ALLOWED", true,
        allowed(await ask(rt, MON, { allowed_queue_uuids: null }, { queue: QC }, BOTH_ON)));
    check("CONTROL: null is NOT [] — [] on the identical call is REFUSED", true,
        denied(await ask(rt, MON, { allowed_queue_uuids: [] }, { queue: QC }, BOTH_ON)));
}

/* ------------------------------------------------------------------ 03 */
console.log("\n  3. company A reaching into company B by uuid");
{
    const cross = { domain: DOMAIN_A, allowed_queue_uuids: null };
    const opts = { targetDomain: DOMAIN_B, targetExt: OTHER_EXT, queue: QB };

    const rep = await ask(rt, MON, cross, opts, REPORT);
    check("report: it goes through, and it is written down", true, allowed(rep));
    check("  decision / reason", ["would-refuse", "tenant-mismatch"], [decisionOf(rep), reasonOf(rep)]);
    check("  the line names the channel's real company", true,
        (rep.logs.join("") || "").indexOf(DOMAIN_B) !== -1);

    const enf = await ask(rt, MON, cross, opts, TENANT_ON);
    check("tenant enforce: REFUSED", true, denied(enf));
    check("  decision / reason", ["refused", "tenant-mismatch"], [decisionOf(enf), reasonOf(enf)]);
    check("  the reach switch is NOT what refused it", "HANGUP_TENANT_ENFORCE", field(enf, "gate"));

    check("CONTROL: the SAME request against a call in A -> ALLOWED", true,
        allowed(await ask(rt, MON, cross, { targetDomain: DOMAIN_A, queue: QB }, TENANT_ON)));
    check("CONTROL: company B's own supervisor ends that B call -> ALLOWED", true,
        allowed(await ask(rt, MON, { domain: DOMAIN_B, allowed_queue_uuids: null },
            { targetDomain: DOMAIN_B, targetExt: OTHER_EXT, queue: QB }, TENANT_ON)));
}

/* ------------------------------------------------------------------ 04 */
console.log("\n  4. the tenant comes off the CHANNEL, never from the browser");
{
    /* The browser may say anything; the guard reads sip_h_X-Domain. */
    const lie = await ask(rt, MON, { domain: DOMAIN_B, allowed_queue_uuids: null },
        { xdomain: DOMAIN_A, targetDomain: DOMAIN_A, queue: QA }, TENANT_ON);
    check("a payload claiming B against an A channel -> REFUSED", true, denied(lie));
    check("  reason", "tenant-mismatch", reasonOf(lie));

    /* X-Domain absent: fall back to the channel-name domain, exactly as the
       live monitor guard's `xDomain || target.domain` does. */
    const fallback = await ask(rt, MON, { allowed_queue_uuids: null },
        { xdomain: "_undef_", targetDomain: DOMAIN_A, queue: QA }, TENANT_ON);
    check("X-Domain absent falls back to the channel name -> ALLOWED", true, allowed(fallback));
    const fallbackBad = await ask(rt, MON, { allowed_queue_uuids: null },
        { xdomain: "_undef_", targetDomain: DOMAIN_B, targetExt: OTHER_EXT, queue: QA }, TENANT_ON);
    check("CONTROL: the same fallback against company B -> REFUSED", true, denied(fallbackBad));
}

/* ------------------------------------------------------------------ 05 */
console.log("\n  5. the getvar failure matrix");
{
    const blind = { channels: null, xdomain: "" };
    const rep = await ask(rt, MON, { allowed_queue_uuids: null }, blind, REPORT);
    check("nothing readable, report -> ALLOWED and logged", true, allowed(rep));
    check("  decision / reason", ["would-refuse", "channel-unreadable"], [decisionOf(rep), reasonOf(rep)]);

    const enf = await ask(rt, MON, { allowed_queue_uuids: null }, blind, TENANT_ON);
    check("nothing readable, tenant enforce, somebody ELSE's call -> REFUSED", true, denied(enf));
    check("  reason", "channel-unreadable", reasonOf(enf));

    const ownBlind = Object.assign({ tracked: { agent_extension: AGENT_EXT, domain: DOMAIN_A } }, blind);
    const own = await ask(rt, MON, { requested_extension: AGENT_EXT, supervisor_extension: AGENT_EXT },
        ownBlind, TENANT_ON);
    check("nothing readable, but it is YOUR OWN call -> ALLOWED, never stranded", true, allowed(own));
    check("  reason", "own-leg-unreadable-channel", reasonOf(own));

    const ownElse = await ask(rt, MON, { requested_extension: SUPER_EXT, supervisor_extension: SUPER_EXT },
        ownBlind, TENANT_ON);
    check("CONTROL: the same blind read for somebody else's call -> REFUSED", true, denied(ownElse));

    check("-ERR on X-Domain reads as unreadable", "channel-unreadable",
        reasonOf(await ask(rt, MON, { allowed_queue_uuids: null },
            { channels: null, xdomain: "-ERR No such channel!" }, TENANT_ON)));
    check("a thrown ESL error reads as unreadable too", "channel-unreadable",
        reasonOf(await ask(rt, MON, { allowed_queue_uuids: null },
            { channelsThrow: true, xdomainThrows: true }, TENANT_ON)));

    /* The queue read, once the tenant is proved. */
    check("the queue read throwing -> queue-unreadable", "queue-unreadable",
        reasonOf(await ask(rt, MON, { allowed_queue_uuids: [QA] }, { queueThrows: true }, BOTH_ON)));
    check("the queue read answering -ERR -> queue-unreadable", "queue-unreadable",
        reasonOf(await ask(rt, MON, { allowed_queue_uuids: [QA] }, { queue: "-ERR No such channel!" }, BOTH_ON)));
    check("a direct extension-to-extension call -> not-a-queue-call", "not-a-queue-call",
        reasonOf(await ask(rt, MON, { allowed_queue_uuids: [QA] }, { queue: "_undef_" }, BOTH_ON)));
    check("CONTROL: the same direct call with reach null -> ALLOWED", true,
        allowed(await ask(rt, MON, { allowed_queue_uuids: null }, { queue: "_undef_" }, BOTH_ON)));
}

/* ------------------------------------------------------------------ 06 */
console.log("\n  6. malformed and missing fields — every branch fails CLOSED under enforce");
{
    const bad = async (data, opts) => await ask(rt, MON, data, opts || { queue: QA }, BOTH_ON);
    check("no tenant stamped at all -> refused", "no-tenant-on-request",
        reasonOf(await bad({ domain: "" })));
    check("  and it never even reads the channel", false,
        (await bad({ domain: "" })).asked.length > 0);
    check("tenant stamped but reach absent -> refused", "no-reach-on-request",
        reasonOf(await bad({})));
    check("reach is a string -> refused", "reach-malformed",
        reasonOf(await bad({ allowed_queue_uuids: QA })));
    check("reach is an object -> refused", "reach-malformed",
        reasonOf(await bad({ allowed_queue_uuids: { q: QA } })));
    check("reach holds things that are not ids -> refused", "queue-not-in-reach",
        reasonOf(await bad({ allowed_queue_uuids: ["not-an-id", ""] })));
    check("the channel's queue is not an ObjectId -> refused", "queue-id-malformed",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queue: "sales" })));
    check("a dashed uuid is NOT accepted as a queue id", "queue-id-malformed",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queue: TARGET_UUID })));
    /* A junk request must produce a DECISION, never an exception: an exception
       inside hangupUuid would reject the promise nobody awaits and the kill
       would never run, which is an outage wearing a guard's clothes. */
    rt.sandbox.process.env.HANGUP_TENANT_ENFORCE = "enforce";
    let junk = null, threw = false;
    try { junk = await rt.mod.decide({ data: null, requestedUuid: "", api: null, monitor: MON }); }
    catch (e) { threw = true; }
    check("a payload with no data object at all does not throw", false, threw);
    check("  it returns a decision, and under enforce that decision is no", false, junk && junk.allow);
    rt.sandbox.process.env.HANGUP_TENANT_ENFORCE = "";
    let junkReport = null;
    try { junkReport = await rt.mod.decide({ data: undefined, requestedUuid: undefined, monitor: undefined }); }
    catch (e) { junkReport = null; }
    check("  CONTROL: the same junk in report mode is allowed, not an exception", true,
        !!junkReport && junkReport.allow === true);
    check("case and whitespace are normalised on both sides -> ALLOWED", true,
        allowed(await bad({ allowed_queue_uuids: ["  " + QA.toUpperCase() + "  "] })));
    check("CONTROL: everything well formed -> ALLOWED", true,
        allowed(await bad({ allowed_queue_uuids: [QA] })));
}

/* ------------------------------------------------------------------ 07 */
console.log("\n  7. report mode allows everything, and a typo cannot start refusing");
{
    const cases = [
        ["another company", { domain: DOMAIN_A, allowed_queue_uuids: null }, { targetDomain: DOMAIN_B, targetExt: OTHER_EXT }, "tenant-mismatch"],
        ["no tenant", { domain: "" }, { queue: QA }, "no-tenant-on-request"],
        ["no reach", {}, { queue: QA }, "no-reach-on-request"],
        ["an agent", { allowed_queue_uuids: [] }, { queue: QA }, "reach-empty"],
        ["another queue", { allowed_queue_uuids: [QA] }, { queue: QB }, "queue-not-in-reach"],
        ["an unreadable channel", { allowed_queue_uuids: null }, { channels: null, xdomain: "" }, "channel-unreadable"],
    ];
    for (const [name, data, opts, why] of cases) {
        const r = await ask(rt, MON, data, opts, REPORT);
        check("report: " + name + " is ALLOWED", true, allowed(r));
        check("  ... and written down as would-refuse (" + why + ")", ["would-refuse", why],
            [decisionOf(r), reasonOf(r)]);
    }
    const typo = { tenant: "true", reach: "true" };
    check("HANGUP_TENANT_ENFORCE=true is report, not enforce", true,
        allowed(await ask(rt, MON, { domain: DOMAIN_A, allowed_queue_uuids: null },
            { targetDomain: DOMAIN_B, targetExt: OTHER_EXT }, typo)));
    check("ENFORCE in the wrong case is report too", true,
        allowed(await ask(rt, MON, { domain: DOMAIN_A, allowed_queue_uuids: null },
            { targetDomain: DOMAIN_B, targetExt: OTHER_EXT }, { tenant: "ENFORCE" })));
    check("only the exact word refuses", true,
        denied(await ask(rt, MON, { domain: DOMAIN_A, allowed_queue_uuids: null },
            { targetDomain: DOMAIN_B, targetExt: OTHER_EXT }, TENANT_ON)));
    check("  and with systemd's spaces around it", true,
        denied(await ask(rt, MON, { domain: DOMAIN_A, allowed_queue_uuids: null },
            { targetDomain: DOMAIN_B, targetExt: OTHER_EXT }, { tenant: " enforce " })));
}

/* ------------------------------------------------------------------ 08 */
console.log("\n  8. the log line: who, target, reason — and no other contact centre");
{
    const r = await ask(rt, MON, { allowed_queue_uuids: [QB, QC] }, { queue: QA }, BOTH_ON);
    const line = r.logs.find((l) => l.indexOf('"kind":"hangup-tenant"') !== -1) || "";
    check("one line was written", true, line.length > 0);
    check("  it names who asked", true, line.indexOf("user-uuid-S") !== -1);
    check("  it names their extension", true, line.indexOf(SUPER_EXT) !== -1);
    check("  it names the target call", true, line.indexOf(TARGET_UUID) !== -1);
    check("  it names the queue the call IS in", true, line.indexOf(QA) !== -1);
    check("  it names which switch decided", "MONITOR_QUEUE_ENFORCE", field(r, "gate"));
    check("  it does NOT leak the contact centres the caller may reach", false,
        line.indexOf(QB) !== -1 || line.indexOf(QC) !== -1);
    check("  it is one line", 1, line.split("\n").length);
}

/* ------------------------------------------------------------------ 09 */
console.log("\n  9. END TO END: the exact payload the patched socket-api produces");
let payloadFor = null;
{
    const socketRoot = path.join(work, "apply-socket-hangup-identity", "root");
    check("socket-api re-applied for this check", 0, applyTo("apply-socket-hangup-identity.sh", socketRoot));
    const sockText = fs.readFileSync(path.join(socketRoot, "src", "index.js"), "utf8");

    /* Decode the eval() modules, the same way verify-esl-monitor-reach.cjs does. */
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
    check("the patched socket-api hang-up loop was found", true, !!loopMod);

    const from = loopMod.indexOf("if (event === 'call-hangup') {");
    const toMark = "data.rescue) {";
    const to = loopMod.indexOf(toMark, from);
    check("its inserted block was sliced out whole", true, from !== -1 && to !== -1);
    /* Everything up to (not including) the untouched rescue branch. */
    const block = loopMod.slice(from, loopMod.lastIndexOf("}", loopMod.indexOf("if (event ===", from + 10)) + 1);
    check("the slice is the new block and not the rescue branch", true,
        block.indexOf("hangup-identity") !== -1 && block.indexOf("rescue-action") === -1);

    payloadFor = async (user, monitorClaim, browserSent, env) => {
        const box = {
            console: { log: () => {}, warn: () => {} },
            process: { env: env || {} },
            SocketController: {
                ensureVerifiedUser: async () => user,
                mcmMonitorScopeNow: monitorClaim === undefined ? undefined : (async () => monitorClaim),
            },
        };
        vm.createContext(box);
        const fn = vm.runInNewContext(
            "(async function (socket, data, event, _ack) { let refused = false;" + block
            + " return refused; })".replace("return refused;", "return refused;"),
            box, { timeout: 5000 });
        const data = Object.assign({ type: "call-hangup" }, browserSent || {});
        let acked = null;
        await fn({ user: user }, data, "call-hangup", (a) => { acked = a; });
        /* Over the wire it is JSON, so undefined keys really do disappear. */
        return { data: JSON.parse(JSON.stringify(data)), acked: acked };
    };

    const S = { uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT };
    const evil = await payloadFor(S, { may_monitor: true, queue_uuids: [QA] },
        { call_uuid: TARGET_UUID, domain: DOMAIN_B, requested_by: "somebody-else", supervisor_extension: "9999" });
    check("a browser-chosen domain is OVERWRITTEN by the token's", DOMAIN_A, evil.data.domain);
    check("a browser-chosen requester is overwritten too", "user-uuid-S", evil.data.requested_by);
    check("a browser-chosen extension is overwritten too", SUPER_EXT, evil.data.supervisor_extension);
    check("the reach is attached from the minted claim", [QA], evil.data.allowed_queue_uuids);
    check("the call uuid the browser named is NOT touched", TARGET_UUID, evil.data.call_uuid);

    const noRescue = await payloadFor(S, { may_monitor: true, queue_uuids: [QA] }, { call_uuid: TARGET_UUID });
    check("a hang-up WITHOUT rescue is stamped just the same", DOMAIN_A, noRescue.data.domain);
    const withRescue = await payloadFor(S, { may_monitor: true, queue_uuids: [QA] },
        { uuid: TARGET_UUID, rescue: true });
    check("a hang-up WITH rescue keeps the rescue flag for the log line", true, withRescue.data.rescue);

    const agent = await payloadFor({ uuid: "user-uuid-G", domain: DOMAIN_A, extension: AGENT_EXT },
        { may_monitor: false, queue_uuids: [] }, { call_uuid: TARGET_UUID });
    check("an agent's may_monitor false arrives as [], the safe encoding", [], agent.data.allowed_queue_uuids);
    check("  and esl-manager still lets them end their OWN call", true,
        allowed(await ask(rt, MON, agent.data, { targetExt: AGENT_EXT, queue: QA }, BOTH_ON)));
    check("  and REFUSES them a colleague's", true,
        denied(await ask(rt, MON, agent.data, { targetExt: OTHER_EXT, queue: QA }, BOTH_ON)));

    const owner = await payloadFor({ uuid: "user-uuid-O", domain: DOMAIN_A, extension: "1000" },
        { may_monitor: true, queue_uuids: null }, { call_uuid: TARGET_UUID });
    check("an owner's null survives the wire as null, not []", null, owner.data.allowed_queue_uuids);
    check("  and esl-manager lets an owner end a call in any contact centre", true,
        allowed(await ask(rt, MON, owner.data, { queue: QC }, BOTH_ON)));

    /* e09 not applied: the helper is absent, so the key must be ABSENT, not []. */
    const noMinter = await payloadFor(S, undefined, { call_uuid: TARGET_UUID });
    check("without e09 the reach key is left OFF the payload, not written as []", false,
        "allowed_queue_uuids" in noMinter.data);
    check("  which esl-manager reads as no-reach-on-request, not as 'none'", "no-reach-on-request",
        reasonOf(await ask(rt, MON, noMinter.data, { queue: QA }, BOTH_ON)));

    /* The refusing mode, and the ack that tells the person why. */
    const blankToken = await payloadFor({ uuid: "", domain: "", extension: "" },
        { may_monitor: false, queue_uuids: [] }, { call_uuid: TARGET_UUID }, {});
    check("a socket with no verified tenant, report: it still goes out", DOMAIN_A === "" ? "" : "", blankToken.data.domain);
    check("  and nothing was acked, because report refuses nothing", null, blankToken.acked);
    const blankEnforce = await payloadFor({ uuid: "", domain: "", extension: "" },
        { may_monitor: false, queue_uuids: [] }, { call_uuid: TARGET_UUID },
        { HANGUP_IDENTITY_ENFORCE: "enforce" });
    check("the same socket with HANGUP_IDENTITY_ENFORCE=enforce is told why", 401,
        blankEnforce.acked && blankEnforce.acked.status);
    const goodEnforce = await payloadFor(S, { may_monitor: true, queue_uuids: [QA] },
        { call_uuid: TARGET_UUID }, { HANGUP_IDENTITY_ENFORCE: "enforce" });
    check("CONTROL: a signed-in person under the same enforce is NOT refused", null, goodEnforce.acked);
}

/* ------------------------------------------------------------------ 10 */
console.log("\n  10. every legitimate caller this product has, in BOTH modes");
{
    /* Counted in this repository on 21 Sep 2026: SIX hang-up buttons, five of
       which send no `rescue`. Plus the agent's own web-phone hang-up, which
       does NOT come through here at all (JsSIP session.terminate, a SIP BYE). */
    const S = { uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT };
    const O = { uuid: "user-uuid-O", domain: DOMAIN_A, extension: "1000" };
    const G = { uuid: "user-uuid-G", domain: DOMAIN_A, extension: AGENT_EXT };

    const callers = [
        ["monitoring/all-calls   supervisor of SALES", S, { may_monitor: true, queue_uuids: [QA] },
         { call_uuid: TARGET_UUID }, { queue: QA, targetExt: OTHER_EXT }],
        ["monitoring/all-users   supervisor of SALES", S, { may_monitor: true, queue_uuids: [QA] },
         { call_uuid: TARGET_UUID }, { queue: QA, targetExt: OTHER_EXT }],
        ["monitoring/department  supervisor of SALES", S, { may_monitor: true, queue_uuids: [QA] },
         { call_uuid: TARGET_UUID }, { queue: QA, targetExt: OTHER_EXT }],
        ["monitoring/call-queue  supervisor of SALES", S, { may_monitor: true, queue_uuids: [QA] },
         { call_uuid: TARGET_UUID }, { queue: QA, targetExt: OTHER_EXT }],
        ["dashboard/live-dashboard  the account owner", O, { may_monitor: true, queue_uuids: null },
         { call_uuid: TARGET_UUID }, { queue: QC, targetExt: OTHER_EXT }],
        ["auto-dialer campaign rescue, the agent's own call", G, { may_monitor: false, queue_uuids: [] },
         { uuid: TARGET_UUID, sipCallId: "abc", rescue: true }, { queue: "_undef_", targetExt: AGENT_EXT }],
        ["queue callback, a supervisor cancelling a waiting call", S, { may_monitor: true, queue_uuids: [QA] },
         { call_uuid: TARGET_UUID }, { queue: QA, targetExt: OTHER_EXT }],
    ];
    for (const [name, user, claim, sent, opts] of callers) {
        const p = await payloadFor(user, claim, sent);
        for (const [mode, env] of [["report", REPORT], ["enforce", BOTH_ON]]) {
            check(name + " [" + mode + "] -> ALLOWED", true,
                allowed(await ask(rt, MON, p.data, opts, env)));
        }
    }
}

/* ------------------------------------------------------------------ 11 */
console.log("\n  11. either half ALONE must be safe");
{
    /* Old socket-api + new esl-manager: no tenant on the payload at all.
       Report allows everybody, which is why report is the default. */
    const oldCarrier = { type: "call-hangup", uuid: TARGET_UUID, call_uuid: TARGET_UUID };
    const r = await ask(rt, MON, Object.assign({ domain: undefined }, oldCarrier), { queue: QA }, REPORT);
    check("old socket-api + new esl-manager in report: nobody is refused", true, allowed(r));
    check("  and every request is written down so the gap is visible", "would-refuse", decisionOf(r));
    check("  with the reason naming the missing half", "no-tenant-on-request", reasonOf(r));

    /* New socket-api + OLD esl-manager: the extra fields must simply be
       ignored. Proven against the UNPATCHED live bytes. */
    const liveEsl = fs.readFileSync(path.join(LIVE, "esl-manager", "lib", "index.js"), "utf8");
    check("the live copy carries no hang-up guard (control: it DOES carry the monitor tenant proof)",
        [false, true],
        [liveEsl.indexOf("MCM_HANGUP_TENANT_ESL_V1") !== -1, liveEsl.indexOf("sip_h_X-Domain") !== -1]);
    check("  and hangupUuid on those bytes reads no domain at all — the finding", 0,
        (liveEsl.slice(liveEsl.indexOf("static async hangupUuid(e){"),
                       liveEsl.indexOf('command:"uuid_kill"'))
            .match(/uuid_getvar|show channels/g) || []).length);
    const stamped = (await payloadFor({ uuid: "user-uuid-S", domain: DOMAIN_A, extension: SUPER_EXT },
        { may_monitor: true, queue_uuids: [QA] }, { call_uuid: TARGET_UUID })).data;
    /* The unpatched hangupUuid reads e.uuid||e.call_uuid||e.callUuid||e.uniqueId
       and copies e.domain into its payload. Every key the new carrier adds is a
       key it simply does not look at. */
    const readByOld = ["uuid", "call_uuid", "callUuid", "uniqueId", "b_leg_uuid", "bLegUuid",
        "hangup_cause", "hangupCause", "talk_time_sec", "talkTimeSec", "fsServer", "server", "domain"];
    const added = Object.keys(stamped).filter((k) => readByOld.indexOf(k) === -1);
    check("new socket-api adds only fields the old bundle never reads",
        ["allowed_queue_uuids", "requested_by", "requested_extension", "supervisor_extension",
         "tenant_proof", "type"].sort(),
        added.sort());
    check("  and the one field it DOES overwrite, domain, it fills correctly", DOMAIN_A, stamped.domain);
    check("  so the old bundle behaves exactly as it does today: it kills the uuid", true,
        typeof stamped.call_uuid === "string" && stamped.call_uuid === TARGET_UUID);
}

/* ------------------------------------------------------------------ 12 */
console.log("\n  12. MUTANT: with the tenant comparison removed, the pairs above must FAIL");
{
    const mutantText = patchedText.replace(
        "if(provenDomain!==askedDomain){", "if(false&&provenDomain!==askedDomain){");
    check("the mutant differs from the patched bundle", true, mutantText !== patchedText);
    const mrt = loadHangupGuard(mutantText);
    const m = await ask(mrt, MON, { domain: DOMAIN_A, allowed_queue_uuids: null },
        { targetDomain: DOMAIN_B, targetExt: OTHER_EXT, queue: QB }, TENANT_ON);
    check("the mutant lets company A end a call in company B", true, allowed(m));
    check("so check 3 above can go red, and a green means something", true, allowed(m));

    const reachMutant = patchedText.replace('if(why){const extra=', 'if(false&&why){const extra=');
    const rrt = loadHangupGuard(reachMutant);
    check("a second mutant with the reach refusal removed also passes everybody", true,
        allowed(await ask(rrt, MON, { allowed_queue_uuids: [QA] }, { queue: QB }, BOTH_ON)));

    const ownMutant = patchedText.replace(
        'if(ownByChannel)return{allow:true,decision:"allowed",reason:"own-leg"};', "");
    const ort = loadHangupGuard(ownMutant);
    check("a THIRD mutant with own-leg removed strands the agent — so check 1 can go red", true,
        denied(await ask(ort, MON, { requested_extension: AGENT_EXT, supervisor_extension: AGENT_EXT,
            allowed_queue_uuids: [] }, { targetExt: AGENT_EXT, queue: QA }, BOTH_ON)));
}

console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
process.exit(fail === 0 ? 0 : 1);

})().catch((e) => { console.error("  HARNESS ERROR: " + (e && e.stack || e)); process.exit(2); });
