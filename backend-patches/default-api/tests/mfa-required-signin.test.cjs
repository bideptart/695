/* Unit tests for the MFA helpers in patch_auth_mfa_required_signin.py.
 *
 * The helper block is lifted out of the patch script itself (so the tests run
 * the exact text that lands in production) and evaluated with stubbed models:
 * Otp_1.sequelize.query, User_1, Role_1, Company_1 and require("../models/CustomRole").
 *
 *   node backend-patches/default-api/tests/mfa-required-signin.test.cjs
 */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const patchFile = path.join(__dirname, "..", "patch_auth_mfa_required_signin.py");
const py = fs.readFileSync(patchFile, "utf8");
const helpers = py.slice(py.indexOf("HELPERS = r'''") + "HELPERS = r'''".length, py.indexOf("'''\n\nREPLACEMENTS"));

const __awaiter = function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};

/* One fresh sandbox per scenario so the 30 s rule cache never leaks between tests. */
function load(world) {
    const logs = [];
    const hits = { n: 0 };
    const sequelize = {
        query: async (sql) => {
            hits.n += 1;
            if (world.dbError) throw new Error(world.dbError);
            const db = (sql.match(/FROM `([^`]+)`\./) || [])[1];
            const w = (world.byDb && world.byDb[db]) || world;
            if (/`company_settings`/.test(sql)) {
                if (w.noTable) throw new Error("ER_NO_SUCH_TABLE: Table 'x.company_settings' doesn't exist");
                return [w.sectionRow ? [{ settings: w.sectionRow }] : []];
            }
            if (/`user_template`/.test(sql)) return [w.templateRow ? [{ settings: w.templateRow }] : []];
            throw new Error("unexpected sql " + sql);
        },
    };
    const users = world.users || [];
    const ctx = {
        console: { warn: (m) => logs.push(m), error: (m) => logs.push(m), log: () => {} },
        require: (name) => {
            if (name === "../models/CustomRole") {
                return { default: { findOne: async ({ where }) => (world.customRoles || {})[where.uuid] ? { name: (world.customRoles || {})[where.uuid] } : null } };
            }
            throw new Error("unexpected require " + name);
        },
        __awaiter,
        Map,
        Otp_1: { default: { sequelize } },
        Company_1: { default: { findOne: async ({ where }) => (world.companies || {})[where.uuid] ? { uuid: where.uuid, db_name: world.companies[where.uuid] } : null } },
        User_1: {
            default: {
                findAll: async ({ where }) => users.filter((u) => u.email === where.email),
                findOne: async ({ where }) => users.find((u) => u.uuid === where.uuid) || null,
            },
        },
        Role_1: { default: { findOne: async ({ where }) => (world.roles || {})[where.uuid] ? { name: world.roles[where.uuid] } : null } },
    };
    vm.createContext(ctx);
    vm.runInContext(helpers + "\nthis.api = { mfaSecondFactorSkipAllowed, mfaSkipAllowedForEmail, mfaIsAdmin, mfaLoadCompanySecurity };", ctx);
    return { api: ctx.api, logs, hits };
}

const section = (mfa) => JSON.stringify({ version: 1, mfa, idle_timeout: { enabled: false }, sso: { enabled: false } });
const agent = { uuid: "u-agent", company_uuid: "c1", role: "AGENT", role_uuid: "r-agent", custom_role_uuid: null, email: "a@x.com" };
const admin = { uuid: "u-admin", company_uuid: "c1", role: "ADMIN", role_uuid: "r-admin", custom_role_uuid: null, email: "b@x.com" };
const base = { companies: { c1: "mcm_1" }, roles: { "r-agent": "AGENT", "r-admin": "ADMIN", "r-billing": "Billing Admin" } };

test("rule not set: skip allowed (today's behaviour)", async () => {
    const { api } = load({ ...base, sectionRow: null, templateRow: null });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), true);
});

test("rule off: skip allowed", async () => {
    const { api } = load({ ...base, sectionRow: section({ required: false, exempt_user_uuids: [] }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), true);
});

test("rule on, not exempt: refused with a log line", async () => {
    const { api, logs } = load({ ...base, sectionRow: section({ required: true, exempt_user_uuids: [] }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), false);
    assert.ok(logs.some((l) => /\[MFA_REQUIRED\] second factor kept at=login user=u-agent/.test(l)));
});

test("rule on, exempt agent: skip allowed", async () => {
    const { api } = load({ ...base, sectionRow: section({ required: true, exempt_user_uuids: ["u-agent"] }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), true);
});

test("rule on, exempt ADMIN: ignored, refused, logged", async () => {
    const { api, logs } = load({ ...base, sectionRow: section({ required: true, exempt_user_uuids: ["u-admin"] }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(admin, "login"), false);
    assert.ok(logs.some((l) => /exemption ignored, admin cannot be exempted at=login user=u-admin role=ADMIN/.test(l)));
});

test("rule on, exempt SUB-ADMIN / SUPER-ADMIN by role string: refused", async () => {
    for (const role of ["SUB-ADMIN", "SUPER-ADMIN", "superadmin"]) {
        const { api } = load({ ...base, sectionRow: section({ required: true, exempt_user_uuids: ["u-x"] }) });
        assert.equal(await api.mfaSecondFactorSkipAllowed({ uuid: "u-x", company_uuid: "c1", role, role_uuid: null, custom_role_uuid: null }, "login"), false, role);
    }
});

test("rule on, exempt person whose custom role is named 'Billing Admin': refused", async () => {
    const world = { ...base, customRoles: { "cr-1": "Billing Admin" }, sectionRow: section({ required: true, exempt_user_uuids: ["u-m"] }) };
    const { api, logs } = load(world);
    const manager = { uuid: "u-m", company_uuid: "c1", role: "MANAGER", role_uuid: "r-agent", custom_role_uuid: "cr-1" };
    assert.equal(await api.mfaSecondFactorSkipAllowed(manager, "login"), false);
    assert.ok(logs.some((l) => /exemption ignored/.test(l)));
});

test("rule on, exempt MANAGER whose roles carry no ADMIN: allowed", async () => {
    const world = { ...base, customRoles: { "cr-2": "Team lead" }, sectionRow: section({ required: true, exempt_user_uuids: ["u-m"] }) };
    const { api } = load(world);
    const manager = { uuid: "u-m", company_uuid: "c1", role: "MANAGER", role_uuid: "r-agent", custom_role_uuid: "cr-2" };
    assert.equal(await api.mfaSecondFactorSkipAllowed(manager, "login"), true);
});

test("/login user record without custom_role_uuid: the helper looks it up", async () => {
    const world = {
        ...base,
        users: [{ uuid: "u-m", role_uuid: "r-billing", custom_role_uuid: null }],
        sectionRow: section({ required: true, exempt_user_uuids: ["u-m"] }),
    };
    const { api } = load(world);
    // /login selects role + role_uuid only; custom_role_uuid is undefined on the record
    const fromLogin = { uuid: "u-m", company_uuid: "c1", role: "MANAGER", role_uuid: "r-billing" };
    assert.equal(await api.mfaSecondFactorSkipAllowed(fromLogin, "login"), false, "role named Billing Admin via role_uuid");
});

test("rule unreadable (DB error): refused, fail closed, logged", async () => {
    const { api, logs } = load({ ...base, dbError: "ECONNREFUSED" });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), false);
    assert.ok(logs.some((l) => /rule could not be read db=mcm_1/.test(l)));
    assert.ok(logs.some((l) => /second factor kept \(rule unreadable\)/.test(l)));
});

test("older tenant: no company_settings table, rule read from the Company Default template row", async () => {
    const world = { ...base, noTable: true, templateRow: JSON.stringify({ company_security: { mfa: { required: true, exempt_user_uuids: [] } } }) };
    const { api } = load(world);
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), false);
});

test("section row present but no mfa key, template row says required: table row wins (not set = allowed)", async () => {
    const world = { ...base, sectionRow: section(undefined), templateRow: JSON.stringify({ company_security: { mfa: { required: true } } }) };
    const { api } = load(world);
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), true);
});

test("no tenant database on the company: allowed (nothing can hold a rule)", async () => {
    const { api } = load({ companies: {}, sectionRow: section({ required: true }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), true);
});

test("suspicious db name is never interpolated", async () => {
    const { api, logs } = load({ companies: { c1: "mcm_1`; drop table x; --" }, sectionRow: section({ required: false }) });
    assert.equal(await api.mfaSecondFactorSkipAllowed(agent, "login"), false);
    assert.ok(logs.some((l) => /rule unreadable/.test(l)));
});

test("/send-otp by email: unknown email allowed; two accounts, one requiring -> refused", async () => {
    const users = [
        { ...agent, email: "dup@x.com", company_uuid: "c1", uuid: "u-1" },
        { ...agent, email: "dup@x.com", company_uuid: "c2", uuid: "u-2" },
    ];
    const world = {
        companies: { c1: "mcm_1", c2: "mcm_2" },
        roles: base.roles,
        users,
        byDb: { mcm_1: { sectionRow: null }, mcm_2: { sectionRow: section({ required: true, exempt_user_uuids: [] }) } },
    };
    const { api, logs } = load(world);
    assert.equal(await api.mfaSkipAllowedForEmail("nobody@x.com"), true, "unknown email: the OTP path answers as today");
    assert.equal(await api.mfaSkipAllowedForEmail("dup@x.com"), false, "one of the two companies requires it");
    assert.ok(logs.some((l) => /at=send-otp user=u-2 db=mcm_2/.test(l)));
});

test("/send-otp by email: rule on for the account's company -> refused", async () => {
    const users = [{ ...agent, email: "dup@x.com" }];
    const { api, logs } = load({ ...base, users, sectionRow: section({ required: true, exempt_user_uuids: [] }) });
    assert.equal(await api.mfaSkipAllowedForEmail("dup@x.com"), false);
    assert.ok(logs.some((l) => /at=send-otp user=u-agent/.test(l)));
});

test("rule cache: second call within 30 s does not hit the database", async () => {
    const world = { ...base, sectionRow: section({ required: true, exempt_user_uuids: [] }) };
    const { api, hits } = load(world);
    const first = await api.mfaLoadCompanySecurity("mcm_1");
    const second = await api.mfaLoadCompanySecurity("mcm_1");
    assert.equal(first, second, "same cached object");
    assert.equal(hits.n, 1, "one query for two reads");
    assert.equal(first.failed, false);
    assert.equal(first.security.mfa.required, true);
});
