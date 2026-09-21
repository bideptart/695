/* What the patched esl-manager bytes DO when a monitor request arrives.
 *
 * Not "does it parse" and not "does the string appear". The real patched
 * `__mcmMonitor` closure is lifted out of the real patched bundle, run in a vm
 * with a stubbed ESL connection, and driven with allowed/denied PAIRS. A test
 * that only ever sees refusals proves nothing, so every refusal here has a
 * control of the same shape that is allowed.
 *
 * It also feeds the EXACT payload the patched socket-api produces - built by
 * running that bundle's own inserted bytes - through JSON and into this guard,
 * because the defect this lane exists to fix was the two halves not meeting.
 *
 * And it runs a MUTANT with the refusal neutered, which must be detected.
 *
 * Nothing here touches 104.194.8.181. It reads local replicas of the live
 * bytes, joins no call and emits no socket event.
 *
 * Run: node verify-esl-monitor-reach.cjs <lifecycle-work-dir>
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-esl-monitor-reach.cjs <work-dir>"); process.exit(2); }
const PKG = path.resolve(__dirname, "..");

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
/* 24-hex ObjectIds, because the contract says 24-hex ObjectIds. A dashed uuid
   is dropped by the id check and BOTH sides would refuse, which would read as
   a working guard and prove nothing. */
const QA = "a1a1a1a1a1a1a1a1a1a1a1a1";
const QB = "b2b2b2b2b2b2b2b2b2b2b2b2";
const QC = "c3c3c3c3c3c3c3c3c3c3c3c3";
const TARGET_UUID = "11111111-2222-3333-4444-555555555555";
const BRIDGE_UUID = "66666666-7777-8888-9999-aaaaaaaaaaaa";
const DOMAIN = "acme.test";
const AGENT_EXT = "1001";
const SUPER_EXT = "2001";

const channelRows = () => ([{
    uuid: TARGET_UUID, call_uuid: TARGET_UUID, name: "sofia/internal/" + AGENT_EXT + "@" + DOMAIN,
    direction: "inbound", state: "CS_EXECUTE", callstate: "ACTIVE", context: "default",
    cid_num: AGENT_EXT, dest: SUPER_EXT, accountcode: "",
}]);

/* The ESL stub. `queue` is what `uuid_getvar <uuid> cc_queue_id` answers:
   "_undef_" is what the live switch really returns for a non-queue call - the
   negative control measured on 181 on 2026-09-20. */
function makeSw(opts) {
    const o = opts || {};
    const state = { asked: [], originated: null };
    state.api = async (cmd, arg, fsServer) => {
        state.asked.push(cmd + " " + arg);
        if (cmd === "show channels as json") {
            return JSON.stringify({ row_count: 1, rows: o.rows || channelRows() });
        }
        if (cmd === "uuid_getvar") {
            const bits = String(arg).split(" ");
            const name = bits[1];
            if (name === "sip_h_X-Domain") return o.xdomain === undefined ? DOMAIN : o.xdomain;
            if (name === "cc_queue_id") {
                if (o.queueThrows) throw new Error("ESL request timed out");
                return o.queue === undefined ? "_undef_" : o.queue;
            }
            if (name === "bridge_uuid") return o.bridge || BRIDGE_UUID;
        }
        return "";
    };
    state.event = async (payload, cb) => {
        state.originated = payload;
        if (typeof cb === "function") cb({ body: "+OK dummy" });
    };
    return state;
}

/* Lift the patched monitor closure out of the real bundle and run it. */
const IIFE_HEAD = "/*MCM_MONITOR_SNIPPET_START*/const __mcmMonitor=(function(t){";
const IIFE_TAIL = "snapshotStatus:snapshotStatus};})(t);";

function loadMonitor(bundleText) {
    const i = bundleText.indexOf(IIFE_HEAD);
    const j = bundleText.indexOf(IIFE_TAIL);
    if (i === -1 || j === -1 || j < i) throw new Error("could not find the monitor closure in the bundle");
    const body = bundleText.slice(i + IIFE_HEAD.length, j);
    /* The tail's `};})` already closes the function AND the grouping paren the
       head opened, so nothing may be added after it. */
    const source = "(function(t){" + body + IIFE_TAIL.slice(0, IIFE_TAIL.length - "(t);".length);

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
    const factory = vm.runInNewContext(source, sandbox, { timeout: 5000 });
    const mod = factory(() => ({ fsServer: "fs-test", ESLController: null }));
    return { mod, logs, sandbox };
}

