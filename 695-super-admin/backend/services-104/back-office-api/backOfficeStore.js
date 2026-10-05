"use strict";
/* MCM_BACK_OFFICE_API_V1 - what the back office is told: the part that reads the database, asks the
 * SMS service and asks the carrier. Thin: what each answer SAYS is decided by
 * ./backOffice (which has none of those in it), and every figure comes from
 * the helper that already owns it:
 *
 *   the public plan list's cells      ./planWiringStore.plansWithAddons
 *   the next bill                     ./planWiringStore.nextBill - the very
 *                                     function the tenant's own current-plan
 *                                     answer calls
 *   what a seat cost                  ./planWiring.seatCost
 *   licences held, pages included,    ./faxLicence, ./faxLicenceStore
 *   a line's usage as Billing shows it
 *   the number at the carrier         ./faxCarrier.findNumber
 *
 * IT ONLY READS. There is no INSERT, UPDATE or DELETE in this file, no table
 * is created, and the carrier and the SMS service are only asked questions.
 *
 * The models and the other helpers are loaded when first used, not when this
 * file is: a file that is missing then fails the one answer that needed it,
 * not the start of default-api.
 *
 * MCM_BACK_OFFICE_API_V2 (apply-back-office-api-2.sh brings this file up to
 * date): what could not be read is noted for the answer's `unread`; a fax
 * line's licence says whether the plan includes it; the companies on a plan
 * are counted across the platform; the carrier is waited for a few seconds
 * and no longer.
 *
 * Installed as dist/helpers/backOfficeStore.js by
 * server/services-104/apply-back-office-api.sh; exercised by
 * back-office-api/test/patched-*.test.cjs with stand-ins for the models, the
 * SMS service and the carrier.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const backOffice = require("./backOffice");

const model = (name) => {
    const loaded = require(`../models/${name}`);
    return loaded && loaded.default ? loaded.default : loaded;
};
const database = () => require("../config/database").sequelize;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);
const today = () => require("../utils").formatDate();

/* How long one company's fax usage is waited for before the list is answered
   without it, and how long the carrier is waited for before the lookup says
   it could not be asked. Patiences, not figures of the business: the list
   must still answer when the SMS service is slow or away, and a request must
   not hang on a carrier that does not answer. */
exports.settings = { usageWaitMs: 4000, carrierWaitMs: 8000 };

/** One SELECT, with every value as a replacement. */
const select = (statement) => database().query(statement.sql, { replacements: statement.replacements, type: "SELECT" });

/** A part of an answer: its value, or `fallback` and one line in the log when
    it could not be read. An answer is not lost for one part of it. What could
    not be read is also noted in `failed`, under `key`, when the caller keeps
    such a list - that is what the answer's `unread` is made from. */
async function part(name, work, fallback, failed, key) {
    try {
        return await work();
    }
    catch (error) {
        console.error(backOffice.unreadLine(name, error));
        if (failed && key) failed.push(key);
        return fallback;
    }
}

/* --- 1: the plan list --------------------------------------------------------------- */

/** The back office's plan rows: the public list's own cells for each plan
 *  (planWiringStore.plansWithAddons - the function the signed-out list calls),
 *  then how many companies are on each plan and the stored per-plan settings,
 *  each in ONE statement for the whole page.
 *
 *  It never throws: the list was answered before these additions existed and
 *  is still answered if they cannot be made - as it was, with a line in the
 *  log.
 *
 *  The companies are counted ACROSS THE PLATFORM. (The handler still hands in
 *  the organisation the back office is open for, as it did when the count was
 *  narrowed to it; it is not used.) */
async function adminPlanRows(planRows) {
    try {
        const rows = await require("./planWiringStore").plansWithAddons(planRows);
        const seatCost = require("./planWiring").seatCost;
        const plans = [...new Set(rows.map((row) => text(row && row.uuid)).filter(Boolean))];
        if (!plans.length) return backOffice.adminPlanRows(rows, { counts: [], overrides: [], seatCost });
        const [counts, overrides] = await Promise.all([
            part("plan list: the companies on each plan", () => select(backOffice.planCountsStatement(plans)), null),
            part("plan list: each plan's add-on settings", () => select(backOffice.planOverridesStatement(plans)), null),
        ]);
        return backOffice.adminPlanRows(rows, { counts, overrides, seatCost });
    }
    catch (error) {
        console.error(`${backOffice.unreadLine("plan list", error)} - the list was answered without what the back office adds to it.`);
        return planRows;
    }
}
exports.adminPlanRows = adminPlanRows;

/* --- 2: the add-on list ------------------------------------------------------------------ */

