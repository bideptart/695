"use strict";
/* The three people rules of 9 Sep 2026, checked on the pure decision
 * functions with no database and no express:
 *
 *   B  no role change while the target is PENDING          helpers/roleGuard.ts
 *   D  a group admin gets membership verbs, never identity  helpers/adminScope.ts
 *   E  reach is derived from the role (effectiveScope), and a stored scope
 *      can only narrow it - or widen a location admin to the whole company;
 *      a level that does not fit the role is never written  helpers/adminScope.ts
 *   +  the invited-users-pending migration builds the SQL it says it does
 *   +  a custom role is clamped to the plan on save (clampTreeToPlan)
 *                                                       helpers/permissionTree.ts
 *
 * Run:  node scripts/people-rules.test.cjs
 * The TypeScript helpers are transpiled in memory (both files import nothing),
 * so this needs only the repository's own `typescript` package. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.join(__dirname, "..");
function loadTs(rel) {
  const file = path.join(root, rel);
  const out = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    fileName: file,
  });
  const m = new Module(file, module);
  m.filename = file;
  m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(out.outputText, file);
  return m.exports;
}

const g = loadTs("src/helpers/roleGuard.ts");
const sc = loadTs("src/helpers/adminScope.ts");
const pt = loadTs("src/helpers/permissionTree.ts");
const migration = require(path.join(root, "migrations/20260909190000-invited-users-pending.js"));

const person = (uuid, systemRole, extra = {}) => ({ uuid, systemRole, ...extra });
const owner = person("owner", "ADMIN");
const manager = person("mgr", "MANAGER");
const subAdmin = person("sub", "SUB-ADMIN");
const agent = person("agent", "AGENT", { status: "ACTIVE" });
const invited = person("invited", "AGENT", { status: "PENDING" });
const want = (key, customRoleUuid = null) => ({ systemRole: key, customRoleUuid });

/* ---------------------------------------------------------------- rule B */

test("B: a PENDING target is refused a role change, with the plain sentence", () => {
  for (const caller of [owner, manager, subAdmin]) {
    const r = g.decideRoleChange({ caller, target: invited, requested: want("MANAGER") });
    assert.deepEqual(r, { ok: false, status: 403, message: g.MESSAGES.PENDING_TARGET }, caller.uuid);
  }
  assert.equal(
    g.MESSAGES.PENDING_TARGET,
    "This person has not accepted their invite yet. Roles can be changed once they have signed in.",
  );
});

test("B: the same change on an ACTIVE target, or one with no status, still passes", () => {
  assert.deepEqual(g.decideRoleChange({ caller: manager, target: agent, requested: want("MANAGER") }), { ok: true, apply: true });
  const noStatus = person("x", "AGENT");
  assert.deepEqual(g.decideRoleChange({ caller: manager, target: noStatus, requested: want("MANAGER") }), { ok: true, apply: true });
  const nullStatus = person("y", "AGENT", { status: null });
  assert.deepEqual(g.decideRoleChange({ caller: owner, target: nullStatus, requested: want("SUB-ADMIN") }), { ok: true, apply: true });
});

test("B: status is read case- and space-insensitively; SUSPENDED is not pending", () => {
  assert.equal(g.isPendingStatus(" pending "), true);
  assert.equal(g.isPendingStatus("PENDING"), true);
  assert.equal(g.isPendingStatus("SUSPENDED"), false);
  assert.equal(g.isPendingStatus(undefined), false);
  const suspended = person("s", "AGENT", { status: "SUSPENDED" });
  assert.equal(g.decideRoleChange({ caller: owner, target: suspended, requested: want("MANAGER") }).ok, true);
});

test("B: the earlier rules still come first (non-admin caller, self-edit)", () => {
  const r = g.decideRoleChange({ caller: agent, target: invited, requested: want("MANAGER") });
  assert.equal(r.message, g.MESSAGES.NOT_ADMIN_ROLE);
  const self = g.decideRoleChange({ caller: invited, target: invited, requested: want("AGENT") });
  assert.deepEqual(self, { ok: true, apply: false });
});

test("B: the pending rule does not leak into edit / delete / suspend decisions", () => {
  assert.equal(g.decidePersonEdit({ caller: manager, target: invited }).ok, true);
  assert.equal(g.decidePersonDelete({ caller: manager, target: invited }).ok, true);
  assert.equal(g.decidePersonSuspend({ caller: manager, target: invited }).ok, true);
});

/* ---------------------------------------------------------------- rule D */

const groupScope = { level: "group", location_uuids: [], group_uuids: ["11111111-1111-4111-8111-111111111111"] };
const locationScope = { level: "location", location_uuids: ["22222222-2222-4222-8222-222222222222"], group_uuids: [] };
const member = { uuid: "t1", site_uuid: "22222222-2222-4222-8222-222222222222", group_uuids: ["11111111-1111-4111-8111-111111111111"] };
const asGroupAdmin = (action, target = member) =>
  sc.decideScopeAccess({ callerRole: "SUB-ADMIN", callerUuid: "ga", scope: groupScope, target, action });
const asLocationAdmin = (action, target = member) =>
  sc.decideScopeAccess({ callerRole: "SUB-ADMIN", callerUuid: "la", scope: locationScope, target, action });

const PEOPLE = "account_setting.access.USER.action";
const IDENTITY_KEYS = [`${PEOPLE}.delete`, `${PEOPLE}.restore`, "person.suspend", "person.reactivate"];

test("D: a group admin is refused every identity key on a member of their group", () => {
  for (const key of IDENTITY_KEYS) {
    const r = asGroupAdmin({ key });
    assert.equal(r.ok, false, key);
    assert.equal(r.reason, "group_identity", key);
    assert.equal(r.message, sc.SCOPE_DENY_MESSAGES.group_identity);
  }
  assert.equal(
    sc.SCOPE_DENY_MESSAGES.group_identity,
    "A group admin can change duty, skills and group membership. Changing who a person is, their role, or removing them needs a location admin or the account owner.",
  );
});

