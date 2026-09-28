/* Stage C (roles): the gateway's workday guard mounted on a fake req/res,
 * WITHOUT a login. The database is stood in for at the MODEL layer (Role,
 * CustomRole, RoleFeature, Plan), so RoleResolverService and
 * PermissionTreeService run their real code: a custom role is resolved to
 * its parent through custom_roles.role_uuid -> roles.name, its tree is read
 * from custom_roles.permission, and the company lock comes through
 * CompanyPolicyService. The admin-scope check is stubbed to "in scope" - it
 * has its own tests - so what is proved here is the role decision alone.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only tests/workdayGuard.integration.test.ts
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import Role from "../src/models/Role";
import CustomRole from "../src/models/CustomRole";
import RoleFeature from "../src/models/RoleFeature";
import Plan from "../src/models/Plan";
import RoleResolverService from "../src/services/RoleResolverService";
import PermissionTreeService from "../src/services/PermissionTreeService";
import CompanyPolicyService from "../src/services/CompanyPolicyService";
import AdminScopeService from "../src/services/AdminScopeService";
import { RequireWorkdayPermission } from "../src/middlewares/WorkdayPermissionGuard";
import { WORKDAY_KEYS, WORKDAY_DEFAULTS, WORKDAY_REFUSALS, workdayTreePath } from "../src/constants/workdayPermissions";

/* ---- the database, as five rows and four stubs ------------------------- */

const PREDEFINED = [
    { uuid: "r-admin", name: "ADMIN" },
    { uuid: "r-manager", name: "MANAGER" },
    { uuid: "r-subadmin", name: "SUB-ADMIN" },
    { uuid: "r-agent", name: "AGENT" },
    { uuid: "r-supervisor", name: "SUPERVISOR" },
];
const tree = (boxes: Record<string, unknown>) => JSON.stringify({ plan_features: { agent_workday: { action: boxes }, reports: { action: { call: true } } } });
const CUSTOM: Record<string, any> = {
    /* The C4 case: made from "Reports and monitoring" (parent MANAGER), box "May read agent reports for everyone" unticked. */
    "c-reports": { uuid: "c-reports", company_uuid: "co-A", name: "Reports and monitoring", role_uuid: "r-manager", permission: tree({ reports_agents_view: false }) },
    /* A custom role NAMED "ADMIN" whose parent is MANAGER. */
    "c-adminlike": { uuid: "c-adminlike", company_uuid: "co-A", name: "ADMIN", role_uuid: "r-manager", permission: JSON.stringify({ plan_features: { reports: { action: { call: true } } } }) },
    /* An AGENT parent with the duty.others box ticked ON - beyond the parent's column. */
    "c-agentplus": { uuid: "c-agentplus", company_uuid: "co-A", name: "Agent plus", role_uuid: "r-agent", permission: tree({ duty_others: true }) },
    /* A SUPERVISOR parent. */
    "c-shiftlead": { uuid: "c-shiftlead", company_uuid: "co-A", name: "Shift lead", role_uuid: "r-supervisor", permission: JSON.stringify({ plan_features: { reports: { action: { call: true } } } }) },
    /* Another company's role with the same uuid shape: must not resolve for co-A. */
    "c-other": { uuid: "c-other", company_uuid: "co-B", name: "Owner", role_uuid: "r-admin", permission: "{}" },
};

const queries = { role: 0, customRole: 0, roleFeature: 0, plan: 0 };
let customRoleFailure: Error | null = null;
(Role as any).findAll = async () => { queries.role++; return PREDEFINED.map((r) => ({ ...r })); };
(Role as any).findOne = async ({ where }: any) => { queries.role++; const r = PREDEFINED.find((x) => x.uuid === where.uuid); return r ? { ...r, company_uuid: "PREDEFINED" } : null; };
(CustomRole as any).findOne = async ({ where }: any) => {
    queries.customRole++;
    if (customRoleFailure) throw customRoleFailure;
    const r = CUSTOM[where.uuid];
    return r && r.company_uuid === where.company_uuid ? { ...r } : null;
};
(RoleFeature as any).findOne = async () => { queries.roleFeature++; return null; };
(Plan as any).findOne = async () => { queries.plan++; return null; };

