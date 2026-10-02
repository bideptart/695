"use strict";
/* Numbers and fax, third round - the part that reads the database, asks a
 * carrier, or sends a notice. Thin: every decision it reports is made by
 * ./numbersRound3, which has no database and no network in it.
 *
 * The models and the other helpers are loaded when first used, not when this
 * file is: several controllers load it, and none should have to load what
 * only one of its functions needs.
 *
 * Installed as dist/helpers/numbersRound3Store.js by
 * server/services-104/apply-numbers-round-3.sh; exercised by
 * numbers-round-3/test/patched-*.test.cjs with stand-ins for the models, the
 * carriers, the SMS service and the notification path.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const numbersRound3 = require("./numbersRound3");

const model = (name) => {
    const loaded = require(`../models/${name}`);
    return loaded && loaded.default ? loaded.default : loaded;
};
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const isFax = (row) => require("./faxSettlement").isFaxNumber(row);

/* --- A2: does the carrier still have a released number? ---------------------------- */

/** What the number's own carrier says about it, read now: `{ carrier, listed,
 *  terminated }`. A fax number is at Telnyx (helpers/faxCarrier, with the
 *  company's own key); every other number is at the voice carrier. Throws when
 *  the carrier cannot be asked - the caller must then change nothing. */
async function carrierHolds(row) {
    if (isFax(row)) {
        const held = await require("./faxCarrier").findNumber(row.did_number, row.company_uuid);
        return { carrier: "telnyx", listed: held.listed === true, terminated: false };
    }
    const held = await require("./voiceCarrier").findNumber(row.did_number);
    return { carrier: "voice", listed: held.listed === true, terminated: held.terminated === true };
}
exports.carrierHolds = carrierHolds;

/** Is a released number in use again, or back in stock? Reads the other rows
 *  that hold the number - live and released, in either stored form - and its
 *  row on the shelf (its status and who it was sold to), and lets
 *  numbersRound3.numberReuse decide. Throws when either cannot be read: the
 *  caller must then leave the number alone. */
async function numberInUseAgain(row) {
    const forms = numbersRound3.storedForms(row && row.did_number);
    if (!forms.length) throw new Error("there is no number to look up");
    const others = await model("DIDNumber").findAll({ where: { did_number: forms }, attributes: ["uuid", "company_uuid", "did_number", "deleted_at"], paranoid: false });
    const shelf = await require("../config/database").sequelize.query(
        "SELECT status, company_uuid FROM did_inventory WHERE did_number = :number",
        { replacements: { number: numbersRound3.digitsOf(row.did_number) }, type: "SELECT" });
    return numbersRound3.numberReuse(row, others, Array.isArray(shelf) ? shelf : []);
}
exports.numberInUseAgain = numberInUseAgain;

/** The carrier has given a released number up (the nightly job terminated
 *  it, or found it terminated or gone): its shelf row, if it came off the
 *  shelf, stops saying `sold`. Only the row sold to THIS row's company is
 *  touched - a number in stock or sold to somebody else never gets this far
 *  (numberInUseAgain) - and it becomes `released`, never `free`: a number the
 *  carrier no longer has is not put back on sale. Run inside the transaction
 *  that archives the row, so the two happen together or not at all; it throws
 *  if the shelf cannot be written, and the row is then kept for the next
 *  night. Resolves to how many shelf rows were changed (0 for a number that
 *  was never on the shelf). */
