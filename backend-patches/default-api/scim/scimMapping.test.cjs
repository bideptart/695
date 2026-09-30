const { test } = require("node:test"); const assert = require("node:assert/strict");
const M = require("./scimMapping");
test("a row becomes a SCIM user and back", () => {
  const u = M.toScimUser({ uuid: "u1", first_name: "Test", last_name: "User1", email: "t1@x.com", status: "ACTIVE", role: "AGENT", extension: 5541, created_at: "2026-09-03T10:00:00Z" }, "https://api2/scim/v2");
  assert.equal(u.userName, "t1@x.com"); assert.equal(u.active, true); assert.equal(u.name.familyName, "User1"); assert.equal(u.phoneNumbers[0].value, "5541"); assert.equal(u.meta.location, "https://api2/scim/v2/Users/u1");
  assert.equal(M.toScimUser({ status: "SUSPENDED" }).active, false);
  const r = M.fromScimUser({ userName: "New@X.com", name: { givenName: "New", familyName: "Person" }, active: true, roles: [{ value: "supervisor" }], externalId: "okta-1" });
  assert.deepEqual(r, { email: "new@x.com", first_name: "New", last_name: "Person", active: true, role: "SUPERVISOR", externalId: "okta-1" });
  assert.equal(M.fromScimUser({ userName: "a@b.c" }).first_name, "a");
  assert.equal(M.fromScimUser({ userName: "a@b.c", roles: [{ value: "ADMIN" }] }).role, undefined, "the owner role can never be provisioned");
});
test("filters and patch operations", () => {
  assert.deepEqual(M.parseFilter('userName eq "t1@x.com"'), { attr: "email", value: "t1@x.com" });
  assert.deepEqual(M.parseFilter('emails.value eq "t1@x.com"'), { attr: "email", value: "t1@x.com" });
  assert.deepEqual(M.parseFilter('externalId eq "okta-1"'), { attr: "externalId", value: "okta-1" });
  assert.equal(M.parseFilter('displayName co "x"'), null);
  const p = M.applyPatchOps([{ op: "Replace", path: "active", value: "False" }, { op: "replace", path: "name.givenName", value: "Renamed" }, { op: "add", value: { externalId: "e9" } }, { op: "remove", path: "phoneNumbers" }, { op: "replace", path: 'emails[type eq "work"].value', value: "R@x.com" }]);
  assert.deepEqual(p, { active: false, first_name: "Renamed", externalId: "e9", email: "r@x.com" });
});
test("tokens and errors", () => {
  assert.deepEqual(M.parseToken("D3E6C538-8A0C-4AFD-A17B-579C279AE5F2.abcdefghijklmnopqrstuvwxyz012345"), { companyUuid: "d3e6c538-8a0c-4afd-a17b-579c279ae5f2", secret: "abcdefghijklmnopqrstuvwxyz012345" });
  assert.equal(M.parseToken("short.token"), null);
  assert.equal(M.errorBody(409, "x", "uniqueness").scimType, "uniqueness");
  assert.equal(M.listResponse([{ uuid: "a" }], 7, 3).totalResults, 7);
});
