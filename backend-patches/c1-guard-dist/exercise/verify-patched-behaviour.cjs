/* Proof that the patched bytes DO the thing, not merely that they parse.
 *
 * socket-api's bundle is the reason this file exists. `node --check` proves
 * the OUTER file parses and says nothing about the eval() string literals the
 * patch lands inside. Every one of them is decoded and parsed here, with a
 * control that proves the check can fail.
 *
 * Run: node verify-patched-behaviour.cjs <lifecycle-work-dir>
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-patched-behaviour.cjs <work-dir>"); process.exit(2); }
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
const freshRequire = (file) => { delete require.cache[require.resolve(file)]; return require(file); };

/* ------------------------------------------------------------------ 01 */
console.log("\n  constants/workdayPermissions.js, applied");
{
    const root = path.join(work, "apply-workday-permission-keys", "root");
    check("re-applied for this check", 0, applyTo("apply-workday-permission-keys.sh", root));
    const m = freshRequire(path.join(root, "constants", "workdayPermissions.js"));

    check("isSupervisorRole('MANAGER') is false - the column is not the role", false, m.isSupervisorRole("MANAGER"));
    check("isSupervisorRole('supervisor') is true", true, m.isSupervisorRole("supervisor"));
    check("a contact centre that has not chosen returns undefined", undefined, m.readQueueDutySwitch({}));
    check("a contact centre that said true returns true", true, m.readQueueDutySwitch({ supervisors_may_change_duty: true }));
    check("the MySQL round-trip shape \"1\" reads as true", true, m.readQueueDutySwitch({ supervisors_may_change_duty: "1" }));
    check("advanced_settings is read too", true, m.readQueueDutySwitch({ advanced_settings: { supervisors_may_change_duty: 1 } }));

    const companyOn = { duty_policy: { supervisor_may_change_duty: true } };
    check("nothing anywhere is OFF", false, m.resolveSupervisorDutySwitch(undefined, undefined));
    check("company on, contact centre silent -> on", true, m.resolveSupervisorDutySwitch(companyOn, {}));
    check("company on, contact centre says NO -> off (a local no is not overridden)",
        false, m.resolveSupervisorDutySwitch(companyOn, { supervisors_may_change_duty: false }));
    check("company off, contact centre says yes -> on",
        true, m.resolveSupervisorDutySwitch({}, { supervisors_may_change_duty: true }));

    const refused = m.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: false });
    check("a supervisor is refused duty.others while the switch is off", "switch_off", refused.reason);
    check("  and told why in plain English", true, /Company Rules/.test(refused.message));
    check("a ticked tree box cannot open what nobody switched on", "switch_off",
        m.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", tree: true, supervisorMayChangeDuty: false }).reason);
    check("the switch on, the supervisor passes", true,
        m.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: true }).ok);
    check("an ADMIN is never gated by the switch", true,
        m.resolveWorkdayPermission({ role: "ADMIN", key: "duty.others" }).ok);
    check("an AGENT still cannot touch duty.others", false,
        m.resolveWorkdayPermission({ role: "AGENT", key: "duty.others" }).ok);
    check("the duty lock still refuses an agent's own duty", "locked",
        m.resolveWorkdayPermission({ role: "AGENT", key: "duty.own", lockOwnStatus: true }).reason);
    check("readDutyLock still works, unchanged", true, m.readDutyLock({ duty_policy: { lock_own_status: "true" } }));
}

/* ------------------------------------------------------------------ 05 */
console.log("\n  helpers/adminScope.js, applied");
{
    const root = path.join(work, "apply-admin-office-scope", "root");
    check("re-applied for this check", 0, applyTo("apply-admin-office-scope.sh", root));
    const m = freshRequire(path.join(root, "helpers", "adminScope.js"));

    check("ALL_OFFICES_TOKEN is the explicit word", "ALL", m.ALL_OFFICES_TOKEN);
    check("admin_office_ids 'ALL' reads as company-wide", "company", (m.normaliseAdminScope({ admin_office_ids: "ALL" }) || {}).level);
    check("['ALL'] reads as company-wide too", "company", (m.normaliseAdminScope({ admin_office_ids: ["ALL"] }) || {}).level);

    const none = m.normaliseAdminScope({ admin_office_ids: [] });
    check("a real empty list is 'location covering nobody', not 'everything'", "location", none && none.level);
    check("  and covers no location", 0, none && none.location_uuids.length);

    const some = m.normaliseAdminScope({ admin_office_ids: ["11111111-1111-1111-1111-111111111111"] });
    check("a list of offices reads as those offices", "location", some && some.level);
    check("  and keeps the site_uuids alias the website reads", true,
        !!(some && Array.isArray(some.site_uuids) && some.site_uuids.length === 1));

    const legacy = m.normaliseAdminScope({ level: "group", group_uuids: ["22222222-2222-2222-2222-222222222222"] });
    check("an unmigrated row behaves exactly as it does today", "group", legacy && legacy.level);
    check("  with its groups intact", 1, legacy && legacy.group_uuids.length);

    check("PE-6: person.signout is now an identity verb", true, m.GROUP_IDENTITY_KEYS.includes("person.signout"));
    check("PE-6: office.assign is now an identity verb", true, m.GROUP_IDENTITY_KEYS.includes("office.assign"));
    check("PE-6: is_admin is a body field that decides", true, m.GROUP_IDENTITY_FIELDS.includes("is_admin"));
    check("PE-6: admin_office_ids is a body field that decides", true, m.GROUP_IDENTITY_FIELDS.includes("admin_office_ids"));
    check("the fields that were there before are still there", true, m.GROUP_IDENTITY_FIELDS.includes("role_uuid"));
}

