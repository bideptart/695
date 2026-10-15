/* What the back office is told, with no database: node --test test/rules.test.cjs
 *
 *   BACK_OFFICE_HELPER=/path/to/dist/helpers/backOffice.js   tests the installed copy
 *   PLAN_WIRING_HELPER=/path/to/dist/helpers/planWiring.js   with the installed plan rules
 *   FAX_LICENCE_HELPER=/path/to/dist/helpers/faxLicence.js   and the installed licence rules
 *
 * The numbers are the items of docs/BACK-OFFICE-PLANS.md, "What the admin API adds".
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const B = require(process.env.BACK_OFFICE_HELPER || path.join(__dirname, "..", "backOffice.js"));
const planWiring = require(process.env.PLAN_WIRING_HELPER || path.join(__dirname, "..", "..", "plan-wiring", "planWiring.js"));
const faxLicence = require(process.env.FAX_LICENCE_HELPER || path.join(__dirname, "..", "..", "fax-licence", "faxLicence.js"));
const REPO = path.join(__dirname, "..", "..", "..", "..");
const seatCost = planWiring.seatCost;

/* =============================================================================
 * 1. Plans
 * ========================================================================== */

const MONTHLY = { type: "MONTHLY", original_price: 20, discount_price: 0, discount_enabled: false };
const plan = (extra = {}) => Object.assign({ uuid: "plan-a", plan_name: "Standard", status: "A", show_on_pricing: 1, deleted_at: null, billing_model: "PER_SEAT", cost: [MONTHLY] }, extra);

/* The signed-out plan list, as the DATABASE answers it: the rows of the table
   that are not deleted and for which every column of the list's `where` is
   equal - a small integer compared as a figure, a word letter for letter. It
   is written here on its own, and shares nothing with the helper but the
   `where` the list itself asks with. */
const publicListReturns = (rows, where) => rows.filter((row) => (row.deleted_at === null || row.deleted_at === undefined)
    && Object.entries(where).every(([column, wanted]) => (typeof wanted === "number"
        ? row[column] !== null && row[column] !== undefined && row[column] !== "" && Number(row[column]) === wanted
        : row[column] === wanted))).map((row) => row.uuid);

const PLAN_FIXTURE = [
    plan({ uuid: "for-sale" }),
    plan({ uuid: "for-sale-text-flag", show_on_pricing: "1" }),
    plan({ uuid: "for-sale-true-flag", show_on_pricing: true }),
    plan({ uuid: "hidden", show_on_pricing: 0 }),
    plan({ uuid: "hidden-false", show_on_pricing: false }),
    plan({ uuid: "hidden-no-flag", show_on_pricing: null }),
    plan({ uuid: "hidden-other-figure", show_on_pricing: 2 }),
    plan({ uuid: "deactivated", status: "D" }),
    plan({ uuid: "deactivated-and-hidden", status: "D", show_on_pricing: 0 }),
    plan({ uuid: "no-status", status: null }),
    plan({ uuid: "deleted", deleted_at: "2026-09-01T00:00:00.000Z" }),
    plan({ uuid: "no-price", cost: [] }),
    plan({ uuid: "quote", billing_model: "QUOTE", cost: null }),
];

test("1: what 'for sale' means is one object, handed out fresh each time - the two conditions the signed-out plan list has always asked", () => {
    assert.deepEqual(B.publicPlanWhere(), { status: "A", show_on_pricing: 1 });
    const first = B.publicPlanWhere();
    first.status = "D"; first.extra = true;
    assert.deepEqual(B.publicPlanWhere(), { status: "A", show_on_pricing: 1 }, "a caller cannot change it for the next");
    /* every condition has its word for why a plan is not shown */
    for (const column of Object.keys(B.publicPlanWhere())) assert.equal(typeof B.NOT_SHOWN_BECAUSE[column], "string", column);
});

test("1: `shown` is exactly whether the signed-out plan list returns the plan - every plan of the fixture", () => {
    const returned = new Set(publicListReturns(PLAN_FIXTURE, B.publicPlanWhere()));
    assert.deepEqual([...returned], ["for-sale", "for-sale-text-flag", "for-sale-true-flag", "no-price", "quote"]);
    for (const row of PLAN_FIXTURE) assert.equal(B.onPricingPage(row, { seatCost }).shown, returned.has(row.uuid), row.uuid);
});

test("NEGATIVE CONTROL 1: a `shown` that restates the rule its own way disagrees with the public list for some plan of the fixture", () => {
    const returned = new Set(publicListReturns(PLAN_FIXTURE, B.publicPlanWhere()));
    const disagreements = (shown) => PLAN_FIXTURE.filter((row) => shown(row) !== returned.has(row.uuid)).map((row) => row.uuid);
    /* three plausible restatements, each wrong somewhere */
    assert.deepEqual(disagreements((row) => row.status === "A"), ["hidden", "hidden-false", "hidden-no-flag", "hidden-other-figure", "deleted"]);
    assert.deepEqual(disagreements((row) => row.status === "A" && Boolean(row.show_on_pricing)), ["hidden-other-figure", "deleted"]);
    assert.deepEqual(disagreements((row) => row.status !== "D" && row.show_on_pricing === 1 && !row.deleted_at), ["for-sale-text-flag", "for-sale-true-flag", "no-status"]);
    /* and the helper's own, by the same measure: none */
    assert.deepEqual(disagreements((row) => B.forSale(row)), []);
});

test("1: `reason` says why a plan is not shown - deactivated before hidden - and 'no price' for a plan that is returned with nothing a card could print", () => {
    const reason = (uuid) => B.onPricingPage(PLAN_FIXTURE.find((row) => row.uuid === uuid), { seatCost });
    assert.deepEqual(reason("for-sale"), { shown: true, reason: null });
    assert.deepEqual(reason("hidden"), { shown: false, reason: "hidden" });
    assert.deepEqual(reason("hidden-no-flag"), { shown: false, reason: "hidden" });
    assert.deepEqual(reason("hidden-other-figure"), { shown: false, reason: "hidden" });
    assert.deepEqual(reason("deactivated"), { shown: false, reason: "deactivated" });
    assert.deepEqual(reason("deactivated-and-hidden"), { shown: false, reason: "deactivated" });
    assert.deepEqual(reason("no-status"), { shown: false, reason: "deactivated" });
    assert.deepEqual(reason("deleted"), { shown: false, reason: "deactivated" });
    assert.deepEqual(reason("no-price"), { shown: true, reason: "no price" });
    /* a plan sold on a quote has no price on purpose */
    assert.deepEqual(reason("quote"), { shown: true, reason: null });
    /* only the three words, or null */
    for (const row of PLAN_FIXTURE) assert.equal([null, "deactivated", "hidden", "no price"].includes(B.onPricingPage(row, { seatCost }).reason), true, row.uuid);
});

test("1: a monthly price is read by the renewal's own rule for what a seat costs - text or a list, a discount honoured, nothing guessed", () => {
    assert.equal(B.monthlyPrice(plan(), seatCost), 20);
    assert.equal(B.monthlyPrice(plan({ cost: JSON.stringify([MONTHLY]) }), seatCost), 20, "the column is text on some rows");
    assert.equal(B.monthlyPrice(plan({ cost: [{ type: "MONTHLY", original_price: 20, discount_price: 15, discount_enabled: true }] }), seatCost), 15);
    assert.equal(B.monthlyPrice(plan({ cost: [{ type: "YEARLY", original_price: 200 }] }), seatCost), null, "a yearly price is not a monthly one");
    assert.equal(B.monthlyPrice(plan({ cost: [{ type: "MONTHLY", original_price: null }] }), seatCost), null);
    assert.equal(B.monthlyPrice(plan({ cost: [{ type: "MONTHLY", original_price: "" }] }), seatCost), null, "an empty price is not 0");
    assert.equal(B.monthlyPrice(plan({ cost: "not json" }), seatCost), null);
    assert.equal(B.monthlyPrice(plan({ cost: null }), seatCost), null);
    assert.equal(B.monthlyPrice(plan(), undefined), null, "with no rule to read it by, nothing is read");
    assert.equal(B.onPricingPage(plan({ cost: [{ type: "MONTHLY", original_price: 0 }] }), { seatCost }).reason, null, "a price of 0 that was set is a price");
});

test("1: the companies on each plan are counted in ONE grouped statement for the whole page, and the settings read in one", () => {
    const plans = ["plan-a", "plan-b", "plan-c"];
    const counts = B.planCountsStatement(plans);
    assert.match(counts.sql, /^SELECT c\.plan_uuid, COUNT\(\*\) AS companies_count, SUM\(.*\) AS companies_active_count FROM companies c WHERE c\.deleted_at IS NULL AND c\.plan_uuid IN \(:plans\) GROUP BY c\.plan_uuid$/);
    assert.deepEqual(counts.replacements, { plans });
    for (const uuid of plans) assert.equal(counts.sql.includes(uuid), false, "no plan is written into the statement");
    const overrides = B.planOverridesStatement(plans);
    assert.match(overrides.sql, /FROM addon_plan_overrides o JOIN addon_catalogue a ON a\.uuid = o\.addon_uuid WHERE o\.plan_uuid IN \(:plans\)$/);
    assert.deepEqual(overrides.replacements, { plans });
    /* a plan is the platform's: its companies are counted across it, whichever organisation the back office is open for */
    assert.deepEqual(B.planCountsStatement(plans, "org-1"), counts, "an organisation handed in is not used");
    assert.equal(/website_uuid|:org/.test(counts.sql), false);
});