/** What code reads, as it stands in this tree: ./backOffice's lists, the plan
    guard's own table and the fax licence's own key. */
function knownReaders() {
    const guard = require("./PlanEntitlementGuard");
    return backOffice.readers({
        guardKeys: (Array.isArray(guard.MODULE_BY_PREFIX) ? guard.MODULE_BY_PREFIX : []).map((entry) => entry && entry[1]),
        holders: [require("./faxLicence").ADDON_KEY],
    });
}
exports.knownReaders = knownReaders;

/** The add-on list's rows, each with `does_something`. Never throws: the list
    is answered as it was if this cannot be worked out. */
function adminAddonRows(rows) {
    try {
        return backOffice.adminAddonRows(rows, knownReaders());
    }
    catch (error) {
        console.error(`${backOffice.unreadLine("add-on list", error)} - the list was answered without whether each add-on does anything.`);
        return rows;
    }
}
exports.adminAddonRows = adminAddonRows;

/* --- 3: a company's plan --------------------------------------------------------------------- */

/** Held rows, each as it is STORED, with `included_in_plan` set on the ones
 *  the plan includes. Asked the way the renewal asks it (faxLicenceStore.
 *  rowsForRenewal answers the same rows, in the same order, with the included
 *  ones marked - and priced at nothing, which is the renewal's business: here
 *  a row keeps the price it carries). */
async function includedMarked(rows, planUuid) {
    const asRenewed = await require("./faxLicenceStore").rowsForRenewal(rows, planUuid);
    return rows.map((row, index) => Object.assign({}, row, { included_in_plan: Boolean(asRenewed[index]) && asRenewed[index].uuid === row.uuid && asRenewed[index].included_in_plan === true }));
}

const COMPANY_FIELDS = ["uuid", "name", "plan_uuid", "plan_status", "plan_expiration_date", "plan_duration", "licenses", "is_trial", "purchase_plan_detail"];

/* The actions table is made the first time an administrator acts on any
   company (controllers/Admin/CompanyOpsController). Until then there is no
   history - which is an empty one, not an unreadable one. This file does not
   make the table: it only reads. */
const noSuchTable = (error) => ["ER_NO_SUCH_TABLE"].includes(String((error && ((error.original && error.original.code) || (error.parent && error.parent.code) || error.code)) || ""));
async function actionsOf(statement) {
    try {
        return await select(statement);
    }
    catch (error) {
        if (noSuchTable(error)) return [];
        throw error;
    }
}

/** POST /api/admin/company-ops/overview. Null when there is no such company;
 *  otherwise backOffice.overview's answer. Each part is read on its own: one
 *  that cannot be read is null in the answer, with a line in the log - and is
 *  NAMED in the answer's `unread`, so that "not read" is not taken for "none".
 *
 *  THE NEXT BILL is planWiringStore.nextBill - the function the tenant's own
 *  current-plan answer calls - asked for the same company and the same seats
 *  (backOffice.payableSeats: the company's seats less the ones waiting to be
 *  given up), so what the administrator is shown and what the customer is
 *  shown are one piece of code's answer. */
async function companyOverview(companyUuid, org) {
    const scope = backOffice.orgOf(org);
    const company = plain(await model("Company").findOne({ where: Object.assign({ uuid: companyUuid }, scope ? { website_uuid: scope } : {}), attributes: COMPANY_FIELDS }));
    if (!company) return null;
    const planWiring = require("./planWiring");
    const failed = [];
    const planNamed = (uuid) => (text(uuid)
        ? model("Plan").findOne({ where: { uuid: text(uuid) }, attributes: ["uuid", "plan_name", "product_line", "status"], paranoid: false })
        : null);
    const [plan, seats, held, request, history, lastStatus] = await Promise.all([
        part("company overview: its plan", async () => plain(await planNamed(company.plan_uuid)), null, failed, "plan"),
        /* the seats feed the plan's part of the next bill, and nothing else */
        part("company overview: its seats", async () => backOffice.payableSeats(company.licenses,
            await model("CompanyLicense").findAll({ where: { company_uuid: company.uuid }, attributes: ["is_license_revoked"] })), null, failed, "next_bill.plan_amount"),
        part("company overview: what it holds", async () => {
            const rows = (await model("CompanyAddon").findAll({ where: { company_uuid: company.uuid, status: ["ACTIVE", "CANCELLED"] }, order: [["created_at", "ASC"]] })).map(plain);
            return includedMarked(rows, company.plan_uuid);
        }, null, failed, "addons"),
        /* the request for the next billing date, as the renewal job reads it */
        part("company overview: a request that is waiting", async () => plain(await model("RequestPlan").findOne({
            where: { company_uuid: company.uuid }, attributes: ["uuid", "plan_uuid", "action_type", "duration", "next_billing_date"],
        })), null, failed, "pending_request"),
        part("company overview: its history", () => actionsOf(backOffice.historyStatement(company.uuid)), null, failed, "history"),
        part("company overview: its last status action", async () => {
            const rows = await actionsOf(backOffice.lastStatusStatement(company.uuid));
            return rows.length ? rows[0].action : null;
        }, null, failed, "company.status"),
    ]);
    const requestedPlan = request ? await part("company overview: the plan asked for", async () => plain(await planNamed(request.plan_uuid)), null, failed, "pending_request.plan_name") : null;
    /* It never throws, and answers null for a part it cannot work out. */
    const bill = await require("./planWiringStore").nextBill(company.uuid, seats);
    return backOffice.overview({
        company, plan, lastStatusAction: lastStatus, nextBill: bill.next_bill, held, request, requestedPlan, history, seatCost: planWiring.seatCost, failed,
    });
}
exports.companyOverview = companyOverview;

