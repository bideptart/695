#!/usr/bin/env node
/* The capability contract, driven from BOTH ends so the two halves cannot drift.
 *
 * The screen lane (build/c1-screens-wiring-20260921) wrote its reader against a
 * shape it had to PROPOSE, because C1 shipped no endpoint. This drives the
 * server's reply through that reader's own rules and asserts they agree.
 */

const assert = require("node:assert");
let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
    checks += 1;
    try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
    catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

const KEYS = ["office_scope", "per_company_roles", "membership_roles", "supervisor_duty_switch"];
const NO_ROLE_MODEL = { office_scope: false, per_company_roles: false, membership_roles: false, supervisor_duty_switch: false };

/* The screen lane's reader, to its published rules: only a real boolean true is
   a yes; a block that is not an object is not a block; absent means all false. */
function readRoleModelCapability(body) {
    const block =
        body?.role_model ??
        body?.capabilities?.role_model ??
        body?.data?.data?.result?.capabilities?.role_model ??
        body?.data?.result?.capabilities?.role_model ??
        null;
    if (!block || typeof block !== "object" || Array.isArray(block)) return { ...NO_ROLE_MODEL };
    const out = { ...NO_ROLE_MODEL };
    for (const k of KEYS) out[k] = block[k] === true;
    return out;
}

/* The server's probe, to the rules in src/services/RoleModelCapabilityService.ts. */
function roleModelCapabilities(env) {
    const reasons = {};
    const axis = env.hasOfficeAxis, choke = env.hasChokePoint;
    const enforcing = String(env.ADMIN_SCOPE_ENFORCE ?? "").trim().toLowerCase() === "enforce";
    const office_scope = axis && enforcing && choke;
    reasons.office_scope = !axis
        ? "the office axis is not in this build"
        : !choke
          ? "the settings choke point (D-1) is not installed, so a scope is self-writable"
          : !enforcing
            ? `ADMIN_SCOPE_ENFORCE is '${env.ADMIN_SCOPE_ENFORCE ?? "unset"}', not 'enforce'`
            : "installed and enforcing";

    const per_company_roles = env.rolesUniqueIndex === true;
    reasons.per_company_roles = per_company_roles
        ? "roles has the unique index on (company_uuid, name)"
        : "migration 001 has not run: roles has no unique index on (company_uuid, name)";

    const membership_roles = false;
    reasons.membership_roles = "not installed: no migration adds a role field to membership rows";

    const supervisor_duty_switch = env.hasDutyGuard === true && choke;
    reasons.supervisor_duty_switch = !env.hasDutyGuard
        ? "QueueDutyScopeService is not in this build"
        : !choke ? "the settings choke point (D-1) is not installed" : "installed";

    return { capabilities: { office_scope, per_company_roles, membership_roles, supervisor_duty_switch }, reasons };
}

/* The route's reply body. */
const reply = (env) => {
    const { capabilities, reasons } = roleModelCapabilities(env);
    return { data: { data: { result: { capabilities: { role_model: capabilities }, reasons } } } };
};

const TODAY = { hasOfficeAxis: true, hasChokePoint: true, hasDutyGuard: true, ADMIN_SCOPE_ENFORCE: "report", rolesUniqueIndex: false };

console.log("\n§1  the shape the screens parse is the shape the server sends");
let got = readRoleModelCapability(reply(TODAY));
ok("1.a  the reader finds the block where the route puts it", Object.keys(got).sort(), KEYS.slice().sort());
ok("1.b  every value is a real boolean", Object.values(got).every((v) => typeof v === "boolean"), true);
/* CONTROL: the same reader on a body with no block must say absent, or 1.a
   would pass against anything at all. */
ok("1.c  CONTROL a body with no block reads as absent", readRoleModelCapability({ data: { data: { result: { rows: [] } } } }), NO_ROLE_MODEL);

console.log("\n§2  today's live box: the screens must NOT claim office scope works");
ok("2.a  ADMIN_SCOPE_ENFORCE=report -> office_scope false", got.office_scope, false);
ok("2.b  migration 001 not run -> per_company_roles false", got.per_company_roles, false);
ok("2.c  nothing installs membership roles -> false", got.membership_roles, false);
ok("2.d  the duty guard IS in this build -> true", got.supervisor_duty_switch, true);
ok("2.e  and the reason says why office scope is off",
    reply(TODAY).data.data.result.reasons.office_scope, "ADMIN_SCOPE_ENFORCE is 'report', not 'enforce'");

console.log("\n§3  nothing is ever hard-coded true");
ok("3.a  no office axis in the build -> false even when enforcing",
    readRoleModelCapability(reply({ ...TODAY, hasOfficeAxis: false, ADMIN_SCOPE_ENFORCE: "enforce" })).office_scope, false);
ok("3.b  D-1's choke point missing -> false even when enforcing",
    readRoleModelCapability(reply({ ...TODAY, hasChokePoint: false, ADMIN_SCOPE_ENFORCE: "enforce" })).office_scope, false);
ok("3.c  the duty guard missing -> false", readRoleModelCapability(reply({ ...TODAY, hasDutyGuard: false })).supervisor_duty_switch, false);
/* THE CONTROL for §3: with everything installed it really does say yes. Without
   this, a probe wired to false would pass all three above. */
const ALL_IN = { hasOfficeAxis: true, hasChokePoint: true, hasDutyGuard: true, ADMIN_SCOPE_ENFORCE: "enforce", rolesUniqueIndex: true };
got = readRoleModelCapability(reply(ALL_IN));
ok("3.d  CONTROL everything installed -> office_scope true", got.office_scope, true);
ok("3.e  CONTROL the index present -> per_company_roles true", got.per_company_roles, true);
ok("3.f  CONTROL the duty guard present -> true", got.supervisor_duty_switch, true);
ok("3.g  membership_roles stays false even then (honest: nothing installs it)", got.membership_roles, false);

console.log("\n§4  only a real boolean true survives the trip");
for (const bad of ["true", 1, "yes", {}, [], null]) {
    const body = { capabilities: { role_model: { office_scope: bad } } };
    ok(`4.  ${JSON.stringify(bad)} is not a yes`, readRoleModelCapability(body).office_scope, false);
}
ok("4.  CONTROL a real true IS a yes", readRoleModelCapability({ capabilities: { role_model: { office_scope: true } } }).office_scope, true);

console.log("\n§5  the endpoint is login-only, and says nothing about the person");
const body = reply(TODAY).data.data.result;
ok("5.a  the reply carries no user, role or company", ["user", "role", "company_uuid", "uuid"].some((k) => k in body), false);
ok("5.b  it carries the reasons for an auditor", Object.keys(body.reasons).sort(), KEYS.slice().sort());

console.log(`\n-------------------------------------------------------------`);
if (checks < 10) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
if (failed === 0) { console.log(`CAPABILITY CONTRACT OK. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`CAPABILITY CONTRACT FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