const CELL = { id: "fax", name: "Internet fax", per: "number", state: "ADD_ON", price: 10, setup_fee: 0.79, purchasable: true, reason: null };

test("1: a plan's row gains its companies, whether it is on the pricing page, and each add-on's stored setting beside the public cell", () => {
    const rows = [
        plan({ uuid: "plan-a", addons: [CELL, Object.assign({}, CELL, { id: "ai-copilot", name: "AI Copilot" })] }),
        plan({ uuid: "plan-b", status: "D", addons: [CELL] }),
        plan({ uuid: "plan-c", addons: [] }),
    ];
    const made = B.adminPlanRows(rows, {
        seatCost,
        counts: [{ plan_uuid: "plan-a", companies_count: 7, companies_active_count: "5" }, { plan_uuid: "plan-b", companies_count: "2", companies_active_count: "0" }],
        overrides: [
            { plan_uuid: "plan-a", addon_key: "fax", state: "ADD_ON", override_price: "7.5000" },
            { plan_uuid: "plan-b", addon_key: "fax", state: "INCLUDED", override_price: null },
            { plan_uuid: "plan-b", addon_key: "ai-copilot", state: "NOT_AVAILABLE", override_price: null },
        ],
    });
    assert.deepEqual(made.map((row) => [row.uuid, row.companies_count, row.companies_active_count, row.on_pricing_page]), [
        ["plan-a", 7, 5, { shown: true, reason: null }],
        ["plan-b", 2, 0, { shown: false, reason: "deactivated" }],
        /* a plan no company is on is not in a grouped answer: that is 0 */
        ["plan-c", 0, 0, { shown: true, reason: null }],
    ]);
    assert.deepEqual(made[0].addons, [
        Object.assign({}, CELL, { override: "ADD_ON", override_price: 7.5 }),
        /* no setting is null - not "ADD_ON" */
        Object.assign({}, CELL, { id: "ai-copilot", name: "AI Copilot", override: null, override_price: null }),
    ]);
    assert.deepEqual(made[1].addons, [Object.assign({}, CELL, { override: "INCLUDED", override_price: null })]);
    assert.deepEqual(made[2].addons, []);
    /* what the row carried is still there, and the rows handed in are not changed */
    assert.equal(made[0].plan_name, "Standard");
    assert.equal("override" in rows[0].addons[0], false);
    /* the cell is the public list's: every field of it, as it was */
    for (const key of Object.keys(CELL)) assert.equal(made[0].addons[0][key], CELL[key], key);
});

test("1: a part that could not be read is null - never 0 companies, never 'no setting'", () => {
    const rows = [plan({ uuid: "plan-a", addons: [CELL] })];
    const noCounts = B.adminPlanRows(rows, { seatCost, counts: null, overrides: [] })[0];
    assert.equal(noCounts.companies_count, null);
    assert.equal(noCounts.companies_active_count, null);
    assert.deepEqual(noCounts.addons, [Object.assign({}, CELL, { override: null, override_price: null })]);
    assert.equal(B.adminPlanRows(rows, { seatCost, counts: [], overrides: null })[0].addons, null, "the settings could not be read");
    assert.equal(B.adminPlanRows([plan({ addons: null })], { seatCost, counts: [], overrides: [] })[0].addons, null, "the public cells could not be read");
    /* a count that is not a figure is not one */
    assert.equal(B.adminPlanRows(rows, { seatCost, counts: [{ plan_uuid: "plan-a", companies_count: "many", companies_active_count: null }], overrides: [] })[0].companies_count, null);
    /* a stored state that is not one of the three is no setting; a price that is not a figure is no price */
    assert.deepEqual(B.adminAddonCell(CELL, { state: "sometimes", override_price: "cheap" }), Object.assign({}, CELL, { override: null, override_price: null }));
    assert.deepEqual(B.adminPlanRows([], { seatCost, counts: [], overrides: [] }), []);
});

/* =============================================================================
 * 2. Does an add-on do anything?
 * ========================================================================== */

const portalFiles = () => {
    const found = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) && !/\.d\.ts$/.test(entry.name)) found.push(full);
        }
    };
    walk(path.join(REPO, "src"));
    return found;
};

test("2: the switches the tenant portal reads are the ones written down - src/ scanned again, and the two lists the same in both directions", () => {
    const read = new Set();
    for (const file of portalFiles()) for (const key of B.switchesReadBy(fs.readFileSync(file, "utf8"))) read.add(key);
    const scanned = [...read].sort();
    const written = [...B.SWITCHES_THE_PORTAL_READS].sort();
    assert.deepEqual(scanned.filter((key) => !written.includes(key)), [], "the portal reads a switch that helpers/backOffice does not list: add it to SWITCHES_THE_PORTAL_READS");
    assert.deepEqual(written.filter((key) => !scanned.includes(key)), [], "helpers/backOffice lists a switch the portal no longer reads: take it out of SWITCHES_THE_PORTAL_READS");
    assert.equal(written.length > 50, true, "the scan found the portal");
});

test("2: how a file is scanned - property chains and route guards, optional or not; comments are not code", () => {
    assert.deepEqual(B.switchesReadBy("const a = features?.plan_features?.video?.IS_SHOW && features.plan_features.video.action.view;"), ["video.IS_SHOW", "video.action.view"]);
    assert.deepEqual(B.switchesReadBy("{ path: '/video', guard: { feature: 'video.IS_SHOW', permission: \"video.action.view\" } }"), ["video.IS_SHOW", "video.action.view"]);
    assert.deepEqual(B.switchesReadBy("const { TRANSCRIPTION } = companyFeatures?.plan_features?.advance_call_management?.access ?? {};"), ["advance_call_management.access"]);
    assert.deepEqual(B.switchesReadBy("// features?.plan_features?.phone_system?.VOICEMAIL\n/* plan_features.zzqq */ const x = 1;"), []);
    assert.deepEqual(B.switchesReadBy("const tree = company.plan_features.plan_features;"), [], "unwrapping the tree is not reading a switch");
    assert.deepEqual(B.switchesReadBy("const url = 'https://example.com/a'; const b = f.plan_features.chat.IS_SHOW;"), ["chat.IS_SHOW"], "an address is not a comment");
    assert.deepEqual(B.switchesReadBy(""), []);
});

test("2: the add-on whose held rows are counted is the fax licence's own key", () => {
    assert.deepEqual([...B.HOLDING_READERS], [faxLicence.ADDON_KEY]);
});

test("2: a switch is read when it is one of the paths code reads, or sits under one - not when it merely begins one, and not when it is nowhere", () => {
    const switches = ["video.IS_SHOW", "reports.action", "advance_call_management.access.TRANSCRIPTION"];
    assert.equal(B.switchIsRead("video.IS_SHOW", switches), true);
    assert.equal(B.switchIsRead("reports.action.export", switches), true, "code that holds `reports.action` reads its members by name");
    assert.equal(B.switchIsRead("advance_call_management.access.TRANSCRIPTION", switches), true);
    assert.equal(B.switchIsRead("advance_call_management.access.SCREEN_CAPTURE", switches), false);
    assert.equal(B.switchIsRead("advance_call_management", switches), false, "the start of something read is not a switch that is read");
    assert.equal(B.switchIsRead("video.IS_SHOWN", switches), false, "a longer word is another word");
    assert.equal(B.switchIsRead("reports.actions", switches), false);
    for (const nothing of [null, undefined, "", "   "]) assert.equal(B.switchIsRead(nothing, switches), false);
    assert.equal(B.switchIsRead("video.IS_SHOW", null), false);
});

/* The add-on catalogue as it stood on 695 on 2 Oct 2026: key, switch, on sale here. */
const CATALOGUE = [
    ["international", null, true], ["ai-copilot", "advance_call_management.access.TRANSCRIPTION", true], ["screen-capture", null, true],
    ["spam-watch", null, true], ["compliance", null, true], ["room-device", null, true], ["large-meeting", null, true],
    ["toll-free", null, false], ["extra-number", null, false], ["storage", null, false], ["fax", "messages.action.send_fax", true],
].map(([addon_key, entitlement_key, purchasable]) => ({ addon_key, entitlement_key, purchasable, grants: addon_key === "international" ? { intl_pool_minutes: 2000 } : null }));

test("2: of the catalogue as it stands, two add-ons do something - and six can be bought and change nothing", () => {
    const rows = B.adminAddonRows(CATALOGUE);
    assert.deepEqual(rows.filter((row) => row.does_something).map((row) => row.addon_key), ["ai-copilot", "fax"]);
    assert.deepEqual(rows.filter((row) => !row.does_something && row.purchasable).map((row) => row.addon_key), ["international", "screen-capture", "spam-watch", "compliance", "room-device", "large-meeting"]);
    /* the three that cannot be bought here do nothing either, and nobody is charged for them here */
    assert.deepEqual(rows.filter((row) => !row.does_something && !row.purchasable).map((row) => row.addon_key), ["toll-free", "extra-number", "storage"]);
    /* every row is what it was, with the one field added */
    assert.deepEqual(rows.map((row) => Object.keys(row)), CATALOGUE.map((row) => [...Object.keys(row), "does_something"]));
    assert.equal(rows.every((row) => typeof row.does_something === "boolean"), true);
});