test("D: the bulk role route (edit key + role_uuid in the body) is refused for a group admin", () => {
  const r = asGroupAdmin({ key: `${PEOPLE}.edit`, body: { role_uuid: "33333333-3333-4333-8333-333333333333", users: ["t1"] } });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "group_identity");
});

test("D: an edit carrying any identity field is refused; one carrying none passes", () => {
  for (const field of sc.GROUP_IDENTITY_FIELDS) {
    const r = asGroupAdmin({ key: `${PEOPLE}.edit`, body: { [field]: "x", settings: "{}" } });
    assert.equal(r.ok, false, field);
    assert.equal(r.reason, "group_identity", field);
  }
  const ok = asGroupAdmin({ key: `${PEOPLE}.edit`, body: { settings: "{}", job_title: "Lead", call_forwarding: {} } });
  assert.deepEqual(ok, { ok: true, reason: "group" });
});

test("D: blank identity fields are 'not sent' (the update screen posts role_uuid: null)", () => {
  const r = asGroupAdmin({ key: `${PEOPLE}.edit`, body: { role_uuid: null, custom_role_uuid: "", email: undefined, settings: "{}" } });
  assert.deepEqual(r, { ok: true, reason: "group" });
  assert.deepEqual(sc.identityFieldsIn({ role_uuid: null, first_name: "  ", phone: "1" }), ["phone"]);
  assert.deepEqual(sc.identityFieldsIn(null), []);
  assert.deepEqual(sc.identityFieldsIn("not an object"), []);
});

test("D: duty.others passes for a group admin, even when the body carries an extension", () => {
  const r = asGroupAdmin({ key: "duty.others", body: { user_uuid: "t1", extension: "1001", status: "on_break" } });
  assert.deepEqual(r, { ok: true, reason: "group" });
  assert.equal(sc.isIdentityAction({ key: "duty.others", body: { extension: "1001" } }), false);
});

test("D: membership still counts - a non-member is refused for the old reason", () => {
  const outsider = { uuid: "t2", site_uuid: null, group_uuids: ["44444444-4444-4444-8444-444444444444"] };
  assert.equal(asGroupAdmin({ key: "duty.others" }, outsider).reason, "outside_group");
  /* Identity is refused before membership, so the answer says why. */
  assert.equal(asGroupAdmin({ key: `${PEOPLE}.delete` }, outsider).reason, "group_identity");
});

test("D: no action given means a membership verb (older callers unchanged)", () => {
  assert.deepEqual(asGroupAdmin(undefined), { ok: true, reason: "group" });
  assert.deepEqual(asGroupAdmin(null), { ok: true, reason: "group" });
});

test("D: location admins, company-wide admins and the owner are not read against the tables", () => {
  for (const key of IDENTITY_KEYS.concat(`${PEOPLE}.edit`)) {
    const body = { role_uuid: "33333333-3333-4333-8333-333333333333", email: "a@b.c" };
    assert.deepEqual(asLocationAdmin({ key, body }), { ok: true, reason: "location" }, key);
    assert.deepEqual(
      sc.decideScopeAccess({ callerRole: "MANAGER", callerUuid: "m", scope: null, target: member, action: { key, body } }),
      { ok: true, reason: "company" },
      key,
    );
    assert.deepEqual(
      sc.decideScopeAccess({ callerRole: "ADMIN", callerUuid: "o", scope: groupScope, target: member, action: { key, body } }),
      { ok: true, reason: "owner" },
      key,
    );
  }
  /* Acting on yourself is never scoped either. */
  assert.deepEqual(
    sc.decideScopeAccess({ callerRole: "SUB-ADMIN", callerUuid: "t1", scope: groupScope, target: member, action: { key: `${PEOPLE}.delete` } }),
    { ok: true, reason: "self" },
  );
});

test("D: the tables hold exactly the keys and fields the rule names", () => {
  assert.deepEqual([...sc.GROUP_IDENTITY_KEYS].sort(), [...IDENTITY_KEYS].sort());
  assert.deepEqual(
    [...sc.GROUP_IDENTITY_FIELDS].sort(),
    ["caller_id", "custom_role_uuid", "email", "extension", "first_name", "last_name", "phone", "role_uuid", "site_uuid"],
  );
  assert.deepEqual([...sc.GROUP_BODY_DECIDES_KEYS], [`${PEOPLE}.edit`]);
});

/* ---------------------------------------------------------------- rule E */

const SITE = "22222222-2222-4222-8222-222222222222";
const G1 = "11111111-1111-4111-8111-111111111111";
const G2 = "55555555-5555-4555-8555-555555555555";
const storedGroup = { level: "group", location_uuids: [], group_uuids: [G1] };
const storedLocation = { level: "location", location_uuids: [SITE], group_uuids: [] };
const storedCompany = { level: "company", location_uuids: [], group_uuids: [] };
const eff = (role, stored, site_uuid = SITE, managed_group_uuids = []) =>
  sc.effectiveScope({ role, stored, site_uuid, managed_group_uuids });
const company = { level: "company", location_uuids: [], group_uuids: [] };
const locations = (list) => ({ level: "location", location_uuids: list, group_uuids: [] });
const groups = (list) => ({ level: "group", location_uuids: [], group_uuids: list });

test("E: the owner is company-wide and ignores a stored group or location scope", () => {
  assert.deepEqual(eff("ADMIN", storedGroup), { scope: company, source: "role-default" });
  assert.deepEqual(eff("ADMIN", storedLocation), { scope: company, source: "role-default" });
  assert.deepEqual(eff("ADMIN", null, null), { scope: company, source: "role-default" });
});

test("E: a MANAGER with nothing stored reaches their own site", () => {
  assert.deepEqual(eff("MANAGER", null), { scope: locations([SITE]), source: "role-default" });
  /* A stored group scope on a location admin is a misfit and is not read either. */
  assert.deepEqual(eff("MANAGER", storedGroup), { scope: locations([SITE]), source: "role-default" });
});