const policy = { lock: false, supervisorSwitch: false, source: "company_settings" as "company_settings" | "none" };
(CompanyPolicyService as any).readPolicy = async () => ({
    source: policy.source,
    settings: policy.source === "none" ? null : { duty_policy: { lock_own_status: policy.lock ? "1" : 0, supervisor_may_change_duty: policy.supervisorSwitch } },
    greetings: null,
});
(AdminScopeService as any).decide = async () => ({
    decision: { ok: true, reason: "company" },
    context: { callerRole: "MANAGER", effective_scope: { level: "company" }, scope_source: "role", stored_scope: null, target: null },
});

/* ---- the request ------------------------------------------------------- */

const authFor = (over: Record<string, unknown> = {}) => ({
    uuid: "u-1", company_uuid: "co-A", role: "AGENT", role_uuid: "r-agent", custom_role_uuid: null,
    db_name: "mcm_a", plan_uuid: "", permission: null, ...over,
});

interface Outcome { status: number | null; body: any; next: boolean; auth: any }
const run = async (mw: any, auth: any, body: any = {}, headers: any = {}): Promise<Outcome> => {
    const out: Outcome = { status: null, body: null, next: false, auth };
    const res: any = {
        status(code: number) { out.status = code; return res; },
        json(payload: any) { out.body = payload; return res; },
        send(payload: any) { out.body = payload; return res; },
    };
    const req: any = { auth, body, headers, method: "POST", originalUrl: "/api/call-queue/agent/duty" };
    await mw(req, res, () => { out.next = true; });
    return out;
};

const dutyGate = RequireWorkdayPermission("duty.own", { target: (req: any) => req.body?.user_uuid, othersKey: "duty.others" });
const listGate = RequireWorkdayPermission("reports.agents.view");

beforeEach(() => {
    RoleResolverService.clearCache();
    PermissionTreeService.clearCache();
    queries.role = queries.customRole = queries.roleFeature = queries.plan = 0;
    policy.lock = false; policy.supervisorSwitch = false; policy.source = "company_settings";
    customRoleFailure = null;
});

/* ---- C2: the company lock ---------------------------------------------- */

test("C2 lock on: an AGENT's own duty is 403 with the chip's sentence; MANAGER, SUB-ADMIN and the owner are unaffected", async () => {
    policy.lock = true;
    const agent = await run(dutyGate, authFor(), { action: "start" });
    assert.equal(agent.status, 403);
    assert.equal(agent.body.message, WORKDAY_REFUSALS.locked);
    assert.equal(agent.body.message, "Your supervisor sets your status.");
    assert.equal(agent.body.permission, "duty.own");
    /* Naming oneself explicitly is still "own". */
    assert.equal((await run(dutyGate, authFor(), { action: "end", user_uuid: "u-1" })).status, 403);
    for (const [role, role_uuid] of [["MANAGER", "r-manager"], ["SUB-ADMIN", "r-subadmin"], ["ADMIN", "r-admin"]]) {
        const out = await run(dutyGate, authFor({ role, role_uuid }), { action: "start" });
        assert.equal(out.next, true, role);
        assert.equal(out.auth.role, role, `${role} forwarded as itself`);
    }
});

test("C2 lock off (or no policy at all): the agent changes their own duty", async () => {
    assert.equal((await run(dutyGate, authFor(), { action: "start" })).next, true);
    policy.source = "none";
    assert.equal((await run(dutyGate, authFor(), { action: "start" })).next, true);
});

test("C2 the lock says nothing about anybody else: an AGENT asking for another person is refused for duty.others, not the lock", async () => {
    policy.lock = true;
    const out = await run(dutyGate, authFor(), { action: "end", user_uuid: "u-2" });
    assert.equal(out.status, 403);
    assert.equal(out.body.permission, "duty.others");
    assert.equal(out.body.message, WORKDAY_REFUSALS.default);
});

/* ---- C4: a custom role's boxes ----------------------------------------- */

test("C4 custom role (parent MANAGER) with 'May read agent reports for everyone' unticked: refused, and the parent is what is forwarded", async () => {
    const caller = authFor({ role: "Reports and monitoring", role_uuid: null, custom_role_uuid: "c-reports" });
    const list = await run(listGate, caller);
    assert.equal(list.status, 403);
    assert.equal(list.body.permission, "reports.agents.view");
    assert.equal(list.body.message, WORKDAY_REFUSALS.tree);
    assert.equal(workdayTreePath("reports.agents.view"), "agent_workday.action.reports_agents_view");
    /* A key the role's tree does not name reads the parent's column: duty.others is a MANAGER's. */
    const duty = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(duty.next, true);
    assert.equal(duty.auth.role, "MANAGER", "X-User-role to campaign-api carries the resolved parent, not the custom name");
    /* And never the timers. */
    assert.equal((await run(RequireWorkdayPermission("campaign.timers.manage"), caller)).status, 403);
});