test("2: what makes an add-on do something - its switch being read, or its held rows being read - is data handed to the rule", () => {
    const known = B.readers({ guardKeys: ["campaign.IS_SHOW", "brand_new.IS_SHOW"], holders: ["Storage"] });
    assert.equal(known.switches.includes("brand_new.IS_SHOW"), true, "the plan guard's own table is taken as it stands");
    assert.equal(known.switches.filter((key) => key === "campaign.IS_SHOW").length, 1, "said once");
    assert.deepEqual(known.holders, ["fax", "storage"]);
    assert.equal(B.doesSomething({ addon_key: "new-thing", entitlement_key: "brand_new.IS_SHOW" }, known), true);
    assert.equal(B.doesSomething({ addon_key: "new-thing", entitlement_key: "brand_new.IS_SHOW" }), false, "without that table nothing reads it");
    assert.equal(B.doesSomething({ addon_key: "storage", entitlement_key: null }, known), true, "a reader of what is held");
    assert.equal(B.doesSomething({ addon_key: "FAX", entitlement_key: null }), true, "the key is compared as the catalogue keeps it");
    /* the dialler's flags and the meeting's part of the tree are the server's own reads */
    assert.equal(B.doesSomething({ addon_key: "predictive", entitlement_key: "campaign.access.PREDICTIVE_DIALER" }), true);
    assert.equal(B.doesSomething({ addon_key: "big-rooms", entitlement_key: "video.access.LARGE_ROOM" }), true);
    assert.equal(B.doesSomething(null), false);
});

test("NEGATIVE CONTROL 2: a switch nothing reads, and grants nothing reads, do nothing - whatever the add-on is called and whatever it costs", () => {
    assert.equal(B.doesSomething({ addon_key: "screen-capture", entitlement_key: "screen_capture.IS_SHOW", price: 6, purchasable: 1 }), false);
    assert.equal(B.doesSomething({ addon_key: "screen-capture", entitlement_key: null, price: 6, purchasable: 1 }), false, "as it stands today: no switch at all");
    /* (a switch UNDER an object the portal holds whole - `advance_call_management.access` - is given the benefit of the doubt:
       the code that holds the object reads its members by name, where the scan cannot follow) */
    assert.equal(B.doesSomething({ addon_key: "screen-capture", entitlement_key: "advance_call_management.access.SCREEN_CAPTURE" }), true);
    assert.equal(B.doesSomething({ addon_key: "international", entitlement_key: null, grants: { intl_pool_minutes: 2000 } }), false, "an allowance nobody counts against");
    assert.equal(B.doesSomething({ addon_key: "typo", entitlement_key: "mesages.action.send_fax" }), false);
    assert.equal(B.doesSomething({ addon_key: "fax-copy", entitlement_key: "" }), false);
});

/* =============================================================================
 * 3. A company's plan
 * ========================================================================== */

/* An id that has the shape of a GUID and is not one: three live plans carry such ids. */
const HAND_TYPED = "b7b0c1d2-e3f4-5678-g9h0-abcdefg01234";

test("an id is an opaque key - never held to the shape of a GUID: the lookup decides what it names", () => {
    for (const id of [HAND_TYPED, "a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5", "plan_basic", "7", "A".repeat(64)]) {
        assert.deepEqual(B.overviewAsk({ company_uuid: id }), { ok: true, companyUuid: id }, id);
        assert.equal(B.faxLinesAsk({ company_uuid: id }).companyUuid, id, id);
        assert.deepEqual(B.carrierAsk({ uuid: ` ${id} ` }), { ok: true, uuid: id }, id);
        assert.equal(B.orgOf(id), id, id);
    }
    /* what is not a key at all is refused before anything is looked up: too long, empty, spaced, a list, an operator */
    for (const id of ["A".repeat(65), "", " ", "a b", "a;b", "a'b", "%", ["a"], { $ne: null }, { in: ["a"] }, 7, true, null, undefined]) {
        assert.equal(B.overviewAsk({ company_uuid: id }).ok, false, JSON.stringify(id));
        assert.equal(B.carrierAsk({ uuid: id }).ok, false, JSON.stringify(id));
    }
    /* a plan's id is never checked: it travels as a value, whatever it looks like */
    assert.deepEqual(B.planCountsStatement([HAND_TYPED, "plan with spaces"]).replacements, { plans: [HAND_TYPED, "plan with spaces"] });
    assert.deepEqual(B.planOverridesStatement([HAND_TYPED]).replacements, { plans: [HAND_TYPED] });
    const made = B.adminPlanRows([plan({ uuid: HAND_TYPED, addons: [CELL] })], {
        seatCost, counts: [{ plan_uuid: HAND_TYPED, companies_count: 60, companies_active_count: "44" }], overrides: [{ plan_uuid: HAND_TYPED, addon_key: "fax", state: "INCLUDED", override_price: null }],
    })[0];
    assert.deepEqual([made.companies_count, made.companies_active_count, made.addons[0].override, made.on_pricing_page], [60, 44, "INCLUDED", { shown: true, reason: null }]);
    /* and a company on such a plan, a request for one, a purchase kept for one */
    assert.equal(B.costBoughtAt({ plan_uuid: HAND_TYPED, purchase_plan_detail: { plan_uuid: HAND_TYPED, original_price: 12 } }, seatCost), 12);
    assert.deepEqual(B.pendingRequest({ plan_uuid: HAND_TYPED, action_type: "DOWNGRADE", next_billing_date: "2026-11-05" }, { plan_name: "Starter" }), { type: "DOWNGRADE", plan_uuid: HAND_TYPED, plan_name: "Starter", effective_on: "2026-11-05" });
});

test("3: the overview is asked for by naming a company - and only by an id", () => {
    assert.deepEqual(B.overviewAsk({ company_uuid: "a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5" }), { ok: true, companyUuid: "a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5" });
    for (const body of [undefined, null, {}, { company_uuid: "" }, { company_uuid: 7 }, { company_uuid: ["a"] }, { company_uuid: "a b" }, { company_uuid: "x' OR '1'='1" }, { uuid: "a5bd159a" }]) {
        assert.deepEqual(B.overviewAsk(body), { ok: false, status: 422, message: "Say which company: company_uuid." }, JSON.stringify(body));
    }
});

test("3: a company's status in the back office's words - suspended and deactivated are stored alike and told apart by the last status action", () => {
    assert.equal(B.companyStatus("ACTIVE", null), "ACTIVE");
    assert.equal(B.companyStatus("EXPIRED", "status:SUSPENDED"), "EXPIRED");
    assert.equal(B.companyStatus("INACTIVE", "status:SUSPENDED"), "SUSPENDED");
    assert.equal(B.companyStatus("INACTIVE", "status:INACTIVE"), "INACTIVE");
    assert.equal(B.companyStatus("INACTIVE", null), "INACTIVE");
    assert.equal(B.companyStatus("ACTIVE", "status:SUSPENDED"), "ACTIVE", "activated again since");
    assert.equal(B.companyStatus(null, "status:SUSPENDED"), null);
});

test("3: the seats the next renewal charges for are the company's seats less the ones waiting to be given up", () => {
    assert.equal(B.payableSeats(5, []), 5);
    assert.equal(B.payableSeats(5, [{ is_license_revoked: true }, { is_license_revoked: false }, { is_license_revoked: 1 }, { is_license_revoked: null }]), 3);
    assert.equal(B.payableSeats("4", null), 4);
    assert.equal(B.payableSeats(null, []), null);
    assert.equal(B.payableSeats("", []), null);
});

test("3: the price it bought at is the price kept at the purchase, for the plan it is on - and nothing when that was not kept", () => {
    const bought = { plan_uuid: "plan-a", type: "MONTHLY", original_price: 20, discount_price: 18, discount_enabled: true };
    assert.equal(B.costBoughtAt({ plan_uuid: "plan-a", purchase_plan_detail: bought }, seatCost), 18);
    assert.equal(B.costBoughtAt({ plan_uuid: "plan-a", purchase_plan_detail: JSON.stringify(Object.assign({}, bought, { discount_enabled: false })) }, seatCost), 20, "the column is text on some rows");
    assert.equal(B.costBoughtAt({ plan_uuid: "plan-b", purchase_plan_detail: bought }, seatCost), null, "what was kept is for another plan");
    assert.equal(B.costBoughtAt({ plan_uuid: "plan-a", purchase_plan_detail: { type: "MONTHLY", original_price: 20 } }, seatCost), 20, "an older purchase that named no plan");
    for (const kept of [null, undefined, "", "not json", [], 7]) assert.equal(B.costBoughtAt({ plan_uuid: "plan-a", purchase_plan_detail: kept }, seatCost), null, String(kept));
    assert.equal(B.costBoughtAt({ plan_uuid: "plan-a", purchase_plan_detail: { plan_uuid: "plan-a", original_price: "" } }, seatCost), null, "an empty price is not 0");
});

