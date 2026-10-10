/* What the plan-id tests run the default-api files in: the REAL controllers,
 * validators and validation middleware of a dist/ tree, with a stand-in for
 * everything else that tree would load.
 *
 *   const S = require("./standin.cjs")("/path/to/dist");
 *
 * No database is opened and nothing outside this process is touched: a file of
 * the tree that is not named as real is never run at all - whatever asks for it
 * is handed an object that takes any call and answers nothing - and the five
 * tables the three handlers use are small tables in memory. Every write a
 * handler makes is recorded in `S.writes`, so "nothing was written" is
 * something a test can say.
 *
 * It runs on a tree with or without the third round of numbers work: the
 * helpers that round adds are stand-ins like everything else.
 *
 * What IS real, because it is what is under test or what the answer is made
 * of: the three patched files, helpers/planId.js, middlewares/validator.js,
 * controllers/BaseController.js (its answers), and - lifted out of
 * helpers/CommonHelper.js word for word - `planPricing`, the price a plan
 * move stores.
 */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

/* The plans table, as it is: three plans whose ids have a GUID's shape and are
   not one (the real three, by name), one whose id is a GUID, one that is
   switched off. The prices are this file's. */
const LEGACY = {
    Ultimate: "a7b0c1d2-e3f4-5678-g9h0-123456789xyz",
    Professional: "b7b0c1d2-e3f4-5678-g9h0-abcdefg01234",
    Starter: "a7b0c1d2-e3f4-5678-g9h0-123456789abc",
};
const GUID_PLAN = "9b443a78-c5d2-460a-a45d-bc8895a4b1ea";
const OFF_PLAN = "2bb3aba0-c9bb-4659-add6-a2ce8120e853";
const COMPANY = "6e51c889-44a9-476e-b112-fff5d026769a";
const ADDON = "0c7f3f0e-5b1c-4c8e-9d55-0f6f0a9d2b11";

const costs = (monthly) => [
    { type: "MONTHLY", discount: 0, discount_price: 0, original_price: monthly, discount_enabled: false },
    { type: "QUARTERLY", discount: 0, discount_price: 0, original_price: monthly * 3, discount_enabled: false },
    { type: "SIX_MONTH", discount: 0, discount_price: 0, original_price: monthly * 6, discount_enabled: false },
    { type: "YEARLY", discount: 25, discount_price: monthly * 9, original_price: monthly * 12, discount_enabled: true },
];

