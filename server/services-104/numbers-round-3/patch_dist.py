#!/usr/bin/env python3
"""Applies the third round of numbers and fax work to a default-api dist/ tree.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write

Used twice by apply-numbers-round-3.sh: on a scratch copy, which the tests then
run against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly as many times as it
is said to (once, unless stated). If default-api has changed underneath, this
stops and names the anchor rather than guessing, and writes nothing at all:
every file is worked out before the first is written. A file that already
carries the marker is left alone.

It sits ON TOP of the three fax patches that are live (purchase rules,
settlement and release, licences): it uses text they wrote as anchors and their
helpers. A tree without them is refused before anything is worked out: exit 4,
nothing written.

It also brings three helpers the earlier patches installed up to the form this
round needs - they are installed from the earlier patches' own folders, so there
is one source for each and the earlier scripts stay repeatable:

    helpers/faxLicence.js, helpers/faxLicenceStore.js   MCM_FAX_LICENCE_V2: a
        spare licence is one that is staying; a plan with no fax rate card is
        not sold a licence
    helpers/requestLogRedaction.js   the carrier's key and the log viewer's
        code are secrets too

Marker: MCM_NUMBERS_ROUND3_V1. docs/FAX-ROUND-3.md is the specification.
"""
import os
import shutil
import sys

MARKER = "MCM_NUMBERS_ROUND3_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# What must already be on the tree, and where.
NEEDS = [
    ("controllers/FaxController.js", "MCM_FAX_SETTLEMENT_V1"),
    ("controllers/FaxController.js", "MCM_FAX_LICENCE_V1"),
    ("routers/faxRoute.js", "MCM_FAX_LICENCE_V1"),
    ("routers/smsV1Route.js", "MCM_FAX_PURCHASE_RULES_V1"),
    ("controllers/CronController.js", "MCM_FAX_RELEASE_V2"),
    ("controllers/DID/DidwwController.js", "MCM_FAX_RELEASE_V1"),
    ("controllers/DID/DidwwControllerOwn.js", "MCM_FAX_RELEASE_V1"),
    ("controllers/DID/DidController.js", "MCM_FAX_LICENCE_V1"),
    ("middlewares/Logger.js", "MCM_FAX_SETTLEMENT_V1"),
    ("helpers/faxCarrier.js", "findNumber"),
    ("helpers/faxSettlement.js", "storedNumberForms"),
    ("helpers/faxLicence.js", "capacity"),
    ("helpers/faxLicenceStore.js", "mayDo"),
    ("helpers/faxPurchaseRules.js", "checkUsLocalNumber"),
    ("helpers/requestLogRedaction.js", "redactLogText"),
    ("helpers/personNotify.js", "sendPersonNotification"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


def before(src, anchor, addition, label):
    return edit(src, anchor, addition + anchor, label)


# --- controllers/DID/DidController.js -------------------------------------------
# A1 (whose number), A2 (Undo), F1 (is_fax_enabled).

UNASSIGN_WAS = '''const unassignDidNumber = (did_number) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
    const findUser = yield User_1.default.findOne({
        where: {
            caller_id: sanitizeNumber,
        },
    });
    const findDid = yield DIDNumber_1.default.findOne({
        where: {
            did_number: sanitizeNumber,
        },
    });
'''

UNASSIGN = '''/*MCM_NUMBERS_ROUND3_V1*/
/* Whose number is it? This looked the number, and whoever has it as their
   caller ID, up by the number alone. Both callers now say which company is
   asking, and both lookups stay inside it: a number that is another company's
   is answered exactly as a number that is not there, and nothing of theirs is
   read or changed. What happens to the company's own number is as it was. */
const unassignDidNumber = (did_number, companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
    const ownCompany = { company_uuid: String(companyUuid || "") };
    const findUser = yield User_1.default.findOne({
        where: Object.assign({
            caller_id: sanitizeNumber,
        }, ownCompany),
    });
    const findDid = yield DIDNumber_1.default.findOne({
        where: Object.assign({
            did_number: sanitizeNumber,
        }, ownCompany),
    });
'''

ASSIGN_FIND_WAS = '''                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: did_number }, // NULL values
'''

ASSIGN_FIND = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* Only a number on the caller's own account can be given to
                   one of its people. This found ANY company's number that
                   happened to be unassigned and unrouted, and pointed it at
                   this person's extension. Another company's number now finds
                   nothing here, and is answered below as a number that is
                   already assigned - what a number that does not exist has
                   always been answered. */
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        company_uuid,
                        did_number: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: did_number }, // NULL values
'''

REMOVE_FORWARD_FIND_WAS = '''                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        uuid: uuid,
                    },
                });
                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
'''

REMOVE_FORWARD_FIND = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's own company's number, or none: this took the
                   call handling off any company's number whose id was named. */
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        uuid: uuid,
                        company_uuid: String((userData && userData.company_uuid) || ""),
                    },
                });
                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
'''

# The same statement closes callForwarding and removeForwardCallAction: both
# cleared the number as a caller ID for anybody on the platform who had it.
CALLER_ID_CLEAR_WAS = '''                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
'''

CALLER_ID_CLEAR = '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* Only this company's people: the number is this company's. */
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            company_uuid: String((userData && userData.company_uuid) || ""),
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
'''

FORWARDING_FIND_WAS = '''            const oldRecord = yield DIDNumber_1.default.findOne({
                where: { uuid },
                raw: true, // optional (plain object)
            });
'''

FORWARDING_FIND = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* The caller's own company's number, or none: this set the call
               handling of any company's number whose id was named. The write
               below is held to the same company. */
            const forwardingCompany = String((userData && userData.company_uuid) || "");
            const oldRecord = yield DIDNumber_1.default.findOne({
                where: { uuid, company_uuid: forwardingCompany },
                raw: true, // optional (plain object)
            });
'''

