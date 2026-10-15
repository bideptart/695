/* What the back office is told - on the patched default-api files, loaded
 * from a dist/ tree:
 *
 *   BACK_OFFICE_DIST=/path/to/dist node --test test/patched-admin.test.cjs
 *
 * Real, from the tree under test:
 *   controllers/Admin/PlansController       POST /api/admin/plan/list
 *   controllers/PlanController              GET  /api/plan/list - THE SIGNED-OUT LIST
 *                                           ITSELF, so that "shown" is compared with
 *                                           what it returns and not with a copy of its rule
 *   controllers/Admin/AdminAddonController  POST /api/admin/addon/list
 *   controllers/Admin/DidController         GET  /api/admin/did/inventory/list
 *   controllers/Admin/BackOfficeController  the three new routes
 *   controllers/UserController              POST /api/user/current-plan-detail - THE
 *                                           TENANT'S OWN ANSWER, beside the overview's
 *   helpers/backOffice*, planWiring*, faxLicence*, faxCarrier, PlanEntitlementGuard,
 *   AddonCatalogue, CommonHelper
 *
 * Stand-ins (./world.cjs): the tables (and the database asked in SQL, which
 * records every statement), the SMS service, the carrier's library.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const W = require("./world.cjs");
const { world, reset, res, at, stub, catchErrors, heldRow, faxEntry, otherEntry, planRow, instance, allLines, numberRow, archived, action, statements, smsEnvelope, COSTS,
    COMPANY, OTHER_COMPANY, THIRD_COMPANY, ADMIN, COLLEAGUE, STRANGER, PLAN, OTHER_PLAN, STAFF, ORG, OTHER_ORG, FAX_LINE, SECOND_LINE } = W;

/* The stock list's own code is not under test: what it answers is. */
const STOCK_ANSWER = () => ({
    rows: [
        { uuid: "did-1", did_number: "12125550100", did_type: "local", company_uuid: COMPANY, company_name: "Acme", state: "assigned", stage: "live", status: "sold", monthly_cost: 0 },
        { uuid: "did-2", did_number: "12125550150", did_type: "local", company_uuid: COMPANY, company_name: "Acme", state: "free", stage: "live", status: "free", monthly_cost: 3 },
        { uuid: "did-3", did_number: "12125550101", did_type: "local", company_uuid: OTHER_COMPANY, company_name: "Bolt", state: "released", stage: "grace", status: "released", monthly_cost: 0 },
        { uuid: "gone-1", did_number: "12125550190", did_type: "local", company_uuid: COMPANY, company_name: "Acme", state: "released", stage: "archived", status: "released", monthly_cost: 0 },
        { uuid: "shelf-1", did_number: "12125550170", did_type: "local", company_uuid: null, company_name: null, state: "free", stage: "shelf", status: "free", monthly_cost: 1 },
        { uuid: "shelf-2", did_number: "12125550171", did_type: "local", company_uuid: null, company_name: null, state: "free", stage: "held", status: "free", monthly_cost: 1 },
    ],
    count: 6, states: { assigned: 1, free: 3, expired: 0, released: 2 }, page: 1, limit: 50,
});
stub("helpers/DidStockLifecycle.js", { list: async () => STOCK_ANSWER(), levels: async () => [] });
for (const rel of ["services/SummaryLogsService.js", "services/DidwwService.js"]) { try { stub(rel, {}); } catch (missing) { /* not every tree has it */ } }

const B = require(at("helpers/backOffice.js"));
const store = require(at("helpers/backOfficeStore.js"));
const planWiring = require(at("helpers/planWiring.js"));
const faxLicence = require(at("helpers/faxLicence.js"));
const AdminPlans = require(at("controllers/Admin/PlansController.js")).default;
const adminPlans = new AdminPlans();
const PublicPlans = require(at("controllers/PlanController.js")).default;
const publicPlans = new PublicPlans();
const AdminAddons = require(at("controllers/Admin/AdminAddonController.js")).default;
const adminAddons = new AdminAddons();
const AdminNumbers = require(at("controllers/Admin/DidController.js")).default;
const adminNumbers = new AdminNumbers();
const UserController = require(at("controllers/UserController.js")).default;
const users = new UserController();
const { BackOfficeController } = require(at("controllers/Admin/BackOfficeController.js"));
const office = new BackOfficeController();

const call = async (handler, request = {}, auth = { uuid: STAFF, email: "ops@example.com" }) => {
    const out = res();
    await catchErrors(handler)(Object.assign({ auth, params: {}, body: {}, headers: {}, query: {} }, request), out);
    return out;
};
const quiet = async (work) => { let result; const lines = await allLines(async () => { result = await work(); }); return { result, lines }; };
const tenant = { company_uuid: COMPANY, uuid: ADMIN, email: "ada@example.com", domain: "mcm_test", extension: 1001 };

/* =============================================================================
 * 1. POST /api/admin/plan/list
 * ========================================================================== */