/* --- 4: fax lines ---------------------------------------------------------------------------- */

const within = (ms, work) => {
    let timer = null;
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms); });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** POST /api/admin/fax/lines. `ask` is backOffice.faxLinesAsk's; `adminUuid`
 *  is the administrator asking, `org` the organisation the back office is
 *  open for (backOffice.orgOf).
 *
 *  THE LINES: one statement for the page - every line with its company and
 *  its person, filtered, ordered and cut to the page by the database - and
 *  one for how many there are.
 *
 *  THEIR LICENCES: the fax licence rows of the companies on the page, in one
 *  read, and those companies' live lines in order, in one read
 *  (backOffice.licencesFor matches the two).
 *
 *  THEIR USAGE: the SMS service's own `fax/usage`, asked ONCE FOR EACH
 *  COMPANY on the page - never once a line - in that company's name, and read
 *  by the functions the tenant's Billing reads it with (faxLicence.readUsage,
 *  usageLines). A company whose usage cannot be had - the service is away,
 *  slow, or answers something unreadable - has null figures on its lines; the
 *  list is still answered. */
async function faxLines(ask, { adminUuid, org } = {}) {
    const faxLicence = require("./faxLicence");
    const statements = backOffice.faxLinesStatements(ask, org);
    const [found, counted] = await Promise.all([select(statements.list), select(statements.count)]);
    const companies = [...new Set(found.map((row) => text(row.company_uuid)).filter(Boolean))];
    const liveRows = found.filter((row) => row.state === "live" && text(row.company_uuid));
    const withLiveLines = [...new Set(liveRows.map((row) => text(row.company_uuid)))];

    const general = [];
    const includedPages = await part("fax lines: the pages a line includes", async () => (await require("./faxLicenceStore").configForPlan(null)).included_pages, null, general, "included_pages");

    /* THE LICENCES. Read once for the page; then marked, plan by plan, with
       whether that plan INCLUDES the licence - the renewal's own answer. A
       company whose licences, or whose plan's answer, could not be read has
       "licence" in the `unread` of its live lines: null there is then "not
       read", not "holds none". */
    const licenceUnread = new Set();
    const [licenceRows, liveLines] = withLiveLines.length ? await Promise.all([
        part("fax lines: the licences held", async () => (await model("CompanyAddon").findAll({
            where: { company_uuid: withLiveLines, addon_id: faxLicence.ADDON_KEY, status: ["ACTIVE", "CANCELLED"] },
            attributes: ["uuid", "company_uuid", "addon_id", "qty", "unit_price", "status", "starts_at", "ends_at"],
        })).map(plain), null),
        part("fax lines: each company's lines in order", async () => (await model("DIDNumber").findAll({
            where: { company_uuid: withLiveLines, is_fax_enabled: true, deleted_at: null },
            attributes: ["uuid", "company_uuid"], order: [["created_at", "ASC"], ["id", "ASC"]],
        })).map(plain), null),
    ]) : [[], []];
    const behind = new Map();
    if (!licenceRows || !liveLines) withLiveLines.forEach((company) => licenceUnread.add(company));
    else {
        const day = today();
        const planOf = new Map(liveRows.map((row) => [text(row.company_uuid), text(row.company_plan_uuid)]));
        const marked = new Map();
        /* one question a PLAN, not one a company: the companies on a plan share its answer */
        await Promise.all([...new Set(withLiveLines.map((company) => planOf.get(company) || ""))].map(async (planUuid) => {
            const onPlan = withLiveLines.filter((company) => (planOf.get(company) || "") === planUuid);
            const rows = licenceRows.filter((row) => onPlan.includes(text(row.company_uuid)));
            const answer = rows.length ? await part(`fax lines: whether plan ${planUuid || "(none)"} includes the licence`, () => includedMarked(rows, planUuid), null) : [];
            /* (a company that holds no licence was not asked about: its "none" was read) */
            if (!answer) rows.forEach((row) => licenceUnread.add(text(row.company_uuid)));
            else answer.forEach((row) => marked.set(row.uuid, row));
        }));
        for (const company of withLiveLines) {
            if (licenceUnread.has(company)) continue;
            const lines = liveLines.filter((line) => text(line.company_uuid) === company).map((line) => line.uuid);
            const rows = licenceRows.filter((row) => text(row.company_uuid) === company).map((row) => marked.get(row.uuid) || row);
            for (const [uuid, licence] of backOffice.licencesFor(lines, rows, faxLicence.capacity, day)) behind.set(uuid, licence);
        }
    }

    const usage = new Map();
    await Promise.all(companies.map((company) => part(`fax lines: the usage of company ${company}`, async () => {
        const numbers = found.filter((row) => text(row.company_uuid) === company);
        const { SmsApiService } = require("../services/SmsApiService");
        const answer = faxLicence.readUsage(await within(exports.settings.usageWaitMs, SmsApiService.callSmsApi("fax/usage", "POST",
            { lines: [...new Set(numbers.map((number) => number.did_number))] }, { company_uuid: company, uuid: text(adminUuid) || "back-office" })));
        if (!answer) throw new Error("the SMS service's answer could not be read");
        const lines = faxLicence.usageLines(numbers, {}, answer.lines, includedPages);
        usage.set(company, new Map(lines.map((line) => [text(line.did_number), line])));
    }, null)));

    const now = new Date();
    return backOffice.faxLinesAnswer({
        ask,
        total: counted && counted[0] ? counted[0].total : null,
        includedPages,
        includedUnread: general.includes("included_pages"),
        rows: found.map((raw) => backOffice.faxLineRow(raw, {
            now,
            usage: (usage.get(text(raw.company_uuid)) || new Map()).get(text(raw.did_number)) || null,
            licence: behind.get(raw.uuid),
            licenceUnread: licenceUnread.has(text(raw.company_uuid)),
        })),
    });
}
exports.faxLines = faxLines;

