#!/usr/bin/env node
/* The PATCHED dist helpers/companyDefaults.js reads the per-section store
   first and the template row second.  Usage:
       node company-defaults-sections-test.cjs <dir holding patched companyDefaults.js + companySettingsSections.js>
   Every database call is stubbed; what is tested is which store wins. */
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ROOT = path.resolve(process.argv[2] || ".");

const world = { sections: [], template: [], sectionsError: null };
const fakeSequelize = {
    query: async (sql) => {
        if (/FROM company_settings/.test(sql)) {
            if (world.sectionsError) throw new Error(world.sectionsError);
            return world.sections;
        }
        if (/FROM user_template/.test(sql)) return world.template;
        throw new Error("unexpected sql: " + sql);
    },
};
const stubs = {
    sequelize: { QueryTypes: { SELECT: "SELECT" } },
    "../config/database": { __esModule: true, default: () => fakeSequelize },
};
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (stubs[request]) return stubs[request];
    if (request === "./companySettingsSections") return origLoad(path.join(ROOT, "companySettingsSections.js"), parent, ...rest);
    return origLoad(request, parent, ...rest);
};
const errors = [];
const origError = console.error;
console.error = (...a) => errors.push(a.join(" "));

(async () => {
    const cd = require(path.join(ROOT, "companyDefaults.js"));
    let passed = 0;
    const test = async (name, fn) => { await fn(); passed++; console.log("  ok  " + name); };

    const templateRow = { uuid: "row-1", name: "Company Default", settings: { company_policies: { recording_access: { own: true, admins_all: true } } }, greetings: {}, updated_at: "2026-08-01T00:00:00Z" };

    await test("sections win over the template row", async () => {
        world.template = [templateRow];
        world.sections = [
            { section: "company_policies", settings: JSON.stringify({ recording_access: { own: false, admins_all: true } }), version: 3, updated_by: "admin-1", updated_at: "2026-09-09T10:00:00Z" },
            { section: "greetings", settings: { voicemail: { value: "x.mp3" } }, version: 1, updated_by: "admin-1", updated_at: "2026-09-08T10:00:00Z" },
        ];
        cd.invalidateCompanyDefaults();
        const out = await cd.readCompanyDefaults("mcm_test");
        assert.equal(out.settings.company_policies.recording_access.own, false);
        assert.deepEqual(out.greetings, { voicemail: { value: "x.mp3" } });
        assert.equal(out.uuid, "");
        assert.equal(out.sourceRowCount, 2);
        assert.equal(out.updated_at, "2026-09-09T10:00:00Z");
    });
    await test("no company_settings table -> the template row, as before", async () => {
        world.sectionsError = "Table 'mcm_test.company_settings' doesn't exist";
        cd.invalidateCompanyDefaults();
        const out = await cd.readCompanyDefaults("mcm_test");
        assert.equal(out.uuid, "row-1");
        assert.equal(out.settings.company_policies.recording_access.own, true);
        world.sectionsError = null;
    });
    await test("empty company_settings table -> the template row", async () => {
        world.sections = [];
        cd.invalidateCompanyDefaults();
        const out = await cd.readCompanyDefaults("mcm_test");
        assert.equal(out.uuid, "row-1");
    });
    await test("neither store -> null (today's behaviour)", async () => {
        world.sections = []; world.template = [];
        cd.invalidateCompanyDefaults();
        assert.equal(await cd.readCompanyDefaults("mcm_test"), null);
    });
    await test("a database fault on the sections read is logged and reads as no record", async () => {
        world.sectionsError = "connect ETIMEDOUT";
        cd.invalidateCompanyDefaults();
        assert.equal(await cd.readCompanyDefaults("mcm_test"), null);
        assert.ok(errors.some((e) => /could not read the company record/.test(e)));
        world.sectionsError = null;
    });
    await test("the template list still injects only the template row", async () => {
        world.template = [templateRow];
        world.sections = [{ section: "company_policies", settings: {}, version: 1, updated_by: "a", updated_at: "2026-09-09T10:00:00Z" }];
        cd.invalidateCompanyDefaults();
        const { rows, added } = await cd.withCompanyDefaultRow("mcm_test", [], 1);
        assert.equal(added, 1);
        assert.equal(rows[0].uuid, "row-1");
    });
    await test("the cache is per company and cleared by invalidate", async () => {
        world.sections = [{ section: "company_policies", settings: { recording_access: { own: false } }, version: 1, updated_by: "a", updated_at: "2026-09-09T10:00:00Z" }];
        cd.invalidateCompanyDefaults("mcm_test");
        assert.equal((await cd.readCompanyDefaults("mcm_test")).settings.company_policies.recording_access.own, false);
        world.sections = [{ section: "company_policies", settings: { recording_access: { own: true } }, version: 2, updated_by: "a", updated_at: "2026-09-09T11:00:00Z" }];
        assert.equal((await cd.readCompanyDefaults("mcm_test")).settings.company_policies.recording_access.own, false, "still cached");
        cd.invalidateCompanyDefaults("mcm_test");
        assert.equal((await cd.readCompanyDefaults("mcm_test")).settings.company_policies.recording_access.own, true);
    });
    console.error = origError;
    console.log(`${passed} checks passed`);
})().catch((e) => { console.error = origError; console.error("FAILED:", e); process.exit(1); });