test("E: a MANAGER with no site reaches nobody but themselves (empty location list, fail closed)", () => {
  const r = eff("MANAGER", null, null);
  assert.deepEqual(r, { scope: locations([]), source: "role-default" });
  assert.equal(sc.decideScopeAccess({ callerRole: "MANAGER", callerUuid: "m", scope: r.scope, target: member }).reason, "empty_scope");
  assert.deepEqual(sc.decideScopeAccess({ callerRole: "MANAGER", callerUuid: "t1", scope: r.scope, target: member }), { ok: true, reason: "self" });
  assert.deepEqual(sc.scopeFilter({ callerRole: "MANAGER", callerUuid: "m", scope: r.scope }), { kind: "none" });
  assert.deepEqual(eff("MANAGER", null, "   "), r);
});

test("E: a MANAGER keeps a stored location list, and a stored company scope is the explicit widening", () => {
  assert.deepEqual(eff("MANAGER", storedLocation, null), { scope: storedLocation, source: "stored" });
  assert.deepEqual(eff("MANAGER", storedCompany, null), { scope: storedCompany, source: "stored" });
});

test("E: a SUB-ADMIN with stored company or location falls back to the groups they manage", () => {
  assert.deepEqual(eff("SUB-ADMIN", storedCompany, SITE, [G1, G2]), { scope: groups([G1, G2]), source: "role-default" });
  assert.deepEqual(eff("SUB-ADMIN", storedLocation, SITE, [G2]), { scope: groups([G2]), source: "role-default" });
  assert.deepEqual(eff("SUB-ADMIN", null, SITE, [G1]), { scope: groups([G1]), source: "role-default" });
  /* Never a location: the site is not read for a group admin. */
  assert.equal(eff("SUB-ADMIN", null, SITE, [G1]).scope.level, "group");
});

test("E: a SUB-ADMIN keeps a stored group list", () => {
  assert.deepEqual(eff("SUB-ADMIN", storedGroup, SITE, [G2]), { scope: storedGroup, source: "stored" });
});

test("E: a SUB-ADMIN managing nothing reaches nobody but themselves", () => {
  const r = eff("SUB-ADMIN", null, SITE, []);
  assert.deepEqual(r, { scope: groups([]), source: "role-default" });
  assert.equal(sc.decideScopeAccess({ callerRole: "SUB-ADMIN", callerUuid: "s", scope: r.scope, target: member }).reason, "empty_scope");
  assert.deepEqual(sc.scopeFilter({ callerRole: "SUB-ADMIN", callerUuid: "s", scope: r.scope, groupMemberUuids: [] }), { kind: "none" });
  assert.deepEqual(eff("SUB-ADMIN", storedCompany, SITE, undefined).scope, groups([]));
});

test("E: a custom role under SUB-ADMIN behaves as SUB-ADMIN; one that does not resolve reaches nobody", () => {
  /* The role resolver folds a custom role into its parent system key before
     effectiveScope is called (RoleResolverService.resolveIdentity, step 1), so
     a "Team lead" custom role under SUB-ADMIN arrives here as SUB-ADMIN. */
  const teamLead = { systemRole: "SUB-ADMIN", customRoleUuid: "66666666-6666-4666-8666-666666666666" };
  assert.deepEqual(eff(teamLead.systemRole, storedCompany, SITE, [G1]), eff("SUB-ADMIN", storedCompany, SITE, [G1]));
  assert.deepEqual(eff(teamLead.systemRole, storedGroup, SITE, [G1]), { scope: storedGroup, source: "stored" });
  /* A custom role whose parent cannot be resolved is null to the resolver
     (a free-text "Custom Sub-Admin" is not a key), and null reaches nobody. */
  assert.equal(g.normaliseSystemRole("Custom Sub-Admin"), null);
  assert.deepEqual(eff(null, storedCompany, SITE, [G1]), { scope: locations([]), source: "role-default" });
  assert.deepEqual(eff("AGENT", storedCompany, SITE, [G1]), { scope: locations([]), source: "role-default" });
});

test("E: the service only fetches managed groups when the default will read them", () => {
  assert.equal(sc.defaultsToManagedGroups("SUB-ADMIN", null), true);
  assert.equal(sc.defaultsToManagedGroups("SUB-ADMIN", storedCompany), true);
  assert.equal(sc.defaultsToManagedGroups("SUB-ADMIN", storedGroup), false);
  assert.equal(sc.defaultsToManagedGroups("MANAGER", null), false);
  assert.equal(sc.defaultsToManagedGroups("ADMIN", null), false);
  assert.equal(sc.defaultsToManagedGroups(null, null), false);
});

test("E: writing company or location on a group admin is refused with the plain sentence", () => {
  for (const level of ["company", "location"]) {
    const r = sc.decideScopeChange({ caller: owner, target: subAdmin, level });
    assert.deepEqual(r, { ok: false, status: 403, message: sc.SCOPE_CHANGE_MESSAGES.GROUP_ADMIN_LEVEL }, level);
  }
  assert.equal(
    sc.SCOPE_CHANGE_MESSAGES.GROUP_ADMIN_LEVEL,
    "A group admin's reach is the groups they run. To give someone a location or the whole company, make them a Location admin.",
  );
  assert.deepEqual(sc.decideScopeChange({ caller: owner, target: subAdmin, level: "group" }), { ok: true });
  assert.deepEqual(sc.decideScopeChange({ caller: owner, target: subAdmin, level: " Group " }), { ok: true });
});

