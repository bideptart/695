#!/usr/bin/env node
/* Company > Policies, on the PATCHED dist copies with every dependency stubbed:
   the international default for new people, the nightly retention sweep, and
   the PIN middleware on the patched route.  Usage:
       node policies.test.cjs <dir with patched lib/ services/ middlewares/ routers/>
*/
const path = require("path");
const fs = require("fs");
const os = require("os");
const assert = require("assert");
const Module = require("module");
const ROOT = path.resolve(process.argv[2] || ".");

const world = {
    policy: { source: "company_settings", settings: {} },
    companies: [],
    tenants: {},          // db_name -> { sections, template, rows: {0:[],1:[]}, log: [], updates: [] }
    holds: [],            // rows the main-db retention_policies count answers with
    holdsTableMissing: false,
    media: [],            // media delete calls
    mediaFail: null,      // file name whose delete throws
    closed: [],
    users: [],
};
const matches = (row, where) => Object.keys(where || {}).every((k) => String(row[k]) === String(where[k]));
const tenantConnection = (db_name) => {
    const t = world.tenants[db_name];
    return {
        query: async (sql, opts) => {
            const r = (opts && opts.replacements) || {};
            if (/FROM company_settings/.test(sql)) {
                if (t.noSectionsTable) throw new Error("Table 'x.company_settings' doesn't exist");
                return t.sections;
            }
            if (/FROM user_template/.test(sql)) return t.template;
            if (/FROM call_history/.test(sql)) {
                return (t.rows[r.vm] || []).filter((row) => new Date(row.start_stamp) < r.cutoff).slice(0, r.limit);
            }
            if (/^CREATE TABLE IF NOT EXISTS `retention_sweep_log`/.test(sql)) { t.logTable = true; return []; }
            if (/^UPDATE call_history SET recording_file = NULL/.test(sql)) { t.updates.push(r.id); return [0, 1]; }
            if (/^INSERT INTO retention_sweep_log/.test(sql)) { t.log.push(r); return [1]; }
            throw new Error("unexpected tenant sql: " + sql);
        },
        close: async () => { world.closed.push(db_name); },
    };
};
const stubs = {
    "../models/Company": { default: { findAll: async () => world.companies, findOne: async ({ where }) => world.companies.find((c) => matches(c, where)) || null } },
    "../models/User": { default: { findOne: async ({ where }) => world.users.find((u) => matches(u, where)) || null } },
    "../services/CompanyPolicyService": null, // filled after load: the real patched one
    "../services/TenantApiService": { TenantApiService: { callTenantApi: async () => ({ data: { data: { result: world.policy } } }) } },
    "../config/database": {
        tenantDb: (db) => tenantConnection(db),
        sequelize: { query: async (sql) => { if (world.holdsTableMissing) throw new Error("Table 'main.retention_policies' doesn't exist"); return [{ n: world.holds.length }]; } },
    },
    "../services/MediaApiService": { MediaApiService: { callMediaApi: async (endpoint, method, data) => { world.media.push({ endpoint, method, data }); if (world.mediaFail && data.file_name === world.mediaFail) throw new Error("storage said no"); return { status: 200, data: {} }; } } },
    sequelize: { QueryTypes: { SELECT: "SELECT", UPDATE: "UPDATE", INSERT: "INSERT" } },
};
Object.values(stubs).forEach((m) => m && Object.defineProperty(m, "__esModule", { value: true }));
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (request === "../services/CompanyPolicyService") return origLoad(path.join(ROOT, "services/CompanyPolicyService.js"), parent, ...rest);
    if (request === "../lib/companySection") return origLoad(path.join(ROOT, "lib/companySection.js"), parent, ...rest);
    if (request === "../helpers/companyRuleFlags") return { __esModule: true, applyCompanyRules: (co, base, explicit) => ({ settings: Object.assign({}, base, explicit || {}), applied: [] }), lockedFieldViolations: () => [] };
    if (Object.prototype.hasOwnProperty.call(stubs, request) && stubs[request]) return stubs[request];
    return origLoad(request, parent, ...rest);
};
const quiet = { info: console.info, error: console.error };
const logs = [];
console.info = (...a) => logs.push(a.join(" "));
console.error = (...a) => logs.push("ERR " + a.join(" "));