test("3: an add-on the company holds, field by named field - and nothing else of its row", () => {
    const row = {
        id: 9, uuid: "held-1", company_uuid: "c-1", user_uuid: "u-1", addon_id: "fax", name: "Internet fax", qty: 2, unit_price: "10.0000", setup_fee: "0.79", per: "number",
        entitlement_key: "messages.action.send_fax", status: "CANCELLED", starts_at: "2026-09-01", ends_at: new Date("2026-10-31T00:00:00Z"), charge_token: "pi_secret_looking", included_in_plan: true,
    };
    assert.deepEqual(B.heldAddon(row), { uuid: "held-1", addon_id: "fax", name: "Internet fax", qty: 2, unit_price: 10, per: "number", status: "CANCELLED", starts_at: "2026-09-01", ends_at: "2026-10-31", included: true });
    assert.equal(B.heldAddon(Object.assign({}, row, { included_in_plan: undefined, ends_at: null })).included, false);
    assert.equal(B.heldAddon(Object.assign({}, row, { ends_at: null })).ends_at, null);
    assert.equal(JSON.stringify(B.heldAddon(row)).includes("pi_secret_looking"), false, "the payment's id is not in it");
});

test("3: a request that is waiting says what was asked, for which plan and from when; a cancellation names no plan", () => {
    assert.deepEqual(B.pendingRequest({ plan_uuid: "plan-b", action_type: "UPGRADE", duration: "12", next_billing_date: new Date("2026-11-05T00:00:00Z") }, { plan_name: "Premium" }),
        { type: "UPGRADE", plan_uuid: "plan-b", plan_name: "Premium", effective_on: "2026-11-05" });
    assert.deepEqual(B.pendingRequest({ plan_uuid: "plan-a", action_type: "CANCEL", next_billing_date: "2026-11-05" }, { plan_name: "Standard" }),
        { type: "CANCEL", plan_uuid: null, plan_name: null, effective_on: "2026-11-05" });
    assert.deepEqual(B.pendingRequest({ plan_uuid: "plan-gone", action_type: "DOWNGRADE", next_billing_date: null }, null),
        { type: "DOWNGRADE", plan_uuid: "plan-gone", plan_name: null, effective_on: null });
    assert.equal(B.pendingRequest(null, null), null);
});

test("3: what an administrator did, as one row: when, who, what, and a sentence made from what was kept before and after", () => {
    const before = { plan_uuid: "plan-a", licenses: 4, plan_expiration_date: "2026-10-05", amount: "100.000" };
    assert.deepEqual(B.historyRow({ action: "plan", admin_email: "ops@example.com", reason: "moved at their request", created_at: new Date("2026-10-02T12:43:44Z"),
        before_state: JSON.stringify(before), after_state: JSON.stringify(Object.assign({}, before, { plan_uuid: "plan-b", plan_name: "Basic" })) }),
    { at: "2026-10-02T12:43:44.000Z", admin: "ops@example.com", action: "plan", detail: "Plan changed to Basic - moved at their request" });
    assert.equal(B.historyDetail("plan", before, Object.assign({}, before, { plan_name: "Basic", licenses: 6 }), "more people"), "Plan changed to Basic, 6 seats - more people");
    assert.equal(B.historyDetail("validity", before, Object.assign({}, before, { plan_expiration_date: "2026-11-04" }), "goodwill"), "Plan now ends on 2026-11-04 - goodwill");
    assert.equal(B.historyDetail("status:SUSPENDED", before, before, "unpaid"), "Company suspended - unpaid");
    assert.equal(B.historyDetail("status:ACTIVE", before, before, ""), "Company activated");
    assert.equal(B.historyDetail("funds:add", before, Object.assign({}, before, { amount: 125.5 }), "refund"), "Added $25.50; balance $125.50 - refund");
    assert.equal(B.historyDetail("funds:deduct", before, Object.assign({}, before, { amount: "90" }), "chargeback"), "Deducted $10.00; balance $90.00 - chargeback");
    /* states that cannot be read leave the reason; nothing at all is null */
    assert.equal(B.historyDetail("plan", "not json", null, "why"), "Plan changed - why");
    assert.equal(B.historyDetail("something-new", null, null, "why"), "why");
    assert.equal(B.historyDetail("something-new", null, null, null), null);
    assert.deepEqual(B.historyRow({ action: null, admin_email: null, reason: null, created_at: null, before_state: null, after_state: null }), { at: null, admin: null, action: null, detail: null });
});

test("3: the history is the last twenty actions, newest first, asked for by value", () => {
    const statement = B.historyStatement("company-1");
    assert.match(statement.sql, /^SELECT action, admin_email, reason, before_state, after_state, created_at FROM admin_company_actions WHERE company_uuid = :company ORDER BY id DESC LIMIT :limit$/);
    assert.deepEqual(statement.replacements, { company: "company-1", limit: 20 });
    assert.match(B.lastStatusStatement("company-1").sql, /^SELECT action FROM admin_company_actions WHERE company_uuid = :company AND action LIKE 'status:%' ORDER BY id DESC LIMIT 1$/);
});

const COMPANY = {
    uuid: "company-1", name: "Acme", plan_uuid: "plan-a", plan_status: "ACTIVE", plan_expiration_date: "2026-11-04", plan_duration: 1, licenses: 4, is_trial: "N",
    purchase_plan_detail: { plan_uuid: "plan-a", type: "MONTHLY", original_price: 20, discount_enabled: false }, db_name: "mcm_acme", stripe_token: "cus_x", amount: "12.000",
};
const NEXT_BILL = { plan_amount: 80, addons: [{ addon_id: "fax", name: "Internet fax", qty: 1, unit_price: 10, amount: 10, included: false }], addons_amount: 10, total: 90 };

test("3: the overview's answer - exactly the six parts, each made of named fields, and what could not be read", () => {
    const answer = B.overview({
        company: COMPANY, plan: { uuid: "plan-a", plan_name: "Standard", product_line: "BUSINESS", status: "A", features: { secret: true } }, lastStatusAction: null, nextBill: NEXT_BILL,
        held: [{ uuid: "held-1", addon_id: "fax", name: "Internet fax", qty: 1, unit_price: "10.0000", per: "number", status: "ACTIVE", starts_at: "2026-09-01", ends_at: null }],
        request: null, requestedPlan: null, history: [], seatCost,
    });
    assert.deepEqual(answer, {
        company: { uuid: "company-1", name: "Acme", status: "ACTIVE", is_trial: "N", plan_status: "ACTIVE", plan_expiration_date: "2026-11-04", plan_duration: 1, seats: 4 },
        plan: { uuid: "plan-a", name: "Standard", product_line: "BUSINESS", status: "A", cost_bought_at: 20 },
        next_bill: NEXT_BILL,
        addons: [{ uuid: "held-1", addon_id: "fax", name: "Internet fax", qty: 1, unit_price: 10, per: "number", status: "ACTIVE", starts_at: "2026-09-01", ends_at: null, included: false }],
        pending_request: null,
        history: [],
        unread: [],
    });
    /* nothing of the company's row that was not asked for: no database name, no payment customer, no wallet */
    const said = JSON.stringify(answer);
    for (const kept of ["mcm_acme", "cus_x", "12.000", "secret"]) assert.equal(said.includes(kept), false, kept);
    /* the next bill is the tenant's own object, handed on whole */
    assert.equal(answer.next_bill, NEXT_BILL);
});

test("NEGATIVE CONTROL 3: 'nothing is waiting' and 'it is not known whether anything is waiting' are both null - and only the second is named in `unread`", () => {
    const base = { company: COMPANY, plan: { uuid: "plan-a", plan_name: "Standard", product_line: "BUSINESS", status: "A" }, lastStatusAction: null, nextBill: NEXT_BILL, held: [], request: null, requestedPlan: null, history: [], seatCost };
    const read = B.overview(base);
    const notRead = B.overview(Object.assign({}, base, { failed: ["pending_request"] }));
    assert.deepEqual([read.pending_request, read.unread], [null, []]);
    assert.deepEqual([notRead.pending_request, notRead.unread], [null, ["pending_request"]]);
    /* THE CONTROL: without `unread` the two answers are the same answer */
    const { unread: a, ...first } = read;
    const { unread: b, ...second } = notRead;
    assert.deepEqual(first, second);
    /* every part that can fail, named in one fixed order whatever order they failed in */
    assert.deepEqual(B.overview(Object.assign({}, base, { failed: ["history", "pending_request.plan_name", "company.status", "plan", "next_bill.plan_amount", "pending_request"], held: null, history: null,
        nextBill: { plan_amount: null, addons: null, addons_amount: null, total: null } })).unread, [...B.OVERVIEW_PARTS]);
    assert.deepEqual([...B.OVERVIEW_PARTS], ["plan", "company.status", "next_bill.plan_amount", "next_bill.addons", "addons", "pending_request", "pending_request.plan_name", "history"]);
    /* the next bill's add-ons are null ONLY when they could not be read (none held is an empty list): that is named without being told */
    assert.deepEqual(B.overview(Object.assign({}, base, { nextBill: { plan_amount: 80, addons: null, addons_amount: null, total: null } })).unread, ["next_bill.addons"]);
    /* a plan amount that is null because no price is set WAS read: there is none, and it is not named */
    assert.deepEqual(B.overview(Object.assign({}, base, { nextBill: { plan_amount: null, addons: [], addons_amount: 0, total: null } })).unread, []);
    /* a name that is not a part is not passed on */
    assert.deepEqual(B.overview(Object.assign({}, base, { failed: ["stripe_token", "pending_request"] })).unread, ["pending_request"]);
});