/* One monitor request. Returns the result, the log lines it wrote, and whether
   anything was originated - because a refusal must cost no channel. */
async function ask(rt, data, swOpts, enforce) {
    rt.logs.length = 0;
    rt.sandbox.process.env.MONITOR_QUEUE_ENFORCE = enforce === undefined ? "" : enforce;
    const sw = makeSw(swOpts);
    const payload = Object.assign({
        mode: "listen", domain: DOMAIN, supervisor_extension: SUPER_EXT,
        target_uuid: TARGET_UUID, fsServer: "fs-test", requested_by: "user-uuid-1",
    }, data);
    const result = await rt.mod.MonitorController.monitorCall(payload, sw);
    return { result, logs: rt.logs.slice(), originated: sw.originated, asked: sw.asked, payload };
}

const denied = (r) => r.result.ok === false;
const allowed = (r) => r.result.ok === true;
const reasonOf = (r) => {
    const line = r.logs.find((l) => l.indexOf('"kind":"monitor-queue"') !== -1) || "";
    const m = line.match(/"reason":"([a-z-]+)"/);
    return m ? m[1] : "";
};
const decisionOf = (r) => {
    const line = r.logs.find((l) => l.indexOf('"kind":"monitor-queue"') !== -1) || "";
    const m = line.match(/"decision":"([a-z-]+)"/);
    return m ? m[1] : "";
};

/* ====================================================================== */
(async function main() {

console.log("\n  esl-manager lib/index.js: the reach guard, applied");
const root = path.join(work, "apply-esl-monitor-reach", "root");
check("re-applied for this check", 0, applyTo("apply-esl-monitor-reach.sh", root));
const patchedPath = path.join(root, "index.js");
const patchedText = fs.readFileSync(patchedPath, "utf8");
check("the bundle carries the marker", true, patchedText.indexOf("MCM_C2_ESL_MONITOR_REACH_V1") !== -1);
check("it is still one line", 1, patchedText.split("\n").filter((l) => l.length).length);

const rt = loadMonitor(patchedText);
check("the patched monitor closure loads and exports MonitorController", "function",
    typeof (rt.mod.MonitorController && rt.mod.MonitorController.monitorCall));

/* ------------------------------------------------------------------ 01 */
console.log("\n  1. supervisor of one contact centre — the pair the audit asked for");
{
    const yes = await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QA }, "enforce");
    check("supervisor of A monitors a call in A -> ALLOWED", true, allowed(yes));
    check("  and the resolved queue is recorded on the payload", QA, yes.payload.resolved_queue_uuid);
    check("  and a channel was originated", true, yes.originated !== null);

    const no = await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QB }, "enforce");
    check("the SAME supervisor, same shape, a call in B -> REFUSED", true, denied(no));
    check("  reason", "queue-not-in-reach", reasonOf(no));
    check("  the refusal cost no channel", null, no.originated);
    check("  the person is told, plainly", true,
        /contact centres you look after/.test(no.result.error || ""));
}

