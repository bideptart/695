/* A plan id is a key, not a GUID - on the patched default-api files, loaded
 * from a dist/ tree:
 *
 *   PLAN_ID_DIST=/path/to/dist node --test test/patched-plan-id.test.cjs
 *
 * The three handlers, the add-on validator and the validation middleware are
 * the tree's own; the database is a stand-in (./standin.cjs), and every write a
 * handler makes is recorded. Run against a tree WITHOUT the fix, the tests that
 * send one of the three plan ids fail with the GUID sentence - which is the
 * defect.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

assert.ok(process.env.PLAN_ID_DIST, "set PLAN_ID_DIST to a dist directory");
const S = require("./standin.cjs")(path.resolve(process.env.PLAN_ID_DIST));
const { LEGACY, GUID_PLAN, OFF_PLAN, COMPANY, ADDON } = S;

const PLANS = [["Ultimate", LEGACY.Ultimate], ["Professional", LEGACY.Professional], ["Starter", LEGACY.Starter], ["Basic", GUID_PLAN]];
/* Text that is not a plan id, and things that are not text. */
const NOT_TEXT = [["a list", [LEGACY.Ultimate]], ["a list of two", [GUID_PLAN, LEGACY.Ultimate]], ["an object", { $ne: null }], ["a number", 7], ["nothing", null]];
const NOT_AN_ID = [["65 characters", "x".repeat(65)], ["a statement", "a' OR '1'='1"], ["a second statement", "x; DROP TABLE plans"], ["a space inside", "a7b0c1d2 e3f4"], ["a path", "../plans"]];
const UNKNOWN = ["no-such-plan", "c7b0c1d2-e3f4-5678-g9h0-123456789xyz", "11111111-2222-4333-8444-555555555555"];

/* =============================================================================
 * POST /api/admin/company-ops/plan
 * ========================================================================== */

test("company-ops/plan: a company is moved to each of the three plans whose ids are not GUIDs, and to one whose id is", async () => {
    for (const [name, id] of PLANS) {
        S.reset();
        if (id === GUID_PLAN) S.company.plan_uuid = LEGACY.Starter;
        const out = await S.movePlan({ uuid: COMPANY, plan_uuid: id, reason: "moved by the owner" });
        assert.deepEqual([out.statusCode, out.body.success, out.body.message], [200, true, `Plan changed to ${name}.`], name);
        assert.deepEqual(S.lookups.filter(([what]) => what === "plan").map(([, uuid]) => uuid).slice(0, 1), [id], "the plan was looked up by the id as it was sent");
        assert.equal(S.company.plan_uuid, id);
        assert.deepEqual(S.writes.map((write) => write[0]), ["company.update", "audit"]);
        /* the price the renewal will charge is the plan's own, worked out by the tree's own planPricing */
        const [, , written] = S.writes[0];
        assert.equal(written.purchase_plan_detail.plan_uuid, id);
        assert.equal(written.purchase_plan_detail.type, "MONTHLY");
        assert.equal(out.body.data.company.plan_uuid, id);
    }
});

test("company-ops/plan: an id with spaces round it is the id", async () => {
    S.reset();
    const out = await S.movePlan({ uuid: COMPANY, plan_uuid: ` ${LEGACY.Ultimate} `, reason: "moved by the owner" });
    assert.equal(out.statusCode, 200);
    assert.equal(S.company.plan_uuid, LEGACY.Ultimate);
});

test("company-ops/plan: an id that matches no plan - or a plan that is switched off - is answered as before, and nothing is written", async () => {
    for (const id of UNKNOWN.concat([OFF_PLAN])) {
        S.reset();
        const out = await S.movePlan({ uuid: COMPANY, plan_uuid: id, reason: "moved by the owner" });
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "That plan is not active." }], id);
        assert.deepEqual(S.writes, [], `NEGATIVE CONTROL (${id}): nothing was written`);
        assert.equal(S.company.plan_uuid, GUID_PLAN);
    }
});