test("E: writing group on a location admin is refused with the plain sentence", () => {
  const r = sc.decideScopeChange({ caller: owner, target: manager, level: "group" });
  assert.deepEqual(r, { ok: false, status: 403, message: sc.SCOPE_CHANGE_MESSAGES.LOCATION_ADMIN_LEVEL });
  assert.equal(sc.SCOPE_CHANGE_MESSAGES.LOCATION_ADMIN_LEVEL, "A location admin's reach is a location or the whole company. Groups are for group admins.");
  assert.deepEqual(sc.decideScopeChange({ caller: owner, target: manager, level: "location" }), { ok: true });
  assert.deepEqual(sc.decideScopeChange({ caller: owner, target: manager, level: "company" }), { ok: true });
});

test("E: checkScopeValue reports the same misfit as a level problem when given the target's role", () => {
  const known = { locations: [SITE], groups: [G1] };
  const r = sc.checkScopeValue({ level: "location", location_uuids: [SITE] }, known, "SUB-ADMIN");
  assert.equal(r.scope, null);
  assert.deepEqual(r.problems, [{ field: "level", message: sc.SCOPE_CHANGE_MESSAGES.GROUP_ADMIN_LEVEL }]);
  const g2 = sc.checkScopeValue({ level: "group", group_uuids: [G1] }, known, "MANAGER");
  assert.deepEqual(g2.problems, [{ field: "level", message: sc.SCOPE_CHANGE_MESSAGES.LOCATION_ADMIN_LEVEL }]);
  /* Without a role (older callers) and with a fitting role, the value checks are unchanged. */
  assert.deepEqual(sc.checkScopeValue({ level: "group", group_uuids: [G1] }, known).problems, []);
  assert.deepEqual(sc.checkScopeValue({ level: "group", group_uuids: [G1] }, known, "SUB-ADMIN").problems, []);
  assert.deepEqual(sc.checkScopeValue({ level: "location", location_uuids: [SITE] }, known, "MANAGER").problems, []);
  assert.equal(sc.checkScopeValue({ level: "nope" }, known, "SUB-ADMIN").problems[0].field, "level");
});