/* ------------------------------------------------------------------ 07 */
console.log("\n  controllers/AuthController.js: the monitor-scope freshness window");
{
    const root = path.join(work, "apply-auth-monitor-claims", "root");
    check("re-applied for this check", 0, applyTo("apply-auth-monitor-claims.sh", root));
    const text = fs.readFileSync(path.join(root, "controllers", "AuthController.js"), "utf8");

    /* The helpers are lifted out and run on their own. Loading the whole
       264 KB controller would need sequelize, mongoose and a database. */
    const start = text.indexOf("exports.MONITOR_SCOPE_MAX_AGE_SECONDS");
    const end = text.indexOf("exports.monitorScopeNow = mcmMonitorScopeNow;") + "exports.monitorScopeNow = mcmMonitorScopeNow;".length;
    check("the helper block was found in the patched file", true, start > 0 && end > start);
    const snippet = text.slice(start, end);

    const box = { exports: {}, console: { warn() {}, error() {} }, process: { env: {} }, Date, Number, Object, String,
        require: () => ({ default: {
            queuesOf: async () => ["q1", "q2"],
            watchableQueuesOf: async (_c, _u, cands) => cands.slice(0, 1),
        } }) };
    box.__awaiter = (t, a, P, gen) => new Promise((res, rej) => {
        const it = gen.call(t); const step = (r) => r.done ? res(r.value) : Promise.resolve(r.value).then((v) => step(it.next(v)), rej);
        step(it.next());
    });
    vm.runInNewContext(snippet, box, { timeout: 5000 });
    const api = box.exports;

    check("MONITOR_SCOPE_MAX_AGE_SECONDS defaults to 30 seconds", 30, api.MONITOR_SCOPE_MAX_AGE_SECONDS);
    check("a scope resolved now is fresh", true, api.monitorScopeIsFresh({ resolved_at: new Date().toISOString(), max_age_seconds: 30 }));
    check("a scope resolved 31 seconds ago is stale", false,
        api.monitorScopeIsFresh({ resolved_at: new Date(Date.now() - 31000).toISOString(), max_age_seconds: 30 }));
    check("a scope with no timestamp is stale", false, api.monitorScopeIsFresh({ may_monitor: true, queue_uuids: null }));
    check("a scope with a rubbish timestamp is stale", false, api.monitorScopeIsFresh({ resolved_at: "soon", max_age_seconds: 30 }));
    check("a scope stamped in the FUTURE is stale, not fresh", false,
        api.monitorScopeIsFresh({ resolved_at: new Date(Date.now() + 60000).toISOString(), max_age_seconds: 30 }));
    check("a zero max age is never fresh", false,
        api.monitorScopeIsFresh({ resolved_at: new Date().toISOString(), max_age_seconds: 0 }));
    check("nothing at all is stale", false, api.monitorScopeIsFresh(undefined));

    (async () => {
        const owner = await api.monitorScopeForSocket({ role: "ADMIN", company_uuid: "c1", uuid: "u1" });
        check("an owner watches every queue (null, not [])", null, owner.queue_uuids);
        check("  and the mint is stamped", true, typeof owner.resolved_at === "string" && owner.max_age_seconds === 30);

        const sup = await api.monitorScopeForSocket({ role: "MANAGER", company_uuid: "c1", uuid: "u1" });
        check("a supervisor gets the subset they may watch", ["q1"], sup.queue_uuids);
        check("  and may monitor", true, sup.may_monitor);

        const blank = await api.monitorScopeForSocket({ role: "MANAGER", company_uuid: "", uuid: "u1" });
        check("a token with no company refuses BEFORE the membership lookup", false, blank.may_monitor);
        check("  and reaches nothing, not everything", [], blank.queue_uuids);

        const held = { may_monitor: true, queue_uuids: ["q9"], resolved_at: new Date().toISOString(), max_age_seconds: 30 };
        check("monitorScopeNow keeps a fresh scope without re-resolving", ["q9"], (await api.monitorScopeNow({ role: "MANAGER" }, held)).queue_uuids);
        const stale = Object.assign({}, held, { resolved_at: new Date(Date.now() - 99000).toISOString() });
        check("monitorScopeNow re-resolves a stale one", ["q1"], (await api.monitorScopeNow({ role: "MANAGER", company_uuid: "c1", uuid: "u1" }, stale)).queue_uuids);

        socketSection();
    })();
}