const HIDDEN = "p0000000-0000-4000-8000-000000000009";
const RETIRED = "p0000000-0000-4000-8000-000000000008";
const DELETED = "p0000000-0000-4000-8000-000000000007";
const UNPRICED = "p0000000-0000-4000-8000-000000000006";
const QUOTED = "p0000000-0000-4000-8000-000000000005";
const TEXT_FLAG = "p0000000-0000-4000-8000-000000000004";
const startPlans = () => {
    reset();
    world.catalogue = [faxEntry({ grants: { fax_included_pages: 1000, fax_max_pages_per_fax: 100 }, setup_fee: "0.79" }), otherEntry()];
    world.plans.push(
        planRow({ uuid: HIDDEN, plan_name: "Enterprise", show_on_pricing: 0, sort_order: 9 }),
        planRow({ uuid: RETIRED, plan_name: "Legacy", status: "D", sort_order: 8, fax_rate_card_uuid: null }),
        planRow({ uuid: DELETED, plan_name: "Withdrawn", sort_order: 7, deleted_at: new Date("2026-09-01T00:00:00Z") }),
        planRow({ uuid: UNPRICED, plan_name: "Coming soon", sort_order: 6, cost: [] }),
        planRow({ uuid: QUOTED, plan_name: "Contact centre", sort_order: 5, cost: [], billing_model: "QUOTE" }),
        planRow({ uuid: TEXT_FLAG, plan_name: "Starter", sort_order: 4, show_on_pricing: "1" }),
    );
    world.overrides = [
        instance({ uuid: "o-1", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" }),
        instance({ uuid: "o-2", addon_uuid: "addon-fax", plan_uuid: OTHER_PLAN, state: "INCLUDED", override_price: null }),
        instance({ uuid: "o-3", addon_uuid: "addon-copilot", plan_uuid: HIDDEN, state: "NOT_AVAILABLE", override_price: null }),
    ];
};
const adminRows = async (auth) => (await call(adminPlans.list, { body: {} }, auth)).body.data.result.rows;
const publicUuids = async () => (await call(publicPlans.list, { body: {} }, {})).body.data.result.rows.map((row) => row.uuid);

test("1: each plan in the back office's list says how many companies are on it, whether it is on the pricing page and how it sells each add-on", async () => {
    startPlans();
    const out = await call(adminPlans.list, { body: {} });
    assert.equal(out.statusCode, 200);
    const rows = out.body.data.result.rows;
    assert.deepEqual(rows.map((row) => [row.plan_name, row.companies_count, row.companies_active_count, row.on_pricing_page]), [
        /* Acme (active) and Bolt (expired) are on Standard; Cobalt (active) on Pro */
        ["Standard", 2, 1, { shown: true, reason: null }],
        ["Pro", 1, 1, { shown: true, reason: null }],
        ["Starter", 0, 0, { shown: true, reason: null }],
        ["Contact centre", 0, 0, { shown: true, reason: null }],
        ["Coming soon", 0, 0, { shown: true, reason: "no price" }],
        ["Legacy", 0, 0, { shown: false, reason: "deactivated" }],
        ["Enterprise", 0, 0, { shown: false, reason: "hidden" }],
    ]);
    /* THE ROW, as the screens are given it: the public list's cell for each add-on, and the setting stored for this plan beside it */
    assert.deepEqual(rows[0].addons, [
        { id: "fax", name: "Internet fax", per: "number", state: "ADD_ON", price: 7.5, setup_fee: 0.79, purchasable: true, reason: null, override: "ADD_ON", override_price: 7.5 },
        { id: "ai-copilot", name: "AI Copilot", per: "seat", state: "ADD_ON", price: 10, setup_fee: 0, purchasable: true, reason: null, override: null, override_price: null },
    ]);
    assert.deepEqual(rows[1].addons[0], { id: "fax", name: "Internet fax", per: "number", state: "INCLUDED", price: 0, setup_fee: 0, purchasable: true, reason: null, override: "INCLUDED", override_price: null });
    /* a plan with no fax rate card: the public cell says it is not sold there, and no setting is stored - the two are told apart */
    const legacyFax = rows.find((row) => row.plan_name === "Legacy").addons[0];
    assert.deepEqual([legacyFax.state, legacyFax.purchasable, legacyFax.override], ["NOT_AVAILABLE", false, null]);
    assert.deepEqual(rows.find((row) => row.plan_name === "Enterprise").addons[1].override, "NOT_AVAILABLE");
    /* everything the list answered before is still there, and its paging is what it was */
    assert.deepEqual([out.body.data.result.total, out.body.data.result.page, out.body.data.result.limit], [7, 1, 25]);
    for (const key of ["uuid", "plan_name", "status", "show_on_pricing", "cost", "fax_rate_card_uuid", "features"]) assert.equal(key in rows[0], true, key);
});

test("1: `shown` is exactly whether the signed-out plan list returns the plan - the real public list, run beside the back office's, for every plan there is", async () => {
    startPlans();
    const returned = new Set(await publicUuids());
    assert.deepEqual([...returned].sort(), [PLAN, OTHER_PLAN, TEXT_FLAG, QUOTED, UNPRICED].sort(), "what the pricing page is given");
    const rows = await adminRows();
    assert.equal(rows.length, 7, "every plan that is not deleted");
    for (const row of rows) assert.equal(row.on_pricing_page.shown, returned.has(row.uuid), row.plan_name);
    /* the plan that is deleted is in neither list, and the rule says so too */
    assert.equal(returned.has(DELETED), false);
    assert.equal(B.forSale(world.plans.find((plan) => plan.uuid === DELETED)), false);
    /* and when the back office changes a plan, both lists move together */
    world.plans.find((plan) => plan.uuid === HIDDEN).show_on_pricing = 1;
    world.plans.find((plan) => plan.uuid === PLAN).status = "D";
    const after = new Set(await publicUuids());
    for (const row of await adminRows()) assert.equal(row.on_pricing_page.shown, after.has(row.uuid), row.plan_name);
    assert.deepEqual([after.has(HIDDEN), after.has(PLAN)], [true, false]);
});

test("NEGATIVE CONTROL 1: a `shown` worked out by a rule of its own disagrees with the real public list for some plan of this fixture", async () => {
    startPlans();
    const returned = new Set(await publicUuids());
    const rows = await adminRows();
    const disagreements = (shown) => rows.filter((row) => shown(row) !== returned.has(row.uuid)).map((row) => row.plan_name);
    assert.deepEqual(disagreements((row) => row.status === "A"), ["Enterprise"]);
    assert.deepEqual(disagreements((row) => row.show_on_pricing === 1), ["Starter", "Legacy"]);
    assert.deepEqual(disagreements((row) => row.status === "A" && row.show_on_pricing === 1 && planWiring.seatCost((row.cost || [])[0]) !== null), ["Starter", "Contact centre", "Coming soon"]);
    assert.deepEqual(disagreements((row) => row.on_pricing_page.shown), [], "the answer's own: none");
});

test("1: the signed-out plan list asks the plans table for what it always asked - from the one place the back office reads it", async () => {
    startPlans();
    await call(publicPlans.list, { body: {} }, {});
    assert.deepEqual(world.planQueries.at(-1).where, { status: "A", show_on_pricing: 1 });
    assert.deepEqual(world.planQueries.at(-1).where, B.publicPlanWhere());
    /* a signed-in customer is also given the plan they are on, as before */
    const jwt = require(require.resolve("jsonwebtoken", { paths: [W.DIST] }));
    world.company.plan_uuid = HIDDEN;
    await W.withEnv({ JWT_SECRET: "made-up-secret" }, async () => {
        const out = await call(publicPlans.list, { body: {}, headers: { authorization: `Bearer ${jwt.sign({ uuid: ADMIN }, "made-up-secret")}` } }, {});
        assert.deepEqual(world.planQueries.at(-1).where[W.Op.or], [{ status: "A", show_on_pricing: 1 }, { uuid: HIDDEN }]);
        assert.equal(out.body.data.result.rows.some((row) => row.uuid === HIDDEN), true);
    });
    /* the file says where the rule is, and no longer spells it out */
    const src = fs.readFileSync(at("controllers/PlanController.js"), "utf8");
    assert.equal(src.includes('require("../helpers/backOffice").publicPlanWhere()'), true);
    assert.equal(/^\s*(\?|:) \{ (\[sequelize_1\.Op\.or\]: \[)?\{ status: 'A', show_on_pricing: 1 \}/m.test(src), false);
});

test("1: the add-on cells of the back office's list are the public list's own cells, field for field, with two fields added", async () => {
    startPlans();
    const shown = (await call(publicPlans.list, { body: {} }, {})).body.data.result.rows;
    const rows = await adminRows();
    for (const publicRow of shown) {
        const adminRow = rows.find((row) => row.uuid === publicRow.uuid);
        assert.deepEqual(adminRow.addons.map(({ override, override_price, ...cell }) => cell), publicRow.addons, publicRow.plan_name);
        for (const cell of adminRow.addons) assert.deepEqual(Object.keys(cell), ["id", "name", "per", "state", "price", "setup_fee", "purchasable", "reason", "override", "override_price"]);
    }
    /* and the public list itself says nothing the back office added */
    for (const publicRow of shown) for (const key of ["companies_count", "companies_active_count", "on_pricing_page"]) assert.equal(key in publicRow, false, key);
    assert.equal(JSON.stringify(shown).includes("override"), false);
});

/* How many statements of each kind one request for the list handed the database. */
const statementsOf = async (work) => { world.bo.statements = []; await work(); return world.bo.statements.reduce((kinds, one) => Object.assign(kinds, { [one.name]: (kinds[one.name] || 0) + 1 }), {}); };

test("1: for a page of seven plans the companies are counted in ONE statement and the settings read in ONE", async () => {
    startPlans();
    assert.deepEqual(await statementsOf(() => adminRows()), { "plan counts": 1, "plan overrides": 1 });
    const [counts] = statements("plan counts");
    assert.equal(counts.sql, B.planCountsStatement([]).sql, "the helper's statement, as written");
    assert.deepEqual([...counts.replacements.plans].sort(), [PLAN, OTHER_PLAN, HIDDEN, RETIRED, UNPRICED, QUOTED, TEXT_FLAG].sort(), "every plan of the page in the one statement");
    assert.equal(counts.type, "SELECT");
    assert.match(counts.sql, /GROUP BY c\.plan_uuid$/);
    /* a list with no plan in it asks nothing */
    world.plans = [];
    assert.deepEqual(await statementsOf(() => adminRows()), {});
});

test("NEGATIVE CONTROL 1: counting one plan at a time hands the database seven statements - which is what the test above would catch", async () => {
    startPlans();
    const db = require(at("config/database.js")).sequelize;
    const perPlan = async () => {
        const rows = world.plans.filter((plan) => !plan.deleted_at);
        for (const plan of rows) {
            const statement = B.planCountsStatement([plan.uuid]);
            await db.query(statement.sql, { replacements: statement.replacements, type: "SELECT" });
        }
    };
    const kinds = await statementsOf(perPlan);
    assert.deepEqual(kinds, { "plan counts": 7 });
    assert.throws(() => assert.deepEqual(kinds, { "plan counts": 1, "plan overrides": 1 }));
});

test("1: the companies on a plan are counted ACROSS THE PLATFORM - whichever organisation the back office is open for, and whatever its header says", async () => {
    startPlans();
    const everywhere = (await adminRows()).slice(0, 2).map((row) => [row.plan_name, row.companies_count, row.companies_active_count]);
    assert.deepEqual(everywhere, [["Standard", 2, 1], ["Pro", 1, 1]]);
    /* Cobalt, on Pro, is another organisation's company: it is counted for an administrator of either */
    for (const org of [ORG, OTHER_ORG, "no-such-organisation", "a b", ""]) {
        const rows = (await call(adminPlans.list, { body: {}, headers: { "x-org-id": org } }, { uuid: STAFF, org_id: org })).body.data.result.rows;
        assert.deepEqual(rows.slice(0, 2).map((row) => [row.plan_name, row.companies_count, row.companies_active_count]), everywhere, JSON.stringify(org));
        assert.equal("org" in statements("plan counts").at(-1).replacements, false, "the statement is not handed an organisation");
    }
    /* a deleted company is on no plan */
    world.bo.companies[0].deleted_at = new Date();
    assert.equal((await adminRows())[0].companies_count, 1);
});

test("1: a part that cannot be read is null and said in the log - and the list is still answered", async () => {
    startPlans();
    world.bo.countsFail = new Error("Unknown column 'c.plan_status'");
    let { result: out, lines } = await quiet(() => call(adminPlans.list, { body: {} }));
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.result.rows.map((row) => [row.companies_count, row.companies_active_count]), Array(7).fill([null, null]));
    assert.equal(out.body.data.result.rows[0].addons.length, 2, "the rest of the row is there");
    assert.deepEqual(lines, ["BACK_OFFICE_UNREAD part=plan list: the companies on each plan reason=Unknown column 'c.plan_status'"]);

    startPlans();
    world.bo.overridesFail = new Error("gone away");
    ({ result: out, lines } = await quiet(() => call(adminPlans.list, { body: {} })));
    assert.deepEqual(out.body.data.result.rows.map((row) => row.addons), Array(7).fill(null), "a setting that could not be read is not 'no setting'");
    assert.equal(out.body.data.result.rows[0].companies_count, 2);
    assert.deepEqual(lines, ["BACK_OFFICE_UNREAD part=plan list: each plan's add-on settings reason=gone away"]);
});

test("1: if what the back office adds cannot be made at all, the list is answered as it was before the patch", async () => {
    startPlans();
    const wiring = require(at("helpers/planWiringStore.js"));
    const real = wiring.plansWithAddons;
    wiring.plansWithAddons = async () => { throw new Error("the helper is not what it was"); };
    try {
        const { result: out, lines } = await quiet(() => call(adminPlans.list, { body: {} }));
        assert.equal(out.statusCode, 200);
        assert.equal(out.body.data.result.rows.length, 7);
        assert.equal("on_pricing_page" in out.body.data.result.rows[0], false);
        assert.equal(out.body.data.result.rows[0].plan_name, "Standard");
        assert.equal(lines.length, 1);
        assert.match(lines[0], /^BACK_OFFICE_UNREAD part=plan list reason=the helper is not what it was - the list was answered without what the back office adds to it\.$/);
    }
    finally { wiring.plansWithAddons = real; }
});

/* =============================================================================
 * 2. POST /api/admin/addon/list
 * ========================================================================== */

test("2: each add-on in the back office's list says whether it does anything - and everything it said before", async () => {
    startPlans();
    world.catalogue.push(instance({ uuid: "addon-capture", addon_key: "screen-capture", name: "Agent screen capture", price: "6.0000", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null, entitlement_key: null, grants: null, status: "A", sort_order: 2 }));
    world.catalogue.push(instance({ uuid: "addon-intl", addon_key: "international", name: "International calling pool", price: "20.0000", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null, entitlement_key: null, grants: { intl_pool_minutes: 2000 }, status: "A", sort_order: 0 }));
    const out = await call(adminAddons.list, { body: {} });
    assert.equal(out.statusCode, 200);
    const rows = out.body.data.result.rows;
    assert.deepEqual(rows.map((row) => [row.addon_key, row.does_something]), [["international", false], ["ai-copilot", true], ["screen-capture", false], ["fax", true]]);
    /* THE ROW, as the screens are given it */
    assert.deepEqual(rows[3], {
        uuid: "addon-fax", addon_key: "fax", name: "Internet fax", price: "10.0000", setup_fee: "0.79", per: "number", max_qty: 0, purchasable: 1, reason: null,
        entitlement_key: "messages.action.send_fax", grants: { fax_included_pages: 1000, fax_max_pages_per_fax: 100 }, status: "A", sort_order: 10,
        plan_overrides: [{ uuid: "o-1", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" }, { uuid: "o-2", plan_uuid: OTHER_PLAN, state: "INCLUDED", override_price: null }],
        does_something: true,
    });
    assert.deepEqual([out.body.data.result.total, out.body.data.result.page], [4, 1]);
    /* it asks the database nothing more than the list did */
    assert.deepEqual(world.bo.statements, []);
});

test("2: what counts as read is what THIS tree reads - the plan guard's own table as it stands, and the fax licence's own key", () => {
    reset();
    const guard = require(at("helpers/PlanEntitlementGuard.js"));
    const known = store.knownReaders();
    for (const [, key] of guard.MODULE_BY_PREFIX) assert.equal(known.switches.includes(key), true, key);
    assert.equal(known.holders.includes(faxLicence.ADDON_KEY), true);
    /* a switch the guard starts reading tomorrow counts tomorrow, with nothing to change here */
    assert.equal(B.doesSomething({ addon_key: "new", entitlement_key: "brand_new.IS_SHOW" }, store.knownReaders()), false);
    guard.MODULE_BY_PREFIX.push(["/api/brand-new", "brand_new.IS_SHOW"]);
    try { assert.equal(B.doesSomething({ addon_key: "new", entitlement_key: "brand_new.IS_SHOW" }, store.knownReaders()), true); }
    finally { guard.MODULE_BY_PREFIX.pop(); }
});

test("2: the server's own reads that are written down are in the files they are said to be in", () => {
    const dialler = fs.readFileSync(at("helpers/DialTierGuard.js"), "utf8");
    const flags = JSON.parse(/const TIER_FLAGS = (\[[^\]]+\]);/.exec(dialler)[1]);
    assert.deepEqual(B.SWITCHES_THE_SERVER_READS.filter((key) => key.startsWith("campaign.access.")).sort(), flags.map((flag) => `campaign.access.${flag}`).sort());
    assert.equal(/unwrap\(features\)\.campaign\)\.access/.test(dialler), true, "and it reads them from the company's tree");
    const meetings = fs.readFileSync(at("controllers/VideoController.js"), "utf8");
    assert.equal(/plan_features\) === null \|\| _\w+ === void 0 \? void 0 : _\w+\.video;/.test(meetings), true, "the `video` part of the company's tree is handed to the meeting");
    assert.equal(B.SWITCHES_THE_SERVER_READS.includes("video"), true);
    /* the reader of what a company HOLDS: a fax line is counted against its fax licences */
    const licences = fs.readFileSync(at("helpers/faxLicenceStore.js"), "utf8");
    assert.equal(licences.includes('where: { company_uuid: companyUuid, addon_id: faxLicence.ADDON_KEY, status: ["ACTIVE", "CANCELLED"] }'), true);
    /* nothing else in this tree reads an add-on's grants: the two fax figures are the licence's */
    assert.equal(/intl_pool_minutes/.test(fs.readFileSync(at("helpers/faxLicence.js"), "utf8")), false);
});

test("2: if it cannot be worked out, the add-on list is answered as it was", async () => {
    startPlans();
    const real = B.readers;
    B.readers = () => { throw new Error("the lists are not what they were"); };
    try {
        const { result: out, lines } = await quiet(() => call(adminAddons.list, { body: {} }));
        assert.equal(out.statusCode, 200);
        assert.equal(out.body.data.result.rows.length, 2);
        assert.equal("does_something" in out.body.data.result.rows[0], false);
        assert.deepEqual(lines, ["BACK_OFFICE_UNREAD part=add-on list reason=the lists are not what they were - the list was answered without whether each add-on does anything."]);
    }
    finally { B.readers = real; }
    /* a plan guard whose table is not a list is read as no table, not as an error */
    const guard = require(at("helpers/PlanEntitlementGuard.js"));
    const table = guard.MODULE_BY_PREFIX;
    guard.MODULE_BY_PREFIX = undefined;
    try { assert.equal((await call(adminAddons.list, { body: {} })).body.data.result.rows[0].does_something, true); }
    finally { guard.MODULE_BY_PREFIX = table; }
});

/* =============================================================================
 * 3. POST /api/admin/company-ops/overview
 * ========================================================================== */

const startCompany = () => {
    startPlans();
    Object.assign(world.company, {
        licenses: 4, plan_uuid: PLAN, plan_duration: 1, plan_expiration_date: "2026-11-04", plan_status: "ACTIVE", is_trial: "N",
        purchase_plan_detail: { plan_uuid: PLAN, type: "MONTHLY", original_price: 18, discount_price: 0, discount_enabled: false },
    });
    world.licences = [{ is_license_revoked: false, user_uuid: ADMIN }, { is_license_revoked: true, user_uuid: null }, { is_license_revoked: false, user_uuid: null }, { is_license_revoked: false, user_uuid: COLLEAGUE }];
    world.held = [
        heldRow({ uuid: "held-fax", qty: 2, unit_price: "10.0000", starts_at: "2026-09-01" }),
        heldRow({ uuid: "held-copilot", addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: "10.0000", per: "seat", entitlement_key: "advance_call_management.access.TRANSCRIPTION", status: "CANCELLED", ends_at: "2026-11-04" }),
        heldRow({ uuid: "held-old", addon_id: "ai-copilot", name: "AI Copilot", qty: 1, status: "ENDED", ends_at: "2026-08-01" }),
        heldRow({ uuid: "held-theirs", company_uuid: OTHER_COMPANY, qty: 9 }),
    ];
    world.bo.actions = [
        action({ id: 1, action: "status:SUSPENDED", reason: "unpaid", before_state: "{}", after_state: "{}", created_at: new Date("2026-09-01T08:00:00Z") }),
        action({ id: 2, action: "status:ACTIVE", reason: "", before_state: "{}", after_state: "{}", created_at: new Date("2026-09-02T08:00:00Z") }),
        action({ id: 3, action: "validity", reason: "goodwill", created_at: new Date("2026-10-02T12:42:52Z") }),
        action({ id: 4, action: "plan", reason: "moved at their request", before_state: JSON.stringify({ plan_uuid: OTHER_PLAN, licenses: 4 }), after_state: JSON.stringify({ plan_uuid: PLAN, licenses: 4, plan_name: "Standard" }), created_at: new Date("2026-10-02T12:43:44Z") }),
        action({ id: 5, company_uuid: OTHER_COMPANY, action: "funds:add", reason: "theirs" }),
    ];
};
const withOrg = (org) => (org === undefined ? {} : { "x-org-id": org });
const overview = (body = { company_uuid: COMPANY }, org) => call((req, out) => office.overview(req, out), { body, headers: withOrg(org) });

test("3: a company's plan at a glance - what it is on, what it holds, what it will be billed next, what is waiting and what administrators did", async () => {
    startCompany();
    const out = await overview();
    assert.equal(out.statusCode, 200);
    /* THE ANSWER, as the screens are given it */
    assert.deepEqual(out.body, {
        success: true,
        message: "Overview",
        data: {
            company: { uuid: COMPANY, name: "Acme", status: "ACTIVE", is_trial: "N", plan_status: "ACTIVE", plan_expiration_date: "2026-11-04", plan_duration: 1, seats: 4 },
            plan: { uuid: PLAN, name: "Standard", product_line: null, status: "A", cost_bought_at: 18 },
            /* three seats are charged for - one is waiting to be given up - at the price bought at; the stopped add-on is not charged again */
            next_bill: { plan_amount: 54, addons: [{ addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 10, amount: 20, included: false }], addons_amount: 20, total: 74 },
            addons: [
                { uuid: "held-fax", addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 10, per: "number", status: "ACTIVE", starts_at: "2026-09-01", ends_at: null, included: false },
                { uuid: "held-copilot", addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: 10, per: "seat", status: "CANCELLED", starts_at: "2026-09-01", ends_at: "2026-11-04", included: false },
            ],
            pending_request: null,
            history: [
                { at: "2026-10-02T12:43:44.000Z", admin: "ops@example.com", action: "plan", detail: "Plan changed to Standard - moved at their request" },
                { at: "2026-10-02T12:42:52.000Z", admin: "ops@example.com", action: "validity", detail: "Plan now ends on 2026-11-04 - goodwill" },
                { at: "2026-09-02T08:00:00.000Z", admin: "ops@example.com", action: "status:ACTIVE", detail: "Company activated" },
                { at: "2026-09-01T08:00:00.000Z", admin: "ops@example.com", action: "status:SUSPENDED", detail: "Company suspended - unpaid" },
            ],
            /* everything was read */
            unread: [],
        },
    });
});

/* The tenant's own answer and the administrator's, for the same company at the same moment. */
const bothBills = async () => {
    const theirs = (await call(users.userCurrentPlanDetail, {}, tenant)).body.data.result;
    const ours = (await overview()).body.data;
    return { theirs, ours };
};

test("3: the next bill the administrator is shown IS the one the customer is shown - the tenant's own current-plan answer, run beside it, case by case", async () => {
    const cases = {
        "the price bought at, a seat waiting to be given up, a held and a stopped add-on": () => {},
        "no seat waiting": () => { world.licences = []; },
        "every seat but one waiting": () => { world.licences = [{ is_license_revoked: true }, { is_license_revoked: true }, { is_license_revoked: 1 }]; },
        "a plan that includes the add-on it holds": () => { world.overrides = [instance({ uuid: "o-9", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null })]; },
        "an upgrade waiting for the next billing date": () => { world.requests = [{ uuid: "r-1", company_uuid: COMPANY, plan_uuid: OTHER_PLAN, action_type: "UPGRADE", duration: "12", next_billing_date: new Date("2026-11-05T00:00:00Z") }]; },
        "a cancellation waiting": () => { world.requests = [{ uuid: "r-2", company_uuid: COMPANY, plan_uuid: PLAN, action_type: "CANCEL", duration: "1", next_billing_date: new Date("2026-11-05T00:00:00Z") }]; },
        "a trial": () => { world.company.is_trial = "Y"; },
        "a purchase kept for another cycle": () => { world.company.plan_duration = 12; },
        "nothing held": () => { world.held = []; },
    };
    const seen = [];
    for (const [name, arrange] of Object.entries(cases)) {
        startCompany();
        arrange();
        const { theirs, ours } = await bothBills();
        assert.notEqual(theirs.next_bill, undefined, name);
        assert.deepEqual(ours.next_bill, theirs.next_bill, name);
        /* and the seats it was worked out for are the tenant's own figure */
        assert.equal(B.payableSeats(world.company.licenses, world.licences), theirs.license_detail.payable_licenses, name);
        seen.push(ours.next_bill.total);
    }
    /* the cases are not all one bill: plan 54 + add-ons 20; four seats; one seat; fax included; Pro for a year, which includes fax;
       nothing; a trial; a year at today's price and twelve months of add-ons; no add-ons */
    assert.deepEqual(seen, [74, 92, 38, 54, 1200, 0, 74, 840, 54]);
});

test("3: a part of the bill that cannot be worked out is null for the administrator as it is for the customer - never 0", async () => {
    startCompany();
    world.company.purchase_plan_detail = { plan_uuid: PLAN, type: "MONTHLY", original_price: "", discount_enabled: false };
    const { result } = await quiet(() => overview());
    assert.deepEqual([result.body.data.next_bill.plan_amount, result.body.data.next_bill.total], [null, null]);
    assert.equal(result.body.data.next_bill.addons_amount, 20, "the part that can be worked out is");
    assert.equal(result.body.data.plan.cost_bought_at, null);
});

test("3: an add-on the company's plan includes says so, and keeps the price its row carries", async () => {
    startCompany();
    world.overrides = [instance({ uuid: "o-9", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null })];
    const data = (await overview()).body.data;
    assert.deepEqual(data.addons.map((row) => [row.addon_id, row.included, row.unit_price]), [["fax", true, 10], ["ai-copilot", false, 10]]);
});

test("3: a plan change that is waiting names the plan and the day; a cancellation names no plan", async () => {
    startCompany();
    world.requests = [{ uuid: "r-1", company_uuid: COMPANY, plan_uuid: OTHER_PLAN, action_type: "UPGRADE", duration: "12", next_billing_date: new Date("2026-11-05T00:00:00Z") }];
    assert.deepEqual((await overview()).body.data.pending_request, { type: "UPGRADE", plan_uuid: OTHER_PLAN, plan_name: "Pro", effective_on: "2026-11-05" });
    world.requests = [{ uuid: "r-2", company_uuid: COMPANY, plan_uuid: PLAN, action_type: "CANCEL", duration: "1", next_billing_date: new Date("2026-11-05T00:00:00Z") }];
    assert.deepEqual((await overview()).body.data.pending_request, { type: "CANCEL", plan_uuid: null, plan_name: null, effective_on: "2026-11-05" });
    /* a request for a plan that has since been deleted still names it */
    world.requests = [{ uuid: "r-3", company_uuid: COMPANY, plan_uuid: DELETED, action_type: "DOWNGRADE", duration: "1", next_billing_date: null }];
    assert.deepEqual((await overview()).body.data.pending_request, { type: "DOWNGRADE", plan_uuid: DELETED, plan_name: "Withdrawn", effective_on: null });
});

test("3: a company that is switched off says whether it was suspended or deactivated; a plan that has been deactivated or deleted is still named", async () => {
    startCompany();
    world.company.plan_status = "INACTIVE";
    world.bo.actions.push(action({ id: 9, action: "status:SUSPENDED", reason: "chargeback" }));
    assert.equal((await overview()).body.data.company.status, "SUSPENDED");
    assert.equal((await overview()).body.data.company.plan_status, "INACTIVE", "what is stored is said beside it");
    world.bo.actions.push(action({ id: 10, action: "status:INACTIVE", reason: "closed" }));
    assert.equal((await overview()).body.data.company.status, "INACTIVE");
    world.company.plan_uuid = DELETED;
    assert.deepEqual((await overview()).body.data.plan, { uuid: DELETED, name: "Withdrawn", product_line: null, status: "A", cost_bought_at: null });
});

test("3: the history is the company's own last twenty actions, newest first", async () => {
    startCompany();
    world.bo.actions = [];
    for (let id = 1; id <= 25; id += 1) world.bo.actions.push(action({ id, reason: `reason ${id}` }));
    world.bo.actions.push(action({ id: 26, company_uuid: OTHER_COMPANY, reason: "theirs" }));
    const history = (await overview()).body.data.history;
    assert.equal(history.length, 20);
    assert.deepEqual([history[0].detail, history[19].detail], ["Plan now ends on 2026-11-04 - reason 25", "Plan now ends on 2026-11-04 - reason 6"]);
    assert.equal(JSON.stringify(history).includes("theirs"), false);
    assert.deepEqual(statements("history").at(-1).replacements, { company: COMPANY, limit: 20 });
});

test("3: before any administrator has acted on any company there is no actions table - that is an empty history, and the table is not made", async () => {
    startCompany();
    world.bo.actions = null;
    const { result: out, lines } = await quiet(() => overview());
    assert.deepEqual([out.statusCode, out.body.data.history, out.body.data.company.status], [200, [], "ACTIVE"]);
    assert.deepEqual(lines, [], "and it is not an error");
    assert.equal(world.bo.statements.every((statement) => /^SELECT /.test(statement.sql)), true);
});

test("3: a part that cannot be read is null and said in the log; the rest of the answer is there", async () => {
    startCompany();
    world.bo.historyFails = new Error("gone away");
    world.bo.heldFail = new Error("held rows unreadable");
    world.bo.licencesFail = new Error("seats unreadable");
    const { result: out, lines } = await quiet(() => overview());
    assert.equal(out.statusCode, 200);
    assert.deepEqual([out.body.data.history, out.body.data.addons], [null, null]);
    assert.equal(out.body.data.next_bill.plan_amount, null, "the seats could not be read, so the plan's part could not be worked out");
    assert.equal(out.body.data.next_bill.total, null);
    assert.deepEqual(out.body.data.company.name, "Acme");
    assert.equal(lines.some((line) => line === "BACK_OFFICE_UNREAD part=company overview: its history reason=gone away"), true);
    assert.equal(lines.some((line) => line === "BACK_OFFICE_UNREAD part=company overview: what it holds reason=held rows unreadable"), true);
    assert.equal(lines.some((line) => line === "BACK_OFFICE_UNREAD part=company overview: its seats reason=seats unreadable"), true);
    /* AND THE ANSWER SAYS WHICH: the seats feed the plan's part of the bill; the held rows feed both the bill's add-ons and the list of them */
    assert.deepEqual(out.body.data.unread, ["next_bill.plan_amount", "next_bill.addons", "addons", "history"]);
});

test("NEGATIVE CONTROL 3: a request that could not be read is not 'nothing is waiting' - `pending_request` is null either way, and `unread` tells them apart", async () => {
    startCompany();
    const none = (await overview()).body.data;
    assert.deepEqual([none.pending_request, none.unread], [null, []], "nothing is waiting");
    world.bo.requestFail = new Error("request_plans unreadable");
    const { result: out, lines } = await quiet(() => overview());
    assert.equal(out.statusCode, 200);
    assert.deepEqual([out.body.data.pending_request, out.body.data.unread.includes("pending_request")], [null, true], "it is not known whether anything is waiting");
    assert.equal(lines.some((line) => line === "BACK_OFFICE_UNREAD part=company overview: a request that is waiting reason=request_plans unreadable"), true);
    /* (the next bill reads the same request, as the renewal does: it could not be worked out either, and says so in its own way) */
    assert.deepEqual(out.body.data.unread.filter((name) => !name.startsWith("next_bill")), ["pending_request"]);
    /* the name of the plan asked for, when the request was read and its plan could not be */
    startCompany();
    world.requests = [{ uuid: "r-1", company_uuid: COMPANY, plan_uuid: "no-such-plan", action_type: "UPGRADE", duration: "1", next_billing_date: new Date("2026-11-05T00:00:00Z") }];
    assert.deepEqual((await quiet(() => overview())).result.body.data.pending_request, { type: "UPGRADE", plan_uuid: "no-such-plan", plan_name: null, effective_on: "2026-11-05" }, "a plan that is not there was read: it has no name");
    /* the last status action unreadable: the status is the stored one, and is named as not fully read */
    startCompany();
    world.company.plan_status = "INACTIVE";
    world.bo.historyFails = null;
    const db = require(at("config/database.js")).sequelize;
    const real = db.query;
    db.query = async (sql, options) => { if (/action LIKE 'status:%'/.test(sql)) throw new Error("gone away"); return real(sql, options); };
    try {
        const { result } = await quiet(() => overview());
        assert.deepEqual([result.body.data.company.status, result.body.data.unread], ["INACTIVE", ["company.status"]]);
    }
    finally { db.query = real; }
});

test("3: a company that is not there is 404, a request that names none is 422 - in the envelope of the company-ops routes", async () => {
    startCompany();
    let out = await overview({ company_uuid: "c0000000-0000-4000-8000-0000000000ff" });
    assert.deepEqual([out.statusCode, out.body], [404, { success: false, message: "Company not found." }]);
    out = await overview({});
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "Say which company: company_uuid." }]);
    assert.deepEqual(world.bo.statements, [], "nothing was read for either");
    /* a company outside the organisation the back office is open for is not found either */
    out = await overview({ company_uuid: COMPANY }, OTHER_ORG);
    assert.equal(out.statusCode, 404);
    out = await overview({ company_uuid: COMPANY }, ORG);
    assert.equal(out.statusCode, 200);
    /* an organisation that is named and cannot be read is refused, and nothing is read for it */
    world.bo.statements = [];
    out = await overview({ company_uuid: COMPANY }, "a b");
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "The organisation named in X-ORG-ID is not an organisation's id." }]);
    assert.deepEqual(world.bo.statements, []);
});