FORWARDING_WRITE_WAS = '''                    where: { uuid }, // Condition to match the record
'''

FORWARDING_WRITE = '''                    where: { uuid, company_uuid: forwardingCompany }, // Condition to match the record
'''

RELEASE_FORWARDING_WAS = '''            const { db_name } = req.auth;
            const { did_number } = req.params;
            try {
                const response = yield CommonHelper_1.default.releaseDidForwarding(db_name, did_number);
'''

RELEASE_FORWARDING = '''            const { db_name } = req.auth;
            const { did_number } = req.params;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* Whose number is it? What follows finds the number by itself and
               takes it off its account - any company's, for anybody signed in
               who named it. It is looked up on the caller's own account first,
               by the very text that will be used to find it again, and a number
               that is not theirs is answered as one that is not there. */
            const forwardingOwner = String((req.auth && req.auth.company_uuid) || "").trim();
            const ownedForRelease = forwardingOwner && String(did_number || "").trim()
                ? yield DIDNumber_1.default.findOne({
                    where: { company_uuid: forwardingOwner, did_number: String(did_number), deleted_at: null },
                    attributes: ["uuid"],
                })
                : null;
            if (!ownedForRelease) {
                return _super.sendError.call(this, res, "DID number not found");
            }
            try {
                const response = yield CommonHelper_1.default.releaseDidForwarding(db_name, did_number);
'''

UNDO_WAS = '''            yield DIDNumber_1.default.update({ deleted_at: null }, { where: { uuid, company_uuid }, paranoid: false });
'''

UNDO = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* A number comes back only if its carrier still has it. The
               carrier is asked now (a read: helpers/voiceCarrier for a call
               number, helpers/faxCarrier for a fax line). One it no longer
               lists, or has been told to let go, is not brought back - the row
               would show a number that does not ring, and bill for it. If the
               carrier cannot be asked, nothing is changed and the person is
               told to try again. */
            let stillAtCarrier;
            try {
                /* Nor one that has been given out again, or put back in the
                   platform's stock, since: it is somebody else's now. */
                const reuse = yield numbersRound3Store.numberInUseAgain(row);
                if (reuse.reused) {
                    return _super.sendError.call(this, res, numbersRound3.UNDO_REUSED, null, 409);
                }
                stillAtCarrier = yield numbersRound3Store.carrierHolds(row);
            }
            catch (carrierError) {
                console.error(numbersRound3.undoUncheckedLine({ didNumber: row.did_number, companyUuid: company_uuid, error: carrierError }));
                return _super.sendError.call(this, res, numbersRound3.UNDO_UNCHECKED, null, 503);
            }
            const undoRule = numbersRound3.undoDecision(stillAtCarrier);
            if (!undoRule.ok) {
                return _super.sendError.call(this, res, undoRule.message, null, undoRule.status);
            }
            yield DIDNumber_1.default.update({ deleted_at: null }, { where: { uuid, company_uuid }, paranoid: false });
'''


def did_controller(src):
    src = after(src, '/*MCM_FAX_LICENCE_V1*/\nconst faxLicence = require("../../helpers/faxLicence");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../../helpers/numbersRound3");\nconst numbersRound3Store = require("../../helpers/numbersRound3Store");\n',
                'number controller imports')
    src = edit(src, UNASSIGN_WAS, UNASSIGN, 'unassign: the two lookups')
    src = edit(src, '                    const unassignResult = yield unassignDidNumber(did_number);\n',
               '                    const unassignResult = yield unassignDidNumber(did_number, company_uuid);\n', 'assign-did: re-assign')
    src = edit(src, ASSIGN_FIND_WAS, ASSIGN_FIND, 'assign-did: the number')
    src = edit(src, '            const result = yield unassignDidNumber(did_number);\n',
               '            const result = yield unassignDidNumber(did_number, company_uuid);\n', 'remove-assign-did')
    src = edit(src, REMOVE_FORWARD_FIND_WAS, REMOVE_FORWARD_FIND, 'remove-forward-call-actions: the number')
    src = edit(src, CALLER_ID_CLEAR_WAS, CALLER_ID_CLEAR, 'forwarding: the caller IDs cleared', times=2)
    src = edit(src, FORWARDING_FIND_WAS, FORWARDING_FIND, 'call-forwarding: the number')
    src = edit(src, FORWARDING_WRITE_WAS, FORWARDING_WRITE, 'call-forwarding: the write')
    src = edit(src, RELEASE_FORWARDING_WAS, RELEASE_FORWARDING, 'release-forwarding: whose number')
    src = edit(src, UNDO_WAS, UNDO, 'undo-release: before the row is brought back')
    # F1: a picker can leave a fax line out when an admin edits somebody else.
    src = edit(src, '                    attributes: ["uuid", "did_number", "did_country"],\n',
               '                    attributes: ["uuid", "did_number", "did_country", "is_fax_enabled"],\n', 'user-assigned: the fields')
    return src


# --- controllers/DID/DidwwController.js -----------------------------------------
# A2: DELETE /api/did/delete-did - the portal's Release.

RELEASE_WAS = '''                if (faxSettlement.isFaxNumber(ownedNumber)) {
                    yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { uuid: ownedNumber.uuid, company_uuid: releaseCompany } });
                    yield User_1.default.update({ caller_id: null }, { where: { company_uuid: releaseCompany, caller_id: releaseForms } });
                    return _super.sendSuccess.call(this, res, faxSettlement.FAX_NUMBER_RELEASED);
                }
                const fetchedId = yield (0, didHelper_1.findDidNumber)(did_number);
                yield (0, didHelper_1.releaseDidNumber)(fetchedId);
                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null }, { where: { did_number } });
                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
                return _super.sendSuccess.call(this, res, "DID released successfully.");
