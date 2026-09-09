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