/* =============================================================================
 * A plan whose id is not a GUID (three live plans, most of the companies)
 * ========================================================================== */

const HAND_TYPED = "b7b0c1d2-e3f4-5678-g9h0-abcdefg01234";

test("a plan whose id has the shape of a GUID and is not one is counted, read and named like any other - in the plan list and in a company's overview", async () => {
    startCompany();
    world.plans.push(planRow({ uuid: HAND_TYPED, plan_name: "Starter (hand-typed id)", sort_order: 3, cost: COSTS().map((cost) => Object.assign(cost, { original_price: cost.original_price / 2 })) }));
    world.overrides.push(instance({ uuid: "o-7", addon_uuid: "addon-fax", plan_uuid: HAND_TYPED, state: "ADD_ON", override_price: "4.0000" }));
    Object.assign(world.company, { plan_uuid: HAND_TYPED, purchase_plan_detail: { plan_uuid: HAND_TYPED, type: "MONTHLY", original_price: 9, discount_price: 0, discount_enabled: false } });
    world.bo.companies[0].plan_uuid = HAND_TYPED;
    /* the plan list */
    const rows = await adminRows();
    const row = rows.find((one) => one.uuid === HAND_TYPED);
    assert.deepEqual([row.companies_count, row.companies_active_count, row.on_pricing_page], [2, 1, { shown: true, reason: null }]);
    assert.deepEqual(row.addons[0], { id: "fax", name: "Internet fax", per: "number", state: "ADD_ON", price: 4, setup_fee: 0.79, purchasable: true, reason: null, override: "ADD_ON", override_price: 4 });
    assert.equal(statements("plan counts").at(-1).replacements.plans.includes(HAND_TYPED), true);
    assert.equal(new Set(await publicUuids()).has(HAND_TYPED), true, "and the signed-out list returns it, as `shown` says");
    /* the company's overview - and it is the tenant's own next bill still */
    const { theirs, ours } = await bothBills();
    assert.deepEqual(ours.plan, { uuid: HAND_TYPED, name: "Starter (hand-typed id)", product_line: null, status: "A", cost_bought_at: 9 });
    assert.deepEqual(ours.next_bill, theirs.next_bill);
    assert.deepEqual([ours.next_bill.plan_amount, ours.next_bill.total], [27, 47]);
    /* a change that is waiting, to such a plan */
    world.company.plan_uuid = PLAN;
    world.requests = [{ uuid: "r-9", company_uuid: COMPANY, plan_uuid: HAND_TYPED, action_type: "DOWNGRADE", duration: "1", next_billing_date: new Date("2026-11-05T00:00:00Z") }];
    assert.deepEqual((await overview()).body.data.pending_request, { type: "DOWNGRADE", plan_uuid: HAND_TYPED, plan_name: "Starter (hand-typed id)", effective_on: "2026-11-05" });
});

