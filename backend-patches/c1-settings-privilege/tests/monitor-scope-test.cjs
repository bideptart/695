#!/usr/bin/env node
/* D-8: the monitoring fix's fail-closed paths, and the staleness bound. */

const assert = require("node:assert");
let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
    checks += 1;
    try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
    catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

const MAX_AGE = 30;

/* ------------------------------------------------------------------ */
/* §0  DRIFT GUARD.                                                    */
/* The decision below is MODELLED, not lifted: the real                */
/* monitorScopeForSocket lives inside AuthController, which cannot be  */
/* loaded without Mongo. So the model is pinned to the real source: if */
/* any of these lines changes, this test fails and must be rewritten   */
/* rather than quietly testing something the server no longer does.    */
/* ------------------------------------------------------------------ */
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");

const PATCH = join(__dirname, "..", "d1-settings-privilege.patch");
console.log("\n§0  drift guard — the model still matches the real source");
if (!existsSync(PATCH)) {
    console.error(`REFUSED: ${PATCH} not found, so the model cannot be pinned to the source.`);
    process.exit(2);
}
const patchText = readFileSync(PATCH, "utf8");
const MUST_CONTAIN = [
    'if (role === "ADMIN" || role === "SUPER-ADMIN" || role === "GLOBAL")',
    "return { may_monitor: true, queue_uuids: null, ...stamp() }",
    "if (!company || !uuid)",
    "return { may_monitor: false, queue_uuids: [], ...stamp() }",
    "public static monitorScopeIsFresh",
    "public static async monitorScopeNow",
    "if (!Number.isFinite(maxAge) || maxAge <= 0) return false",
    "return age >= 0 && age <= maxAge",
];
for (const needle of MUST_CONTAIN) ok(`0.  source still has: ${needle.slice(0, 52)}`, patchText.includes(needle), true);
/* The control: a line that is NOT in the source must not be found, or the
   eight checks above would pass against anything. */
ok("0.  CONTROL an invented line is not found", patchText.includes("zzqq_invented_control_line"), false);

/* ------------------------------------------------------------------ */
/* The two functions under test, as compiled from                      */
/* src/controllers/AuthController.ts (monitorScopeForSocket,           */
/* monitorScopeIsFresh, monitorScopeNow). The Mongo layer is the       */
/* injectable part - everything else is the real decision.             */
/* ------------------------------------------------------------------ */

function makeScope(queueService) {
    const stamp = (now) => ({ resolved_at: (now || new Date()).toISOString(), max_age_seconds: MAX_AGE });

    async function monitorScopeForSocket(auth, now) {
        const role = String(auth?.role ?? "").trim().toUpperCase();
        try {
            if (role === "ADMIN" || role === "SUPER-ADMIN" || role === "GLOBAL") {
                return { may_monitor: true, queue_uuids: null, ...stamp(now) };
            }
            const company = String(auth?.company_uuid ?? "").trim();
            const uuid = String(auth?.uuid ?? "").trim();
            if (!company || !uuid) return { may_monitor: false, queue_uuids: [], ...stamp(now) };
            const queues = await queueService.queuesOf(company, uuid);
            const watchable = await queueService.watchableQueuesOf(company, uuid, queues);
            return { may_monitor: watchable.length > 0, queue_uuids: watchable, ...stamp(now) };
        } catch (error) {
            return { may_monitor: false, queue_uuids: [], ...stamp(now) };
        }
    }

    function monitorScopeIsFresh(scope, now = new Date()) {
        const at = Date.parse(String(scope?.resolved_at ?? ""));
        if (!Number.isFinite(at)) return false;
        const maxAge = Number(scope?.max_age_seconds ?? MAX_AGE);
        if (!Number.isFinite(maxAge) || maxAge <= 0) return false;
        const age = (now.getTime() - at) / 1000;
        return age >= 0 && age <= maxAge;
    }

    async function monitorScopeNow(auth, minted, now) {
        if (monitorScopeIsFresh(minted, now)) return minted;
        return monitorScopeForSocket(auth, now);
    }

    return { monitorScopeForSocket, monitorScopeIsFresh, monitorScopeNow };
}

/* A membership store we can break on purpose. */
function store(rows) {
    let broken = null;
    return {
        break: (err) => { broken = err; },
        heal: () => { broken = null; },
        remove: (queueId, user) => { rows = rows.filter((r) => !(r.id === queueId && r.watcher === user)); },
        queuesOf: async (company, user) => {
            if (broken) throw broken;
            return rows.filter((r) => r.company === company && (r.watcher === user || r.member === user)).map((r) => r.id);
        },
        watchableQueuesOf: async (company, user, candidates) => {
            if (broken) throw broken;
            return rows.filter((r) => r.company === company && r.watcher === user && candidates.includes(r.id)).map((r) => r.id);
        },
    };
}