test("C4 a box ticked ON beyond an AGENT parent passes HERE and is forwarded as AGENT - campaign-api's column refuses it (never widens)", async () => {
    const caller = authFor({ role: "Agent plus", role_uuid: null, custom_role_uuid: "c-agentplus" });
    const out = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(out.next, true, "the gateway honours the box");
    assert.equal(out.auth.role, "AGENT", "but forwards the parent's role string, which campaign-api reads as the AGENT column (tests/workdayNeverWidens.test.ts there)");
    assert.equal(WORKDAY_DEFAULTS["duty.others"].AGENT, false);
});

test("C4 a box never overrides the lock or the owner", async () => {
    policy.lock = true;
    CUSTOM["c-agentlock"] = { uuid: "c-agentlock", company_uuid: "co-A", name: "Agent lock", role_uuid: "r-agent", permission: tree({ duty_own: true }) };
    const locked = await run(dutyGate, authFor({ role: "Agent lock", role_uuid: null, custom_role_uuid: "c-agentlock" }), { action: "start" });
    assert.equal(locked.status, 403);
    assert.equal(locked.body.message, WORKDAY_REFUSALS.locked);
    CUSTOM["c-ownerless"] = { uuid: "c-ownerless", company_uuid: "co-A", name: "Owner minus", role_uuid: "r-admin", permission: tree({ duty_others: false, duty_lock: false }) };
    const owner = await run(dutyGate, authFor({ role: "Owner minus", role_uuid: null, custom_role_uuid: "c-ownerless" }), { action: "end", user_uuid: "u-2" });
    assert.equal(owner.next, true);
    assert.equal(owner.auth.role, "ADMIN");
});

/* ---- P3(c): privilege escalation through the role tree ----------------- */

test("P3c a custom role NAMED 'ADMIN' with a MANAGER parent resolves to MANAGER: no timers, and 'MANAGER' is what is forwarded", async () => {
    /* users.role still carries the custom role's NAME on old rows. */
    const caller = authFor({ role: "ADMIN", role_uuid: null, custom_role_uuid: "c-adminlike" });
    assert.equal((await run(RequireWorkdayPermission("campaign.timers.manage"), caller)).status, 403);
    assert.equal((await run(RequireWorkdayPermission("duty.lock"), caller)).status, 403);
    const out = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(out.next, true);
    assert.equal(out.auth.role, "MANAGER");
});

test("P3c 'ADMIN-like' free text with no role_uuid and no custom_role_uuid resolves to nothing and reads the AGENT column", async () => {
    const caller = authFor({ role: "ADMIN-like", role_uuid: null, custom_role_uuid: null });
    const out = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(out.status, 403);
    assert.equal(out.body.permission, "duty.others");
    assert.equal(out.auth.role, "ADMIN-like", "nothing resolved, so the string is forwarded as it is - and campaign-api reads it as AGENT too");
    assert.equal((await run(RequireWorkdayPermission("campaign.timers.manage"), caller)).status, 403);
});

test("P3c another company's custom role uuid does not resolve for this company", async () => {
    const caller = authFor({ role: "Owner", role_uuid: null, custom_role_uuid: "c-other" });
    assert.equal((await run(RequireWorkdayPermission("campaign.timers.manage"), caller)).status, 403);
    const out = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(out.status, 403);
});