test("an id that names nothing is 'not found' or an empty answer - never an error - whatever it looks like", async () => {
    startCompany();
    /* a company named by an id that is not a GUID: looked up, and not found */
    for (const id of [HAND_TYPED, "plan_basic", "no-such-company"]) {
        const out = await overview({ company_uuid: id });
        assert.deepEqual([out.statusCode, out.body], [404, { success: false, message: "Company not found." }], id);
    }
    /* a company on a plan that is not there at all: the plan is still named by its id, and nothing fails */
    world.company.plan_uuid = "no-such-plan";
    const { result: out } = await quiet(() => overview());
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.plan, { uuid: "no-such-plan", name: null, product_line: null, status: null, cost_bought_at: null });
    /* the fax lines of a company that is not there, a line that is not there */
    startLines();
    let listed = await lines({ company_uuid: HAND_TYPED });
    assert.deepEqual([listed.statusCode, listed.body.data.result.total, listed.body.data.result.rows], [200, 0, []]);
    listed = await carrier({ uuid: HAND_TYPED });
    assert.equal(listed.statusCode, 404);
});

/* =============================================================================
 * 4. POST /api/admin/fax/lines
 * ========================================================================== */

const THIRD_LINE = "+12125550102";
const startLines = () => {
    reset();
    world.catalogue = [faxEntry({ grants: { fax_included_pages: 1000, fax_max_pages_per_fax: 100 } }), otherEntry()];
    world.numbers = [
        numberRow({ uuid: "did-1", company_uuid: COMPANY, did_number: FAX_LINE, is_fax_enabled: true, user_uuid: ADMIN, did_id: "3061122464919586658", created_at: "2026-09-01T10:00:00Z" }),
        numberRow({ uuid: "did-2", company_uuid: COMPANY, did_number: SECOND_LINE, is_fax_enabled: true, user_uuid: null, did_id: null, created_at: "2026-09-20T10:00:00Z" }),
        numberRow({ uuid: "did-3", company_uuid: OTHER_COMPANY, did_number: THIRD_LINE, is_fax_enabled: true, user_uuid: STRANGER, did_id: "3061122464919586777", created_at: "2026-09-10T10:00:00Z" }),
        numberRow({ uuid: "did-4", company_uuid: OTHER_COMPANY, did_number: "+12125550103", is_fax_enabled: true, user_uuid: STRANGER, did_id: "21007106-a87a-4b0e-9d5c-3f1e5a9c0b11", created_at: "2026-08-01T10:00:00Z", deleted_at: new Date(Date.now() - 11 * 24 * 60 * 60 * 1000 - 60 * 1000) }),
        /* a call number: not a fax line, and never in this list */
        numberRow({ uuid: "did-5", company_uuid: COMPANY, did_number: "+12125550150", is_fax_enabled: false, user_uuid: COLLEAGUE, created_at: "2026-09-05T10:00:00Z" }),
    ];
    world.bo.archive = [
        archived({ uuid: "gone-1", company_uuid: COMPANY, did_number: "+12125550190", user_uuid: COLLEAGUE }),
        archived({ uuid: "gone-2", company_uuid: COMPANY, did_number: "+12125550191", features: null }),
        archived({ uuid: "gone-3", company_uuid: THIRD_COMPANY, did_number: "+12125550192", user_uuid: null }),
    ];
    world.held = [
        heldRow({ uuid: "held-1", company_uuid: COMPANY, qty: 1, unit_price: "10.0000", starts_at: "2026-09-01" }),
        heldRow({ uuid: "held-2", company_uuid: COMPANY, qty: 1, unit_price: "7.5000", starts_at: "2026-09-20", status: "CANCELLED", ends_at: "2099-01-01" }),
    ];
    /* the SMS service: what each company's lines used this month */
    const used = { [FAX_LINE]: { used: 12, faxes: 3, pages: 14, charged_pages: 2, cost: 0.014 }, [THIRD_LINE]: { used: 1000, faxes: 40, pages: 1300, charged_pages: 300, cost: 2.1 } };
    world.bo.usage = async (data, user) => smsEnvelope("Success", { period: "2026-10", lines: data.lines.map((line) => Object.assign({ line }, used[line] || { used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 }, world.bo.usageExtras || {})) });
};
const lines = (body = {}, org) => call((req, out) => office.faxLines(req, out), { body, headers: withOrg(org) });
const ROW_FIELDS = ["uuid", "did_number", "company_uuid", "company_name", "user_uuid", "user_name", "state", "added_on", "released_at", "release_on", "days_left", "licence",
    "used", "remaining", "faxes", "charged_pages", "cost", "carrier_id_known", "unread"];