(async () => {
    let passed = 0;
    const test = async (name, fn) => { await fn(); passed++; console.log("  ok  " + name); };

    /* ---- international default ------------------------------------------- */
    const cs = require(path.join(ROOT, "lib/companySection.js"));
    const cps = require(path.join(ROOT, "services/CompanyPolicyService.js"));
    const auth = { uuid: "admin", company_uuid: "co-1", db_name: "mcm_test", role: "ADMIN" };
    /* readPolicy holds a company's rules for 30 s; each check sets its own rules. */
    const seed = async (...args) => { cps.invalidateCompanyPolicy(); return cps.default.seedNewUserSettings(auth, ...args); };
    await test("international: 'blocked' seeds allowed:false on a new person", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { international_calling: { new_user_default: "blocked" } } } };
        const out = await seed({ a: 1 });
        assert.equal(out.settings.international_calling.allowed, false);
        assert.deepEqual(out.settings.international_calling.countries, []);
        assert.ok(out.settings.international_calling.updated_at);
        assert.equal(out.settings.a, 1);
    });
    await test("international: 'allowed' seeds allowed:true", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: JSON.stringify({ international_calling: { new_user_default: "allowed" } }) } };
        const out = await seed({});
        assert.equal(out.settings.international_calling.allowed, true);
    });
    await test("international: no choice seeds nothing (person follows the company)", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { voicemail: { min_pin_length: 4 } } } };
        const out = await seed({});
        assert.equal(out.settings.international_calling, undefined);
    });
    await test("international: what the admin sent for the person wins", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { international_calling: { new_user_default: "blocked" } } } };
        const out = await seed({}, { international_calling: { allowed: true, countries: ["GB"] } });
        assert.deepEqual(out.settings.international_calling, { allowed: true, countries: ["GB"] });
    });
    await test("international: no company rules at all -> untouched", async () => {
        world.policy = { source: "none", settings: null };
        const out = await seed({ a: 1 });
        assert.deepEqual(out, { settings: { a: 1 }, applied: [] });
    });
    await test("international: helper clamps junk to null", () => {
        assert.equal(cs.internationalNewUserDefaultFrom({ international_calling: { new_user_default: "maybe" } }), null);
        assert.equal(cs.internationalRuleForNewUser(null), undefined);
    });

    /* ---- retention sweep ---------------------------------------------------- */
    const sweep = require(path.join(ROOT, "services/RetentionSweepService.js"));
    const now = new Date("2026-09-09T03:40:00Z");
    const day = (n) => new Date(now.getTime() - n * 86400000).toISOString();
    const vmdir = fs.mkdtempSync(path.join(os.tmpdir(), "vm-"));
    process.env.VOICEMAIL_STORAGE_DIR = vmdir;
    const freshTenant = () => ({
        sections: [{ section: "company_policies", settings: JSON.stringify({ data_retention: { call_recordings: { mode: "days", days: 10 }, voicemails: { mode: "days", days: 30 } } }) }],
        template: [], rows: {
            0: [
                { id: 1, xml_cdr_uuid: "c1", recording_file: "c1.wav", transcript_file: "c1-transcript.json", start_stamp: day(40) },
                { id: 2, xml_cdr_uuid: "c2", recording_file: "c2.wav", transcript_file: null, start_stamp: day(11) },
                { id: 3, xml_cdr_uuid: "c3", recording_file: "c3.wav", transcript_file: null, start_stamp: day(9) },
            ],
            1: [
                { id: 4, xml_cdr_uuid: "v4", recording_file: "msg_v4.wav", transcript_file: null, start_stamp: day(31) },
                { id: 5, xml_cdr_uuid: "v5", recording_file: "msg_v5.wav", transcript_file: null, start_stamp: day(2) },
            ],
        }, log: [], updates: [],
    });
    const reset = () => { world.companies = [{ uuid: "co-1", db_name: "mcm_a" }]; world.tenants = { mcm_a: freshTenant() }; world.media = []; world.closed = []; world.holds = []; world.holdsTableMissing = true; world.mediaFail = null; logs.length = 0; };

    await test("rule reading: days / immediate / indefinite / junk", () => {
        assert.deepEqual(sweep.retentionRuleFrom({ data_retention: { voicemails: { mode: "days", days: "7" } } }, "voicemails"), { mode: "days", days: 7 });
        assert.deepEqual(sweep.retentionRuleFrom({ data_retention: { voicemails: { mode: "days", days: 0 } } }, "voicemails"), { mode: "indefinite", days: null });
        assert.deepEqual(sweep.retentionRuleFrom({ data_retention: { voicemails: { mode: "immediate", days: null } } }, "voicemails"), { mode: "immediate", days: null });
        assert.deepEqual(sweep.retentionRuleFrom(null, "call_recordings"), { mode: "indefinite", days: null });
        assert.equal(sweep.cutoffFor({ mode: "indefinite", days: null }, now), null);
        assert.equal(sweep.cutoffFor({ mode: "immediate", days: null }, now).getTime(), now.getTime());
        assert.equal(sweep.cutoffFor({ mode: "days", days: 10 }, now).toISOString(), day(10));
    });
    await test("dry run (the default): counts, names, deletes nothing", async () => {
        reset(); delete process.env.RETENTION_SWEEP_MODE;
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.mode, "dry-run");
        assert.equal(s.scanned, 3, "c1, c2 (recordings >10d) and v4 (voicemail >30d)");
        assert.equal(s.removed, 0);
        assert.equal(world.media.length, 0);
        assert.equal(world.tenants.mcm_a.updates.length, 0);
        assert.ok(s.details.some((d) => /would remove 2 file\(s\)/.test(d) && /c1\.wav, c2\.wav/.test(d)));
        assert.deepEqual(world.closed, ["mcm_a"]);
    });
    await test("apply: storage, transcript, local voicemail copy, pointers, log", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply";
        fs.mkdirSync(path.join(vmdir, "co-1"), { recursive: true });
        fs.writeFileSync(path.join(vmdir, "co-1", "msg_v4.wav"), "x"); fs.writeFileSync(path.join(vmdir, "co-1", "msg_v4.wav.uploaded"), "");
        fs.writeFileSync(path.join(vmdir, "co-1", "msg_v5.wav"), "x");
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.removed, 3); assert.equal(s.failed, 0);
        const names = world.media.map((m) => m.data.file_name).sort();
        assert.deepEqual(names, ["c1-transcript.json", "c1.wav", "c2.wav", "msg_v4.wav"]);
        assert.ok(world.media.every((m) => m.endpoint === "delete" && m.method === "DELETE" && m.data.uuid === "co-1" && m.data.type === "recording"));
        assert.deepEqual(world.tenants.mcm_a.updates.sort(), [1, 2, 4]);
        assert.ok(!fs.existsSync(path.join(vmdir, "co-1", "msg_v4.wav")), "local voicemail copy removed");
        assert.ok(!fs.existsSync(path.join(vmdir, "co-1", "msg_v4.wav.uploaded")));
        assert.ok(fs.existsSync(path.join(vmdir, "co-1", "msg_v5.wav")), "a recent voicemail is untouched");
        assert.equal(world.tenants.mcm_a.log.length, 3);
        assert.ok(world.tenants.mcm_a.log.every((l) => l.action === "removed"));
        assert.equal(world.tenants.mcm_a.log.find((l) => l.id === 1).transcript_file, "c1-transcript.json");
        assert.equal(world.tenants.mcm_a.log.find((l) => l.id === 1).rule, "days:10");
        assert.ok(world.tenants.mcm_a.logTable);
    });
    await test("apply: a storage refusal keeps the pointer and logs 'failed' for retry", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply"; world.mediaFail = "c2.wav";
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.removed, 2); assert.equal(s.failed, 1);
        assert.ok(!world.tenants.mcm_a.updates.includes(2), "c2's pointer stays");
        assert.equal(world.tenants.mcm_a.log.find((l) => l.id === 2).action, "failed");
        assert.match(world.tenants.mcm_a.log.find((l) => l.id === 2).detail, /storage said no/);
    });
    await test("legal hold on the Retention screens freezes that kind", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply"; world.holdsTableMissing = false; world.holds = [{}];
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.removed, 0); assert.equal(s.held, 2); assert.equal(world.media.length, 0);
    });
    await test("'indefinite' and an unset policy remove nothing", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply";
        world.tenants.mcm_a.sections = [{ section: "company_policies", settings: { data_retention: { call_recordings: { mode: "indefinite", days: null }, voicemails: { mode: "indefinite", days: null } } } }];
        assert.equal((await sweep.runRetentionSweep(now)).scanned, 0);
        world.tenants.mcm_a.sections = [];
        world.tenants.mcm_a.template = [];
        assert.equal((await sweep.runRetentionSweep(now)).scanned, 0);
    });
    await test("the old template row is read when there is no company_settings table", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply";
        world.tenants.mcm_a.noSectionsTable = true;
        world.tenants.mcm_a.template = [{ settings: JSON.stringify({ company_policies: { data_retention: { call_recordings: { mode: "immediate" }, voicemails: { mode: "indefinite" } } } }) }];
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.removed, 3, "immediate removes every recording; voicemails kept");
        assert.ok(!world.media.some((m) => /^msg_/.test(m.data.file_name)));
    });
    await test("one company's fault does not stop the next", async () => {
        reset(); process.env.RETENTION_SWEEP_MODE = "apply";
        world.companies = [{ uuid: "co-0", db_name: "mcm_broken" }, { uuid: "co-1", db_name: "mcm_a" }];
        world.tenants.mcm_broken = { sections: null, template: [], rows: {}, log: [], updates: [] };
        world.tenants.mcm_broken.sections = undefined; // makes the sections read throw
        const s = await sweep.runRetentionSweep(now);
        assert.equal(s.skipped, 1); assert.equal(s.removed, 3);
        assert.deepEqual(world.closed, ["mcm_broken", "mcm_a"]);
    });

    /* ---- PIN middleware on the patched route --------------------------------- */
    const route = fs.readFileSync(path.join(ROOT, "routers/userRoute.js"), "utf8");
    await test("route: /update/:uuid? runs VoicemailPinPolicy after CompanyPolicyLock", () => {
        assert.ok(/CompanyPolicyLock_1\.CompanyPolicyLock, VoicemailPinPolicy_1\.VoicemailPinPolicy, \(0, responseHelper_1\.catchErrors\)\(Main\.update\)/.test(route));
        assert.ok(/require\("\.\.\/middlewares\/VoicemailPinPolicy"\)/.test(route));
    });
    const mw = require(path.join(ROOT, "middlewares/VoicemailPinPolicy.js")).VoicemailPinPolicy;
    const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
    const runMw = async (req) => { const r = res(); let nexted = false; await mw(req, r, () => { nexted = true; }); return { nexted, r }; };
    world.users = [{ uuid: "u1", company_uuid: "co-1", settings: JSON.stringify({ voicemail_pin: { value: "1234" } }) }];
    const pinReq = (pin) => ({ auth: { uuid: "u1", company_uuid: "co-1", role: "AGENT", db_name: "mcm_test" }, params: { uuid: "u1" }, body: { settings: { voicemail_pin: { value: pin } } } });
    await test("PIN: a changed PIN shorter than the company rule is refused (422, field named)", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { voicemail: { min_pin_length: 6 } } } };
        cps.invalidateCompanyPolicy();
        const { nexted, r } = await runMw(pinReq("12345"));
        assert.equal(nexted, false); assert.equal(r.code, 422); assert.equal(r.body.min_pin_length, 6); assert.equal(r.body.field, "settings.voicemail_pin.value");
    });
    await test("PIN: long enough passes; the stored short PIN sent back unchanged passes", async () => {
        assert.equal((await runMw(pinReq("123456"))).nexted, true);
        assert.equal((await runMw(pinReq("1234"))).nexted, true);
    });

    fs.rmSync(vmdir, { recursive: true, force: true });
    console.info = quiet.info; console.error = quiet.error;
    console.log(`${passed} checks passed`);
})().catch((e) => { console.info = quiet.info; console.error = quiet.error; console.error("FAILED:", e); console.error(logs.slice(-6).join("\n")); process.exit(1); });