'''

RELEASE = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* EVERY number is released this way now, not only a fax line.

                   A call number used to be terminated at the carrier here,
                   at once, and then marked by its bare digits - but numbers
                   are stored with a "+", so the row stayed live: the number
                   was gone at the carrier and still on the account, shown,
                   assigned and renewed. And the portal told the person they
                   had 30 days and an Undo, which was the other handler's
                   promise, not this one's.

                   One state for a released number: out of service now (this
                   one row, found on the caller's own account above, in either
                   stored form), kept for 30 days, restorable from Numbers >
                   Released, and given back to its carrier by the nightly job
                   after that - once (CronController). No carrier is called
                   here, so there is nothing for Undo to bring back that the
                   carrier has let go. */
                {
                    yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { uuid: ownedNumber.uuid, company_uuid: releaseCompany } });
                    yield User_1.default.update({ caller_id: null }, { where: { company_uuid: releaseCompany, caller_id: releaseForms } });
                    return _super.sendSuccess.call(this, res, faxSettlement.FAX_NUMBER_RELEASED);
                }
'''


def release_handler(src):
    return edit(src, RELEASE_WAS, RELEASE, 'release: what happens to the number')


# --- controllers/DID/DidwwControllerOwn.js --------------------------------------
# A2: DELETE /api/didw/delete-did. A3: POST /api/didw/create-order.

COOLING_OFF_WAS = '''                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { did_number } });
                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
'''

COOLING_OFF = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The row that was found on the caller's own account is the
                   row that is marked - by its id, on that account. It was
                   marked by its bare digits, which a number stored with a "+"
                   never matched (so nothing was released, and the answer said
                   it had been), and which would have matched another
                   company's number stored without one. The caller IDs cleared
                   are this company's, in both forms the number is written. */
                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { uuid: ownedNumber.uuid, company_uuid: releaseCompany } });
                yield User_1.default.update({ caller_id: null }, { where: { company_uuid: releaseCompany, caller_id: releaseForms } });
