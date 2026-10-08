"use strict";
/* Plans and add-ons, wired through - the part that reads and writes the
 * database. Thin: every decision it reports is made by ./planWiring (which has
 * no database in it) and by the add-on helpers the tenant catalogue and the
 * renewal already use (./faxLicence, ./faxLicenceStore, ./AddonCatalogue), so
 * that no rule is written a second time here.
 *
 * The models and the other helpers are loaded when first used, not when this
 * file is.
 *
 * Installed as dist/helpers/planWiringStore.js by
 * server/services-104/apply-numbers-round-3.sh; exercised by
 * plan-wiring/test/patched-*.test.cjs with stand-ins for the models.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const planWiring = require("./planWiring");

const model = (name) => {
    const loaded = require(`../models/${name}`);
    return loaded && loaded.default ? loaded.default : loaded;
};
const commonHelper = () => require("./CommonHelper").default;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);
const oneLine = (error) => text((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200);
const today = () => require("../utils").formatDate();

/* --- W1: asking for another plan at the next billing date ------------------------------ */

/** POST /api/plan/change/request, before anything is written.
 *
 *    { ok: true }
 *    { ok: false, status: 422, message }
 *
 *  planWiring.planChangeAsk reads the body (and refuses `type: "IMMEDIATE"`);
 *  a request to move is then held to planWiring.planRequestRule with the plan
 *  read now: one this company could have seen in the plan list, for a cycle
 *  that plan prices and the renewal can run. A cancellation names no plan to
 *  check. */
/** Does the renewal move a plan's end date forward for this cycle? Asked of
 *  the function the payment webhook itself sets that date with
 *  (BaseController.calculateExpirationDate), so that no list of cycles is
 *  written a second time here. True or false; null when it cannot be asked,
 *  which refuses nothing. */
function renewalExtends(duration) {
    try {
        const loaded = require("../controllers/BaseController");
        const Base = loaded && loaded.default ? loaded.default : loaded;
        const until = Base.prototype.calculateExpirationDate.call(Object.create(Base.prototype), Number(duration));
        return String(until).slice(0, 10) > new Date().toISOString().split("T")[0];
    }
    catch (error) {
        return null;
    }
}
exports.renewalExtends = renewalExtends;

async function planChangeRule(auth, body) {
    const asked = planWiring.planChangeAsk(body);
    if (!asked.ok || asked.cancel) return asked.ok ? { ok: true } : asked;
    const company = await model("Company").findOne({ where: { uuid: text(auth && auth.company_uuid) }, attributes: ["uuid", "plan_uuid"] });
    if (!company) return { ok: false, status: 422, message: planWiring.PLAN_NOT_OFFERED };
    const plan = await model("Plan").findOne({ where: { uuid: asked.planUuid }, attributes: ["uuid", "status", "show_on_pricing", "cost", "deleted_at"] });
    return planWiring.planRequestRule({ plan, ownPlanUuid: company.plan_uuid, cycleLabel: commonHelper().getPlanLabel(asked.duration), renewable: renewalExtends(asked.duration) });
}
exports.planChangeRule = planChangeRule;

/* --- W2: what the next renewal will charge ------------------------------------------------ */

/** The price object the renewal charges a company's plan at. THE RENEWAL JOB
 *  CALLS THIS (CronController.renewPlanCron) - it is the job's own block,
 *  moved - and so does the next bill a company is shown, below: one rule, in
 *  one place (planWiring.renewalCostChoice).
 *
 *  `company` is the company's row as the job has just read it; `planUuid`,
 *  `licenses` and `planDuration` are what is being renewed onto. `said` is
 *  told when the price the company bought at is the one charged (the job
 *  writes its line there). Resolves to what the job's block resolved to:
 *  the locked object, or CommonHelper.planPricing's answer - which is nothing
 *  at all when the plan has no price for the cycle. */
async function renewalPlanCost(company, planUuid, licenses, planDuration, said) {
    const choice = planWiring.renewalCostChoice(company, planUuid, planDuration);
    if (choice.live) return commonHelper().planPricing(planUuid, licenses, planDuration);
    if (!choice.trial && typeof said === "function") said(choice.locked);
    return choice.locked;
}
exports.renewalPlanCost = renewalPlanCost;

/** What the next renewal will charge a company, before tax, in dollars - for
 *  POST /api/user/current-plan-detail.
 *
 *    { seat_price, next_bill: { plan_amount, addons, addons_amount, total } }
 *
 *  `seats` is what the renewal will charge for: the company's seats less the
 *  ones waiting to be given up (the job takes those off before it charges).
 *
 *  THE PLAN is priced by renewalPlanCost, onto the plan and cycle the job
 *  will renew onto: the ones asked for at the next billing date when there is
 *  such a request (the job reads the same row, the same way), otherwise the
 *  company's own. A request to CANCEL is charged nothing, for the plan or for
 *  add-ons: the job expires the company instead of charging it.
 *
 *  THE ADD-ONS are the company's ACTIVE held rows as the renewal prices them
 *  on that plan (faxLicenceStore.rowsForRenewal), charged by the renewal's own
 *  arithmetic (AddonCatalogue.renewalLines) for the months of that cycle.
 *
 *  It never throws: a part that cannot be worked out is null, and a line says
 *  why. Nothing is written. */