module.exports = (DIST) => {
    const at = (rel) => path.join(DIST, rel);
    const S = { DIST, at, LEGACY, GUID_PLAN, OFF_PLAN, COMPANY, ADDON, writes: [], lookups: [] };

    /* --- the tables ----------------------------------------------------------------- */
    S.reset = () => {
        S.writes.length = 0;
        S.lookups.length = 0;
        S.plans = [
            { uuid: LEGACY.Ultimate, plan_name: "Ultimate", status: "A", licenses: 3000, features: { plan_features: { ultimate: true } }, cost: costs(2) },
            { uuid: LEGACY.Professional, plan_name: "Professional", status: "A", licenses: 50, features: { plan_features: { professional: true } }, cost: costs(30) },
            { uuid: LEGACY.Starter, plan_name: "Starter", status: "A", licenses: 5, features: { plan_features: { starter: true } }, cost: costs(18) },
            { uuid: GUID_PLAN, plan_name: "Basic", status: "A", licenses: null, features: null, cost: costs(0) },
            { uuid: OFF_PLAN, plan_name: "Custom plan", status: "D", licenses: 10, features: null, cost: costs(5) },
        ];
        S.company = { uuid: COMPANY, name: "Example Ltd", plan_uuid: GUID_PLAN, plan_status: "ACTIVE", plan_start_date: "2026-09-01", plan_expiration_date: "2099-01-01", plan_duration: 1, licenses: 3, amount: 10, is_trial: "N", plan_features: null, purchase_plan_detail: null };
        S.addon = { uuid: ADDON, addon_key: "ai-copilot", name: "AI Copilot" };
        S.overrides = [];
    };
    S.reset();
    const one = (rows, where) => rows.find((row) => Object.keys(where || {}).every((key) => row[key] === where[key])) || null;
    const inList = (where) => { const symbol = Object.getOwnPropertySymbols(where.uuid || {})[0]; return symbol ? where.uuid[symbol] : [where.uuid]; };

    const Plan = {
        findOne: async ({ where }) => { S.lookups.push(["plan", where.uuid]); return one(S.plans, { uuid: where.uuid }); },
        count: async ({ where }) => { const wanted = inList(where); S.lookups.push(["plans", wanted]); return S.plans.filter((plan) => wanted.includes(plan.uuid)).length; },
    };
    const Company = {
        findOne: async ({ where }) => (where.uuid === S.company.uuid ? Object.assign({}, S.company) : null),
        update: async (values, { where }) => { S.writes.push(["company.update", where.uuid, JSON.parse(JSON.stringify(values))]); if (where.uuid === S.company.uuid) Object.assign(S.company, JSON.parse(JSON.stringify(values))); return [1]; },
        create: async (values) => { S.writes.push(["company.create", values.plan_uuid]); return Object.assign({ uuid: "new-company" }, values); },
        sequelize: { query: async (sql, options = {}) => { if (/^insert into admin_company_actions/i.test(String(sql).trim())) S.writes.push(["audit", options.replacements[1], options.replacements[4]]); return [[], 0]; }, transaction: async () => ({ commit: async () => {}, rollback: async () => {}, LOCK: { UPDATE: "UPDATE" } }) },
    };
    const Catalogue = {
        findOne: async ({ where }) => (where.addon_key ? null : (where.uuid === S.addon.uuid ? Object.assign({}, S.addon, { plan_overrides: S.overrides.slice() }) : null)),
        update: async (values, { where }) => { S.writes.push(["addon.update", where.uuid]); return [1]; },
        create: async (values) => { S.writes.push(["addon.create", values.addon_key]); return Object.assign({ uuid: ADDON }, values); },
    };
    const Override = {
        destroy: async ({ where }) => { S.writes.push(["override.destroy", where.addon_uuid]); S.overrides = []; return 1; },
        bulkCreate: async (rows) => { S.writes.push(["override.create", rows.map((row) => `${row.plan_uuid}:${row.state}`)]); S.overrides = rows.slice(); return rows; },
    };

    /* --- planPricing, as the tree has it ----------------------------------------------- */
    /* helpers/CommonHelper.js cannot be loaded without most of the application.
       The two pieces a plan move's price is made of are lifted out of its text
       and run as they are, against the plans table above. */
    const helperText = fs.readFileSync(at("helpers/CommonHelper.js"), "utf8");
    const label = /\nconst getPlanLabel = \(duration\) => \{[\s\S]*?\n\};\n/.exec(helperText);
    /* (the method, to the end of its own body - whatever a later patch has put after it) */
    const pricing = /\n    static planPricing\(uuid_2, lines_1\) \{[\s\S]*?\n        \}\);\n    \}\n/.exec(helperText);
    if (!label || !pricing) throw new Error("helpers/CommonHelper.js: getPlanLabel or planPricing is not where this stand-in looks for it");
    const awaiter = function (thisArg, _arguments, P, generator) {
        return new Promise((resolve, reject) => {
            const step = (result) => (result.done ? resolve(result.value) : Promise.resolve(result.value).then((value) => { try { step(generator.next(value)); } catch (e) { reject(e); } }, (error) => { try { step(generator.throw(error)); } catch (e) { reject(e); } }));
            try { step((generator = generator.apply(thisArg, _arguments || [])).next()); } catch (e) { reject(e); }
        });
    };
    class NotFound extends Error {}
    // eslint-disable-next-line no-new-func
    const planPricing = new Function("__awaiter", "Plan_1", "ThrowException_1", `${label[0]}\nreturn (${pricing[0].trim().replace("static planPricing", "function planPricing")});`)(awaiter, { default: Plan }, { default: NotFound });
    S.planPricing = planPricing;

    /* --- what a file of the tree is handed when it asks for another --------------------- */
    const anything = () => {
        const target = function () {};
        const proxy = new Proxy(target, {
            get: (_, key) => (key === "then" ? undefined : key === "prototype" ? target.prototype : key === Symbol.toPrimitive ? () => "" : proxy),
            apply: () => proxy,
            construct: () => proxy,
        });
        return proxy;
    };
    const asDefault = (value) => ({ __esModule: true, default: value });
    const REAL = new Set(["helpers/planId.js", "middlewares/validator.js", "controllers/BaseController.js", "controllers/Admin/CompanyOpsController.js", "controllers/Admin/AdminAddonController.js", "controllers/Admin/CompanyController.js", "validators/AddonValidator.js"].map(at));
    const STANDINS = new Map([
        [at("models/Plan.js"), asDefault(Plan)],
        [at("models/Company.js"), asDefault(Company)],
        [at("models/AddonCatalogueEntry.js"), asDefault(Catalogue)],
        [at("models/AddonPlanOverride.js"), asDefault(Override)],
        [at("helpers/CommonHelper.js"), asDefault({ planPricing })],
        [at("config/database.js"), { sequelize: { transaction: async (work) => work({}) } }],
    ]);
    const load = Module._load;
    Module._load = function (request, parent, isMain) {
        let resolved;
        try { resolved = Module._resolveFilename(request, parent, isMain); } catch (missing) {
            /* a file the tree asks for and does not have - a helper of a patch that is not on this tree */
            if (parent && parent.filename && parent.filename.startsWith(DIST + path.sep) && request.startsWith(".")) return anything();
            throw missing;
        }
        if (typeof resolved === "string" && resolved.startsWith(DIST + path.sep) && !resolved.includes(`${path.sep}node_modules${path.sep}`)) {
            if (STANDINS.has(resolved)) return STANDINS.get(resolved);
            if (!REAL.has(resolved)) return anything();
        }
        return load.call(this, request, parent, isMain);
    };

    /* --- a request, and what it was answered ----------------------------------------------- */
    S.res = () => {
        const out = { statusCode: 200, body: null };
        out.status = (code) => { out.statusCode = code; return out; };
        out.json = (body) => { out.body = body; return out; };
        out.send = out.json;
        return out;
    };
    const quiet = async (work) => { const { error, log } = console; console.error = () => {}; console.log = () => {}; try { return await work(); } finally { console.error = error; console.log = log; } };

    /* POST /api/admin/company-ops/plan */
    S.movePlan = (body) => quiet(async () => {
        const { CompanyOpsController } = require(at("controllers/Admin/CompanyOpsController.js"));
        const out = S.res();
        await new CompanyOpsController().plan({ body, auth: { uuid: "admin-1", email: "admin@example.invalid" } }, out);
        return out;
    });
    /* POST /api/admin/addon/upsert: the validator the route puts in front, then the handler */
    S.saveAddon = (body) => quiet(async () => {
        const { validate } = require(at("middlewares/validator.js"));
        const { addonUpsertValidation } = require(at("validators/AddonValidator.js"));
        const Controller = require(at("controllers/Admin/AdminAddonController.js")).default;
        const out = S.res();
        const request = { body };
        let passed = false;
        validate(addonUpsertValidation)(request, out, () => { passed = true; });
        if (passed) await new Controller().upsert(request, out);
        return Object.assign(out, { reachedHandler: passed });
    });
    /* controllers/Admin/CompanyController.create2 - no route reaches it; called as a route would */
    S.createCompany = (body) => quiet(async () => {
        const Controller = require(at("controllers/Admin/CompanyController.js")).default;
        const out = S.res();
        await new Controller().create2({ body }, out);
        return out;
    });
    return S;
};