'''

CHARGE_WAS = '''                const amountToBePaidCents = Math.round((requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) * 100);
                const didFeaturesMetadata = (() => {
                    var _a;
                    try {
                        const serialized = JSON.stringify((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.features) !== null && _a !== void 0 ? _a : null);
'''

CHARGE = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* What is charged is what was worked out just above - the
                   package's monthly price in proportion to the days left, for
                   each number - and not the amount the browser sent, which is
                   what was charged until now. An amount from the browser is
                   only checked: more than a cent away from ours, the purchase
                   is refused with ours in the sentence and nothing is
                   authorised. A request that sends no amount is charged ours.
                   A number whose price cannot be worked out is not sold. */
                const purchaseCharge = numbersRound3.voicePurchaseCharge({
                    monthlyPrice: cost,
                    payablePerNumber: payableCost,
                    count: didIdsToProcess.length,
                    browserAmount: requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount,
                });
                if (!purchaseCharge.ok) {
                    return _super.sendError.call(this, res, purchaseCharge.message, null, purchaseCharge.status);
                }
                const amountToBePaidCents = purchaseCharge.cents;
                const didFeaturesMetadata = (() => {
                    var _a;
                    try {
                        const serialized = JSON.stringify((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.features) !== null && _a !== void 0 ? _a : null);
'''

# 24 spaces: the live handler. (createOrder2, which nothing routes to, has the
# same lines four spaces further in and is left as it is.)
METADATA_WAS = '''                        original_price: Number(cost),
                        cost: Number(requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount),
                        company_uuid: company_uuid,
'''

METADATA = '''                        original_price: Number(cost),
                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* What was charged, as worked out here; and the
                           package's monthly price, which is what each number's
                           row keeps and every renewal charges. */
                        cost: purchaseCharge.amount,
                        did_monthly_cost: purchaseCharge.monthlyPrice,
                        company_uuid: company_uuid,
'''

ANSWER_WAS = '''                            responsePayload.did_status = "processing";
                            successCount++;
                            // for (const currentDidId of didIds) {
'''

ANSWER = '''                            responsePayload.did_status = "processing";
                            /*MCM_NUMBERS_ROUND3_V1*/
                            /* What was authorised, so the portal can show the
                               server's figure rather than its own. */
                            responsePayload.amount = purchaseCharge.amount;
                            responsePayload.monthly_price = purchaseCharge.monthlyPrice;
                            responsePayload.numbers = purchaseCharge.count;
                            successCount++;
                            // for (const currentDidId of didIds) {
'''

CLAIM_WAS = '''                const requestedData = Object.assign({}, req.body, { amount: 0 });
'''

CLAIM = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* An included number costs nothing a month, whatever the
                   request says: the row's monthly cost is stated here, now that
                   a stated one is what the row keeps. */
                const requestedData = Object.assign({}, req.body, { amount: 0, monthly_cost: 0 });
'''


def cooling_off_handler(src):
    src = after(src, '/*MCM_FAX_RELEASE_V1*/\nconst faxSettlement = require("../../helpers/faxSettlement");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../../helpers/numbersRound3");\n', 'purchase imports')
    src = edit(src, COOLING_OFF_WAS, COOLING_OFF, '30-day release: the row that is marked')
    src = edit(src, CHARGE_WAS, CHARGE, 'create-order: the amount')
    src = edit(src, METADATA_WAS, METADATA, 'create-order: what the payment carries')
    src = edit(src, ANSWER_WAS, ANSWER, 'create-order: the answer')
    src = edit(src, CLAIM_WAS, CLAIM, 'claim-included: the monthly cost')
    return src


# --- helpers/CommonHelper.js ------------------------------------------------------

def common_helper(src):
    return edit(src, '''                        monthly_cost: requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount,
''', '''                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* The package's monthly price, as the purchase states
                           it - not `amount`, the prorated first charge for the
                           whole order, which is what every renewal then
                           charged (helpers/numbersRound3: monthlyCostToStore). */
                        monthly_cost: require("./numbersRound3").monthlyCostToStore(requestedData),
''', 'a new number row: its monthly cost')


# --- controllers/CronController.js ------------------------------------------------
# A2: the nightly job gives a voice number back, by its number, once.

NO_DATABASE_WAS = '''                if (!(company === null || company === void 0 ? void 0 : company.db_name)) {
                    failedCount += 1;
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron skipping DID ${didNumber} because company db_name was not found.`);
                    continue;
                }
'''

NO_DATABASE = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The row was SKIPPED here when its company's database name
                   could not be found - every night, before anything asked
                   which carrier holds the number. A fax number in that state
                   would never have been given back to Telnyx. The tenant
                   database is only needed to unhook a number from a call
                   menu, so the release goes on without it: a fax number is
                   found at Telnyx and given back as ever; a call number is
                   archived if its carrier no longer has it, and kept, with a
                   line saying why, if the carrier still does. */
                const companyDbName = company && company.db_name ? company.db_name : null;
                if (!companyDbName) {
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.noCompanyDatabaseLine({ didNumber, companyUuid: did.company_uuid })}`);
                }
'''

CARRIER_BRANCH_WAS = '''                    if (faxRelease.carrier === "telnyx") {
                        yield this.releaseFaxNumberForPurge(company.db_name, didNumber, didSnapshot, faxRelease);
                    }
                    else {
                        yield this.releaseDidForwardingForPurge(company.db_name, didNumber);
                        yield this.releaseDidNumberWithRetry(didw, didNumber, authLikePayload);
                    }
'''

CARRIER_BRANCH = '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* FIRST: is the number in use again? A released number
                       that is on an account again, was released a second
                       time since, or is back in the platform's own stock
                       must not be given back to its carrier on account of
                       this old row - that would take a number away from
                       whoever has it now. Such a row is archived and no
                       carrier is told anything; nor is the number's routing
                       touched (it is found by the number, and the row found
                       could be the one in use). If it cannot be found out,
                       this throws and the row is kept. */
                    const inUseAgain = yield numbersRound3Store.numberInUseAgain(didSnapshot);
                    if (inUseAgain.reused) {
                        console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.releaseSupersededLine({ didNumber, reuse: inUseAgain })}`);
                    }
                    else if (faxRelease.carrier === "telnyx") {
                        yield this.releaseFaxNumberForPurge(companyDbName, didNumber, didSnapshot, faxRelease);
                    }
                    else {
                        /* A call number goes back to the voice carrier the
                           carrier's own way. What was called here
                           (DidwwControllerOwn.releaseNumber) posts to an
                           address the carrier does not have: it could only
                           fail, and the row was then kept and retried for
                           ever. The carrier is only TOLD to let a number go
                           when VOICE_NUMBER_RELEASE_MODE=release is set in
                           .env; until then the job says what it would do. */
                        yield this.releaseVoiceNumberForPurge(companyDbName, didNumber, didSnapshot);
                    }
'''

VOICE_METHOD = '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* The last step for a call number that was let go: it is given back to
       the voice carrier, BY ITS NUMBER, once.

       The carrier is asked for the number first (helpers/voiceCarrier):

         it lists it, live        the carrier is told to terminate it, by the
                                  id it has just given - when that has been
                                  switched on (VOICE_NUMBER_RELEASE_MODE=
                                  release); otherwise the row is kept and the
                                  line says what would have been done
         it lists it, terminated  it has been told already (a release that
                                  got as far as the carrier and no further):
                                  it is not asked a second time
         it does not list it      there is nothing to give back and nothing
                                  being paid for. This is the ONLY thing that
                                  means "already gone"
         it cannot be asked       no address, no answer, an answer that cannot
                                  be read: thrown

       Anything thrown here is logged by the caller, which keeps the row; the
       number is tried again the next night and is never forgotten while it
       may still be being paid for. A row the caller goes on to archive can no
       longer be found by Undo, so a number the carrier has let go cannot be
       brought back. */
    releaseVoiceNumberForPurge(dbName, didNumber, did) {
        return __awaiter(this, void 0, void 0, function* () {
            let held;
            try {
                held = yield voiceCarrier.findNumber(didNumber);
            }
            catch (lookupError) {
                throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, error: lookupError, asking: true }));
            }
            const step = numbersRound3.voiceReleaseStep(held, Boolean(dbName));
            /* Telling the carrier is off unless it has been switched on
               (helpers/numbersRound3: voiceReleaseMode). What does not touch
               the carrier - archiving a row whose number it no longer has -
               goes on either way. */
            if (step === "terminate" && numbersRound3.voiceReleaseMode(process.env.VOICE_NUMBER_RELEASE_MODE) !== "release") {
                throw new Error(numbersRound3.voiceReleaseReportLine({ didNumber, carrierId: held.id }));
            }
            if (step === "keep") {
                throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, carrierId: held.id, error: new Error(numbersRound3.NO_COMPANY_DATABASE) }));
            }
            yield this.releaseDidForwardingForPurge(dbName, didNumber);
            if (step === "terminate") {
                try {
                    yield voiceCarrier.terminateNumber(held.id);
                }
                catch (carrierError) {
                    throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, carrierId: held.id, error: carrierError }));
                }
                console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceReleasedLine({ didNumber, carrierId: held.id })}`);
            }
            else {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceAlreadyReleasedLine({ didNumber, carrierId: held.id, terminated: step === "already" })}`);
            }
            yield numbersRound3Store.recordRelease(numbersRound3.releaseAudit({ didNumber, did, outcome: step === "terminate" ? "released" : step, carrierId: held.id }));
        });
    }