test("P3c a DELETED custom role whose old name 'ADMIN' is still in users.role does not come back as the owner", async () => {
    /* Found on 10 Sep: the resolver fell through to the free-text column
       when custom_role_uuid pointed at nothing, and the guard then used the
       free-text string. Both now read such a row as AGENT. */
    const caller = authFor({ role: "ADMIN", role_uuid: null, custom_role_uuid: "c-gone" });
    const identity = await RoleResolverService.resolveCaller(caller as any);
    assert.equal(identity.systemRole, null);
    assert.equal(identity.customRoleUuid, "c-gone");
    assert.equal((await run(RequireWorkdayPermission("campaign.timers.manage"), caller)).status, 403);
    assert.equal((await run(RequireWorkdayPermission("duty.lock"), caller)).status, 403);
    const other = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(other.status, 403);
    assert.equal(other.body.permission, "duty.others");
    const own = await run(dutyGate, caller, { action: "start" });
    assert.equal(own.next, true, "their own duty, like any agent");
    assert.equal(own.auth.role, "AGENT", "and AGENT is what campaign-api is told - never the text");
    /* A valid role_uuid beside the dangling custom role still counts: it is an id, not free text. */
    const withRoleUuid = await run(dutyGate, authFor({ role: "ADMIN", role_uuid: "r-manager", custom_role_uuid: "c-gone" }), { action: "end", user_uuid: "u-2" });
    assert.equal(withRoleUuid.next, true);
    assert.equal(withRoleUuid.auth.role, "MANAGER");
    /* With NO custom role on the row the text fallback stays as it was (half the live rows depend on it). */
    const textOnly = await run(RequireWorkdayPermission("campaign.timers.manage"), authFor({ role: "ADMIN", role_uuid: null, custom_role_uuid: null }));
    assert.equal(textOnly.next, true);
});

test("P3a a client-written x-user-role header is never read: req.auth is the only identity", async () => {
    const headers = { "x-user-role": "ADMIN", "x-user-user_uuid": "u-9", "x-user-company_uuid": "co-B", "x-db-name": "mcm_b" };
    const out = await run(dutyGate, authFor(), { action: "end", user_uuid: "u-2" }, headers);
    assert.equal(out.status, 403);
    assert.equal(out.auth.role, "AGENT");
    assert.equal(out.auth.company_uuid, "co-A");
    const noAuth = await run(dutyGate, undefined, { action: "end" }, headers);
    assert.equal(noAuth.status, 401);
});

/* ---- C3: the supervisor and the company switch ------------------------- */

test("C3 SUPERVISOR parent: duty.others refused while the company switch is off, allowed when on; reports for everyone either way", async () => {
    const caller = authFor({ role: "Shift lead", role_uuid: null, custom_role_uuid: "c-shiftlead" });
    const off = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(off.status, 403);
    assert.equal(off.body.message, WORKDAY_REFUSALS.switch_off);
    policy.supervisorSwitch = true;
    const on = await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.equal(on.next, true);
    assert.equal(on.auth.role, "SUPERVISOR");
    assert.equal((await run(listGate, caller)).next, true);
    assert.equal((await run(RequireWorkdayPermission("breaks.reasons.manage"), caller)).status, 403);
});

/* ---- the whole table, through the guard --------------------------------- */

test("every key x every system role through the guard agrees with WORKDAY_DEFAULTS", async () => {
    const column: Record<string, "AGENT" | "SUPERVISOR" | "ADMIN"> = { AGENT: "AGENT", MANAGER: "SUPERVISOR", "SUB-ADMIN": "SUPERVISOR", ADMIN: "ADMIN" };
    for (const [role, role_uuid] of [["AGENT", "r-agent"], ["MANAGER", "r-manager"], ["SUB-ADMIN", "r-subadmin"], ["ADMIN", "r-admin"]]) {
        for (const key of WORKDAY_KEYS) {
            const out = await run(RequireWorkdayPermission(key), authFor({ role, role_uuid }));
            assert.equal(out.next, WORKDAY_DEFAULTS[key][column[role]], `${role} ${key}`);
        }
    }
});

/* ---- resilience and cost ----------------------------------------------- */

test("a tree lookup failure falls back to the role string on req.auth (the answer campaign-api would give)", async () => {
    customRoleFailure = new Error("MySQL away");
    const manager = await run(dutyGate, authFor({ role: "MANAGER", role_uuid: "r-manager", custom_role_uuid: "c-reports" }), { action: "end", user_uuid: "u-2" });
    assert.equal(manager.next, true);
    const agent = await run(dutyGate, authFor({ role: "AGENT", role_uuid: "r-agent", custom_role_uuid: "c-agentplus" }), { action: "end", user_uuid: "u-2" });
    assert.equal(agent.status, 403);
});

test("P4 a custom-role caller costs no database query per request once the caches are warm", async () => {
    const caller = authFor({ role: "Reports and monitoring", role_uuid: null, custom_role_uuid: "c-reports" });
    await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    const warm = { ...queries };
    assert.ok(warm.customRole >= 1, "the first request reads custom_roles");
    for (let i = 0; i < 5; i++) await run(dutyGate, caller, { action: "end", user_uuid: "u-2" });
    assert.deepEqual(queries, warm, "five more requests: zero further model queries (custom parent, PREDEFINED roles and the tree are all cached)");
});