/* ------------------------------------------------------------------ 09 */
function socketSection() {
    console.log("\n  socket-api/dist/src/index.js: every eval() string still parses");
    const root = path.join(work, "apply-socket-monitor-scope", "root");
    check("re-applied for this check", 0, applyTo("apply-socket-monitor-scope.sh", root));
    const text = fs.readFileSync(path.join(root, "src", "index.js"), "utf8");

    /* Read STATICALLY. Running the bundle would only reach the modules webpack
       evaluates before it throws for want of a real runtime, and a module never
       reached is a module never checked. */
    const collected = [];
    for (let i = text.indexOf("eval("); i !== -1; i = text.indexOf("eval(", i + 1)) {
        let j = i + 5;
        while (j < text.length && /\s/.test(text[j])) j += 1;
        const quote = text[j];
        if (quote !== '"' && quote !== "'") continue;
        let k = j + 1;
        while (k < text.length) {
            if (text[k] === "\\") { k += 2; continue; }
            if (text[k] === quote) break;
            k += 1;
        }
        collected.push(vm.runInNewContext("(" + text.slice(j, k + 1) + ")", Object.create(null), { timeout: 2000 }));
    }
    /* 9, not 10: webpack's own banner comment mentions "eval()" in prose. */
    check("every eval() module in the bundle was read", 9, collected.length);

    let bad = 0, sawMarker = 0;
    for (const src of collected) {
        if (src.includes("MCM_C2_SOCKET_MONITOR_V1")) sawMarker += 1;
        try { new vm.Script(src); } catch (e) { bad += 1; console.log("      does not parse: " + e.message); }
    }
    check("every collected eval() module parses", 0, bad);
    check("the patch landed inside two of them", 2, sawMarker);
    let caught = false;
    try { new vm.Script(collected[1] + " if ("); } catch (e) { caught = true; }
    check("CONTROL: the same parse check catches a deliberately broken module", true, caught);

    /* The claim-taker, run for real. Two modules carry the marker, so it is
       picked by what it does, not by the marker alone. */
    const src = collected.find((s) => s.includes("const claims = ok ?"));
    check("the claim-taker snippet was found", true, !!src);
    const start = src.indexOf("/*MCM_C2_SOCKET_MONITOR_V1*/ (function(){");
    const snippet = src.slice(start, src.indexOf("})();", start) + 5);
    const run = (result) => {
        const box = { socket: { user: {} }, resp: result, mainApiResponse: result, Array, Object, String };
        vm.runInNewContext(snippet, box, { timeout: 2000 });
        return box.socket.user.monitor;
    };
    const wrap = (monitor) => ({ data: { data: { result: { user: {}, monitor } } } });
    const stamp = { resolved_at: "2026-09-21T10:00:00.000Z", max_age_seconds: 30 };

    check("an owner's null queue list survives as null (every queue)",
        { may_monitor: true, queue_uuids: null, ...stamp }, run(wrap({ may_monitor: true, queue_uuids: null, ...stamp })));
    check("a supervisor's list comes through as strings",
        { may_monitor: true, queue_uuids: ["a1"], ...stamp }, run(wrap({ may_monitor: true, queue_uuids: ["a1"], ...stamp })));
    check("an ordinary agent gets nothing",
        { may_monitor: false, queue_uuids: [] }, run(wrap({ may_monitor: false, queue_uuids: [] })));
    check("a response with no monitor claim fails CLOSED",
        { may_monitor: false, queue_uuids: [] }, run({ data: { data: { result: { user: {} } } } }));
    check("a truthy-but-not-true may_monitor is refused",
        { may_monitor: false, queue_uuids: [] }, run(wrap({ may_monitor: "yes", queue_uuids: ["a1"] })));
    check("a rubbish response fails CLOSED", { may_monitor: false, queue_uuids: [] }, run(null));

    /* The monitor handler: report by default, refuse only on the exact word. */
    const handler = collected.find((s) => s.includes("mcmMonitorScopeNow(socket)") && s.includes("MONITOR_SCOPE_ENFORCE"));
    check("the monitor handler carries the re-resolve", true, !!handler);
    check("  it forwards the queue list to the switch", true, /allowed_queue_uuids/.test(handler || ""));
    check("  report is the default: only the exact word enforces", true,
        /=== 'enforce'/.test(handler || ""));
    check("  a refused action is logged either way", true, /would-refuse/.test(handler || ""));
    check("  and the helper it calls is defined in the same module", true,
        /static async mcmMonitorScopeNow\(socket\)/.test(handler || ""));

    console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
    process.exit(fail === 0 ? 0 : 1);
}