/* ------------------------------------------------------------------ 02 */
console.log("\n  2. contact-centre admin over two contact centres");
{
    check("admin of A and B, call in A -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA, QB] }, { queue: QA }, "enforce")));
    check("admin of A and B, call in B -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA, QB] }, { queue: QB }, "enforce")));
    const no = await ask(rt, { allowed_queue_uuids: [QA, QB] }, { queue: QC }, "enforce");
    check("admin of A and B, call in a THIRD one -> REFUSED", true, denied(no));
    check("  reason", "queue-not-in-reach", reasonOf(no));
}

/* ------------------------------------------------------------------ 03 */
console.log("\n  3. an agent: may_monitor false, which socket-api sends as []");
{
    const no = await ask(rt, { allowed_queue_uuids: [] }, { queue: QA }, "enforce");
    check("agent -> REFUSED", true, denied(no));
    check("  reason", "reach-empty", reasonOf(no));
    check("  [] refuses without even asking the switch", false,
        no.asked.some((a) => a.indexOf("cc_queue_id") !== -1));
    check("CONTROL: a supervisor, same call, same shape -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QA }, "enforce")));
}

/* ------------------------------------------------------------------ 04 */
console.log("\n  4. null is every contact centre — and it is NOT the same as []");
{
    check("owner, reach null, call in A -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: null }, { queue: QA }, "enforce")));
    check("owner, reach null, call in B -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: null }, { queue: QB }, "enforce")));
    check("owner, reach null, never asks the switch for a queue at all", false,
        (await ask(rt, { allowed_queue_uuids: null }, { queue: QA }, "enforce"))
            .asked.some((a) => a.indexOf("cc_queue_id") !== -1));
    check("CONTROL: [] on the identical call -> REFUSED", true,
        denied(await ask(rt, { allowed_queue_uuids: [] }, { queue: QA }, "enforce")));
}

/* ------------------------------------------------------------------ 05 */
console.log("\n  5. a direct extension call, in no contact centre at all");
{
    const no = await ask(rt, { allowed_queue_uuids: [QA] }, { queue: "_undef_" }, "enforce");
    check("direct call, narrow reach -> REFUSED", true, denied(no));
    check("  reason", "not-a-queue-call", reasonOf(no));
    check("CONTROL: the same direct call with reach null -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: null }, { queue: "_undef_" }, "enforce")));
    check("and with [] -> REFUSED", true,
        denied(await ask(rt, { allowed_queue_uuids: [] }, { queue: "_undef_" }, "enforce")));
}

/* ------------------------------------------------------------------ 06 */
console.log("\n  6. the field missing altogether — the old carrier, or none");
{
    const no = await ask(rt, {}, { queue: QA }, "enforce");
    check("no allowed_queue_uuids on the request -> REFUSED", true, denied(no));
    check("  reason", "no-reach-on-request", reasonOf(no));
    check("  and it says which half is missing, in the person's words", true,
        /Sign in again/.test(no.result.error || ""));
    check("CONTROL: the same request WITH the field -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QA }, "enforce")));
}

/* ------------------------------------------------------------------ 07 */
console.log("\n  7. malformed everything — every branch fails CLOSED");
{
    const bad = async (data, swOpts) => await ask(rt, data, swOpts, "enforce");
    check("reach is a string -> REFUSED", "reach-malformed", reasonOf(await bad({ allowed_queue_uuids: QA }, { queue: QA })));
    check("reach is an object -> REFUSED", "reach-malformed", reasonOf(await bad({ allowed_queue_uuids: { q: QA } }, { queue: QA })));
    check("reach holds ids that are not ids -> REFUSED", "queue-not-in-reach",
        reasonOf(await bad({ allowed_queue_uuids: ["not-an-id", ""] }, { queue: QA })));
    check("the channel's queue is not an ObjectId -> REFUSED", "queue-id-malformed",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queue: "sales" })));
    check("a dashed uuid on the channel is NOT accepted as a queue", "queue-id-malformed",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queue: TARGET_UUID })));
    check("uuid_getvar throws -> REFUSED", "queue-unreadable",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queueThrows: true })));
    check("  and says so honestly rather than blaming the person", true,
        /could not tell which contact centre/.test(
            (await bad({ allowed_queue_uuids: [QA] }, { queueThrows: true })).result.error || ""));
    check("uuid_getvar answers -ERR -> REFUSED", "queue-unreadable",
        reasonOf(await bad({ allowed_queue_uuids: [QA] }, { queue: "-ERR No such channel!" })));
    check("CONTROL: with all of it well formed -> ALLOWED", true,
        allowed(await bad({ allowed_queue_uuids: [QA] }, { queue: QA })));
}