test("company-ops/plan: what is not a plan id is refused 422 before any plan is looked up, in the shape it always answered", async () => {
    for (const [what, value] of NOT_TEXT) {
        S.reset();
        const out = await S.movePlan({ uuid: COMPANY, plan_uuid: value, reason: "moved by the owner" });
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: '"plan_uuid" must be a string' }], what);
        assert.deepEqual([S.lookups, S.writes], [[], []], what);
    }
    for (const [what, value] of NOT_AN_ID) {
        S.reset();
        const out = await S.movePlan({ uuid: COMPANY, plan_uuid: value, reason: "moved by the owner" });
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: '"plan_uuid" is not a valid plan id' }], what);
        assert.deepEqual([S.lookups, S.writes], [[], []], what);
    }
    S.reset();
    assert.equal((await S.movePlan({ uuid: COMPANY, plan_uuid: "", reason: "moved by the owner" })).body.message, '"plan_uuid" is not allowed to be empty');
    assert.equal((await S.movePlan({ uuid: COMPANY, reason: "moved by the owner" })).body.message, '"plan_uuid" is required');
    assert.deepEqual(S.writes, []);
});

test("NEGATIVE CONTROL company-ops/plan: the COMPANY's id on the same schema still has to be a GUID", async () => {
    for (const company of [LEGACY.Ultimate, "not-a-guid", "x".repeat(36)]) {
        S.reset();
        const out = await S.movePlan({ uuid: company, plan_uuid: LEGACY.Ultimate, reason: "moved by the owner" });
        assert.deepEqual([out.statusCode, out.body.message], [422, '"uuid" must be a valid GUID']);
        assert.deepEqual(S.writes, []);
    }
});

/* =============================================================================
 * POST /api/admin/addon/upsert - an add-on set for a plan
 * ========================================================================== */

const addon = (overrides, extra = {}) => Object.assign({ uuid: ADDON, addon_key: "ai-copilot", name: "AI Copilot", price: 10, per: "seat", plan_overrides: overrides }, extra);

test("addon/upsert: an add-on is set for each of the three plans whose ids are not GUIDs, and for one whose id is - all four at once", async () => {
    S.reset();
    const overrides = PLANS.map(([, id], index) => ({ plan_uuid: id, state: index % 2 ? "INCLUDED" : "ADD_ON", override_price: null }));
    const out = await S.saveAddon(addon(overrides));
    assert.equal(out.reachedHandler, true, `the validator let it through (${JSON.stringify(out.body)})`);
    assert.equal(out.statusCode, 200);
    assert.deepEqual(S.lookups, [["plans", PLANS.map(([, id]) => id)]], "every plan in the list was looked up before anything was written");
    assert.deepEqual(S.writes, [["addon.update", ADDON], ["override.destroy", ADDON], ["override.create", [`${LEGACY.Ultimate}:ADD_ON`, `${LEGACY.Professional}:INCLUDED`, `${LEGACY.Starter}:ADD_ON`, `${GUID_PLAN}:INCLUDED`]]]);
});

test("addon/upsert: a plan id that matches no plan is answered as before, and nothing is written", async () => {
    for (const id of UNKNOWN) {
        S.reset();
        const out = await S.saveAddon(addon([{ plan_uuid: LEGACY.Ultimate, state: "INCLUDED" }, { plan_uuid: id, state: "ADD_ON" }]));
        assert.equal(out.reachedHandler, true);
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "One or more plans in the override list could not be found." }], id);
        assert.deepEqual(S.writes, [], `NEGATIVE CONTROL (${id}): nothing was written`);
    }
});

test("addon/upsert: what is not a plan id is refused 422 by the validator, naming the field, and the handler is not reached", async () => {
    for (const [what, value] of NOT_TEXT) {
        S.reset();
        const out = await S.saveAddon(addon([{ plan_uuid: value, state: "ADD_ON" }]));
        assert.deepEqual([out.reachedHandler, out.statusCode, out.body], [false, 422, { status: false, message: '"plan_overrides[0].plan_uuid" must be a string', errors: '"plan_overrides[0].plan_uuid" must be a string' }], what);
        assert.deepEqual([S.lookups, S.writes], [[], []]);
    }
    for (const [what, value] of NOT_AN_ID) {
        S.reset();
        const out = await S.saveAddon(addon([{ plan_uuid: LEGACY.Ultimate, state: "ADD_ON" }, { plan_uuid: value, state: "ADD_ON" }]));
        assert.deepEqual([out.reachedHandler, out.statusCode, out.body], [false, 422, { status: false, message: '"plan_overrides[1].plan_uuid" is not a valid plan id', errors: '"plan_overrides[1].plan_uuid" is not a valid plan id' }], what);
        assert.deepEqual([S.lookups, S.writes], [[], []]);
    }
});

