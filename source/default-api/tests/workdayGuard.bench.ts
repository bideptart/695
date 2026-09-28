/* Cost of the gateway's workday decision, in-process, 100k calls each:
   the pure resolver + tree lookup, and the whole guard with the database
   stood in for at the model layer (warm caches).
   npx ts-node -r tsconfig-paths/register --transpile-only tests/workdayGuard.bench.ts */
import Role from "../src/models/Role";
import CustomRole from "../src/models/CustomRole";
import RoleFeature from "../src/models/RoleFeature";
import Plan from "../src/models/Plan";
import CompanyPolicyService from "../src/services/CompanyPolicyService";
import AdminScopeService from "../src/services/AdminScopeService";
import { RequireWorkdayPermission } from "../src/middlewares/WorkdayPermissionGuard";
import { resolveWorkdayPermission, workdayTreePath } from "../src/constants/workdayPermissions";
import { readPermission, unwrapPlanFeatures } from "../src/helpers/permissionTree";

const N = Number(process.env.N) || 100000;
const PREDEFINED = [{ uuid: "r-manager", name: "MANAGER" }, { uuid: "r-agent", name: "AGENT" }, { uuid: "r-admin", name: "ADMIN" }];
const permission = JSON.stringify({ plan_features: { agent_workday: { action: { reports_agents_view: false, duty_others: true } }, reports: { action: { call: true, sms: true } }, account_setting: { access: { USER: { action: { view: true, add: false } } } } } });
let dbCalls = 0;
(Role as any).findAll = async () => { dbCalls++; return PREDEFINED.map((r) => ({ ...r })); };
(Role as any).findOne = async ({ where }: any) => { dbCalls++; const r = PREDEFINED.find((x) => x.uuid === where.uuid); return r ? { ...r, company_uuid: "PREDEFINED" } : null; };
(CustomRole as any).findOne = async () => { dbCalls++; return { uuid: "c-1", company_uuid: "co-A", name: "Reports and monitoring", role_uuid: "r-manager", permission }; };
(RoleFeature as any).findOne = async () => { dbCalls++; return null; };
(Plan as any).findOne = async () => { dbCalls++; return null; };
(CompanyPolicyService as any).readPolicy = async () => ({ source: "company_settings", settings: { duty_policy: { lock_own_status: 0, supervisor_may_change_duty: false } }, greetings: null });
(AdminScopeService as any).decide = async () => ({ decision: { ok: true, reason: "company" }, context: { callerRole: "MANAGER", effective_scope: { level: "company" }, scope_source: "role", stored_scope: null, target: null } });

const tree = unwrapPlanFeatures(permission);
const res: any = { status() { return res; }, json() { return res; }, send() { return res; } };
const noop = () => {};
const line = (label: string, ns: number) => console.log(`${label.padEnd(64)} ${ns.toFixed(0).padStart(7)} ns/op  (${(ns / 1e6).toFixed(4)} ms)`);

const sync = (label: string, fn: () => void) => {
    for (let i = 0; i < 2000; i++) fn();
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < N; i++) fn();
    line(label, Number(process.hrtime.bigint() - t0) / N);
};
const async_ = async (label: string, fn: () => Promise<void>) => {
    for (let i = 0; i < 2000; i++) await fn();
    const before = dbCalls;
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < N; i++) await fn();
    line(label, Number(process.hrtime.bigint() - t0) / N);
    console.log(`${"".padEnd(64)} model queries during the ${N} calls: ${dbCalls - before}`);
};

(async () => {
    sync("resolveWorkdayPermission MANAGER duty.others (no tree)", () => resolveWorkdayPermission({ role: "MANAGER", key: "duty.others" }));
    sync("readPermission(tree, agent_workday.action.reports_agents_view)", () => readPermission(tree, workdayTreePath("reports.agents.view")));
    sync("resolve + tree lookup together", () => resolveWorkdayPermission({ role: "MANAGER", key: "reports.agents.view", tree: readPermission(tree, workdayTreePath("reports.agents.view")) }));
    const gate = RequireWorkdayPermission("duty.own", { target: (req: any) => req.body?.user_uuid, othersKey: "duty.others" });
    const list = RequireWorkdayPermission("reports.agents.view");
    const auth = () => ({ uuid: "u-1", company_uuid: "co-A", role: "Reports and monitoring", role_uuid: null, custom_role_uuid: "c-1", db_name: "mcm_a", plan_uuid: "", permission: null });
    const adminAuth = () => ({ uuid: "u-1", company_uuid: "co-A", role: "ADMIN", role_uuid: "r-admin", custom_role_uuid: null, db_name: "mcm_a", plan_uuid: "", permission: null });
    await async_("guard duty/list, custom role (parent MANAGER), caches warm", async () => { await list({ auth: auth(), body: {}, headers: {}, method: "POST", originalUrl: "/x" } as any, res, noop); });
    await async_("guard agent/duty own, custom role (policy read cached upstream)", async () => { await gate({ auth: auth(), body: { action: "start" }, headers: {}, method: "POST", originalUrl: "/x" } as any, res, noop); });
    await async_("guard agent/duty other, custom role (+ scope stub)", async () => { await gate({ auth: auth(), body: { action: "end", user_uuid: "u-2" }, headers: {}, method: "POST", originalUrl: "/x" } as any, res, noop); });
    await async_("guard duty/list, ADMIN (no tree needed)", async () => { await list({ auth: adminAuth(), body: {}, headers: {}, method: "POST", originalUrl: "/x" } as any, res, noop); });
})();