/* ------------------------------------------------------------------ 08 */
console.log("\n  8. case and whitespace are normalised on BOTH sides");
{
    check("reach in upper case, channel in lower -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA.toUpperCase()] }, { queue: QA }, "enforce")));
    check("reach padded with spaces -> ALLOWED", true,
        allowed(await ask(rt, { allowed_queue_uuids: ["  " + QA + "  "] }, { queue: QA }, "enforce")));
    check("CONTROL: a different id in the same shape -> REFUSED", true,
        denied(await ask(rt, { allowed_queue_uuids: [QB.toUpperCase()] }, { queue: QA }, "enforce")));
}

/* ------------------------------------------------------------------ 09 */
console.log("\n  9. report mode: everything is allowed, and everything is logged");
{
    const cases = [
        ["a call outside the reach", { allowed_queue_uuids: [QA] }, { queue: QB }, "queue-not-in-reach"],
        ["an agent", { allowed_queue_uuids: [] }, { queue: QA }, "reach-empty"],
        ["no reach on the request", {}, { queue: QA }, "no-reach-on-request"],
        ["a direct call", { allowed_queue_uuids: [QA] }, { queue: "_undef_" }, "not-a-queue-call"],
        ["an unreadable queue", { allowed_queue_uuids: [QA] }, { queueThrows: true }, "queue-unreadable"],
    ];
    for (const [name, data, swOpts, why] of cases) {
        const r = await ask(rt, data, swOpts, undefined);
        check("report: " + name + " is ALLOWED", true, allowed(r));
        check("  ... and written down as would-refuse (" + why + ")", ["would-refuse", why],
            [decisionOf(r), reasonOf(r)]);
    }
    check("a typo cannot start refusing customers: MONITOR_QUEUE_ENFORCE=true is report", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QB }, "true")));
    check("nor can the wrong case: ENFORCE is report", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QB }, "ENFORCE")));
    check("only the exact word refuses", true,
        denied(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QB }, "enforce")));
    check("  and with a space around it, because systemd quoting is like that", true,
        denied(await ask(rt, { allowed_queue_uuids: [QA] }, { queue: QB }, " enforce ")));
}

/* ------------------------------------------------------------------ 10 */
console.log("\n  10. the log line: who, target, queue, reason — and no other queue");
{
    const r = await ask(rt, { allowed_queue_uuids: [QB, QC] }, { queue: QA }, "enforce");
    const line = r.logs.find((l) => l.indexOf('"kind":"monitor-queue"') !== -1) || "";
    check("one line was written", true, line.length > 0);
    check("  it names who asked", true, line.indexOf("user-uuid-1") !== -1);
    check("  it names the target channel", true, line.indexOf(TARGET_UUID) !== -1);
    check("  it names the queue the call IS in", true, line.indexOf(QA) !== -1);
    check("  it names the reason", "queue-not-in-reach", reasonOf(r));
    check("  it does NOT leak the contact centres the caller may reach", false,
        line.indexOf(QB) !== -1 || line.indexOf(QC) !== -1);
    check("  it is one line", 1, line.split("\n").length);
}

/* ------------------------------------------------------------------ 11 */
console.log("\n  11. the checks that were already there still work");
{
    const tenant = await ask(rt, { allowed_queue_uuids: null }, { xdomain: "someone-else.test", queue: QA }, "enforce");
    check("the tenant proof still refuses another company's call", true, denied(tenant));
    check("  and with the ORIGINAL message, not this guard's", true,
        /not found in your company/.test(tenant.result.error || ""));
    const own = await ask(rt, { allowed_queue_uuids: null, supervisor_extension: AGENT_EXT }, { queue: QA }, "enforce");
    check("you still cannot monitor your own call", true, denied(own));
    check("takeover still works for a supervisor inside their reach", true,
        allowed(await ask(rt, { allowed_queue_uuids: [QA], mode: "takeover" }, { queue: QA }, "enforce")));
    check("CONTROL: takeover outside the reach is REFUSED", true,
        denied(await ask(rt, { allowed_queue_uuids: [QA], mode: "takeover" }, { queue: QB }, "enforce")));
}