test("NEGATIVE CONTROL addon/upsert: the ADD-ON's own id on the same schema still has to be a GUID", async () => {
    for (const id of [LEGACY.Ultimate, "not-a-guid"]) {
        S.reset();
        const out = await S.saveAddon(addon([{ plan_uuid: LEGACY.Ultimate, state: "ADD_ON" }], { uuid: id }));
        assert.deepEqual([out.reachedHandler, out.statusCode, out.body.message], [false, 422, '"uuid" must be a valid GUID']);
        assert.deepEqual(S.writes, []);
    }
});

/* =============================================================================
 * controllers/Admin/CompanyController.create2 - no route reaches it
 * ========================================================================== */

test("company create2: takes a plan id that is not a GUID, and now looks the plan up before it writes", async () => {
    for (const [name, id] of PLANS) {
        S.reset();
        const out = await S.createCompany({ name: "New Co", plan_uuid: id });
        assert.equal(out.statusCode, 200, `${name}: ${JSON.stringify(out.body)}`);
        assert.deepEqual(S.lookups, [["plan", id]]);
        assert.deepEqual(S.writes, [["company.create", id]]);
    }
});

test("company create2: an id that matches no plan writes nothing; what is not a plan id is refused", async () => {
    for (const id of UNKNOWN) {
        S.reset();
        const out = await S.createCompany({ name: "New Co", plan_uuid: id });
        assert.deepEqual([out.statusCode, out.body], [422, { message: "Invalid Plan" }], id);
        assert.deepEqual(S.writes, [], "NEGATIVE CONTROL: no company was written onto a plan that is not there");
    }
    for (const [what, value] of NOT_TEXT.concat(NOT_AN_ID)) {
        S.reset();
        const out = await S.createCompany({ name: "New Co", plan_uuid: value });
        assert.equal(out.statusCode, 422, what);
        assert.match(out.body.message, /^"plan_uuid" (must be a string|is not a valid plan id)$/, what);
        assert.deepEqual([S.lookups, S.writes], [[], []], what);
    }
});

/* =============================================================================
 * Nothing else was loosened
 * ========================================================================== */

test("the tree: the rule is said once, in the helper, and is asked for in three places - no other field lost its GUID rule", () => {
    const helper = fs.readFileSync(S.at("helpers/planId.js"), "utf8");
    assert.match(helper, /const MAX = 64;/);
    const uses = [];
    const guidRules = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (entry.name !== "logs" && entry.name !== "public") walk(full); continue; }
            if (!entry.name.endsWith(".js")) continue;
            const lines = fs.readFileSync(full, "utf8").split("\n");
            lines.forEach((line) => {
                if (/helpers\/planId"\)\.rule\(/.test(line)) uses.push(`${path.relative(S.DIST, full)}: ${line.trim().split(":")[0]}`);
                if (/\.(uuid|guid)\(/.test(line) && !/^\s*\/\//.test(line)) guidRules.push(`${path.relative(S.DIST, full)}: ${line.trim()}`);
            });
        }
    };
    walk(S.DIST);
    assert.deepEqual(uses.sort(), ["controllers/Admin/CompanyController.js: plan_uuid", "controllers/Admin/CompanyOpsController.js: plan_uuid", "validators/AddonValidator.js: plan_uuid"]);
    /* 43 GUID rules before (two of them in comments); the three on a plan id are gone; none of those left is on a plan id */
    assert.equal(guidRules.length, 38, guidRules.join("\n"));
    assert.deepEqual(guidRules.filter((rule) => /plan_uuid|plan_id/.test(rule)), []);
});