test("3: a part that could not be worked out is null in the overview - never 0, never an empty list", () => {
    const answer = B.overview({ company: Object.assign({}, COMPANY, { licenses: null, plan_duration: null, purchase_plan_detail: null }), plan: null, lastStatusAction: null, nextBill: undefined, held: null, request: null, requestedPlan: null, history: null, seatCost });
    assert.equal(answer.company.seats, null);
    assert.equal(answer.company.plan_duration, null);
    assert.deepEqual(answer.plan, { uuid: "plan-a", name: null, product_line: null, status: null, cost_bought_at: null }, "the plan's row could not be found: it is still named by its id");
    assert.equal(answer.next_bill, null);
    assert.equal(answer.addons, null);
    assert.equal(answer.history, null);
    assert.deepEqual(answer.unread, ["next_bill.plan_amount", "next_bill.addons", "addons", "history"], "and each of them is named as not read");
    assert.equal(B.overview({ company: Object.assign({}, COMPANY, { plan_uuid: null }), history: [], held: [], nextBill: NEXT_BILL, seatCost }).plan, null, "a company on no plan");
    /* a company that is switched off, and why */
    assert.equal(B.overview({ company: Object.assign({}, COMPANY, { plan_status: "INACTIVE" }), lastStatusAction: "status:SUSPENDED", seatCost }).company.status, "SUSPENDED");
});

/* =============================================================================
 * 4. Fax lines
 * ========================================================================== */

test("4: the list is asked with nothing, or with a company, a state, a search, a page and a limit - and what cannot be read is refused, not ignored", () => {
    assert.deepEqual(B.faxLinesAsk({}), { ok: true, companyUuid: null, state: null, search: "", page: 1, limit: 25 });
    assert.deepEqual(B.faxLinesAsk(undefined), B.faxLinesAsk({}));
    assert.deepEqual(B.faxLinesAsk({ company_uuid: " company-1 ", state: "released", search: "  acme  ", page: "3", limit: 50 }),
        { ok: true, companyUuid: "company-1", state: "released", search: "acme", page: 3, limit: 50 });
    assert.deepEqual([...B.FAX_LINE_STATES], ["live", "released", "gone"]);
    for (const state of B.FAX_LINE_STATES) assert.equal(B.faxLinesAsk({ state }).state, state);
    assert.equal(B.faxLinesAsk({ limit: 5000 }).limit, 200, "the most one page holds");
    assert.equal(B.faxLinesAsk({ search: "x".repeat(500) }).search.length, 60);
    assert.deepEqual(B.faxLinesAsk({ company_uuid: null, state: "", search: null, page: "", limit: null }), B.faxLinesAsk({}), "an empty filter is no filter");
    for (const state of ["LIVE", "all", "sold", 1, ["live"], { is: "live" }]) assert.deepEqual(B.faxLinesAsk({ state }), { ok: false, status: 422, message: "The state must be live, released or gone." }, JSON.stringify(state));
    for (const company_uuid of ["a b", "x' OR '1'='1", 7, ["c"], "%"]) assert.deepEqual(B.faxLinesAsk({ company_uuid }), { ok: false, status: 422, message: "That is not a company's id." }, JSON.stringify(company_uuid));
    for (const page of [0, -1, 1.5, "two", true]) {
        assert.equal(B.faxLinesAsk({ page }).ok, false, `page ${page}`);
        assert.equal(B.faxLinesAsk({ limit: page }).ok, false, `limit ${page}`);
    }
});

test("NEGATIVE CONTROL 4: a page beyond the ceiling is refused in a sentence - it never becomes an offset for the database to refuse in its own words", () => {
    assert.equal(B.FAX_LINES_MAX_PAGE, 10000);
    assert.equal(B.faxLinesAsk({ page: 10000 }).page, 10000, "the last page that is answered");
    for (const page of [10001, "10001", 1e9, 9007199254740991, 1e21, "99999999999999999999"]) {
        assert.deepEqual(B.faxLinesAsk({ page }), { ok: false, status: 422, message: "There is no page that far: the page must be no more than 10000." }, String(page));
    }
    /* the furthest offset there can be is a figure the database takes */
    const furthest = B.faxLinesStatements(B.faxLinesAsk({ page: 10000, limit: 200 })).list.replacements;
    assert.deepEqual([furthest.limit, furthest.offset], [200, 1999800]);
    assert.equal(Number.isSafeInteger(furthest.offset), true);
    /* (a limit is not refused for being large: it is cut to the most a page holds) */
    assert.equal(B.faxLinesAsk({ limit: 1e9 }).limit, 200);
});

test("the organisation: no header narrows nothing, a key narrows to it, and a header that is there and cannot be read is REFUSED - it used to narrow nothing", () => {
    assert.deepEqual(B.orgAsk(undefined), { ok: true, org: null });
    assert.deepEqual(B.orgAsk(null), { ok: true, org: null });
    assert.deepEqual(B.orgAsk("0rg00000-0000-4000-8000-000000000001"), { ok: true, org: "0rg00000-0000-4000-8000-000000000001" });
    assert.deepEqual(B.orgAsk("  org_1  "), { ok: true, org: "org_1" });
    for (const header of ["", "   ", "A".repeat(65), "a b", "a,b", "org-1, org-2", "x' OR '1'='1", "%", "*", ["org-1"], ["org-1", "org-2"], { $ne: null }, 7, true]) {
        assert.deepEqual(B.orgAsk(header), { ok: false, status: 422, message: "The organisation named in X-ORG-ID is not an organisation's id." }, JSON.stringify(header));
    }
    /* THE CONTROL: read the old way, each of those was "no organisation" - and the answer was every organisation's */
    for (const header of ["", "   ", "A".repeat(65), "a b", "%"]) assert.equal(B.orgOf(header), "", JSON.stringify(header));
    assert.equal(B.faxLinesStatements(B.faxLinesAsk({}), B.orgOf("a b")).list.sql.includes(":org"), false);
});