'''


def cron_controller(src):
    src = after(src, '/*MCM_FAX_RELEASE_V2*/\nconst faxCarrier = require("../helpers/faxCarrier");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../helpers/numbersRound3");\nconst numbersRound3Store = require("../helpers/numbersRound3Store");\nconst voiceCarrier = require("../helpers/voiceCarrier");\n',
                'cron imports')
    src = edit(src, NO_DATABASE_WAS, NO_DATABASE, 'cron: a company with no database name')
    src = edit(src, CARRIER_BRANCH_WAS, CARRIER_BRANCH, 'cron: the carrier release')
    src = before(src, '    releaseDidForwardingForPurge(dbName, didNumber) {\n', VOICE_METHOD, 'cron: the voice release method')
    return src


# --- controllers/FaxController.js ---------------------------------------------------
# B1 (a fax has arrived), C (history), F5 (keeping a carrier event), A6 (the
# sentence a send is refused with on a plan with no fax rates).

WEBHOOK_STORE_WAS = '''            var _a, _b, _c, _d, _e;
            const webhookData = request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(webhookData) });
            const payload = ((_a = webhookData === null || webhookData === void 0 ? void 0 : webhookData.data) === null || _a === void 0 ? void 0 : _a.payload) || {};
'''

WEBHOOK_STORE = '''            var _a, _b, _c, _d, _e;
            const webhookData = request.body;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* A copy of every event was kept here before anything was
               checked. While the carrier's signature is only observed
               (TELNYX_WEBHOOK_MODE is not `enforce`) anybody who can reach
               this address could add rows without end. Now: when the
               signature is enforced the event is kept at once, as before -
               the middleware has already refused everything else. Otherwise
               it is kept once it has been matched to a number on this
               platform (below). What is kept for a genuine event is the same
               text as before: the event exactly as it arrived. */
            const webhookAsReceived = JSON.stringify(webhookData);
            const webhookSigned = numbersRound3.webhookSignatureEnforced(process.env.TELNYX_WEBHOOK_MODE);
            if (webhookSigned) {
                yield WebhookModel_1.default.create({ response: webhookAsReceived });
            }
            const payload = ((_a = webhookData === null || webhookData === void 0 ? void 0 : webhookData.data) === null || _a === void 0 ? void 0 : _a.payload) || {};