test("4: every fax line on the platform - who holds it, whose it is, the licence behind it, this month's pages, and whether it is live, released or gone", async () => {
    startLines();
    const out = await lines();
    assert.equal(out.statusCode, 200);
    const result = out.body.data.result;
    assert.deepEqual([out.body.success, out.body.data.message, result.total, result.page, result.limit, result.included_pages, result.unread], [true, "Success", 6, 1, 25, 1000, []]);
    assert.deepEqual(result.rows.map((row) => [row.did_number, row.company_name, row.user_name, row.state]), [
        [SECOND_LINE, "Acme", null, "live"], [THIRD_LINE, "Bolt", "Sam Stranger", "live"], [FAX_LINE, "Acme", "Ada Admin", "live"],
        ["+12125550103", "Bolt", "Sam Stranger", "released"],
        ["+12125550190", "Acme", "Cole League", "gone"], ["+12125550192", "Cobalt", null, "gone"],
    ]);
    /* THE ROW, as the screens are given it: a live line */
    assert.deepEqual(result.rows[2], {
        uuid: "did-1", did_number: FAX_LINE, company_uuid: COMPANY, company_name: "Acme", user_uuid: ADMIN, user_name: "Ada Admin",
        state: "live", added_on: "2026-09-01", released_at: null, release_on: null, days_left: null,
        licence: { status: "ACTIVE", unit_price: 10, ends_at: null, included: false },
        used: 12, remaining: 988, faxes: 3, charged_pages: 2, cost: 0.014, carrier_id_known: true, unread: [],
    });
    /* the company's second line stands on the licence that has been stopped and is running out; nobody's line; no carrier id on its row */
    assert.deepEqual([result.rows[0].licence, result.rows[0].user_uuid, result.rows[0].carrier_id_known, result.rows[0].used, result.rows[0].remaining],
        [{ status: "CANCELLED", unit_price: 7.5, ends_at: "2099-01-01", included: false }, null, false, 0, 1000]);
    assert.equal(result.rows.every((row) => row.unread.length === 0), true, "everything was read, for every line");
    /* a line of a company that holds no licence; all of its allowance used */
    assert.deepEqual([result.rows[1].licence, result.rows[1].used, result.rows[1].remaining, result.rows[1].charged_pages, result.rows[1].cost], [null, 1000, 0, 300, 2.1]);
    /* a released line: eleven days into its thirty */
    const released = result.rows[3];
    assert.deepEqual([released.state, released.days_left, released.licence, released.carrier_id_known], ["released", 19, null, false]);
    assert.equal(released.release_on, new Date(new Date(released.released_at).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    /* a gone line */
    assert.deepEqual([result.rows[4].state, result.rows[4].released_at, result.rows[4].release_on, result.rows[4].days_left, result.rows[4].licence], ["gone", "2026-09-07T08:52:33.000Z", null, null, null]);
    for (const row of result.rows) assert.deepEqual(Object.keys(row), ROW_FIELDS);
});

test("4: the lines are ONE statement - company and person in it - and their number is one more; the SMS service is asked once for each COMPANY on the page, in that company's name", async () => {
    startLines();
    const kinds = await statementsOf(() => lines());
    assert.deepEqual(kinds, { "fax lines": 1, "fax lines count": 1 });
    const [list] = statements("fax lines");
    assert.equal(list.sql, B.faxLinesStatements(B.faxLinesAsk({})).list.sql, "the helper's statement, as written");
    assert.deepEqual(list.replacements, { limit: 25, offset: 0 });
    /* six lines of three companies: three questions, not six */
    const asked = world.sms.calls.filter((one) => one.endpoint === "fax/usage");
    assert.equal(asked.length, 3);
    assert.deepEqual(asked.map((one) => [one.user.company_uuid, [...one.data.lines].sort()]).sort(), [
        [COMPANY, [FAX_LINE, SECOND_LINE, "+12125550190"].sort()], [OTHER_COMPANY, [THIRD_LINE, "+12125550103"].sort()], [THIRD_COMPANY, ["+12125550192"]],
    ].sort());
    assert.equal(asked.every((one) => one.user.uuid === STAFF), true, "and it is the administrator who asks");
    assert.equal(world.sms.calls.length, 3, "nothing else is asked of the SMS service");
    /* the licences of the companies with live lines, in one read; their live lines in order, in one read */
    assert.deepEqual(world.bo.modelReads.filter((read) => read.model !== "AddonPlanOverride").map((read) => read.model).sort(), ["CompanyAddon", "DIDNumber"]);
    /* whether a plan includes the licence is asked once for each PLAN whose company holds one - Acme's - not once a company and not once a line */
    const included = world.bo.modelReads.filter((read) => read.model === "AddonPlanOverride");
    assert.deepEqual(included.map((read) => read.options.where), [{ plan_uuid: PLAN, state: "INCLUDED" }]);
    const held = world.bo.modelReads.find((read) => read.model === "CompanyAddon").options.where;
    assert.deepEqual([[...held.company_uuid].sort(), held.addon_id, held.status], [[COMPANY, OTHER_COMPANY].sort(), "fax", ["ACTIVE", "CANCELLED"]]);
});

test("NEGATIVE CONTROL 4: asking the SMS service once a LINE would be six questions for this page - which is what the test above would catch", async () => {
    startLines();
    const { SmsApiService } = require(at("services/SmsApiService.js"));
    const rows = (await lines()).body.data.result.rows;
    world.sms.calls = [];
    for (const row of rows) await SmsApiService.callSmsApi("fax/usage", "POST", { lines: [row.did_number] }, { company_uuid: row.company_uuid, uuid: STAFF });
    assert.equal(world.sms.calls.length, 6);
    assert.throws(() => assert.equal(world.sms.calls.length, 3));
});

test("4: the filters and the page are handed to the database as values - a company, a state, a search, a page", async () => {
    startLines();
    let out = await lines({ company_uuid: COMPANY });
    assert.deepEqual([out.body.data.result.total, out.body.data.result.rows.map((row) => row.uuid)], [3, ["did-2", "did-1", "gone-1"]]);
    assert.deepEqual(statements("fax lines").at(-1).replacements, { company: COMPANY, limit: 25, offset: 0 });
    for (const [state, uuids] of [["live", ["did-2", "did-3", "did-1"]], ["released", ["did-4"]], ["gone", ["gone-1", "gone-3"]]]) {
        out = await lines({ state });
        assert.deepEqual([out.body.data.result.total, out.body.data.result.rows.map((row) => row.uuid)], [uuids.length, uuids], state);
        assert.equal(out.body.data.result.rows.every((row) => row.state === state), true);
    }
    out = await lines({ search: "bolt" });
    assert.deepEqual(out.body.data.result.rows.map((row) => row.uuid), ["did-3", "did-4"]);
    out = await lines({ search: "cole" });
    assert.deepEqual(out.body.data.result.rows.map((row) => row.uuid), ["gone-1"]);
    out = await lines({ search: "555-0102" });
    assert.deepEqual(out.body.data.result.rows.map((row) => row.uuid), ["did-3"]);
    /* a page of two: the total is of all the lines, and only the companies on the page are asked about */
    world.sms.calls = [];
    out = await lines({ page: 2, limit: 2 });
    assert.deepEqual([out.body.data.result.total, out.body.data.result.page, out.body.data.result.limit, out.body.data.result.rows.map((row) => row.uuid)], [6, 2, 2, ["did-1", "did-4"]]);
    assert.deepEqual(statements("fax lines").at(-1).replacements, { limit: 2, offset: 2 });
    assert.equal(world.sms.calls.length, 2);
    /* the licence behind a line does not depend on which page it is seen on */
    assert.deepEqual(out.body.data.result.rows[0].licence, { status: "ACTIVE", unit_price: 10, ends_at: null, included: false });
    out = await lines({ page: 9 });
    assert.deepEqual([out.body.data.result.total, out.body.data.result.rows], [6, []]);
    /* the organisation the back office is open for */
    out = await lines({}, OTHER_ORG);
    assert.deepEqual(out.body.data.result.rows.map((row) => row.uuid), ["gone-3"]);
    out = await lines({}, ORG);
    assert.equal(out.body.data.result.total, 5);
});

test("4: a filter that cannot be read is refused with a sentence, and nothing is read", async () => {
    startLines();
    for (const [body, message] of [[{ state: "sold" }, "The state must be live, released or gone."], [{ company_uuid: "a b" }, "That is not a company's id."], [{ page: 0 }, "The page and the limit must be whole numbers of 1 or more."], [{ limit: "many" }, "The page and the limit must be whole numbers of 1 or more."],
        [{ page: 10001 }, "There is no page that far: the page must be no more than 10000."], [{ page: 1e18 }, "There is no page that far: the page must be no more than 10000."]]) {
        const out = await lines(body);
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message }], JSON.stringify(body));
    }
    assert.deepEqual(world.bo.statements, []);
    assert.equal(world.sms.calls.length, 0);
    /* an organisation that is named and cannot be read is refused the same way */
    const out = await lines({}, "");
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "The organisation named in X-ORG-ID is not an organisation's id." }]);
    assert.deepEqual(world.bo.statements, []);
});