async function nextBill(companyUuid, seats) {
    const answer = { seat_price: null, next_bill: planWiring.nextBill(null, null) };
    let planUuid = null;
    let duration = null;
    let cancelled = false;
    let company = null;
    try {
        company = await model("Company").findOne({ where: { uuid: text(companyUuid) }, attributes: ["uuid", "plan_uuid", "plan_duration", "is_trial", "purchase_plan_detail"] });
        if (!company) return answer;
        /* The request for the next billing date, as the renewal job reads it. */
        const request = await model("RequestPlan").findOne({ where: { company_uuid: company.uuid }, attributes: ["uuid", "plan_uuid", "action_type", "duration"] });
        cancelled = Boolean(request) && request.action_type === "CANCEL";
        planUuid = request && !cancelled ? request.plan_uuid : company.plan_uuid;
        duration = request && !cancelled ? request.duration : company.plan_duration;
    }
    catch (error) {
        console.error(`NEXT_BILL_UNKNOWN company=${text(companyUuid) || "unknown"} part=company reason=${oneLine(error)}`);
        return answer;
    }
    let planPart = null;
    try {
        const cost = await renewalPlanCost(company, planUuid, seats, duration);
        answer.seat_price = planWiring.seatCost(cost);
        planPart = cancelled ? 0 : planWiring.planAmount(answer.seat_price, seats);
    }
    catch (error) {
        console.error(`NEXT_BILL_UNKNOWN company=${company.uuid} part=plan reason=${oneLine(error)}`);
    }
    let addonsPart = null;
    try {
        if (cancelled) addonsPart = { addons: [], addons_amount: 0 };
        else {
            const held = await model("CompanyAddon").findAll({ where: { company_uuid: company.uuid, status: "ACTIVE" } });
            const priced = await require("./faxLicenceStore").rowsForRenewal(held.map(plain), planUuid);
            addonsPart = planWiring.nextBillAddons(priced, require("./faxLicence").periodMonths(duration), require("./AddonCatalogue").renewalLines);
        }
    }
    catch (error) {
        console.error(`NEXT_BILL_UNKNOWN company=${company.uuid} part=addons reason=${oneLine(error)}`);
    }
    answer.next_bill = planWiring.nextBill(planPart, addonsPart);
    return answer;
}
exports.nextBill = nextBill;

/* --- W3: what a company holds survives a change of plan ------------------------------------- */

/** Puts back, on the company's feature tree, the switches of the add-ons it
 *  holds. Called straight after every write that replaces
 *  companies.plan_features with a plan's own tree - a renewal, an upgrade, a
 *  trial's upgrade, the back office moving a company to another plan: the
 *  plan's tree knows nothing of what the company bought on top of it.
 *
 *  The switch is the `entitlement_key` stored on each held row - not the
 *  catalogue's, which may have changed since, and not only the rows that were
 *  charged for: a row held at no price keeps its switch too.
 *
 *  IT NEVER THROWS. The plan has been paid for and written; failing here must
 *  not undo or hide that. What could not be put back is said in one line
 *  (ADDON_SWITCHES_NOT_KEPT), and the next renewal - or the next purchase of
 *  the add-on - puts it back. Resolves to the switches it set. */
async function keepHeldSwitches(companyUuid, where) {
    try {
        const company = text(companyUuid);
        if (!company) return [];
        const rows = (await model("CompanyAddon").findAll({ where: { company_uuid: company, status: ["ACTIVE", "CANCELLED"] } })).map(plain);
        const keys = planWiring.heldSwitchKeys(rows, require("./AddonCatalogue").expiredAt(rows, today()));
        if (keys.length) await require("./faxLicenceStore").switchOn(company, keys);
        return keys;
    }
    catch (error) {
        console.error(planWiring.switchesNotKeptLine({ companyUuid, where, error }));
        return [];
    }
}
exports.keepHeldSwitches = keepHeldSwitches;

/* --- W4: the plan list says how each plan sells each add-on ------------------------------------ */

/** The plan list's rows, each with `addons`: every add-on on sale, as THAT
 *  plan sells it (planWiring.planAddons, which is made from the tenant
 *  catalogue's own card). The catalogue is read once and the plans' overrides
 *  in ONE query for all the rows, not one per plan.
 *
 *  The rows come back as plain objects - what the answer would have been
 *  written out as anyway - with the one field added. If the add-ons cannot be
 *  read the list is still answered, as it always was, with `addons: null` on
 *  every row and a line in the log: the pricing page must not go blank because
 *  of a table it only reads for one column. */
async function plansWithAddons(planRows) {
    const rows = (Array.isArray(planRows) ? planRows : []).map(plain);
    if (!rows.length) return rows;
    try {
        const faxLicence = require("./faxLicence");
        const entries = (await model("AddonCatalogueEntry").findAll({ where: { status: "A" }, order: [["sort_order", "ASC"], ["created_at", "ASC"]] })).map(plain);
        const plans = rows.map((row) => text(row && row.uuid)).filter(Boolean);
        const overrides = entries.length && plans.length
            ? (await model("AddonPlanOverride").findAll({ where: { plan_uuid: plans, addon_uuid: entries.map((entry) => entry.uuid) } })).map(plain)
            : [];
        return rows.map((row) => Object.assign({}, row, {
            addons: planWiring.planAddons(entries, overrides.filter((override) => text(override.plan_uuid) === text(row.uuid)), row, faxLicence),
        }));
    }
    catch (error) {
        console.error(`PLAN_LIST_ADDONS_UNREAD reason=${oneLine(error)} - the plan list was answered without what each plan's add-ons cost.`);
        return rows.map((row) => Object.assign({}, row, { addons: null }));
    }
}
exports.plansWithAddons = plansWithAddons;