/* ------------------------------------------------------------------ 12 */
console.log("\n  12. END TO END: the exact payload the patched socket-api produces");
{
    const socketRoot = path.join(work, "apply-socket-monitor-scope", "root");
    check("socket-api re-applied for this check", 0, applyTo("apply-socket-monitor-scope.sh", socketRoot));
    const sockText = fs.readFileSync(path.join(socketRoot, "src", "index.js"), "utf8");

    /* Decode the eval() modules the same way verify-patched-behaviour.cjs does. */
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
    const handlerMod = modules.find((s) => s.indexOf("mcmMonitorScopeNow(socket)") !== -1
        && s.indexOf("MONITOR_SCOPE_ENFORCE") !== -1);
    check("the patched socket-api monitor handler was found", true, !!handlerMod);

    const from = handlerMod.indexOf("/*MCM_C2_SOCKET_MONITOR_V1*/ const mcmScope");
    const toMark = "data.supervisor_extension = trustedExtension;";
    const to = handlerMod.indexOf(toMark, from);
    check("its inserted block was sliced out whole", true, from !== -1 && to !== -1);
    const block = handlerMod.slice(from, to + toMark.length);

    /* Run socket-api's REAL inserted bytes to build the payload. Only the
       network call is stubbed; the claim it is handed is the one the bundle's
       own claim-taker produces from a socket-verify reply. */
    const takerMod = modules.find((s) => s.indexOf("const claims = ok ?") !== -1);
    const tStart = takerMod.indexOf("/*MCM_C2_SOCKET_MONITOR_V1*/ (function(){");
    const taker = takerMod.slice(tStart, takerMod.indexOf("})();", tStart) + 5);
    /* The same snippet is inserted at two sites reading two different variable
       names, so both are bound — otherwise the snippet's own catch swallows a
       ReferenceError and hands back a false claim that looks like a refusal. */
    const claimFrom = (monitor) => {
        const reply = { data: { data: { result: { user: {}, monitor } } } };
        const box = { socket: { user: {} }, mainApiResponse: reply, resp: reply };
        vm.runInNewContext(taker, box, { timeout: 2000 });
        return box.socket.user.monitor;
    };

    const payloadFor = async (monitor) => {
        const claim = claimFrom(monitor);
        const box = {
            console: { log: () => {}, warn: () => {} },
            process: { env: {} },
            SocketController: { mcmMonitorScopeNow: async () => claim },
        };
        vm.createContext(box);
        const fn = vm.runInNewContext(
            "(async function (socket, data, trustedDomain, trustedExtension, callback) {" + block + "})",
            box, { timeout: 5000 });
        const data = { mode: "listen", target_uuid: TARGET_UUID, requested_by: "user-uuid-1", fsServer: "fs-test" };
        await fn({ user: { uuid: "user-uuid-1", domain: DOMAIN, extension: SUPER_EXT } },
            data, DOMAIN, SUPER_EXT, () => {});
        /* Over the wire it is JSON, so undefined keys really do disappear. */
        return JSON.parse(JSON.stringify(data));
    };

    const stamp = { resolved_at: new Date().toISOString(), max_age_seconds: 30 };

    const supPayload = await payloadFor({ may_monitor: true, queue_uuids: [QA], ...stamp });
    check("socket-api sends a supervisor's reach as allowed_queue_uuids", [QA], supPayload.allowed_queue_uuids);
    check("  and esl-manager ALLOWS that supervisor in their own contact centre", true,
        allowed(await ask(rt, supPayload, { queue: QA }, "enforce")));
    check("  and REFUSES the same person in another one", true,
        denied(await ask(rt, supPayload, { queue: QB }, "enforce")));

    const ownerPayload = await payloadFor({ may_monitor: true, queue_uuids: null, ...stamp });
    check("an owner's null survives the wire as null, not []", null, ownerPayload.allowed_queue_uuids);
    check("  and esl-manager lets an owner into any contact centre", true,
        allowed(await ask(rt, ownerPayload, { queue: QC }, "enforce")));

    const agentPayload = await payloadFor({ may_monitor: false, queue_uuids: [] });
    check("may_monitor false arrives as [], the losslessly safe encoding", [], agentPayload.allowed_queue_uuids);
    check("  and esl-manager REFUSES it", true, denied(await ask(rt, agentPayload, { queue: QA }, "enforce")));

    const nonePayload = await payloadFor(undefined);
    check("a reply with no monitor claim at all also arrives as []", [], nonePayload.allowed_queue_uuids);
    check("  and is REFUSED", true, denied(await ask(rt, nonePayload, { queue: QA }, "enforce")));

    check("the key is always present, so absence really does mean the old carrier", true,
        ["allowed_queue_uuids" in supPayload, "allowed_queue_uuids" in ownerPayload,
         "allowed_queue_uuids" in agentPayload, "allowed_queue_uuids" in nonePayload]
            .every(Boolean));
}