/* --- 5: what the carrier says about one line ----------------------------------------------------- */

/** POST /api/admin/fax/lines/carrier.
 *
 *    { found: false }                 there is no such fax line
 *    { found: true, answer }          `{ listed, status, application }`
 *    { found: true, answer: null }    the carrier could not be asked, or what
 *                                     it said could not be read. One line in
 *                                     the log says why; the caller answers
 *                                     502 and guesses nothing
 *
 *  A lookup BY THE NUMBER, on the account of the line's company
 *  (helpers/faxCarrier.findNumber): it reads the carrier's list and changes
 *  nothing there. ONE try, waited for no longer than settings.carrierWaitMs:
 *  a carrier that does not answer in that time "could not be asked", the same
 *  as one that refuses - the request does not hang on it. */
async function faxLineAtCarrier(uuid, org) {
    const rows = await select(backOffice.faxLineStatement(uuid, org));
    if (!rows.length) return { found: false };
    try {
        const answer = backOffice.carrierAnswer(await within(exports.settings.carrierWaitMs, require("./faxCarrier").findNumber(rows[0].did_number, rows[0].company_uuid)));
        if (!answer) throw new Error("the carrier's answer could not be read");
        return { found: true, answer };
    }
    catch (error) {
        console.error(backOffice.carrierNotAskedLine({ uuid, error }));
        return { found: true, answer: null };
    }
}
exports.faxLineAtCarrier = faxLineAtCarrier;

/* --- 6: the number stock ---------------------------------------------------------------------------- */

/** The stock list's answer, every row saying whether it is a fax line and
    who it is sold to. Which rows are fax lines is ONE statement for the page.
    Never throws: if that cannot be read the rows say `is_fax_line: null`. */
async function stockAnswer(answer) {
    try {
        const uuids = [...new Set((answer && Array.isArray(answer.rows) ? answer.rows : []).map((row) => text(row && row.uuid)).filter(Boolean))];
        const fax = uuids.length
            ? await part("stock list: which numbers are fax lines", async () => new Set((await select(backOffice.stockFaxStatement(uuids))).map((row) => row.uuid)), null)
            : new Set();
        return backOffice.stockAnswer(answer, fax);
    }
    catch (error) {
        console.error(`${backOffice.unreadLine("stock list", error)} - the list was answered without what the back office adds to it.`);
        return answer;
    }
}
exports.stockAnswer = stockAnswer;