test("4: the filters, the order and the page are the database's work - every value travels as a replacement, none as text in the statement", () => {
    const all = B.faxLinesStatements(B.faxLinesAsk({}));
    assert.match(all.list.sql, / ORDER BY FIELD\(f\.state, 'live', 'released', 'gone'\), f\.added_at DESC, f\.did_number LIMIT :limit OFFSET :offset$/);
    assert.equal(/ WHERE (f|c|u)\./.test(all.list.sql.split(") f")[1]), false, "nothing asked for: nothing filtered");
    assert.deepEqual(all.list.replacements, { limit: 25, offset: 0 });
    assert.match(all.count.sql, /^SELECT COUNT\(\*\) AS total FROM \(/);
    assert.deepEqual(all.count.replacements, {});
    /* the three places a line can be, and the company and the person in the same statement */
    assert.match(all.list.sql, /FROM did_numbers d WHERE d\.is_fax_enabled = 1 UNION ALL SELECT .* FROM deleted_did_numbers x WHERE JSON_CONTAINS\(x\.features, '"fax"'\)/);
    assert.match(all.list.sql, /LEFT JOIN companies c ON c\.uuid = f\.company_uuid LEFT JOIN users u ON u\.uuid = f\.user_uuid AND u\.company_uuid = f\.company_uuid/);

    const asked = B.faxLinesStatements(B.faxLinesAsk({ company_uuid: "company-1", state: "gone", search: "Acme 50%_off", page: 3, limit: 10 }), "org-1");
    const filter = "WHERE c.website_uuid = :org AND f.company_uuid = :company AND f.state = :state AND (c.name LIKE :search OR CONCAT_WS(' ', u.first_name, u.last_name) LIKE :search OR REPLACE(f.did_number, '+', '') LIKE :digits)";
    assert.equal(asked.list.sql.includes(` ${filter} ORDER BY`), true);
    assert.equal(asked.count.sql.endsWith(` ${filter}`), true, "the count is of the same lines");
    assert.deepEqual(asked.list.replacements, { org: "org-1", company: "company-1", state: "gone", search: "%Acme 50\\%\\_off%", digits: "%50%", limit: 10, offset: 20 });
    assert.deepEqual(asked.count.replacements, { org: "org-1", company: "company-1", state: "gone", search: "%Acme 50\\%\\_off%", digits: "%50%" });
    for (const value of ["company-1", "gone", "Acme", "org-1"]) assert.equal(asked.list.sql.includes(value.replace("gone", "= 'gone'")), false, value);
    /* a search with fewer than two digits in it does not look at the numbers */
    assert.equal(B.faxLinesStatements(B.faxLinesAsk({ search: "Acme 5" })).list.sql.includes(":digits"), false);
    /* text meant for the statement stays a value */
    const hostile = B.faxLinesStatements(B.faxLinesAsk({ search: "'; DROP TABLE did_numbers; --" }));
    assert.equal(hostile.list.sql.includes("DROP"), false);
    assert.equal(hostile.list.replacements.search, "%'; DROP TABLE did\\_numbers; --%", "and its wildcards mean their own letters");
});

test("4: nothing the list reads is a column that holds a document, a file name, an address or what a fax said", () => {
    const { list } = B.faxLinesStatements(B.faxLinesAsk({ search: "a" }));
    const selected = list.sql.slice("SELECT ".length, list.sql.indexOf(" FROM (")).split(",").map((column) => column.trim());
    assert.deepEqual(selected, ["f.uuid", "f.did_number", "f.company_uuid", "c.name AS company_name", "c.plan_uuid AS company_plan_uuid", "f.user_uuid", "u.first_name", "u.last_name", "f.state", "f.added_at", "f.released_at", "f.carrier_id"]);
    assert.equal(/media|file|document|address|city|postal|settings|forward_call|did_status_response|email|password/i.test(list.sql), false);
});

test("4: the carrier's own id for a number is a run of digits; an order line's id, kept on older rows, is not it", () => {
    assert.equal(B.carrierIdKnown("3061122464919586658"), true);
    assert.equal(B.carrierIdKnown(" 3061122464919586658 "), true);
    assert.equal(B.carrierIdKnown("21007106-a87a-4b0e-9d5c-3f1e5a9c0b11"), false);
    for (const nothing of [null, undefined, "", "   ", "12", "abc"]) assert.equal(B.carrierIdKnown(nothing), false, String(nothing));
});

const licence = (extra = {}) => Object.assign({ uuid: "held-1", addon_id: "fax", qty: 1, unit_price: "10.0000", status: "ACTIVE", starts_at: "2026-09-01", ends_at: null }, extra);

test("4: a line's licence - the company's licences matched to its live lines in order, the ones that are staying first", () => {
    const today = "2026-10-02";
    const behind = (lines, rows) => Object.fromEntries(B.licencesFor(lines, rows, faxLicence.capacity, today));
    assert.deepEqual(behind(["line-1"], [licence()]), { "line-1": { status: "ACTIVE", unit_price: 10, ends_at: null, included: false } });
    /* one row of two licences covers two lines; a third line has none */
    assert.deepEqual(behind(["line-1", "line-2", "line-3"], [licence({ qty: 2 })]), {
        "line-1": { status: "ACTIVE", unit_price: 10, ends_at: null, included: false }, "line-2": { status: "ACTIVE", unit_price: 10, ends_at: null, included: false },
    });
    /* A LICENCE THE PLAN INCLUDES says so - and keeps the price its row is stored with: it is renewed at nothing, and
       without `included` it read as a licence that costs 10 */
    assert.deepEqual(behind(["line-1"], [licence({ included_in_plan: true })]), { "line-1": { status: "ACTIVE", unit_price: 10, ends_at: null, included: true } });
    for (const not of [undefined, false, 1, "true", null]) assert.equal(behind(["line-1"], [licence({ included_in_plan: not })])["line-1"].included, false, String(not));
    /* a stopped licence that is still running covers a line only after the staying ones are used up - whichever was bought first */
    assert.deepEqual(behind(["line-1", "line-2"], [licence({ uuid: "held-0", status: "CANCELLED", starts_at: "2026-08-01", ends_at: "2026-10-31", unit_price: "8" }), licence({ uuid: "held-1" })]), {
        "line-1": { status: "ACTIVE", unit_price: 10, ends_at: null, included: false }, "line-2": { status: "CANCELLED", unit_price: 8, ends_at: "2026-10-31", included: false },
    });
    /* a stopped licence whose time has run out, an ended one and another add-on's row cover nothing */
    assert.deepEqual(behind(["line-1"], [licence({ status: "CANCELLED", ends_at: "2026-10-01" }), licence({ uuid: "held-2", status: "ENDED" }), licence({ uuid: "held-3", addon_id: "ai-copilot" })]), {});
    /* the oldest licence first, among those that stay */
    assert.deepEqual(behind(["line-1"], [licence({ uuid: "held-b", starts_at: "2026-09-10", unit_price: "12" }), licence({ uuid: "held-a", starts_at: "2026-09-01", unit_price: "10" })]), { "line-1": { status: "ACTIVE", unit_price: 10, ends_at: null, included: false } });
    assert.deepEqual(behind([], [licence()]), {});
    assert.deepEqual(behind(["line-1"], null), {});
});

const RAW = {
    uuid: "did-1", did_number: "+12125550100", company_uuid: "company-1", company_name: "Acme", user_uuid: "user-1", first_name: "Ada", last_name: "Admin",
    state: "live", added_at: new Date("2026-10-01T14:10:57Z"), released_at: null, carrier_id: "3061122464919586658",
};
const USAGE = { did_number: "+12125550100", user_uuid: "user-1", user_name: "Ada Admin", used: 12, remaining: 988, faxes: 3, pages: 14, charged_pages: 2, cost: 0.014 };
const ROW_FIELDS = ["uuid", "did_number", "company_uuid", "company_name", "user_uuid", "user_name", "state", "added_on", "released_at", "release_on", "days_left", "licence",
    "used", "remaining", "faxes", "charged_pages", "cost", "carrier_id_known", "unread"];
const LICENCE = { status: "ACTIVE", unit_price: 10, ends_at: null, included: false };

test("4: a live line - who holds it, whose it is, when it was added, the licence behind it and this month's pages", () => {
    assert.deepEqual(B.faxLineRow(RAW, { now: new Date("2026-10-02T09:00:00Z"), usage: USAGE, licence: LICENCE }), {
        uuid: "did-1", did_number: "+12125550100", company_uuid: "company-1", company_name: "Acme", user_uuid: "user-1", user_name: "Ada Admin",
        state: "live", added_on: "2026-10-01", released_at: null, release_on: null, days_left: null,
        licence: { status: "ACTIVE", unit_price: 10, ends_at: null, included: false },
        used: 12, remaining: 988, faxes: 3, charged_pages: 2, cost: 0.014, carrier_id_known: true, unread: [],
    });
    /* a licence the plan includes: the stored price, and the word that it is not charged */
    assert.deepEqual(B.faxLineRow(RAW, { usage: USAGE, licence: Object.assign({}, LICENCE, { included: true }) }).licence, { status: "ACTIVE", unit_price: 10, ends_at: null, included: true });
    assert.equal(B.faxLineRow(RAW, { usage: USAGE, licence: { status: "ACTIVE", unit_price: 10, ends_at: null } }).licence.included, false, "nothing said is not included");
    /* nobody's line, a company whose name could not be read, a line with no licence behind it */
    const bare = B.faxLineRow(Object.assign({}, RAW, { user_uuid: null, first_name: null, last_name: null, company_name: null, carrier_id: null }), { usage: USAGE });
    assert.deepEqual([bare.user_uuid, bare.user_name, bare.company_name, bare.licence, bare.carrier_id_known], [null, null, null, null, false]);
    assert.equal(B.faxLineRow(Object.assign({}, RAW, { first_name: "", last_name: null }), {}).user_name, null, "a person with no name is not an empty name");
    assert.equal(B.faxLineRow(Object.assign({}, RAW, { first_name: " Ada ", last_name: "" }), {}).user_name, "Ada");
});

test("4: a released line says when it was released, the day it is given back and how many days are left; a gone line says only when it was released", () => {
    const released = Object.assign({}, RAW, { state: "released", released_at: new Date("2026-09-20T10:00:00Z") });
    const at = (now) => B.faxLineRow(released, { now: new Date(now), usage: USAGE, licence: LICENCE });
    assert.equal(B.RELEASE_KEEP_DAYS, 30);
    assert.deepEqual([at("2026-10-02T09:00:00Z").released_at, at("2026-10-02T09:00:00Z").release_on, at("2026-10-02T09:00:00Z").days_left], ["2026-09-20T10:00:00.000Z", "2026-10-20", 19]);
    assert.equal(at("2026-09-20T10:00:00Z").days_left, 30, "the moment it was released");
    assert.equal(at("2026-10-20T09:59:59Z").days_left, 1, "its last day");
    assert.equal(at("2026-10-20T10:00:00Z").days_left, 0);
    assert.equal(at("2026-11-30T00:00:00Z").days_left, 0, "kept past its day - by the nightly job's own choice - is 0, not a negative figure");
    assert.equal(at("2026-10-02T09:00:00Z").licence, null, "a released line uses no licence");
    const gone = B.faxLineRow(Object.assign({}, RAW, { state: "gone", released_at: new Date("2026-09-07T08:52:33Z"), carrier_id: "21007106-a87a-4b0e-9d5c-3f1e5a9c0b11" }), { now: new Date("2026-10-02T09:00:00Z"), usage: USAGE });
    assert.deepEqual([gone.state, gone.released_at, gone.release_on, gone.days_left, gone.licence, gone.carrier_id_known], ["gone", "2026-09-07T08:52:33.000Z", null, null, null, false]);
    assert.equal(B.faxLineRow(Object.assign({}, RAW, { state: "something else" }), {}).state, null, "a state that is not one of the three is not passed on");
});

test("4: when the SMS service could not be asked, every figure of the line is null - not 0 - and the rest of the row is there", () => {
    const row = B.faxLineRow(RAW, { now: new Date("2026-10-02T09:00:00Z"), usage: null, licence: LICENCE });
    assert.deepEqual([row.used, row.remaining, row.faxes, row.charged_pages, row.cost], [null, null, null, null, null]);
    assert.deepEqual(row.unread, ["usage"], "and the row says it is the usage that was not read");
    assert.deepEqual([row.uuid, row.state, row.company_name, row.licence.status], ["did-1", "live", "Acme", "ACTIVE"]);
    /* a line that has sent nothing is 0, which is a figure; a line with no allowance has no "remaining" */
    const quiet = B.faxLineRow(RAW, { usage: { used: 0, remaining: null, faxes: 0, charged_pages: 0, cost: 0 } });
    assert.deepEqual([quiet.used, quiet.remaining, quiet.faxes, quiet.charged_pages, quiet.cost], [0, null, 0, 0, 0]);
    assert.deepEqual(quiet.unread, [], "that was read: there is nothing to name");
});

test("NEGATIVE CONTROL 4: a licence that could not be read is not the same null as a company that holds none - the row names what was not read", () => {
    const none = B.faxLineRow(RAW, { usage: USAGE, licence: undefined });
    const notRead = B.faxLineRow(RAW, { usage: USAGE, licence: undefined, licenceUnread: true });
    assert.deepEqual([none.licence, none.unread], [null, []], "the company holds no licence for this line");
    assert.deepEqual([notRead.licence, notRead.unread], [null, ["licence"]], "its licences could not be read");
    /* a licence worked out from rows that were then found unreadable is not answered either */
    assert.equal(B.faxLineRow(RAW, { usage: USAGE, licence: LICENCE, licenceUnread: true }).licence, null);
    /* both at once, in a fixed order; and a line that is not live has no licence to read */
    assert.deepEqual(B.faxLineRow(RAW, { usage: null, licenceUnread: true }).unread, ["licence", "usage"]);
    assert.deepEqual(B.faxLineRow(Object.assign({}, RAW, { state: "gone", released_at: new Date("2026-09-07T08:52:33Z") }), { usage: USAGE, licenceUnread: true }).unread, []);
    /* THE CONTROL: without `unread` the two rows are the same row */
    const { unread: a, ...first } = none;
    const { unread: b, ...second } = notRead;
    assert.deepEqual(first, second);
});

test("NEGATIVE CONTROL 4: a row handed a document, a file name, an address or a fax's content does not pass any of it on - it has exactly its nineteen fields", () => {
    const leaky = Object.assign({}, RAW, {
        mediaUrl: "https://api.example.com/api/media/direct/company-1/fax/inbound-77.pdf", storedMediaUrl: "s3://bucket/fax/77.pdf", originalMediaUrl: "https://carrier.example/fax/77",
        previewUrl: "https://carrier.example/preview/77", fileName: "contract-signed.pdf", file_name: "contract-signed.pdf", document: "JVBERi0xLjQK", content: "Dear Sir",
        address: "1 Test St", city: "Columbus", postal_code: "43004", to: "+14155550199", from: "+12125550100", remoteName: "A Sender",
        settings: "{}", forward_call_actions: "{}", did_status_response: { secret: "x" }, carrier_id: "3061122464919586658", email: "ada@example.com",
    });
    const usage = Object.assign({}, USAGE, { fileName: "contract-signed.pdf", mediaUrl: "https://api.example.com/x.pdf", last_fax: { content: "Dear Sir" } });
    const licenceRow = { status: "ACTIVE", unit_price: 10, ends_at: null, included: false, charge_token: "pi_secret_looking", user_uuid: "user-9" };
    const row = B.faxLineRow(leaky, { now: new Date("2026-10-02T09:00:00Z"), usage, licence: licenceRow });
    assert.deepEqual(Object.keys(row), ROW_FIELDS);
    assert.deepEqual(Object.keys(row.licence), ["status", "unit_price", "ends_at", "included"]);
    const said = JSON.stringify(row);
    for (const kept of ["pdf", "contract", "JVBERi", "Dear Sir", "Test St", "Columbus", "43004", "+14155550199", "A Sender", "secret", "3061122464919586658", "ada@example.com", "pi_secret", "user-9", "s3://", "carrier.example"]) {
        assert.equal(said.includes(kept), false, kept);
    }
    /* THE CONTROL: a row made by copying what it was handed - the easy way to write it - leaks every one of them */
    const copied = JSON.stringify(Object.assign({}, leaky, { used: usage.used }));
    for (const kept of ["contract-signed.pdf", "Dear Sir", "1 Test St", "3061122464919586658"]) assert.equal(copied.includes(kept), true, kept);
    /* and the same row with nothing extra is the same answer: the extras changed nothing */
    assert.deepEqual(row, B.faxLineRow(RAW, { now: new Date("2026-10-02T09:00:00Z"), usage: USAGE, licence: LICENCE }));
});

test("4: the list's answer - how many there are, the page, what a line includes, and the rows", () => {
    const ask = B.faxLinesAsk({ page: 2, limit: 10 });
    assert.deepEqual(B.faxLinesAnswer({ ask, total: "37", includedPages: 1000, rows: [] }), { total: 37, page: 2, limit: 10, included_pages: 1000, rows: [], unread: [] });
    /* "not set" and "could not be read" are both null - and only one of them is named in `unread` */
    assert.deepEqual(B.faxLinesAnswer({ ask, total: 1, includedPages: null, rows: [] }), { total: 1, page: 2, limit: 10, included_pages: null, rows: [], unread: [] });
    assert.deepEqual(B.faxLinesAnswer({ ask, total: 1, includedPages: null, includedUnread: true, rows: [] }), { total: 1, page: 2, limit: 10, included_pages: null, rows: [], unread: ["included_pages"] });
    assert.equal(B.faxLinesAnswer({ ask, total: 1, includedPages: 500, includedUnread: true, rows: [] }).included_pages, null, "a figure that was not read is not answered");
    assert.equal(B.faxLinesAnswer({ ask, total: 0, includedPages: null, rows: [] }).included_pages, null, "an allowance that is not set is not 0");
    assert.equal(B.faxLinesAnswer({ ask, total: null, includedPages: 0, rows: [] }).total, null);
    assert.equal(B.faxLinesAnswer({ ask, total: 1, includedPages: 0, rows: [] }).included_pages, 0, "an allowance set to 0 is 0");
});

/* =============================================================================
 * 5. What the carrier says about one line
 * ========================================================================== */

test("5: the lookup is asked for one line, by its id", () => {
    assert.deepEqual(B.carrierAsk({ uuid: "did-1" }), { ok: true, uuid: "did-1" });
    for (const body of [undefined, {}, { uuid: "" }, { uuid: 5 }, { uuid: "a b" }, { uuid: ["did-1"] }, { did_number: "+12125550100" }]) {
        assert.deepEqual(B.carrierAsk(body), { ok: false, status: 422, message: "Say which fax line: uuid." }, JSON.stringify(body));
    }
    const statement = B.faxLineStatement("did-1");
    assert.match(statement.sql, /d\.is_fax_enabled = 1 AND d\.uuid = :uuid UNION ALL .*JSON_CONTAINS\(x\.features, '"fax"'\) AND x\.uuid = :uuid\) f LIMIT 1$/);
    assert.deepEqual(statement.replacements, { uuid: "did-1" });
    assert.match(B.faxLineStatement("did-1", "org-1").sql, /\) f JOIN companies c ON c\.uuid = f\.company_uuid AND c\.website_uuid = :org LIMIT 1$/);
    assert.deepEqual(B.faxLineStatement("did-1", "org-1").replacements, { uuid: "did-1", org: "org-1" });
});