/* ------------------------------------------------------------------ 13 */
console.log("\n  13. either half ALONE must be safe");
{
    /* Old socket-api + new esl-manager: no field on the payload. In report
       mode nobody is refused, which is why report is the default. */
    const oldCarrier = { mode: "listen", target_uuid: TARGET_UUID, requested_by: "user-uuid-1", fsServer: "fs-test" };
    const r = await ask(rt, oldCarrier, { queue: QA }, undefined);
    check("old socket-api + new esl-manager in report: nobody is refused", true, allowed(r));
    check("  and every request is written down so the gap is visible", "would-refuse", decisionOf(r));

    /* New socket-api + old esl-manager: the field is simply ignored. Proven by
       running the UNPATCHED bundle with the field on the payload. */
    const live = fs.readFileSync(path.join(PKG, "live-bytes", "esl-manager", "lib", "index.js"), "utf8");
    check("the live copy carries no guard (control: it does carry the tenant proof)",
        [false, true],
        [live.indexOf("MCM_C2_ESL_MONITOR_REACH_V1") !== -1, live.indexOf("sip_h_X-Domain") !== -1]);
    const oldRt = loadMonitor(live);
    const oldSw = makeSw({ queue: QB });
    const oldResult = await oldRt.mod.MonitorController.monitorCall({
        mode: "listen", domain: DOMAIN, supervisor_extension: SUPER_EXT, target_uuid: TARGET_UUID,
        fsServer: "fs-test", requested_by: "user-uuid-1", allowed_queue_uuids: [QA],
        monitor_scope_enforced: true,
    }, oldSw);
    check("new socket-api + old esl-manager: the extra field is ignored, not fatal", true, oldResult.ok === true);
    check("  which is also the finding: TODAY the switch checks no queue at all", true, oldResult.ok === true);
}

/* ------------------------------------------------------------------ 14 */
console.log("\n  14. MUTANT: with the refusal removed, the pairs above must FAIL");
{
    const mutantText = patchedText.replace("if(mcmWhy){console.warn(", "if(false&&mcmWhy){console.warn(");
    check("the mutant differs from the patched bundle", true, mutantText !== patchedText);
    const mrt = loadMonitor(mutantText);
    const mSw = makeSw({ queue: QB });
    const mResult = await mrt.mod.MonitorController.monitorCall({
        mode: "listen", domain: DOMAIN, supervisor_extension: SUPER_EXT, target_uuid: TARGET_UUID,
        fsServer: "fs-test", requested_by: "user-uuid-1", allowed_queue_uuids: [QA],
    }, mSw);
    check("the mutant lets a supervisor into a contact centre that is not theirs", true, mResult.ok === true);
    check("so the test above can go red, and a green means something", true, mResult.ok === true);
}

/* ------------------------------------------------------------------ 15 */
console.log("\n  15. two guards on one bundle must be REFUSED, not stacked");
{
    const clashRoot = path.join(work, "esl-retired-clash");
    fs.mkdirSync(clashRoot, { recursive: true });
    const live = fs.readFileSync(path.join(PKG, "live-bytes", "esl-manager", "lib", "index.js"), "utf8");
    /* The retired S-3 guard, as it would look on a bundle it had been applied to. */
    fs.writeFileSync(path.join(clashRoot, "index.js"),
        live.replace("const varValue=function(raw){",
            "/*MCM_MONITOR_QUEUE_V1 no monitor_scope on the request*/const varValue=function(raw){"));
    const before = fs.readFileSync(path.join(clashRoot, "index.js"), "utf8");

    let code = 0;
    try { execFileSync("bash", [path.join(PKG, "apply-esl-monitor-reach.sh"), "--apply", "--root", clashRoot], { stdio: "pipe" }); }
    catch (e) { code = e.status === undefined ? 1 : e.status; }
    check("a bundle carrying the RETIRED guard is refused with exit 3", 3, code);
    check("  and not one byte was written", before, fs.readFileSync(path.join(clashRoot, "index.js"), "utf8"));

    /* CONTROL: the same directory without the retired guard must be accepted,
       or the exit 3 above would only mean "this patcher refuses everything". */
    const cleanRoot = path.join(work, "esl-retired-clash-control");
    fs.mkdirSync(cleanRoot, { recursive: true });
    fs.writeFileSync(path.join(cleanRoot, "index.js"), live);
    let clean = 0;
    try { execFileSync("bash", [path.join(PKG, "apply-esl-monitor-reach.sh"), "--apply", "--root", cleanRoot], { stdio: "pipe" }); }
    catch (e) { clean = e.status === undefined ? 1 : e.status; }
    check("CONTROL: the same bundle WITHOUT it is accepted", 0, clean);
}

console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
process.exit(fail === 0 ? 0 : 1);

})().catch((e) => { console.error("  HARNESS ERROR: " + (e && e.stack || e)); process.exit(2); });