async function shelfGivenUp(row, outcome, transaction) {
    const number = numbersRound3.digitsOf(row && row.did_number);
    const company = text(row && row.company_uuid);
    if (!number || !company) return 0;
    const [, changed] = await require("../config/database").sequelize.query(
        "UPDATE did_inventory SET status = 'released', status_note = :note, held_until = NULL, held_by = NULL, updated_at = NOW()"
        + " WHERE did_number = :number AND status = 'sold' AND company_uuid = :company",
        { replacements: { number, company, note: numbersRound3.shelfGivenUpNote(outcome) }, type: "UPDATE", transaction });
    const rows = Number(changed) || 0;
    if (rows > 0) console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.shelfReleasedLine({ didNumber: row.did_number, rows })}`);
    return rows;
}
exports.shelfGivenUp = shelfGivenUp;

/** A stock number an order took, and then went on without, goes back on
 *  sale - if this order really took it, and nobody has it
 *  (numbersRound3.shelfPutBack). `taken` is `{ company, takenNow }`: whose
 *  order it was, and whether the claim itself changed the row. The statement
 *  names that company too, so that it can only ever undo that company's own
 *  claim. Resolves to how many stock rows went back on sale (0 or 1); a number
 *  left where it is, is said so in the error log. Throws if the database
 *  cannot be read or written - the caller decides what that means. */
async function putBackOnShelf(didNumber, taken) {
    const number = numbersRound3.digitsOf(didNumber);
    if (!number) return 0;
    const takenNow = Boolean(taken && taken.takenNow === true);
    const heldRows = takenNow
        ? await model("DIDNumber").count({ where: { did_number: numbersRound3.storedForms(number) }, paranoid: false })
        : 0;
    const rule = numbersRound3.shelfPutBack({ takenNow, heldRows });
    if (!rule.ok) {
        console.error(numbersRound3.shelfNotPutBackLine({ didNumber: `+${number}`, why: rule.why }));
        return 0;
    }
    /* The same condition again, INSIDE the statement: a number row written
       between the count above and this statement is seen by it, and the stock
       row is then left as it is. Either stored form of the number, a released
       row included - as the count. */
    const [, changed] = await require("../config/database").sequelize.query(
        "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL"
        + " WHERE did_number = :number AND status = 'sold' AND company_uuid <=> :company AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))",
        { replacements: { number, plus: `+${number}`, company: text(taken && taken.company) || null }, type: "UPDATE" });
    const rows = Number(changed) || 0;
    if (rows === 0) {
        console.error(numbersRound3.shelfNotPutBackLine({ didNumber: `+${number}`, why: "a number row holds the number now, or its stock row is no longer this order's" }));
    }
    return rows;
}
exports.putBackOnShelf = putBackOnShelf;

/** Run when a number row is about to be written (models/DIDNumber: the
 *  hooks before a row, or rows, are created). The number's stock row, if it
 *  has one, is taken for the row's company - in the transaction the number
 *  row is written in, when there is one - and read back, locked. A number
 *  that is sold to somebody else is not written (numbersRound3.
 *  stockRowAtWrite): this throws, and the order's line fails as "That number
 *  has just been taken." A number that was never in the stock costs two
 *  statements that match nothing.
 *
 *  If the stock cannot be read or written at all, that is said in the error
 *  log (NUMBER_STOCK_NOT_CHECKED) and the number row is written as it always
 *  was: a broken stock table must not stop every number on the platform from
 *  being bought. The one exception is a deadlock or a lock-wait timeout
 *  inside the caller's transaction, which is thrown on to the caller. */
async function holdStockRow(row, options) {
    const number = numbersRound3.digitsOf(row && row.did_number);
    const company = text(row && row.company_uuid);
    if (!number || !company) return;
    const transaction = options && options.transaction ? options.transaction : undefined;
    let shelf;
    try {
        const db = require("../config/database").sequelize;
        await db.query(
            "UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = COALESCE(sold_at, NOW()), held_until = NULL, held_by = NULL"
            + " WHERE did_number = :number AND status IN ('free', 'held')",
            { replacements: { number, company }, type: "UPDATE", transaction });
        shelf = await db.query(
            "SELECT status, company_uuid FROM did_inventory WHERE did_number = :number FOR UPDATE",
            { replacements: { number }, type: "SELECT", transaction });
    } catch (error) {
        /* A deadlock, or a lock waited for too long, inside the caller's
           transaction: the caller is told, and stops (numbersRound3.
           stockErrorStops) - on a deadlock the database has already undone
           the transaction, and what the caller wrote next would be kept on
           its own. Anything else is said in the log, and the row is written. */
        if (numbersRound3.stockErrorStops(error, Boolean(transaction))) throw error;
        console.error(numbersRound3.stockNotCheckedLine({ didNumber: `+${number}`, why: text(error && error.message) || "unknown error" }));
        return;
    }
    const rule = numbersRound3.stockRowAtWrite(Array.isArray(shelf) ? shelf : [], company);
    if (!rule.ok) throw Object.assign(new Error(rule.message), { inventoryConflict: true });
}
exports.holdStockRow = holdStockRow;

/* --- A2: bringing a released number back --------------------------------------------- */

/** POST /api/did/undo-release, once the row has been found among the company's
 *  own numbers that are waiting out their 30 days. `{ ok: true }` when the
 *  number is back on the account; otherwise `{ ok: false, status, message }`
 *  and nothing was changed.
 *
 *    in use again, or back in stock      409 (numbersRound3.UNDO_REUSED)
 *    its carrier could not be asked      503, and a line
 *    its carrier no longer has it        409 (numbersRound3.UNDO_GONE)
 *    a fax line, and no licence spare    409, the licence helper's sentence
 *
 *  A fax line needs a licence that is staying, like a line that is added: the
 *  one it had may have gone to another line since, or been stopped. The count
 *  and the write are made under the lock that adding a line takes
 *  (faxLicenceStore.withLineLock), so two Undos - or an Undo and a new line -
 *  cannot both pass on one spare licence. The carrier is asked before the
 *  lock is taken, not under it. */
async function bringBack(row, companyUuid) {
    const refuse = (status, message) => ({ ok: false, status, message });
    let held;
    try {
        const reuse = await numberInUseAgain(row);
        if (reuse.reused) return refuse(409, numbersRound3.UNDO_REUSED);
        held = await carrierHolds(row);
    }
    catch (carrierError) {
        console.error(numbersRound3.undoUncheckedLine({ didNumber: row && row.did_number, companyUuid, error: carrierError }));
        return refuse(503, numbersRound3.UNDO_UNCHECKED);
    }
    const rule = numbersRound3.undoDecision(held);
    if (!rule.ok) return rule;
    const restore = () => model("DIDNumber").update({ deleted_at: null }, { where: { uuid: row.uuid, company_uuid: companyUuid }, paranoid: false });
    if (!isFax(row)) {
        await restore();
        return { ok: true };
    }
    const faxLicence = require("./faxLicence");
    const faxLicenceStore = require("./faxLicenceStore");
    try {
        return await faxLicenceStore.withLineLock(companyUuid, async () => {
            const capacity = await faxLicenceStore.capacityFor(companyUuid);
            if (!(capacity && capacity.spare >= 1)) return refuse(409, faxLicence.NO_SPARE);
            await restore();
            return { ok: true };
        });
    }
    catch (lockError) {
        /* Another line is being added for this company and did not finish in
           time: the licence helper's own refusal, with its own status. */
        if (lockError && lockError.statusCode) return refuse(lockError.statusCode, lockError.message);
        throw lockError;
    }
}
exports.bringBack = bringBack;

/** Keeps the record of a nightly release in wholesale_api_logs, where the
    carrier calls have always been recorded. It never throws: the carrier has
    already been told, and a record that cannot be written must not make the
    release look as if it failed. */
async function recordRelease(entry) {
    try {
        await model("WholesaleApiLog").create(entry);
    }
    catch (error) {
        console.error(`VOICE_NUMBER_RELEASE_NOT_RECORDED number=${(entry && entry.request_payload && entry.request_payload.did_number) || "unknown"} reason=${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200)}`);
    }
}
exports.recordRelease = recordRelease;

/* --- F5: is a carrier event about one of our numbers? -------------------------------- */

/** Is any of these numbers a live number on this platform? What the fax
    webhook asks before it keeps a copy of an event whose signature has not
    been enforced. */
async function isOurNumber(...numbers) {
    const forms = [...new Set(numbers.flatMap((number) => numbersRound3.storedForms(number)))];
    if (!forms.length) return false;
    const row = await model("DIDNumber").findOne({ where: { did_number: forms, deleted_at: null }, attributes: ["uuid"] });
    return Boolean(row);
}
exports.isOurNumber = isOurNumber;

/** The two older fax webhook addresses (/api/v1/webhook/fax and
 *  /fax-failover). Nothing is configured to call them; all they ever did was
 *  keep a copy of whatever was posted and send it back. They keep a copy by
 *  the same rule as the fax webhooks now - at once when the signature is
 *  enforced, otherwise only an event that names a number on this platform -
 *  and what is answered is the wrapper's (numbersRound3.carrierWebhook). */
async function keepLegacyFaxEvent(request) {
    const body = request && request.body;
    const payload = (body && body.data && body.data.payload) || {};
    const numberOf = (value) => String((value && value.phone_number) || (value && value[0] && value[0].phone_number) || (typeof value === "string" ? value : "") || "").trim();
    if (numbersRound3.webhookSignatureEnforced(process.env.TELNYX_WEBHOOK_MODE) || (await isOurNumber(numberOf(payload.to), numberOf(payload.from)))) {
        await model("WebhookModel").create({ response: JSON.stringify(body) });
    }
}
exports.keepLegacyFaxEvent = keepLegacyFaxEvent;

/* --- B1: telling the line's person a fax has arrived ----------------------------------- */

/** Tells the person the line belongs to that a fax has arrived, when - and
 *  only when - the SMS service's answer says this event made the fax
 *  "received" for the first time. Resolves to a word saying what happened
 *  ("not-first", "nobody", "sent", "failed"); it NEVER rejects.
 *
 *  It is given the line, the sender, the fax id and a page count - and
 *  nothing of the document: no file name, no address. So nothing of the
 *  document can be in what it sends or in what it logs. */
async function notifyFaxReceived({ answer, companyUuid, line, from, faxId, pages } = {}, transport = {}) {
    try {
        const received = numbersRound3.faxFirstReceived(answer, pages);
        if (!received.first) return "not-first";
        const company = text(companyUuid);
        const forms = numbersRound3.storedForms(line);
        const row = company && forms.length
            ? await model("DIDNumber").findOne({ where: { company_uuid: company, did_number: forms, deleted_at: null }, attributes: ["uuid", "did_number", "user_uuid", "is_fax_enabled"] })
            : null;
        const person = row && text(row.user_uuid)
            ? await model("User").findOne({
                where: { uuid: row.user_uuid, company_uuid: company },
                attributes: ["uuid", "company_uuid", "first_name", "last_name", "email", "extension", "notification_settings"],
            })
            : null;
        if (!person) {
            console.error(numbersRound3.faxNobodyToTellLine({ faxId, companyUuid: company, line }));
            return "nobody";
        }
        const personNotify = require("./personNotify");
        const companyRow = await model("Company").findOne({ where: { uuid: company }, attributes: ["uuid", "db_name"] });
        const domain = personNotify.tenantDomain(companyRow && companyRow.db_name);
        /* The portal's own address, for the link. If it cannot be found the
           notice says where to look instead of where to click. */
        let site = "";
        try {
            site = await require("./CommonHelper").default.getWebsiteUrl(company);
        }
        catch (siteError) {
            site = "";
        }
        const notice = numbersRound3.faxReceivedNotice({ person, domain, site, line: row.did_number, from, faxId, pages: received.pages });
        const plan = numbersRound3.faxNoticePlan(personNotify.personChoice(person.notification_settings, "sms"), person, domain);
        const send = transport.sendPersonNotification || personNotify.sendPersonNotification;
        const summary = await send({ type: notice.type, to: person.email, companyUuid: company, plan, email: notice.email, socket: notice.socket }, transport);
        console.log(numbersRound3.faxNotifiedLine({ faxId, companyUuid: company, line: row.did_number, summary }));
        return "sent";
    }
    catch (error) {
        console.error(numbersRound3.faxNotifyFailedLine({ faxId, companyUuid, line, error }));
        return "failed";
    }
}
exports.notifyFaxReceived = notifyFaxReceived;

/** The same, started and not waited for: the carrier's event is answered
 *  without it. Nothing it does can fail or hold up the caller - it does not
 *  even begin until the caller has gone on. */
function tellFaxReceived(args) {
    try {
        setImmediate(() => { notifyFaxReceived(args).catch(() => null); });
    }
    catch (error) {
        /* nothing: a notice that could not even be started is not the webhook's failure */
    }
}
exports.tellFaxReceived = tellFaxReceived;

/* --- C: a company's fax history ---------------------------------------------------------- */

/** `POST /api/fax/ledger`. `callSms(endpoint, data)` asks the SMS service as
 *  the caller.
 *
 *    { ok: true, result: { from, to, total, page, limit, rows } }
 *    { ok: false, status, message }
 *
 *  Who sees what is decided here and in numbersRound3.ledgerScope: somebody
 *  who may buy numbers sees the company's whole history - the same rule as
 *  seeing every line's usage, asked the same strict way - and anybody else the
 *  lines assigned to them. The SMS service answers for the caller's company
 *  only, whatever line is named. */
async function faxLedger(auth, body, callSms) {
    const companyUuid = text(auth && auth.company_uuid);
    const callerUuid = text(auth && auth.uuid);
    if (!companyUuid || !callerUuid) return { ok: false, status: 422, message: "Company UUID not found for logged in user." };
    const asked = numbersRound3.ledgerRequest(body);
    if (!asked.ok) return asked;
    const seesAll = await require("./faxLicenceStore").mayDo(auth, "virtual_numbers.action.buy", { strict: true });
    /* The company's fax lines as they stand: whose each one is, for the
       names; and, for somebody who sees only their own, which are theirs. */
    const numbers = await model("DIDNumber").findAll({
        where: Object.assign({ company_uuid: companyUuid, is_fax_enabled: true, deleted_at: null }, seesAll ? {} : { user_uuid: callerUuid }),
        attributes: ["uuid", "did_number", "user_uuid"],
    });
    const scope = numbersRound3.ledgerScope({ seesAll, ownLines: numbers.map((number) => number.did_number), line: asked.line });
    const empty = { from: asked.from, to: asked.to, total: 0, page: asked.page, limit: asked.limit, rows: [] };
    if (!scope.all && scope.lines.length === 0) return { ok: true, result: empty };
    const read = numbersRound3.readLedger(await callSms("fax/ledger", numbersRound3.ledgerQuery(asked, scope)));
    if (!read) return { ok: false, status: 502, message: numbersRound3.LEDGER_UNREAD };
    const owners = [...new Set(numbers.map((number) => text(number.user_uuid)).filter(Boolean))];
    const people = {};
    if (owners.length && read.rows.length) {
        const users = await model("User").findAll({ where: { uuid: owners, company_uuid: companyUuid }, attributes: ["uuid", "first_name", "last_name"] });
        for (const user of users) people[user.uuid] = user;
    }
    return {
        ok: true,
        result: {
            from: read.from || asked.from,
            to: read.to || asked.to,
            total: read.total,
            page: asked.page,
            limit: asked.limit,
            rows: numbersRound3.ledgerRows(read.rows, numbers, people),
        },
    };
}
exports.faxLedger = faxLedger;