test("4: when the SMS service cannot be asked the list is still answered - the figures null, not 0, everything else there, and one line in the log for each company", async () => {
    startLines();
    world.bo.usage = async () => { throw new W.SmsApiError("SMS API is temporarily unavailable #fax/usage", 503); };
    const { result: out, lines: said } = await quiet(() => lines());
    assert.equal(out.statusCode, 200);
    const rows = out.body.data.result.rows;
    assert.equal(rows.length, 6);
    for (const row of rows) assert.deepEqual([row.used, row.remaining, row.faxes, row.charged_pages, row.cost], [null, null, null, null, null], row.uuid);
    assert.deepEqual([rows[2].company_name, rows[2].licence, rows[2].state, out.body.data.result.included_pages], ["Acme", { status: "ACTIVE", unit_price: 10, ends_at: null, included: false }, "live", 1000]);
    for (const row of rows) assert.deepEqual(row.unread, ["usage"], `${row.uuid}: and the row says the usage was not read`);
    assert.deepEqual(out.body.data.result.unread, [], "what a line includes WAS read");
    assert.equal(said.length, 3);
    assert.equal(said.every((line) => /^BACK_OFFICE_UNREAD part=fax lines: the usage of company \S+ reason=SMS API is temporarily unavailable #fax\/usage$/.test(line)), true);
});

test("4: one company's usage failing does not take another's with it; an answer that cannot be read is no answer", async () => {
    startLines();
    const real = world.bo.usage;
    world.bo.usage = async (data, user) => {
        if (user.company_uuid === COMPANY) throw new Error("socket hang up");
        if (user.company_uuid === THIRD_COMPANY) return { status: 200, data: { success: true, data: { message: "Success", result: { lines: "not a list" } } } };
        return real(data, user);
    };
    const { result: out, lines: said } = await quiet(() => lines());
    const rows = out.body.data.result.rows;
    assert.deepEqual(rows.map((row) => [row.uuid, row.used]), [["did-2", null], ["did-3", 1000], ["did-1", null], ["did-4", 0], ["gone-1", null], ["gone-3", null]]);
    assert.deepEqual(rows.map((row) => row.unread), [["usage"], [], ["usage"], [], ["usage"], ["usage"]]);
    assert.equal(said.length, 2);
    assert.equal(said.some((line) => line.endsWith("reason=the SMS service's answer could not be read")), true);
});

test("4: an SMS service that does not answer is waited for no longer than the patience set - and then the list is answered without it", async () => {
    startLines();
    const patience = store.settings.usageWaitMs;
    store.settings.usageWaitMs = 40;
    world.bo.usage = () => new Promise(() => {});
    try {
        const began = Date.now();
        const { result: out, lines: said } = await quiet(() => lines());
        assert.equal(out.statusCode, 200);
        assert.equal(Date.now() - began < 2000, true);
        assert.equal(out.body.data.result.rows.every((row) => row.used === null), true);
        assert.equal(said.every((line) => line.endsWith("reason=no answer within 40 ms")), true);
    }
    finally { store.settings.usageWaitMs = patience; }
    assert.equal(patience > 0 && patience <= 10000, true);
});

test("NEGATIVE CONTROL 4: licences that could not be read are not 'holds none' - `licence` is null either way, and the row's `unread` tells them apart", async () => {
    startLines();
    /* Bolt holds no fax licence: its live line's licence is null, and that was read */
    const read = (await lines()).body.data.result.rows;
    assert.deepEqual([read[1].uuid, read[1].licence, read[1].unread], ["did-3", null, []]);
    /* the licence rows cannot be read: every LIVE line says so; a released or gone line has no licence to read */
    world.bo.heldFail = new Error("held rows unreadable");
    let { result: out, lines: said } = await quiet(() => lines());
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.result.rows.map((row) => [row.uuid, row.state, row.licence, row.unread]), [
        ["did-2", "live", null, ["licence"]], ["did-3", "live", null, ["licence"]], ["did-1", "live", null, ["licence"]],
        ["did-4", "released", null, []], ["gone-1", "gone", null, []], ["gone-3", "gone", null, []],
    ]);
    assert.equal(out.body.data.result.rows[2].used, 12);
    assert.deepEqual(said, ["BACK_OFFICE_UNREAD part=fax lines: the licences held reason=held rows unreadable"]);
    /* the lines' order cannot be read: the same */
    startLines();
    world.bo.numbersFail = new Error("numbers unreadable");
    ({ result: out, lines: said } = await quiet(() => lines()));
    assert.deepEqual(out.body.data.result.rows.slice(0, 3).map((row) => row.unread), [["licence"], ["licence"], ["licence"]]);
    /* whether the plan includes the licence cannot be read: the companies on that plan with a licence say so; a company that holds none was not asked about */
    startLines();
    world.bo.includedFail = new Error("overrides unreadable");
    ({ result: out, lines: said } = await quiet(() => lines()));
    assert.deepEqual(out.body.data.result.rows.slice(0, 3).map((row) => [row.uuid, row.licence, row.unread]), [["did-2", null, ["licence"]], ["did-3", null, []], ["did-1", null, ["licence"]]]);
    assert.deepEqual(said, [`BACK_OFFICE_UNREAD part=fax lines: whether plan ${PLAN} includes the licence reason=overrides unreadable`]);
});

test("NEGATIVE CONTROL 4: an allowance that could not be read is not 'not set' - `included_pages` is null either way, and the answer's `unread` tells them apart", async () => {
    startLines();
    world.catalogue = [faxEntry({ grants: null }), otherEntry()];
    let out = await lines();
    assert.deepEqual([out.body.data.result.included_pages, out.body.data.result.unread], [null, []], "not set: that was read");
    assert.deepEqual([out.body.data.result.rows[2].used, out.body.data.result.rows[2].remaining], [12, null], "and nothing is 'remaining' of an allowance that is not set");
    startLines();
    world.bo.catalogueFail = new Error("catalogue unreadable");
    const { result, lines: said } = await quiet(() => lines());
    out = result;
    assert.equal(out.statusCode, 200);
    assert.deepEqual([out.body.data.result.included_pages, out.body.data.result.unread], [null, ["included_pages"]], "could not be read");
    assert.deepEqual(said, ["BACK_OFFICE_UNREAD part=fax lines: the pages a line includes reason=catalogue unreadable"]);
    assert.equal(out.body.data.result.rows.length, 6, "and the list is answered");
});

test("4: a licence the company's plan INCLUDES says so and keeps the price it is stored at - it is renewed at nothing, and without the word it read as a licence that costs", async () => {
    startLines();
    /* Standard includes fax: Acme's two licences are held at no charge */
    world.overrides = [instance({ uuid: "o-1", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "INCLUDED", override_price: null })];
    /* Bolt, on the same plan, holds one too; Cobalt's plan does not include it */
    world.held.push(heldRow({ uuid: "held-3", company_uuid: OTHER_COMPANY, qty: 1, unit_price: "10.0000", starts_at: "2026-09-10" }));
    const rows = (await lines()).body.data.result.rows;
    assert.deepEqual(rows.slice(0, 3).map((row) => [row.uuid, row.licence]), [
        ["did-2", { status: "CANCELLED", unit_price: 7.5, ends_at: "2099-01-01", included: true }],
        ["did-3", { status: "ACTIVE", unit_price: 10, ends_at: null, included: true }],
        ["did-1", { status: "ACTIVE", unit_price: 10, ends_at: null, included: true }],
    ]);
    /* one question for the one plan the three lines' companies are on */
    assert.equal(world.bo.modelReads.filter((read) => read.model === "AddonPlanOverride").length, 1);
    /* it is the renewal's own answer: the same rows, asked of the renewal, are charged nothing */
    const renewed = await require(at("helpers/faxLicenceStore.js")).rowsForRenewal(world.held.filter((row) => row.company_uuid === COMPANY).map((row) => row.get()), PLAN);
    assert.deepEqual(renewed.map((row) => [row.unit_price, row.included_in_plan]), [[0, true], [0, true]]);
    /* a plan that sells it as an add-on, at its own price or the catalogue's: not included */
    world.overrides = [instance({ uuid: "o-1", addon_uuid: "addon-fax", plan_uuid: PLAN, state: "ADD_ON", override_price: "7.5000" })];
    world.bo.modelReads = [];
    assert.deepEqual((await lines()).body.data.result.rows.slice(0, 3).map((row) => row.licence.included), [false, false, false]);
    /* a company on another plan is asked about its own plan */
    world.overrides = [instance({ uuid: "o-2", addon_uuid: "addon-fax", plan_uuid: OTHER_PLAN, state: "INCLUDED", override_price: null })];
    world.bo.companies[0].plan_uuid = OTHER_PLAN;
    const mixed = (await lines()).body.data.result.rows;
    assert.deepEqual(mixed.slice(0, 3).map((row) => [row.company_name, row.licence.included]), [["Acme", false], ["Bolt", true], ["Acme", false]]);
});

test("NEGATIVE CONTROL 4: whatever else the database's row or the SMS service's answer carries - a document's address, a file name, an address, what a fax said - none of it is in the answer", async () => {
    startLines();
    world.bo.extraColumns = {
        mediaUrl: "https://api.example.com/api/media/direct/company-1/fax/inbound-77.pdf", storedMediaUrl: "s3://bucket/fax/77.pdf", fileName: "contract-signed.pdf", document: "JVBERi0xLjQK",
        address: "1 Test St", city: "Columbus", postal_code: "43004", settings: "{\"k\":\"v-in-settings\"}", forward_call_actions: "{\"to\":\"+14155550199\"}", did_status_response: { secret: "carrier-said" }, email: "ada@example.com",
    };
    world.bo.usageExtras = { fileName: "last-fax.pdf", mediaUrl: "https://carrier.example/fax/9", to: "+14155550188", remoteName: "A Sender", failureDetail: "Dear Sir" };
    const out = await lines();
    const rows = out.body.data.result.rows;
    assert.equal(rows.length, 6);
    for (const row of rows) assert.deepEqual(Object.keys(row), ROW_FIELDS, row.uuid);
    assert.deepEqual(Object.keys(out.body.data.result), ["total", "page", "limit", "included_pages", "rows", "unread"]);
    const said = JSON.stringify(out.body);
    for (const kept of ["pdf", "contract", "JVBERi", "Test St", "Columbus", "43004", "v-in-settings", "+14155550199", "carrier-said", "ada@example.com", "last-fax", "carrier.example", "+14155550188", "A Sender", "Dear Sir", "s3://", "3061122464919586658"]) {
        assert.equal(said.includes(kept), false, kept);
    }
    /* THE CONTROL: the database's own rows, as the stand-in handed them over, carry every one of the first group - so the answer is clean because of how a row is made */
    const db = require(at("config/database.js")).sequelize;
    const statement = B.faxLinesStatements(B.faxLinesAsk({})).list;
    const raw = JSON.stringify(await db.query(statement.sql, { replacements: statement.replacements, type: "SELECT" }));
    for (const kept of ["inbound-77.pdf", "contract-signed.pdf", "1 Test St", "carrier-said", "3061122464919586658"]) assert.equal(raw.includes(kept), true, kept);
    /* and the answer is the one given without any of it */
    world.bo.extraColumns = null; world.bo.usageExtras = null;
    assert.deepEqual((await lines()).body.data.result.rows.map(({ days_left, ...row }) => row), rows.map(({ days_left, ...row }) => row));
});

/* =============================================================================
 * 5. POST /api/admin/fax/lines/carrier
 * ========================================================================== */

const carrier = (body, org) => call((req, out) => office.faxLineCarrier(req, out), { body, headers: withOrg(org) });
const startCarrier = () => {
    startLines();
    world.telnyx.held = [
        { id: "3061122464919586658", phone_number: FAX_LINE, status: "active", connection_id: "2812968424959739042" },
        /* a number that merely CONTAINS the digits asked for is not the number */
        { id: "3061122464919586659", phone_number: `${SECOND_LINE}9`, status: "active", connection_id: "other" },
    ];
};

test("5: what the carrier says about one line - asked by its number, on its company's account, and only looked up", async () => {
    startCarrier();
    let out = await carrier({ uuid: "did-1" });
    /* THE ANSWER, as the screens are given it */
    assert.deepEqual([out.statusCode, out.body], [200, { success: true, data: { message: "Success", result: { listed: true, status: "active", application: "2812968424959739042" } } }]);
    assert.deepEqual(world.telnyx.lookups, [FAX_LINE]);
    assert.deepEqual(world.bo.carrierAccounts, [COMPANY]);
    /* a line the carrier does not list */
    out = await carrier({ uuid: "did-2" });
    assert.deepEqual([out.statusCode, out.body.data.result], [200, { listed: false, status: null, application: null }]);
    /* a line that has gone is still looked up: has the carrier really let it go? */
    out = await carrier({ uuid: "gone-1" });
    assert.deepEqual([out.statusCode, out.body.data.result, world.telnyx.lookups.at(-1)], [200, { listed: false, status: null, application: null }, "+12125550190"]);
    /* one question each, and nothing else: nothing ordered, nothing released, nothing deleted, nothing written */
    assert.equal(world.telnyx.lookups.length, 3);
    assert.deepEqual([world.telnyx.orders, world.telnyx.releases, world.telnyx.deletes], [[], [], []]);
    assert.deepEqual(statements().map((statement) => statement.name), ["one fax line", "one fax line", "one fax line"]);
    assert.equal(world.sms.calls.length, 0, "the list is not read and the SMS service is not asked");
});

test("NEGATIVE CONTROL 5: when the carrier cannot be asked the answer is 502 and a sentence - never 'not listed', and never the carrier's own words", async () => {
    for (const [name, arrange, reason] of [
        ["the carrier refuses", () => { world.telnyx.lookupFails = W.telnyxError(401, "Authentication failed: key ending 9XyZ"); }, /reason=401 Authentication failed/],
        ["the carrier does not answer", () => { world.telnyx.lookupFails = new Error("connect ETIMEDOUT 192.0.2.10:443"); }, /reason=connect ETIMEDOUT/],
        ["an answer that is not a list", () => { world.telnyx.listAnswer = { errors: [{ detail: "x" }] }; }, /reason=the carrier's list of numbers could not be read/],
        ["no key is stored", () => { world.telnyxDetails = { telnyx_api_key: "" }; }, /reason=no Telnyx key is stored for this company, so Telnyx was not asked/],
    ]) {
        startCarrier();
        arrange();
        const { result: out, lines: said } = await quiet(() => carrier({ uuid: "did-1" }));
        assert.deepEqual([out.statusCode, out.body], [502, { success: false, message: "The carrier could not be asked about this number just now. Nothing was changed. Please try again in a moment." }], name);
        assert.equal(JSON.stringify(out.body).includes("listed"), false, name);
        assert.equal(/9XyZ|ETIMEDOUT|192\.0\.2\.10/.test(JSON.stringify(out.body)), false, `${name}: the carrier's words stay in the log`);
        assert.equal(said.length, 1, name);
        assert.match(said[0], /^BACK_OFFICE_CARRIER_NOT_ASKED line=did-1 /);
        assert.match(said[0], reason, name);
    }
});

test("5: a line that is not there is 404, a request that names none is 422, and a call number is not a fax line", async () => {
    startCarrier();
    let out = await carrier({ uuid: "did-nowhere" });
    assert.deepEqual([out.statusCode, out.body], [404, { success: false, message: "That fax line was not found." }]);
    out = await carrier({ uuid: "did-5" });
    assert.equal(out.statusCode, 404, "a call number");
    out = await carrier({ uuid: "gone-2" });
    assert.equal(out.statusCode, 404, "an archived call number");
    out = await carrier({});
    assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "Say which fax line: uuid." }]);
    assert.deepEqual(world.telnyx.lookups, [], "the carrier was asked about none of them");
    /* a line of a company outside the organisation the back office is open for is not found */
    out = await carrier({ uuid: "did-1" }, OTHER_ORG);
    assert.equal(out.statusCode, 404);
    out = await carrier({ uuid: "did-1" }, ORG);
    assert.equal(out.statusCode, 200);
    out = await carrier({ uuid: "did-1" }, "A".repeat(65));
    assert.equal(out.statusCode, 422);
});