test("5: what the carrier said, in three fields - and the carrier's id for the number is not handed on", () => {
    assert.deepEqual(B.carrierAnswer({ listed: true, id: "3061122464919586658", status: "active", connectionId: "2812968424959739042" }), { listed: true, status: "active", application: "2812968424959739042" });
    assert.deepEqual(B.carrierAnswer({ listed: true, id: "306", status: null, connectionId: "" }), { listed: true, status: null, application: null });
    assert.deepEqual(B.carrierAnswer({ listed: false }), { listed: false, status: null, application: null });
    assert.equal(JSON.stringify(B.carrierAnswer({ listed: true, id: "3061122464919586658", status: "active", connectionId: "c-1" })).includes("3061122464919586658"), false);
});

test("NEGATIVE CONTROL 5: an answer that is not one is not turned into 'not listed' - it is nothing, and the caller says the carrier could not be asked", () => {
    for (const answer of [null, undefined, {}, { listed: "yes" }, { listed: 1 }, { data: [] }, "ok", []]) assert.equal(B.carrierAnswer(answer), null, JSON.stringify(answer));
    assert.equal(B.CARRIER_NOT_ASKED, "The carrier could not be asked about this number just now. Nothing was changed. Please try again in a moment.");
    assert.equal(B.carrierNotAskedLine({ uuid: "did-1", error: new Error("401\nUnauthorized") }), "BACK_OFFICE_CARRIER_NOT_ASKED line=did-1 reason=401 Unauthorized");
});

/* =============================================================================
 * 6. The number stock
 * ========================================================================== */