'''

WEBHOOK_MATCH_WAS = '''            if (!localNumber) {
                throw this.createAppError("Invalid fax webhook payload.", 422);
            }
            const [faxUser, remoteUserDetails] = yield Promise.all([
'''

WEBHOOK_MATCH = '''            if (!localNumber) {
                throw this.createAppError("Invalid fax webhook payload.", 422);
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            if (!webhookSigned && (yield numbersRound3Store.isOurNumber(localNumber))) {
                yield WebhookModel_1.default.create({ response: webhookAsReceived });
            }
            const [faxUser, remoteUserDetails] = yield Promise.all([
'''

WEBHOOK_ANSWER_WAS = '''            const billingAction = (_e = (_d = (_c = faxWebhookResponse === null || faxWebhookResponse === void 0 ? void 0 : faxWebhookResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.billing;
'''

WEBHOOK_NOTIFY = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* A fax has arrived: the person the line belongs to is told, in
               the browser and by e-mail - once per fax, because the SMS
               service says `first_received` once per fax and a replayed event
               says false. It is started here and NOT waited for
               (helpers/numbersRound3Store.tellFaxReceived): it cannot fail
               this handler or hold up the answer to the carrier. It is handed
               the line, the sender, the fax id and a page count, and nothing
               of the document. */
            numbersRound3Store.tellFaxReceived({
                answer: faxWebhookResponse,
                companyUuid: faxUser.company_uuid,
                line: localNumber,
                from: remoteNumber,
                faxId: payload.fax_id,
                pages: payload.page_count,
            });
'''

FAILOVER_WAS = '''        this.handleFaxFailoverWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const webhookData = request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(webhookData) });
'''

FAILOVER = '''        this.handleFaxFailoverWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const webhookData = request.body;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The same rule as the handler above: kept at once when the
               signature is enforced; otherwise only an event that names a
               number on this platform is kept. */
            const failoverPayload = (webhookData && webhookData.data && webhookData.data.payload) || {};
            if (numbersRound3.webhookSignatureEnforced(process.env.TELNYX_WEBHOOK_MODE)
                || (yield numbersRound3Store.isOurNumber(this.getFaxWebhookNumber(failoverPayload.to), this.getFaxWebhookNumber(failoverPayload.from)))) {
                yield WebhookModel_1.default.create({ response: JSON.stringify(webhookData) });
            }
'''

WEBHOOK_ECHO_WAS = '''            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "FAX",
                    getResponseData: webhookData,
                },
            }));
'''

WEBHOOK_ECHO = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* The carrier is told the event was taken, and nothing else. This
               sent the whole event back, with whose line it was added to it
               (helpers/numbersRound3: WEBHOOK_ANSWER). The router answers for
               this handler in any case (carrierWebhook); this is so that the
               handler cannot say more even if it is bound some other way. */
            return response.status(200).json(numbersRound3.WEBHOOK_ANSWER);
'''

LEDGER_HANDLER = '''        /*MCM_NUMBERS_ROUND3_V1*/
        /* POST /api/fax/ledger { from?, to?, line?, direction?, status?, page?, limit? }
           - a company's fax history, newest first. Somebody who may buy
           numbers sees the company's whole history; anybody else sees the
           lines assigned to them. It is metadata only: the rows are built
           field by named field (helpers/numbersRound3: ledgerRows), and no
           file name, document address or preview is among them. */
        this.faxLedger = (request, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = request.auth || {};
            const answer = yield numbersRound3Store.faxLedger(auth, request.body, (endpoint, data) => SmsApiService_1.SmsApiService.callSmsApi(endpoint, "POST", data, auth));
            if (!answer.ok) {
                throw this.createAppError(answer.message, answer.status);
            }
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, answer.result);
        });
'''


def fax_controller(src):
    src = after(src, '/*MCM_FAX_LICENCE_V1*/\nconst faxLicence = require("../helpers/faxLicence");\nconst faxLicenceStore = require("../helpers/faxLicenceStore");\nconst faxCarrier = require("../helpers/faxCarrier");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../helpers/numbersRound3");\nconst numbersRound3Store = require("../helpers/numbersRound3Store");\n',
                'fax controller imports')
    src = edit(src, WEBHOOK_STORE_WAS, WEBHOOK_STORE, 'webhook: keeping the event')
    src = edit(src, WEBHOOK_MATCH_WAS, WEBHOOK_MATCH, 'webhook: once it names one of our numbers')
    src = after(src, WEBHOOK_ANSWER_WAS, WEBHOOK_NOTIFY, 'webhook: after the SMS service has answered')
    src = edit(src, FAILOVER_WAS, FAILOVER, 'failover webhook: keeping the event')
    src = before(src, '        this.handleInboundFaxWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {\n',
                 LEDGER_HANDLER, 'controller: before the webhook handler')
    # H1: both webhook handlers answered with the whole event and, for the
    # inbound one, the line's owner added to it. They say the event was taken.
    src = edit(src, WEBHOOK_ECHO_WAS, WEBHOOK_ECHO, 'webhooks: what the carrier is answered', times=2)
    # A6: a send on a plan with no fax rate card is still refused - in words
    # that say what is missing and what still works.
    src = edit(src, '                throw this.createAppError("FAX rate card is not configured for the company plan.", 422);\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/\n                throw this.createAppError(faxLicence.NO_RATE_CARD_SEND, 422);\n', 'send: a plan with no fax rates')
    return src


# --- routers ----------------------------------------------------------------------

def fax_route(src):
    # H1: the two carrier routes answer through the wrapper, on every path.
    src = edit(src, '''faxRoute.post("/webhook/inbound", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleInboundFaxWebhook));
faxRoute.post("/webhook/failover", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleFaxFailoverWebhook));
''', '''/*MCM_NUMBERS_ROUND3_V1*/
/* What the carrier is answered is decided in one place
   (helpers/numbersRound3: carrierWebhook): `{ success: true }` and nothing
   else - not the event back, not whose line it was, and the same for a number
   that is ours as for one that is not - or a bare 503 when the event should be
   sent again. The router's usual error wrapper would have answered an error
   with its sentence. */
faxRoute.post("/webhook/inbound", TelnyxWebhookAuth_1.default, require("../helpers/numbersRound3").carrierWebhook(fax.handleInboundFaxWebhook, "inbound"));
faxRoute.post("/webhook/failover", TelnyxWebhookAuth_1.default, require("../helpers/numbersRound3").carrierWebhook(fax.handleFaxFailoverWebhook, "failover"));
''', 'routes: the carrier webhooks')
    return after(src, 'faxRoute.post("/usage", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxUsage));\n',
                 '''/*MCM_NUMBERS_ROUND3_V1*/
/* A company's fax history. A session is all the route asks for, as for usage:
   the controller decides whose lines the caller is shown. */
faxRoute.post("/ledger", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxLedger));
''', 'routes: after usage')


def sms_v1_route(src):
    """The two older fax webhook addresses: the same rule for keeping an event,
    and the same answer."""
    src = edit(src, 'smsV1Route.post(`/webhook/fax`, legacyFaxWebhookAuth, (0, responseHelper_1.catchErrors)(webhookFax));\n',
               '''/*MCM_NUMBERS_ROUND3_V1*/
/* These two kept a copy of anything posted and sent it straight back. They
   keep a copy by the fax webhooks' rule now (helpers/numbersRound3Store:
   keepLegacyFaxEvent) and answer what those answer: `{ success: true }`. */
smsV1Route.post(`/webhook/fax`, legacyFaxWebhookAuth, require("../helpers/numbersRound3").carrierWebhook(require("../helpers/numbersRound3Store").keepLegacyFaxEvent, "legacy-fax"));
''', 'legacy routes: fax')
    return edit(src, 'smsV1Route.post(`/webhook/fax-failover`, legacyFaxWebhookAuth, (0, responseHelper_1.catchErrors)(webhookFaxFailover));\n',
                'smsV1Route.post(`/webhook/fax-failover`, legacyFaxWebhookAuth, require("../helpers/numbersRound3").carrierWebhook(require("../helpers/numbersRound3Store").keepLegacyFaxEvent, "legacy-fax-failover"));\n',
                'legacy routes: fax failover')


RELEASE_GUARD = '''/*MCM_NUMBERS_ROUND3_V1*/
/* RELEASING a number, and bringing one back, need the permission the role
   editor shows for it. The guards that were here asked for a key no role tree
   has (`virtual_numbers.access.VIRTUAL_NUMBER.action.release`) and only ever
   logged, so any signed-in member could release the company's numbers with a
   hand-made request. The key the saved trees carry is
   `virtual_numbers.action.release`, and it follows PERMISSION_ENFORCE like the
   fax routes do. It is asked for a call number and a fax line alike: either
   way the number is taken off the whole company. If an administrator who
   should be able to release is refused, NUMBER_RELEASE_PERMISSION_MODE=report
   in .env (and a restart) turns these - and only these - back into log lines
   until the role is put right. */
const numberReleaseGuardMode = String(process.env.NUMBER_RELEASE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canReleaseNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.release", numberReleaseGuardMode);
'''


def did_route(src):
    src = after(src, 'didRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.NUMBER_RULES));\n', RELEASE_GUARD, 'number routes: the release guard')
    src = edit(src, 'didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.release`, shadow), (0, responseHelper_1.catchErrors)(deleteDIDNumber));\n',
               'didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(deleteDIDNumber));\n', 'number routes: release')
    src = edit(src, 'didRoute.post("/undo-release/:uuid", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.release`, shadow), (0, responseHelper_1.catchErrors)(undoRelease));\n',
               'didRoute.post("/undo-release/:uuid", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(undoRelease));\n', 'number routes: undo')
    # This route takes the number off its account (it sets deleted_at), whatever
    # its name says: it is a release, and asks for the release permission.
    src = edit(src, 'didRoute.get("/release-forwarding/:did_number", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.remove_forwarding`, shadow), (0, responseHelper_1.catchErrors)(releaseDid));\n',
               'didRoute.get("/release-forwarding/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(releaseDid));\n', 'number routes: release-forwarding')
    return src


def didw_route(src):
    src = after(src, 'const RateLimit_1 = require("../middlewares/RateLimit");\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* The 30-day release had no permission in front of it at all. It asks for the
   same one as the Release route in routers/didRoute.js, with the same switch
   (NUMBER_RELEASE_PERMISSION_MODE=report). */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const numberReleaseGuardMode = String(process.env.NUMBER_RELEASE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canReleaseNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.release", numberReleaseGuardMode);
''', 'didw routes: the release guard')
    return edit(src, 'didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteDIDNumber));\n',
                'didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(deleteDIDNumber));\n', 'didw routes: release')


def addon_route(src):
    src = after(src, 'const CompanyAddonController_1 = __importDefault(require("../controllers/CompanyAddonController"));\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* BUYING an add-on, and stopping one, spend or commit the company's money.
   These two routes asked only that somebody was signed in, so any member could
   buy on a saved company card, or stop an add-on, with a hand-made request.
   They ask now for the permission the role editor shows for changing what the
   company pays for - `billing.action.change_plan`, the key the saved role
   trees carry - following PERMISSION_ENFORCE. The account owner passes, as
   everywhere. The catalogue, what is held and a quote stay readable. If an
   administrator who should be able to buy is refused,
   ADDON_PERMISSION_MODE=report in .env (and a restart) turns these two - and
   only these - back into log lines until the role is put right. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const addonGuardMode = String(process.env.ADDON_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangeAddons = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", addonGuardMode);
''', 'add-on routes: the guard')
    src = edit(src, 'companyAddonRoute.post("/buy", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.buy));\n',
               'companyAddonRoute.post("/buy", AuthMiddleware_1.default, canChangeAddons, (0, responseHelper_1.catchErrors)(Main.buy));\n', 'add-on routes: buy')
    return edit(src, 'companyAddonRoute.post("/cancel", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.cancel));\n',
                'companyAddonRoute.post("/cancel", AuthMiddleware_1.default, canChangeAddons, (0, responseHelper_1.catchErrors)(Main.cancel));\n', 'add-on routes: cancel')


# --- middlewares/AuthMiddleware.js ---------------------------------------------------
# F2: a plan-renewal session may sign out.

RENEWAL_WAS = '''                const isCompanyPlanInactive = ((_e = user === null || user === void 0 ? void 0 : user.company) === null || _e === void 0 ? void 0 : _e.plan_status) === "EXPIRED";
                if ((user === null || user === void 0 ? void 0 : user.role) !== "ADMIN" || !isCompanyPlanInactive) {
                    return res.status(403).json({ message: "Your account is currently restricted. Please try again later." });
                }
                if (!PLAN_RENEW_ALLOWED_ROUTES.has(routeKey)) {
                    return res.status(403).json({ message: "This endpoint is not available for plan renewal token." });
                }
'''

RENEWAL = '''                const isCompanyPlanInactive = ((_e = user === null || user === void 0 ? void 0 : user.company) === null || _e === void 0 ? void 0 : _e.plan_status) === "EXPIRED";
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A plan-renewal session may sign out - itself, and nobody
                   else. Signing out was not on the list, so the portal could
                   not end this session; and once the plan had been paid for,
                   the session was refused everything, sign-out included. It is
                   let through whatever the plan's state. The sign-out route
                   takes a `user_uuid`: one that is not this session's own
                   person is refused here (helpers/numbersRound3). */
                const renewalSignOut = require("../helpers/numbersRound3").renewalSignOut(routeKey, req.body, user === null || user === void 0 ? void 0 : user.uuid);
                if (renewalSignOut.refuse) {
                    return res.status(403).json({ message: renewalSignOut.refuse });
                }
                if (!renewalSignOut.allowed && ((user === null || user === void 0 ? void 0 : user.role) !== "ADMIN" || !isCompanyPlanInactive)) {
                    return res.status(403).json({ message: "Your account is currently restricted. Please try again later." });
                }
                if (!renewalSignOut.allowed && !PLAN_RENEW_ALLOWED_ROUTES.has(routeKey)) {
                    return res.status(403).json({ message: "This endpoint is not available for plan renewal token." });
                }
'''


def auth_middleware(src):
    return edit(src, RENEWAL_WAS, RENEWAL, 'a plan-renewal session: what it may call')


# --- app.js and the winston loggers --------------------------------------------------
# F3: the access log and the error logs go through the request log's redaction.

def app_js(src):
    return edit(src, 'app.use((0, morgan_1.default)(customFormat, { stream: accessLogStream }));\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* logs/api.log carries every address as it arrived, query string and all. Each
   line goes through the same redaction as logs/requests-<date>.log first
   (helpers/requestLogRedaction, by way of helpers/numbersRound3). The file and
   its open stream are the same ones; only the text written changes. */
app.use((0, morgan_1.default)(customFormat, { stream: require("./helpers/numbersRound3").redactedStream(accessLogStream) }));
''', 'the access log')


WINSTON_WAS = 'winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json()'


def winston_logger(helper_path):
    """logs/errors-<date>.log and logs/combined-<date>.log are written by a
    logger of this shape in each of these files. The redaction goes last in its
    format: it is given the finished line and changes only that."""
    def patch(src):
        return edit(src, WINSTON_WAS,
                    WINSTON_WAS + ', /*MCM_NUMBERS_ROUND3_V1*/ require("%s").redactedFormat(winston_1.default)' % helper_path,
                    'the logger\'s format')
    return patch


# --- controllers/UserController.js ----------------------------------------------------
# F1: the numbers a person record carries say which are fax lines.

def user_controller(src):
    src = edit(src, '''                    "did_type",
                    "forward_call_actions",
                ],
                where: {
                    user_uuid: uuid,
                },
''', '''                    "did_type",
                    "forward_call_actions",
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* so a picker can leave a fax line out of the numbers
                       somebody is called or texts from */
                    "is_fax_enabled",
                ],
                where: {
                    user_uuid: uuid,
                },
''', 'a person\'s own numbers: the fields')
    return edit(src, '''                    "did_type",
                    "forward_call_actions",
                ],
                required: false,
                where: {
                    company_uuid: company_uuid,
                },
''', '''                    "did_type",
                    "forward_call_actions",
                    "is_fax_enabled",
                ],
                required: false,
                where: {
                    company_uuid: company_uuid,
                },
''', 'the people list: a person\'s numbers')


# --- services/SmsApiService.js ---------------------------------------------------------
# F3 (its logger) and F7 (the carrier's key leaves the body).

SMS_CALL_WAS = '''        const config = {
            method: method,
            url: `http://localhost:${process.env.SMS_PORT}/api/v1/${endpoint}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            timeout: SMS_TIMEOUT_MS,
        };
'''

SMS_CALL = '''        /*MCM_NUMBERS_ROUND3_V1*/
        /* A fax send carries the carrier's credentials (`telnyx_details`: the
           API key). They went in the request body, and the SMS service's
           request log writes every body it is sent. They go in a header now -
           which that log does not write - and are left out of the body
           (helpers/numbersRound3: carrierDetailsOutOfBody). Every other call,
           and a send with no credentials on it, is sent exactly as before. */
        const carrierDetails = require("../helpers/numbersRound3").carrierDetailsOutOfBody(endpoint, data);
        if (carrierDetails.header) {
            headers[require("../helpers/numbersRound3").CARRIER_HEADER] = carrierDetails.header;
        }
        const config = {
            method: method,
            url: `http://localhost:${process.env.SMS_PORT}/api/v1/${endpoint}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? carrierDetails.body : undefined,
            timeout: SMS_TIMEOUT_MS,
        };
'''


def sms_api_service(src):
    src = winston_logger("../helpers/numbersRound3")(src)
    return edit(src, SMS_CALL_WAS, SMS_CALL, 'the call to the SMS service: what it carries')


# (file, the edit)
FILES = [
    ("controllers/DID/DidController.js", did_controller),
    ("controllers/DID/DidwwController.js", release_handler),
    ("controllers/DID/DidwwControllerOwn.js", cooling_off_handler),
    ("helpers/CommonHelper.js", common_helper),
    ("controllers/CronController.js", cron_controller),
    ("controllers/FaxController.js", fax_controller),
    ("controllers/UserController.js", user_controller),
    ("routers/faxRoute.js", fax_route),
    ("routers/smsV1Route.js", sms_v1_route),
    ("routers/didRoute.js", did_route),
    ("routers/didWRoute.js", didw_route),
    ("routers/companyAddonRoute.js", addon_route),
    ("middlewares/AuthMiddleware.js", auth_middleware),
    ("app.js", app_js),
    ("helpers/responseHelper.js", winston_logger("./numbersRound3")),
] + [("services/%s.js" % name, winston_logger("../helpers/numbersRound3")) for name in (
    "CalendarApiService", "CampaignApiService", "CRMApiService", "ContactApiService", "ContactApiServiceOld",
    "MediaApiService", "NotificationApiService", "SocketApiService", "TenantApiService", "VideoApiService",
)] + [("services/SmsApiService.js", sms_api_service)] + [("services/admin/%s.js" % name, winston_logger("../../helpers/numbersRound3")) for name in ("TenantApiService", "VideoApiService")]

# (source file, relative to this folder; where it is installed)
HELPERS = [
    ("numbersRound3.js", "helpers/numbersRound3.js"),
    ("numbersRound3Store.js", "helpers/numbersRound3Store.js"),
    ("voiceCarrier.js", "helpers/voiceCarrier.js"),
    # Owned by the earlier patches, brought up to the form this round needs.
    ("../fax-licence/faxLicence.js", "helpers/faxLicence.js"),
    ("../fax-licence/faxLicenceStore.js", "helpers/faxLicenceStore.js"),
    ("../fax-settlement/requestLogRedaction.js", "helpers/requestLogRedaction.js"),
]

BACKUP = "bak-numbers3"


def missing_groundwork(dist):
    """What this patch stands on and the tree does not have."""
    missing = []
    for rel, token in NEEDS:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path) or token not in open(path).read():
            missing.append("%s (%s)" % (rel, token))
    return missing


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    extra = [arg for arg in sys.argv[2:] if arg not in ("--check", "--list")]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    if "--list" in sys.argv[2:]:
        # For the script that applies this: the files it touches, one per line.
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in sys.argv[2:]
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this patch goes on top of the fax purchase rules, the fax settlement patch and the fax licence patch, and this tree does not carry them: %s. "
                         "Run apply-fax-purchase-rules.sh, apply-fax-settlement.sh and apply-fax-licence.sh first. Nothing was written.\n" % ", ".join(missing))
        return 4
    planned = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = open(path).read()
            if MARKER in src:
                print("   already patched: %s" % rel)
                continue
            planned.append((path, rel, patch(src)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    helpers = []
    for name, rel in HELPERS:
        helper_src = open(os.path.join(HERE, name)).read()
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and open(helper_path).read() == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only:
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # The helpers first: a patched file that is loaded before its helper exists
    # cannot start.
    for path, _, new_src in helpers:
        if stamp and os.path.exists(path):
            shutil.copy2(path, "%s.%s-%s" % (path, BACKUP, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    for path, _, new_src in planned:
        if stamp:
            shutil.copy2(path, "%s.%s-%s" % (path, BACKUP, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