/* =============================================================================
 * 6. GET /api/admin/did/inventory/list
 * ========================================================================== */

test("6: each stock number also says whether it is a fax line and who it is sold to - and everything it said before, state included", async () => {
    startLines();
    const kinds = await statementsOf(async () => {
        const out = await call(adminNumbers.getInventoryList, { query: {} });
        assert.equal(out.statusCode, 200);
        const result = out.body.data.result;
        assert.deepEqual(result.rows.map((row) => [row.uuid, row.is_fax_line, row.sold_to]), [
            ["did-1", true, { company_uuid: COMPANY, company_name: "Acme" }],
            ["did-2", true, { company_uuid: COMPANY, company_name: "Acme" }],
            ["did-3", true, null],
            ["gone-1", true, null],
            ["shelf-1", false, null], ["shelf-2", false, null],
        ]);
        /* THE ROW, as the screens are given it */
        assert.deepEqual(result.rows[0], { uuid: "did-1", did_number: "12125550100", did_type: "local", company_uuid: COMPANY, company_name: "Acme", state: "assigned", stage: "live", status: "sold", monthly_cost: 0,
            is_fax_line: true, sold_to: { company_uuid: COMPANY, company_name: "Acme" } });
        /* what the list said is what it says: the same rows, fields and values, and the rest of the answer */
        const was = STOCK_ANSWER();
        for (const [index, row] of was.rows.entries()) for (const key of Object.keys(row)) assert.deepEqual(result.rows[index][key], row[key], `${row.uuid}.${key}`);
        assert.deepEqual([result.count, result.states, result.page, result.limit], [was.count, was.states, was.page, was.limit]);
    });
    assert.deepEqual(kinds, { "stock fax lines": 1 }, "one statement for the page");
    assert.deepEqual([...statements("stock fax lines")[0].replacements.uuids].sort(), ["did-1", "did-2", "did-3", "gone-1", "shelf-1", "shelf-2"]);
});