const STOCK = [
    { uuid: "n-1", did_number: "12125550100", company_uuid: "company-1", company_name: "Acme", state: "assigned", stage: "live", status: "sold" },
    { uuid: "n-2", did_number: "12125550101", company_uuid: "company-1", company_name: "Acme", state: "free", stage: "live", status: "free" },
    { uuid: "n-3", did_number: "12125550102", company_uuid: "company-2", company_name: "Bolt", state: "released", stage: "grace", status: "released" },
    { uuid: "n-4", did_number: "12125550103", company_uuid: "company-2", company_name: "Bolt", state: "expired", stage: "archived", status: "expired" },
    { uuid: "n-5", did_number: "12125550104", company_uuid: null, company_name: null, state: "free", stage: "shelf", status: "free" },
    { uuid: "n-6", did_number: "12125550105", company_uuid: null, company_name: null, state: "free", stage: "held", status: "free" },
    { uuid: "n-7", did_number: "12125550106", company_uuid: null, company_name: null, state: "expired", stage: "failed", status: "expired" },
];

test("6: a stock number says whether it is a fax line and, while it is on a company's account, who it is sold to - and everything it said before", () => {
    const answer = B.stockAnswer({ rows: STOCK, count: 7, states: { assigned: 1, free: 3, expired: 2, released: 1 }, page: 1, limit: 50 }, new Set(["n-2", "n-4"]));
    assert.deepEqual(answer.rows.map((row) => [row.uuid, row.is_fax_line, row.sold_to]), [
        ["n-1", false, { company_uuid: "company-1", company_name: "Acme" }],
        ["n-2", true, { company_uuid: "company-1", company_name: "Acme" }],
        ["n-3", false, null],
        ["n-4", true, null],
        ["n-5", false, null], ["n-6", false, null], ["n-7", false, null],
    ]);
    /* nothing the list said is changed: the same fields with the same values, and the rest of the answer as it was */
    for (const [index, row] of STOCK.entries()) for (const key of Object.keys(row)) assert.equal(answer.rows[index][key], row[key], `${row.uuid}.${key}`);
    assert.deepEqual([answer.count, answer.states, answer.page, answer.limit], [7, { assigned: 1, free: 3, expired: 2, released: 1 }, 1, 50]);
    assert.equal("is_fax_line" in STOCK[0], false, "the rows handed in are not changed");
});

test("6: when which numbers are fax lines could not be read, a row says null - not 'no'; and one statement asks about the whole page", () => {
    assert.deepEqual(B.stockAnswer({ rows: STOCK }, null).rows.map((row) => row.is_fax_line), [null, null, null, null, null, null, null]);
    assert.deepEqual(B.stockAnswer({ rows: STOCK }, null).rows.map((row) => Boolean(row.sold_to)), [true, true, false, false, false, false, false], "who it is sold to needs no read");
    const statement = B.stockFaxStatement(["n-1", "n-2"]);
    assert.match(statement.sql, /^SELECT d\.uuid FROM did_numbers d WHERE d\.is_fax_enabled = 1 AND d\.uuid IN \(:uuids\) UNION ALL SELECT x\.uuid FROM deleted_did_numbers x WHERE JSON_CONTAINS\(x\.features, '"fax"'\) AND x\.uuid IN \(:uuids\)$/);
    assert.deepEqual(statement.replacements, { uuids: ["n-1", "n-2"] });
    /* an answer that is not the list's is handed back as it is */
    assert.equal(B.stockAnswer(null, new Set()), null);
    assert.deepEqual(B.stockAnswer({ message: "x" }, new Set()), { message: "x" });
});

/* =============================================================================
 * 7. The company record the back office is given
 * ========================================================================== */

/* A company's row as the model answers it: every column, and the plan beside it. */
const COMPANY_ROW = {
    id: 412, uuid: "company-1", name: "Acme", db_name: "mcm_acme_4f2a", plan_uuid: "plan-a", plan_duration: 1, plan_start_date: "2026-09-05", plan_expiration_date: "2026-11-04",
    is_trial: "N", plan_status: "ACTIVE", amount: "113.885", address: "1 Test St", city: "Columbus", state: "OH", country: "US", postal_code: "43004",
    address_proofs: "[\"proofs/address-77.pdf\"]", identity_proofs: "[\"proofs/passport-77.jpg\"]", licenses: 4, call_duration: 100, call_duration_used: 3, extra_storage_space: 5, used_storage: 12,
    credits: "0.0000", allow_country: [{ country_code_iso2: "US" }], purchase_plan_detail: { plan_uuid: "plan-a", original_price: 18 }, plan_features: { plan_features: { video: { IS_SHOW: true } } },
    plan_features_temp: { plan_features: { video: { IS_SHOW: false } } }, stripe_token: "cus_Qx7LiveLooking", payment_status: 1, db_status: 1, email_verified: true, payment_verified: true, free_did: false,
    website_uuid: "org-1", created_at: "2026-09-05T10:00:00.000Z", updated_at: "2026-10-02T12:43:44.000Z", deleted_at: null,
    did_count: 3, members_count: 4, plan: { uuid: "plan-a", plan_name: "Standard", free_storage: 10, per_gb_price: "0.50", features: { secret: true } },
};

test("7: the company record is the fields the back office's screens read, by name - each as the row had it", () => {
    assert.deepEqual(B.companyInfo(COMPANY_ROW), {
        uuid: "company-1", name: "Acme", address: "1 Test St", city: "Columbus", state: "OH", country: "US", postal_code: "43004",
        plan_uuid: "plan-a", plan_duration: 1, plan_start_date: "2026-09-05", plan_expiration_date: "2026-11-04", plan_status: "ACTIVE", is_trial: "N",
        licenses: 4, amount: "113.885", extra_storage_space: 5, did_count: 3, members_count: 4,
        created_at: "2026-09-05T10:00:00.000Z", email_verified: true, payment_verified: true, free_did: false,
        plan: { uuid: "plan-a", plan_name: "Standard", free_storage: 10, per_gb_price: "0.50" },
    });
    /* a model's row, a row with no plan, a field the row does not have */
    assert.deepEqual(B.companyInfo({ toJSON: () => COMPANY_ROW }), B.companyInfo(COMPANY_ROW));
    assert.equal(B.companyInfo(Object.assign({}, COMPANY_ROW, { plan: null })).plan, null);
    assert.equal(B.companyInfo({ uuid: "company-2" }).did_count, null);
    assert.equal(B.companyInfo(null), null);
    /* every field a screen reads off this answer is in it (the lists are in helpers/backOffice, beside the screens' names) */
    for (const read of ["name", "uuid", "address", "city", "state", "country", "postal_code", "plan_start_date", "plan_expiration_date", "amount", "did_count", "members_count",
        "plan_uuid", "plan_duration", "licenses", "extra_storage_space", "is_trial", "plan_status",
        /* the company's header and the Manage drawer it opens: "customer since", the verified marks, "Registration pending" */
        "created_at", "email_verified", "payment_verified", "free_did"]) assert.equal(B.COMPANY_INFO_FIELDS.includes(read), true, read);
    for (const read of ["uuid", "plan_name", "free_storage", "per_gb_price"]) assert.equal(B.COMPANY_INFO_PLAN_FIELDS.includes(read), true, read);
});

test("NEGATIVE CONTROL 7: the payment provider's customer id, the name of the company's database, its internal id, its other feature tree and its proofs are not in the record - whatever the row carries", () => {
    const said = JSON.stringify(B.companyInfo(COMPANY_ROW));
    for (const kept of ["cus_Qx7LiveLooking", "stripe_token", "mcm_acme_4f2a", "db_name", "plan_features", "proofs", "passport", "\"id\"", "412", "website_uuid", "purchase_plan_detail", "secret", "payment_status"]) {
        assert.equal(said.includes(kept), false, kept);
    }
    for (const field of ["stripe_token", "db_name", "plan_features_temp", "plan_features", "id", "address_proofs", "identity_proofs"]) assert.equal(B.COMPANY_INFO_FIELDS.includes(field), false, field);
    /* a column added to the table tomorrow is not answered until somebody names it */
    assert.deepEqual(Object.keys(B.companyInfo(Object.assign({}, COMPANY_ROW, { api_secret: "s3cr3t", plan: Object.assign({}, COMPANY_ROW.plan, { cost: "x" }) }))), [...B.COMPANY_INFO_FIELDS, "plan"]);
    /* THE CONTROL: the whole row, which is what was answered, carries every one of them */
    const whole = JSON.stringify(COMPANY_ROW);
    for (const kept of ["cus_Qx7LiveLooking", "mcm_acme_4f2a", "plan_features_temp", "proofs/passport-77.jpg", "\"id\":412"]) assert.equal(whole.includes(kept), true, kept);
});

test("the carrier may be asked ten times a minute by one administrator, and what is said beyond that is a sentence", () => {
    assert.equal(B.CARRIER_ASKS_A_MINUTE, 10);
    assert.equal(B.CARRIER_TOO_MANY, "The carrier has been asked too many times in a minute. Please try again in a minute.");
    assert.equal(B.NOT_READ_NOW, "That could not be read just now. Nothing was changed. Please try again in a moment.");
});

test("a part that could not be read is one line in the log, on one line", () => {
    assert.equal(B.unreadLine("plan list: the companies on each plan", new Error("Table 'x'\n doesn't exist")), "BACK_OFFICE_UNREAD part=plan list: the companies on each plan reason=Table 'x' doesn't exist");
    assert.equal(B.unreadLine(null, null), "BACK_OFFICE_UNREAD part=unknown reason=unknown");
    assert.equal(B.MARKER, "MCM_BACK_OFFICE_API_V1");
    assert.equal(B.MARKER_2, "MCM_BACK_OFFICE_API_V2");
});