test("E: the earlier scope-change rules still come first, and a defaulted MANAGER sets nobody's scope", () => {
  /* Nobody sets their own; only owner / company-wide MANAGER; never on the owner or an agent;
     only the owner changes a MANAGER's scope. All checked before the level fits. */
  assert.equal(sc.decideScopeChange({ caller: subAdmin, target: subAdmin, level: "company" }).message, sc.SCOPE_CHANGE_MESSAGES.OWN_SCOPE);
  assert.equal(sc.decideScopeChange({ caller: subAdmin, target: manager, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.NOT_ALLOWED);
  assert.equal(sc.decideScopeChange({ caller: owner, target: owner, level: "company" }).message, sc.SCOPE_CHANGE_MESSAGES.OWN_SCOPE);
  /* A pure caller passing no scope at all still reads as company-wide (older callers); the owner rule fires. */
  assert.equal(sc.decideScopeChange({ caller: manager, target: owner, level: "company" }).message, sc.SCOPE_CHANGE_MESSAGES.OWNER_TARGET);
  assert.equal(sc.decideScopeChange({ caller: owner, target: agent, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.NOT_AN_ADMIN);
  assert.equal(sc.decideScopeChange({ caller: person("m", "MANAGER", { scope: storedCompany }), target: person("m2", "MANAGER"), level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.MANAGER_TARGET);
  /* A MANAGER with nothing stored is, effectively, scoped to their own site - so they set nobody's scope. */
  const defaulted = person("m", "MANAGER", { scope: eff("MANAGER", null).scope });
  assert.equal(sc.decideScopeChange({ caller: defaulted, target: subAdmin, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.CALLER_SCOPED);
  /* The one the owner made company-wide can. */
  const regional = person("m", "MANAGER", { scope: eff("MANAGER", storedCompany).scope });
  assert.deepEqual(sc.decideScopeChange({ caller: regional, target: subAdmin, level: "group" }), { ok: true });
  /* No level given (an older caller) is not a misfit. */
  assert.deepEqual(sc.decideScopeChange({ caller: owner, target: subAdmin }), { ok: true });
});

/* ------------------------------------------------------------ migration */

test("migration: up selects ACTIVE, never-accepted, never-logged-in, not-removed people; down is the mirror", () => {
  const up = migration.statements("ACTIVE", "PENDING");
  assert.match(up.update, /^UPDATE `users` u SET u\.status = 'PENDING' WHERE /);
  for (const clause of ["u.deleted_at IS NULL", "u.last_login_at IS NULL", "i.accepted_at IS NULL", "u.status = 'ACTIVE'", "FROM `user_invites` i WHERE i.user_uuid = u.uuid"]) {
    assert.ok(up.update.includes(clause), clause);
    assert.ok(up.count.includes(clause), clause);
  }
  const down = migration.statements("PENDING", "ACTIVE");
  assert.match(down.update, /SET u\.status = 'ACTIVE' WHERE .* AND u\.status = 'PENDING'$/);
  assert.equal(typeof migration.up, "function");
  assert.equal(typeof migration.down, "function");
});

/* --------------------------------------------------------- plan clamp */

/* The plan as the guard sees it: the ADMIN role_features row for the plan,
   already peeled to the module map. Reports on, recording off, whisper
   spelled the old way, plus a non-boolean setting that must survive. */
const PLAN = {
  account_setting: { access: { USER: { IS_SHOW: true, action: { view: true, add: true, edit: true, delete: false } } } },
  reports: { action: { call: true, sms: true, call_recording_listen: false } },
  monitoring_features: { IS_SHOW: true, action: { listen: true, wishper: true, barge: false } },
  phone_system: { access: { QUEUE: true, IVR: false }, limits: { max_queues: 3, note: "seeded" } },
};

test("clamp: a leaf the plan allows is kept, and a false request stays false", () => {
  const r = pt.clampTreeToPlan(
    { account_setting: { access: { USER: { IS_SHOW: true, action: { view: true, add: false, edit: true } } } }, reports: { action: { call: true } } },
    PLAN,
  );
  assert.deepEqual(r.tree, {
    account_setting: { access: { USER: { IS_SHOW: true, action: { view: true, add: false, edit: true } } } },
    reports: { action: { call: true } },
  });
  assert.deepEqual(r.dropped, []);
  /* The MySQL shapes readPermission accepts count as true in both trees. */
  assert.deepEqual(pt.clampTreeToPlan({ a: { x: 1, y: "true" } }, { a: { x: "1", y: true } }).dropped, []);
});

test("clamp: a leaf true in the request but false or missing in the plan is set false and reported by path", () => {
  const r = pt.clampTreeToPlan(
    {
      account_setting: { access: { USER: { action: { delete: true } }, SITE: { IS_SHOW: true, action: { add: true } } } },
      reports: { action: { call_recording_listen: true, sms: true } },
      billing: { access: { PLAN: { IS_SHOW: true } } },
    },
    PLAN,
  );
  assert.deepEqual(r.tree, {
    account_setting: { access: { USER: { action: { delete: false } }, SITE: { IS_SHOW: false, action: { add: false } } } },
    reports: { action: { call_recording_listen: false, sms: true } },
    billing: { access: { PLAN: { IS_SHOW: false } } },
  });
  assert.deepEqual(r.dropped, [
    "account_setting.access.USER.action.delete",
    "account_setting.access.SITE.IS_SHOW",
    "account_setting.access.SITE.action.add",
    "reports.action.call_recording_listen",
    "billing.access.PLAN.IS_SHOW",
  ]);
  /* Every reported path really reads false afterwards, and nothing else moved. */
  for (const key of r.dropped) assert.equal(pt.readPermission(r.tree, key), false, key);
  assert.equal(pt.readPermission(r.tree, "reports.action.sms"), true);
  /* No plan at all: fail closed, everything true is reported. */
  const none = pt.clampTreeToPlan({ reports: { action: { call: true, sms: false } } }, {});
  assert.deepEqual(none.tree, { reports: { action: { call: false, sms: false } } });
  assert.deepEqual(none.dropped, ["reports.action.call"]);
  assert.deepEqual(pt.clampTreeToPlan({ reports: { action: { call: true } } }, null).dropped, ["reports.action.call"]);
});

test("clamp: nested structure and non-boolean values are preserved; the wrapper is peeled before the walk", () => {
  const requested = {
    phone_system: { access: { QUEUE: true, IVR: false }, limits: { max_queues: 3, note: "custom" }, tags: ["a", "b"] },
    monitoring_features: { IS_SHOW: true, action: { listen: true, whisper: true, barge: false } },
    empty: {},
  };
  const r = pt.clampTreeToPlan(requested, PLAN);
  assert.deepEqual(r.tree, {
    phone_system: { access: { QUEUE: true, IVR: false }, limits: { max_queues: 3, note: "custom" }, tags: ["a", "b"] },
    /* "whisper" is answered by the plan's older "wishper" spelling. */
    monitoring_features: { IS_SHOW: true, action: { listen: true, whisper: true, barge: false } },
    empty: {},
  });
  assert.deepEqual(r.dropped, []);
  /* The input is not mutated. */
  assert.equal(requested.phone_system.access.QUEUE, true);
  /* What the website posts ({ plan_features: ... }) and what the company row
     holds ({ plan_features: { plan_features: ... } }) both peel to the same map,
     and unwrapPlanFeatures still does what it did. */
  assert.deepEqual(pt.peelPlanFeatures({ plan_features: { plan_features: PLAN } }), PLAN);
  assert.deepEqual(pt.peelPlanFeatures(JSON.stringify({ plan_features: PLAN })), PLAN);
  assert.equal(pt.unwrapPlanFeatures({ plan_features: PLAN }).monitoring_features.action.whisper, true);
  const viaWrapper = pt.clampTreeToPlan(
    pt.peelPlanFeatures({ plan_features: { reports: { action: { call: true, call_recording_listen: true } } } }),
    pt.unwrapPlanFeatures({ plan_features: { plan_features: PLAN } }),
  );
  assert.deepEqual(viaWrapper.dropped, ["reports.action.call_recording_listen"]);
});

/* ---------------------------------------------------------------- rule S */

const wd = loadTs("src/constants/workdayPermissions.ts");
const seed = require(path.join(root, "migrations/20260909200000-add-supervisor-system-role.js"));
const cleanup = require(path.join(root, "migrations/20260909201000-group-admins-without-groups-become-agents.js"));
const supervisor = person("sup", "SUPERVISOR");

test("S: SUPERVISOR is a system role key, and is not an administrator", () => {
  assert.ok(g.SYSTEM_ROLE_KEYS.includes("SUPERVISOR"));
  assert.equal(g.normaliseSystemRole(" supervisor "), "SUPERVISOR");
  assert.equal(g.isAdminRole("SUPERVISOR"), false);
  assert.equal(g.isSupervisorRole("SUPERVISOR"), true);
  assert.equal(g.isOwnerRole("SUPERVISOR"), false);
  assert.deepEqual([...g.ADMIN_ROLES], ["ADMIN", "MANAGER", "SUB-ADMIN"]);
});

test("S: a supervisor changes nobody's role, edits nobody, removes nobody, manages nothing", () => {
  assert.equal(g.decideRoleChange({ caller: supervisor, target: agent, requested: want("MANAGER") }).message, g.MESSAGES.NOT_ADMIN_ROLE);
  assert.equal(g.decideRoleChange({ caller: supervisor, target: agent, requested: want("AGENT") }).message, g.MESSAGES.NOT_ADMIN_ROLE);
  assert.equal(g.decidePersonEdit({ caller: supervisor, target: agent }).message, g.MESSAGES.NOT_ADMIN_EDIT);
  assert.equal(g.decidePersonDelete({ caller: supervisor, target: agent }).message, g.MESSAGES.NOT_ADMIN_DELETE);
  assert.equal(g.decidePersonSuspend({ caller: supervisor, target: agent }).message, g.MESSAGES.NOT_ADMIN_SUSPEND);
  assert.equal(g.decideAdminAction({ caller: supervisor }).message, g.MESSAGES.NOT_ADMIN_MANAGE);
  assert.equal(g.decideNewMemberRole({ caller: supervisor, requested: want("AGENT") }).message, g.MESSAGES.NOT_ADMIN_MANAGE);
  /* Their own record: the self rule, as for everybody. */
  assert.deepEqual(g.decidePersonEdit({ caller: supervisor, target: supervisor }), { ok: true, apply: true });
  assert.deepEqual(g.decideRoleChange({ caller: supervisor, target: supervisor, requested: want("SUPERVISOR") }), { ok: true, apply: false });
});

test("S: anyone who may add or re-role people may make a SUPERVISOR; a PENDING target still waits", () => {
  for (const caller of [owner, manager, subAdmin]) {
    assert.deepEqual(g.decideNewMemberRole({ caller, requested: want("SUPERVISOR") }), { ok: true, apply: true }, caller.uuid);
    assert.deepEqual(g.decideRoleChange({ caller, target: agent, requested: want("SUPERVISOR") }), { ok: true, apply: true }, caller.uuid);
  }
  assert.equal(g.decideRoleChange({ caller: owner, target: invited, requested: want("SUPERVISOR") }).message, g.MESSAGES.PENDING_TARGET);
  /* And a supervisor can be re-roled by an admin like any non-owner. */
  assert.deepEqual(g.decideRoleChange({ caller: subAdmin, target: supervisor, requested: want("AGENT") }), { ok: true, apply: true });
});

test("S: effectiveScope for a SUPERVISOR is the groups they are a MEMBER of; stored keys and managed groups are ignored", () => {
  const effS = (stored, members) => sc.effectiveScope({ role: "SUPERVISOR", stored, site_uuid: SITE, managed_group_uuids: [G2], member_group_uuids: members });
  assert.deepEqual(effS(null, [G1]), { scope: groups([G1]), source: "role-default" });
  assert.deepEqual(effS(storedCompany, [G1]), { scope: groups([G1]), source: "role-default" });
  assert.deepEqual(effS(storedLocation, [G1]), { scope: groups([G1]), source: "role-default" });
  assert.deepEqual(effS(storedGroup, [G2]), { scope: groups([G2]), source: "role-default" });
  /* In no group: nobody but themselves. */
  assert.deepEqual(effS(null, []), { scope: groups([]), source: "role-default" });
  assert.deepEqual(effS(null, undefined), { scope: groups([]), source: "role-default" });
  assert.equal(sc.decideScopeAccess({ callerRole: "SUPERVISOR", callerUuid: "sup", scope: effS(null, []).scope, target: member, action: { key: "duty.others" } }).reason, "empty_scope");
  /* The service asks for memberships only for a supervisor. */
  assert.equal(sc.defaultsToMemberGroups("SUPERVISOR"), true);
  for (const role of ["ADMIN", "MANAGER", "SUB-ADMIN", "AGENT", null]) assert.equal(sc.defaultsToMemberGroups(role), false, String(role));
  assert.equal(sc.defaultsToManagedGroups("SUPERVISOR", null), false);
  /* Older callers that pass no member list are unchanged for every other role. */
  assert.deepEqual(eff("SUB-ADMIN", null, SITE, [G1]), { scope: groups([G1]), source: "role-default" });
});

const asSupervisor = (action, target = member) =>
  sc.decideScopeAccess({ callerRole: "SUPERVISOR", callerUuid: "sup", scope: groupScope, target, action });

test("S: a supervisor is refused every identity key, as a group admin is", () => {
  for (const key of IDENTITY_KEYS) {
    const r = asSupervisor({ key });
    assert.equal(r.ok, false, key);
    assert.equal(r.reason, "group_identity", key);
    assert.equal(r.message, sc.SCOPE_DENY_MESSAGES.group_identity, key);
  }
  const bulk = asSupervisor({ key: `${PEOPLE}.edit`, body: { role_uuid: "33333333-3333-4333-8333-333333333333", users: ["t1"] } });
  assert.equal(bulk.reason, "group_identity");
});

test("S: a supervisor is refused the people edit key even without identity fields, with the plain sentence", () => {
  const r = asSupervisor({ key: `${PEOPLE}.edit`, body: { settings: "{}", job_title: "Lead", call_forwarding: {} } });
  assert.deepEqual(r, { ok: false, reason: "supervisor_configure", message: sc.SCOPE_DENY_MESSAGES.supervisor_configure });
  assert.equal(
    sc.SCOPE_DENY_MESSAGES.supervisor_configure,
    "A supervisor watches and helps the people in their groups. Changing a person's settings needs a group or location admin.",
  );
  /* The same body passes for a group admin (rule D unchanged). */
  assert.deepEqual(asGroupAdmin({ key: `${PEOPLE}.edit`, body: { settings: "{}", job_title: "Lead" } }), { ok: true, reason: "group" });
  /* Refused before membership is read, and whatever scope a pure caller passes. */
  assert.equal(asSupervisor({ key: `${PEOPLE}.edit`, body: {} }, { uuid: "t9", group_uuids: [] }).reason, "supervisor_configure");
  assert.equal(sc.decideScopeAccess({ callerRole: "SUPERVISOR", callerUuid: "sup", scope: null, target: member, action: { key: `${PEOPLE}.edit` } }).reason, "supervisor_configure");
  assert.equal(sc.decideScopeAccess({ callerRole: "SUPERVISOR", callerUuid: "sup", scope: null, target: member, action: { key: `${PEOPLE}.delete` } }).reason, "group_identity");
  assert.deepEqual([...sc.SUPERVISOR_CONFIGURE_KEYS], [`${PEOPLE}.edit`]);
});

test("S: what is left to a supervisor is membership and duty on members of their own groups", () => {
  assert.deepEqual(asSupervisor({ key: "duty.others", body: { user_uuid: "t1", status: "on_break" } }), { ok: true, reason: "group" });
  assert.deepEqual(asSupervisor(undefined), { ok: true, reason: "group" });
  const outsider = { uuid: "t2", site_uuid: SITE, group_uuids: [G2] };
  assert.equal(asSupervisor({ key: "duty.others" }, outsider).reason, "outside_group");
  assert.equal(asSupervisor({ key: "duty.others" }, { uuid: "t3", group_uuids: [] }).reason, "no_group");
  /* Themselves: never scoped. */
  assert.deepEqual(sc.decideScopeAccess({ callerRole: "SUPERVISOR", callerUuid: "t1", scope: groupScope, target: member, action: { key: `${PEOPLE}.edit` } }), { ok: true, reason: "self" });
  /* The list filter is the group one: members of their groups plus themselves. */
  const M1 = "77777777-7777-4777-8777-777777777777";
  const M2 = "88888888-8888-4888-8888-888888888888";
  const SUP = "99999999-9999-4999-8999-999999999999";
  assert.deepEqual(sc.scopeFilter({ callerRole: "SUPERVISOR", callerUuid: SUP, scope: groupScope, groupMemberUuids: [M1, M2] }), { kind: "users", user_uuids: [M1, M2, SUP] });
});

test("S: nobody writes a scope on a supervisor, and a supervisor writes nobody's", () => {
  for (const level of ["company", "location", "group", undefined]) {
    const r = sc.decideScopeChange({ caller: owner, target: supervisor, level });
    assert.deepEqual(r, { ok: false, status: 403, message: sc.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET }, String(level));
  }
  assert.equal(sc.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET, "A supervisor reaches the groups they belong to. Their scope is not set by hand.");
  const regional = person("m", "MANAGER", { scope: storedCompany });
  assert.equal(sc.decideScopeChange({ caller: regional, target: supervisor, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET);
  assert.equal(sc.decideScopeChange({ caller: supervisor, target: subAdmin, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.NOT_ALLOWED);
  assert.equal(sc.decideScopeChange({ caller: supervisor, target: supervisor, level: "group" }).message, sc.SCOPE_CHANGE_MESSAGES.OWN_SCOPE);
  for (const level of ["company", "location", "group"]) assert.equal(sc.levelFitsRole("SUPERVISOR", level), sc.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET, level);
  const v = sc.checkScopeValue({ level: "group", group_uuids: [G1] }, { locations: [SITE], groups: [G1] }, "SUPERVISOR");
  assert.equal(v.scope, null);
  assert.deepEqual(v.problems, [{ field: "level", message: sc.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET }]);
});

test("S: the SUPERVISOR role reads the SUPERVISOR column; admins still do too", () => {
  assert.equal(wd.workdayColumnForRole("SUPERVISOR"), "SUPERVISOR");
  assert.equal(wd.workdayColumnForRole("supervisor"), "SUPERVISOR");
  assert.equal(wd.workdayColumnForRole("MANAGER"), "SUPERVISOR");
  assert.equal(wd.workdayColumnForRole("SUB-ADMIN"), "SUPERVISOR");
  assert.equal(wd.workdayColumnForRole("ADMIN"), "ADMIN");
  assert.equal(wd.workdayColumnForRole("AGENT"), "AGENT");
  assert.equal(wd.isSupervisorRole("SUPERVISOR"), true);
  assert.equal(wd.isSupervisorRole("SUB-ADMIN"), false);
});

test("S: duty.others for a SUPERVISOR depends on the company switch, which ships off", () => {
  const off = wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others" });
  assert.deepEqual(off, { ok: false, reason: "switch_off", message: wd.WORKDAY_REFUSALS.switch_off });
  assert.equal(
    wd.WORKDAY_REFUSALS.switch_off,
    "Supervisors may not change other people's duty here yet. The account owner can switch it on under Company Rules.",
  );
  assert.equal(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: false }).reason, "switch_off");
  /* A ticked tree box does not open what the company has not switched on. */
  assert.equal(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", tree: true }).reason, "switch_off");
  /* Switched on: the column (or the tree) decides as for any supervisor-column role. */
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: true }), { ok: true, reason: "default" });
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: true, tree: true }), { ok: true, reason: "tree" });
  assert.equal(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: true, tree: false }).reason, "tree");
  /* Admins are not gated by the switch. */
  for (const role of ["MANAGER", "SUB-ADMIN"]) {
    assert.deepEqual(wd.resolveWorkdayPermission({ role, key: "duty.others" }), { ok: true, reason: "default" }, role);
  }
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "ADMIN", key: "duty.others" }), { ok: true, reason: "owner" });
  /* An agent is refused for the old reason, not the switch. */
  assert.equal(wd.resolveWorkdayPermission({ role: "AGENT", key: "duty.others", supervisorMayChangeDuty: true }).reason, "default");
  /* The switch gates only duty.others: reports and own duty are untouched. */
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "reports.agents.view" }), { ok: true, reason: "default" });
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "reports.agents.export" }), { ok: true, reason: "default" });
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.own" }), { ok: true, reason: "default" });
  assert.equal(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.lock" }).reason, "default");
  assert.equal(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.lock" }).ok, false);
  /* The lock still only reads the AGENT column. */
  assert.deepEqual(wd.resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.own", lockOwnStatus: true }), { ok: true, reason: "default" });
});

test("S: the switch is read from duty_policy like the lock, in the shapes MySQL hands back", () => {
  assert.equal(wd.SUPERVISOR_DUTY_SWITCH_KEY, "supervisor_may_change_duty");
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: true } }), true);
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: 1 } }), true);
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: "true" } }), true);
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: false } }), false);
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: { lock_own_status: true } }), false);
  assert.equal(wd.readSupervisorDutySwitch({ duty_policy: {} }), false);
  assert.equal(wd.readSupervisorDutySwitch({}), false);
  assert.equal(wd.readSupervisorDutySwitch(null), false);
  /* The lock reader is unchanged. */
  assert.equal(wd.readDutyLock({ duty_policy: { lock_own_status: "1", supervisor_may_change_duty: true } }), true);
  assert.equal(wd.readDutyLock({ duty_policy: { supervisor_may_change_duty: true } }), false);
});