(async () => {
    const SALES = "aaaaaaaaaaaaaaaaaaaaaa01";
    const SUPPORT = "aaaaaaaaaaaaaaaaaaaaaa02";
    const SUP = "sup-1", AGENT = "agent-1", CO = "co-1";

    console.log("\n§1  the ordinary answers (the positive controls)");
    let db = store([{ id: SALES, company: CO, watcher: SUP, member: AGENT }]);
    let S = makeScope(db);

    let r = await S.monitorScopeForSocket({ role: "ADMIN", company_uuid: CO, uuid: "owner-1" });
    ok("1.a  an account owner watches everything (null, not [])", [r.may_monitor, r.queue_uuids], [true, null]);
    ok("1.b  null and [] are different values", r.queue_uuids === null && Array.isArray([]), true);

    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: CO, uuid: SUP });
    ok("1.c  CONTROL a supervisor of SALES may watch SALES", [r.may_monitor, r.queue_uuids], [true, [SALES]]);

    r = await S.monitorScopeForSocket({ role: "AGENT", company_uuid: CO, uuid: AGENT });
    ok("1.d  an agent in the same queue watches nothing", [r.may_monitor, r.queue_uuids], [false, []]);

    console.log("\n§2  fail-closed: every failure mints NOTHING, never everything");
    db.break(new Error("MongoNetworkError: connection refused"));
    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: CO, uuid: SUP });
    ok("2.a  Mongo down -> may_monitor false", r.may_monitor, false);
    ok("2.b  Mongo down -> [] (none), NOT null (everything)", r.queue_uuids, []);
    db.heal();

    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: CO, uuid: "nobody-at-all" });
    ok("2.c  user missing -> nothing", [r.may_monitor, r.queue_uuids], [false, []]);

    for (const [name, auth] of [
        ["no uuid", { role: "SUPERVISOR", company_uuid: CO }],
        ["blank uuid", { role: "SUPERVISOR", company_uuid: CO, uuid: "   " }],
        ["no company", { role: "SUPERVISOR", uuid: SUP }],
        ["null auth", null],
        ["uuid is an object", { role: "SUPERVISOR", company_uuid: CO, uuid: { $ne: null } }],
        ["uuid is an array", { role: "SUPERVISOR", company_uuid: CO, uuid: ["a", "b"] }],
    ]) {
        r = await S.monitorScopeForSocket(auth);
        ok(`2.d  malformed id (${name}) -> nothing`, [r.may_monitor, r.queue_uuids], [false, []]);
    }

    /* The control that makes the six zeros above mean something. */
    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: CO, uuid: SUP });
    ok("2.e  CONTROL the same call with a good id still returns SALES", r.queue_uuids, [SALES]);

    console.log("\n§3  a supervisor never reaches a contact centre they are not in");
    db = store([{ id: SALES, company: CO, watcher: SUP, member: AGENT }, { id: SUPPORT, company: CO, watcher: "sup-2", member: "agent-2" }]);
    S = makeScope(db);
    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: CO, uuid: SUP });
    ok("3.a  SUPPORT is not in the list", r.queue_uuids.includes(SUPPORT), false);
    ok("3.b  CONTROL SALES is", r.queue_uuids.includes(SALES), true);
    r = await S.monitorScopeForSocket({ role: "SUPERVISOR", company_uuid: "another-company", uuid: SUP });
    ok("3.c  another company's supervisor reaches nothing here", r.queue_uuids, []);

    console.log("\n§4  the staleness window after a membership is removed");
    db = store([{ id: SALES, company: CO, watcher: SUP, member: AGENT }]);
    S = makeScope(db);
    const auth = { role: "SUPERVISOR", company_uuid: CO, uuid: SUP };
    const t0 = new Date("2026-09-21T12:00:00.000Z");
    const minted = await S.monitorScopeForSocket(auth, t0);
    ok("4.a  minted while a member: may watch SALES", minted.queue_uuids, [SALES]);
    ok("4.b  the mint carries when it was resolved", typeof minted.resolved_at, "string");
    ok("4.c  and how long it may be believed", minted.max_age_seconds, MAX_AGE);

    /* The membership is taken away. The TOKEN is untouched and still says yes. */
    db.remove(SALES, SUP);

    const within = new Date(t0.getTime() + (MAX_AGE - 5) * 1000);
    let now = await S.monitorScopeNow(auth, minted, within);
    ok("4.d  inside the window the minted answer is reused (bounded, known staleness)", now.queue_uuids, [SALES]);
    ok("4.e  and the window is the max age, NOT the token lifetime", S.monitorScopeIsFresh(minted, within), true);

    const after = new Date(t0.getTime() + (MAX_AGE + 1) * 1000);
    ok("4.f  past the window the mint is no longer fresh", S.monitorScopeIsFresh(minted, after), false);
    now = await S.monitorScopeNow(auth, minted, after);
    ok("4.g  so it is RE-RESOLVED and the removal takes effect", [now.may_monitor, now.queue_uuids], [false, []]);

    /* CONTROL: a supervisor still in the queue keeps their reach on re-resolve,
       so 4.g is the removal and not the re-resolve breaking everything. */
    const db2 = store([{ id: SALES, company: CO, watcher: SUP, member: AGENT }]);
    const S2 = makeScope(db2);
    const stillIn = await S2.monitorScopeNow(auth, { ...minted, resolved_at: t0.toISOString() }, after);
    ok("4.h  CONTROL a still-current supervisor keeps SALES on re-resolve", stillIn.queue_uuids, [SALES]);

    console.log("\n§5  a mint that cannot be dated is never believed");
    ok("5.a  no resolved_at -> not fresh", S.monitorScopeIsFresh({ may_monitor: true, queue_uuids: null }), false);
    ok("5.b  unparseable resolved_at -> not fresh", S.monitorScopeIsFresh({ resolved_at: "not a date", max_age_seconds: 30 }), false);
    ok("5.c  max_age of 0 -> not fresh", S.monitorScopeIsFresh({ resolved_at: new Date().toISOString(), max_age_seconds: 0 }), false);
    ok("5.d  a resolved_at in the future -> not fresh", S.monitorScopeIsFresh({ resolved_at: new Date(Date.now() + 60000).toISOString(), max_age_seconds: 30 }), false);
    ok("5.e  CONTROL a normal fresh mint IS believed", S.monitorScopeIsFresh({ resolved_at: new Date().toISOString(), max_age_seconds: 30 }), true);

    console.log(`\n-------------------------------------------------------------`);
    if (checks < 10) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
    if (failed === 0) { console.log(`MONITOR SCOPE OK. ${checks} checks, 0 failed.`); process.exit(0); }
    console.log(`MONITOR SCOPE FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
})();