test("6: when which numbers are fax lines cannot be read, a row says null - and the list is answered", async () => {
    startLines();
    world.bo.stockFaxFails = new Error("Illegal mix of collations");
    const { result: out, lines: said } = await quiet(() => call(adminNumbers.getInventoryList, { query: {} }));
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.result.rows.map((row) => row.is_fax_line), [null, null, null, null, null, null]);
    assert.deepEqual(out.body.data.result.rows.map((row) => Boolean(row.sold_to)), [true, true, false, false, false, false]);
    assert.deepEqual(said, ["BACK_OFFICE_UNREAD part=stock list: which numbers are fax lines reason=Illegal mix of collations"]);
});

/* =============================================================================
 * It only reads
 * ========================================================================== */

test("everything the patch adds only READS: every statement is a SELECT, no row is written, the carrier and the SMS service are only asked", async () => {
    startCompany();
    const lineFixture = () => { const plans = world.plans; const overrides = world.overrides; const held = world.held; const actions = world.bo.actions; const licences = world.licences; const company = Object.assign({}, world.company); startLines(); world.plans = plans; world.overrides = overrides; world.held = world.held.concat(held); world.bo.actions = actions; world.licences = licences; Object.assign(world.company, company); };
    lineFixture();
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: FAX_LINE, status: "active", connection_id: "conn-1" }];
    const before = JSON.stringify({ company: world.company, numbers: world.numbers, held: world.held, plans: world.plans, overrides: world.overrides, bills: world.bills, requests: world.requests, catalogue: world.catalogue });
    await call(adminPlans.list, { body: {} });
    await call(adminAddons.list, { body: {} });
    await call(adminNumbers.getInventoryList, { query: {} });
    await overview();
    await lines();
    await lines({ search: "acme 555-01", state: "live", company_uuid: COMPANY, page: 2, limit: 1 });
    await carrier({ uuid: "did-1" });
    assert.equal(world.bo.statements.length >= 9, true);
    for (const statement of world.bo.statements) {
        assert.match(statement.sql, /^SELECT /, statement.name);
        assert.equal(/;|\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GET_LOCK|FOR UPDATE)\b|\bREPLACE\s+INTO\b/i.test(statement.sql), false, statement.name);
        assert.equal(statement.type, "SELECT", statement.name);
    }
    assert.equal(JSON.stringify({ company: world.company, numbers: world.numbers, held: world.held, plans: world.plans, overrides: world.overrides, bills: world.bills, requests: world.requests, catalogue: world.catalogue }), before, "no table is what it was not");
    assert.deepEqual([world.did.created, world.did.bulkUpdates, world.did.saved, world.did.destroyed, world.userUpdates], [[], [], [], [], []]);
    assert.deepEqual([world.transactions.committed, world.transactions.rolledBack, world.lock.asked], [0, 0, []]);
    assert.deepEqual([world.telnyx.orders, world.telnyx.releases, world.telnyx.deletes, world.payments], [[], [], [], []]);
    assert.deepEqual([...new Set(world.sms.calls.map((one) => one.endpoint))], ["fax/usage"]);
    /* and the files themselves hold no statement and no model call that writes */
    for (const rel of ["helpers/backOffice.js", "helpers/backOfficeStore.js", "controllers/Admin/BackOfficeController.js", "routers/Admin/faxLinesRoute.js", "routers/Admin/companyOverviewRoute.js"]) {
        const src = fs.readFileSync(at(rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
        assert.equal(/\b(insert into|update \w+ set|delete from|create table|alter table)\b/i.test(src), false, rel);
        assert.equal(/\.(create|update|destroy|save|bulkCreate|upsert|increment|decrement|transaction|sync)\(/.test(src), false, rel);
        assert.equal(/phoneNumbers\.(delete|update)|numberOrders|releaseNumber|deleteNumber/.test(src), false, rel);
    }
});

test("the days a released line is kept are the nightly job's own figure", () => {
    const job = fs.readFileSync(at("controllers/CronController.js"), "utf8");
    const cleanup = job.slice(job.indexOf("    cleanupDeletedDIDNumbersCron() {"));
    const kept = /const cutoffDate = \(0, moment_1\.default\)\(\)\.subtract\((\d+), "days"\)\.toDate\(\);/.exec(cleanup);
    assert.notEqual(kept, null, "the job's statement was found");
    assert.equal(Number(kept[1]), B.RELEASE_KEEP_DAYS);
});

test("the helpers on the tree are the files of this patch, and the files it edits say which cut wrote them", () => {
    const here = W.path.join(__dirname, "..");
    for (const [name, rel] of [["backOffice.js", "helpers/backOffice.js"], ["backOfficeStore.js", "helpers/backOfficeStore.js"], ["BackOfficeController.js", "controllers/Admin/BackOfficeController.js"],
        ["faxLinesRoute.js", "routers/Admin/faxLinesRoute.js"], ["companyOverviewRoute.js", "routers/Admin/companyOverviewRoute.js"]]) {
        assert.equal(fs.readFileSync(at(rel), "utf8"), fs.readFileSync(W.path.join(here, name), "utf8"), rel);
    }
    for (const rel of ["routers/Admin/index.js", "controllers/PlanController.js", "controllers/Admin/PlansController.js", "controllers/Admin/AdminAddonController.js", "controllers/Admin/DidController.js"]) {
        const src = fs.readFileSync(at(rel), "utf8");
        assert.equal(src.includes("MCM_BACK_OFFICE_API_V1"), true, rel);
        /* the stamp, and after it only the stamps of patches that went on
           later (the Stripe test/live switch, 14 Oct, stamps routers/Admin/
           index.js under it: MCM_STRIPE_MODES_CUT) - nothing else */
        assert.match(src, /\/\*MCM_BACK_OFFICE_API_CUT [0-9a-f]{12}\*\/\n(?:\/\*MCM_[A-Z0-9_]+_CUT [0-9a-f]{12}\*\/\n)*$/, rel);
    }
    /* the two files shared with the third round still carry its stamp, under this one */
    for (const rel of ["controllers/PlanController.js", "controllers/Admin/PlansController.js"]) {
        assert.match(fs.readFileSync(at(rel), "utf8"), /\/\*MCM_NUMBERS_ROUND3_CUT [0-9a-f]{12}\*\/\n\/\*MCM_BACK_OFFICE_API_CUT [0-9a-f]{12}\*\/\n$/, rel);
    }
});