/* ------------------------------------------------------------ seed */

test("seed: the SUPERVISOR tree is the AGENT tree plus the boxes, in either shape, and is stable", () => {
  assert.match(seed.SUPERVISOR_ROLE_UUID, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(seed.NAME, "SUPERVISOR");
  assert.equal(seed.DESCRIPTION, "Watches and helps the people in their groups. Configures nothing.");

  /* Nested (interfaces/IPlan.ts FeatureFlags) shape. */
  const nested = {
    plan_features: {
      account_setting: { access: { USER: { IS_SHOW: true, action: { view: true, add: false, edit: false, delete: false } } } },
      reports: {
        access: {
          CALL_LOG: { IS_SHOW: false, action: { call: false, sms: false, call_recording_listen: false }, call_report_permission: { all: false, himself: true, team: false } },
          SMS_LOG: { IS_SHOW: false, sms_report_permission: { all: false } },
        },
      },
    },
  };
  const before = JSON.stringify(nested);
  const n = seed.withSupervisorBoxes(nested);
  assert.equal(JSON.stringify(nested), before, "input is not mutated");
  const pf = n.permission.plan_features;
  assert.deepEqual(pf.account_setting, nested.plan_features.account_setting, "other modules untouched");
  assert.equal(pf.reports.access.CALL_LOG.IS_SHOW, true);
  assert.equal(pf.reports.access.CALL_LOG.action.call, true);
  assert.equal(pf.reports.access.CALL_LOG.action.sms, true);
  assert.equal(pf.reports.access.CALL_LOG.action.call_recording_listen, false, "listening is not a view box");
  assert.equal(pf.reports.access.CALL_LOG.call_report_permission.team, true);
  assert.equal(pf.reports.access.CALL_LOG.call_report_permission.all, false, "company-wide stays with admins");
  assert.equal(pf.reports.access.SMS_LOG.IS_SHOW, true);
  assert.equal("IS_SHOW" in pf.reports, false, "a leaf the tree lacks is not invented");
  assert.deepEqual(pf.agent_workday, { action: { duty_others: true, reports_agents_view: true, reports_agents_export: true } });
  assert.deepEqual(n.absent, ["reports.IS_SHOW", "reports.action.view", "reports.action.call", "reports.action.sms", "reports.call_report_permission.team"]);

  /* Flat (website router) shape, double-wrapped as company trees are. */
  const flat = { plan_features: { plan_features: { reports: { IS_SHOW: false, action: { call: false, sms: false, call_recording_listen: true } }, agent_workday: { action: { duty_own: true, duty_others: false } } } } };
  const f = seed.withSupervisorBoxes(flat).permission.plan_features.plan_features;
  assert.deepEqual(f.reports, { IS_SHOW: true, action: { call: true, sms: true, call_recording_listen: true } });
  assert.deepEqual(f.agent_workday, { action: { duty_own: true, duty_others: true, reports_agents_view: true, reports_agents_export: true } });

  /* Applying it to its own output changes nothing. */
  const twice = seed.withSupervisorBoxes(n.permission).permission;
  assert.deepEqual(twice, n.permission);

  /* No tree at all (roles.permission NULL) -> a wrapped tree with only the workday boxes. */
  assert.deepEqual(seed.withSupervisorBoxes(null).permission, { plan_features: { agent_workday: { action: { duty_others: true, reports_agents_view: true, reports_agents_export: true } } } });
  assert.deepEqual(seed.withSupervisorBoxes(seed.parseTree('{"plan_features":{"reports":{"IS_SHOW":false}}}')).permission.plan_features.reports, { IS_SHOW: true });
  assert.equal(seed.parseTree("not json"), null);
  assert.equal(typeof seed.up, "function");
  assert.equal(typeof seed.down, "function");
});

/* ------------------------------------------------------------ cleanup */

test("cleanup: a group admin is kept when a scope is stored or they manage a group; otherwise demoted", () => {
  const managers = cleanup.managerUuidsFrom([
    { manager: '{"user_uuid":"m1"}' },
    { manager: { user_uuid: "m2" } },
    { manager: null },
    { manager: "" },
    { manager: '"m3"' },
    { manager: "not json m4" },
  ]);
  assert.deepEqual([...managers].sort(), ["m1", "m2", "m3", "not json m4"]);

  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: null }, managers), { action: "demote" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: "{}" }, managers), { action: "demote" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: '{"admin_scope":null}' }, managers), { action: "demote" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: '{"admin_scope":{}}' }, managers), { action: "demote" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: '{"admin_scope":{"level":"group","group_uuids":[]}}' }, managers), { action: "keep", reason: "stored admin_scope" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: { admin_scope: { level: "company" } } }, managers), { action: "keep", reason: "stored admin_scope" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "u1", settings: { admin_scope: '{"level":"nonsense"}' } }, managers), { action: "keep", reason: "stored admin_scope" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "m1", settings: null }, managers), { action: "keep", reason: "manages a group" });
  assert.deepEqual(cleanup.decideCandidate({ uuid: "m2", settings: "broken json" }, managers), { action: "keep", reason: "manages a group" });
  assert.equal(cleanup.hasStoredScope("broken json"), false);

  assert.equal(cleanup.safeDbName("tenant_abc123"), true);
  assert.equal(cleanup.safeDbName("tenant`; DROP"), false);
  assert.equal(cleanup.safeDbName(""), false);
  assert.equal(cleanup.MIGRATION, "20260909201000-group-admins-without-groups-become-agents");
  assert.equal(cleanup.UNDO_TABLE, "role_migration_undo");
  assert.equal(typeof cleanup.up, "function");
  assert.equal(typeof cleanup.down, "function");
});
