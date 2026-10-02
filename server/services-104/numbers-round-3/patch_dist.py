#!/usr/bin/env python3
"""Applies the third round of numbers and fax work to a default-api dist/ tree.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed

Used twice by apply-numbers-round-3.sh: on a scratch copy, which the tests then
run against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly as many times as it
is said to (once, unless stated). If default-api has changed underneath, this
stops and names the anchor rather than guessing, and writes nothing at all:
every file is worked out before the first is written.

WHICH CUT. Every file this writes ends with a line naming the cut of the patch
that wrote it (MCM_NUMBERS_ROUND3_CUT, a short name for this file's exact
contents). A file that carries the marker AND this cut's stamp is left alone:
it is up to date. A file that carries the marker with another cut's stamp, or
with none, was written by a different cut of this same patch - an earlier one,
with a mistake since put right. It is NOT up to date and cannot be patched over
(its anchors are gone), so the run is refused, loudly, naming the files: exit 5,
nothing written. Put the originals back (--restore) and run again. The helpers
are not part of the cut: they are compared by content and installed again
whenever they differ.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-numbers3-<stamp>; a helper that was not there before is noted as
<file>.new-numbers3-<stamp>) and only then is anything written; each file is
written whole or not at all (beside its name, then moved onto it). So a patcher
that dies has either changed nothing or left every original to put back, and
--restore <stamp> puts back exactly what that apply changed.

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
        code are secrets too; and the file part of a fax document's address,
        and the carrier's addresses of a fax, are masked

The plans-and-add-ons wiring that joined this round (W1-W6) is applied by the
same run: its decisions are in ../plan-wiring/ (planWiring.js, planWiringStore.js,
installed as helpers), and the edits below under "Plans and add-ons, wired
through" are where they are called.

The security pass that joined this round (S2-S8), and what the independent
review of the same day added (SR1-SR5), are applied by the same run too: the
decisions are in exposure.js and exposureStore.js beside this file (installed as
helpers), and the edits are under "Closing data exposure" and "What the
independent security review added" below. The four last items before the
release was frozen (Z1 a stock number is put back on sale only by the order
that took it; Z3 the billing list's columns; Z4 identities; and the way out of
the included-number refusal, INCLUDED_NUMBER_MODE=report) are in the same
sections and in "Z1" at the end. What their review added is there too: an id
is plain text or a number and what was checked is what is handed on (R1); a
number row is written only for a number whose stock row is the company's, by
two hooks on the number model (R2); and an ignored identity callback's status
is on its log line (R3).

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
                /* ...and THAT row is the one taken off its account: the helper
                   is handed its id and its company, and no longer looks the
                   number up again by itself. */
                const response = yield CommonHelper_1.default.releaseDidForwarding(db_name, did_number, { uuid: ownedForRelease.uuid, company_uuid: forwardingOwner });
'''

UNDO_WAS = '''            yield DIDNumber_1.default.update({ deleted_at: null }, { where: { uuid, company_uuid }, paranoid: false });
'''

UNDO = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* A number comes back only if it is still this company's to have
               (helpers/numbersRound3Store: bringBack):

                 not one that has been given out again, or put back in the
                 platform's stock, since - a number this company itself bought
                 off that stock is its own, and comes back;
                 only if its carrier still has it. The carrier is asked now (a
                 read). One it no longer lists, or has been told to let go, is
                 not brought back - the row would show a number that does not
                 ring, and bill for it. If the carrier cannot be asked, nothing
                 is changed and the person is told to try again;
                 and a fax line only if a fax licence is spare for it - the
                 one it had may have gone to another line since, or been
                 stopped. Counted and written under the lock that adding a
                 line takes, so two cannot pass on one licence. */
            const undone = yield numbersRound3Store.bringBack(row, company_uuid);
            if (!undone.ok) {
                return _super.sendError.call(this, res, undone.message, null, undone.status);
            }
'''

UNDO_NOT_WAITING_WAS = '''                return _super.sendError.call(this, res, "That number is not waiting to be released, or its 30 days are over and it has gone back to the carrier.", null, 404);
'''

UNDO_NOT_WAITING = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* Said without a word about the carrier: a call number past
                   its 30 days may or may not have been given back. */
                return _super.sendError.call(this, res, numbersRound3.UNDO_NOT_WAITING, null, 404);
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
    src = edit(src, UNDO_NOT_WAITING_WAS, UNDO_NOT_WAITING, 'undo-release: a number that is not waiting')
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
                   after that, once (CronController) - a fax line always, a
                   call number when that has been switched on. No carrier is
                   called here, so there is nothing for Undo to bring back
                   that the carrier has let go. */
                {
                    yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { uuid: ownedNumber.uuid, company_uuid: releaseCompany } });
                    yield User_1.default.update({ caller_id: null }, { where: { company_uuid: releaseCompany, caller_id: releaseForms } });
                    /* What the person is told is true whatever the nightly
                       job is set to do: a fax line is given back to its
                       carrier; of a call number only what is certain is said. */
                    return _super.sendSuccess.call(this, res, numbersRound3.releasedSentence(faxSettlement.isFaxNumber(ownedNumber), faxSettlement.FAX_NUMBER_RELEASED));
                }
'''


def release_handler(src):
    src = after(src, '/*MCM_FAX_RELEASE_V1*/\nconst faxSettlement = require("../../helpers/faxSettlement");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../../helpers/numbersRound3");\n', 'release imports')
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

COOLING_OFF_ANSWER_WAS = '''                return _super.sendSuccess.call(this, res, "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.");
'''

COOLING_OFF_ANSWER = '''                /* What the person is told is true whatever the nightly job is
                   set to do: a fax line is given back to its carrier; of a
                   call number only what is certain is said. */
                return _super.sendSuccess.call(this, res, numbersRound3.releasedSentence(faxSettlement.isFaxNumber(ownedNumber), faxSettlement.FAX_NUMBER_RELEASED));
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
    src = edit(src, COOLING_OFF_ANSWER_WAS, COOLING_OFF_ANSWER, '30-day release: what the person is told')
    src = edit(src, CHARGE_WAS, CHARGE, 'create-order: the amount')
    src = edit(src, METADATA_WAS, METADATA, 'create-order: what the payment carries')
    src = edit(src, ANSWER_WAS, ANSWER, 'create-order: the answer')
    src = edit(src, CLAIM_WAS, CLAIM, 'claim-included: the monthly cost')
    return src


# --- helpers/CommonHelper.js ------------------------------------------------------

FORWARDING_HELPER_WAS = '''    static releaseDidForwarding(db_name, did_number) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const model = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number,
                    },
                    transaction,
                });
'''

FORWARDING_HELPER = '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* `owned` is the row the caller has in hand - its id and its company. When
       it is given, THAT row is the one taken off its account. This found the
       number by the number alone: whichever company's live row of it there
       was, whoever was asking - and its three callers each already had the
       row (helpers/numbersRound3: forwardingRow). */
    static releaseDidForwarding(db_name, did_number, owned) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const model = yield DIDNumber_1.default.findOne({
                    where: require("./numbersRound3").forwardingRow(did_number, owned),
                    transaction,
                });
'''


def common_helper(src):
    src = edit(src, FORWARDING_HELPER_WAS, FORWARDING_HELPER, 'release-forwarding helper: the row it acts on')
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
                    /* How the number's carrier gave it up, once it has:
                       "released", "already" or "absent". Stays null for a
                       number that is in use again - its carrier was told
                       nothing, and its stock row is not this row's. */
                    let givenUp = null;
                    if (inUseAgain.reused) {
                        console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.releaseSupersededLine({ didNumber, reuse: inUseAgain })}`);
                    }
                    else if (faxRelease.carrier === "telnyx") {
                        yield this.releaseFaxNumberForPurge(companyDbName, didNumber, didSnapshot, faxRelease);
                        givenUp = "released";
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
                        givenUp = yield this.releaseVoiceNumberForPurge(companyDbName, didNumber, didSnapshot);
                    }
'''

# The archive: the stock row of a number the carrier has given up.
SHELF_WAS = '''                        const destroyWhere = did.uuid ? { uuid: did.uuid } : { id: did.id };
'''

SHELF = '''                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* A number that came off the platform's own stock has
                           a row there that says `sold`, to this company, for
                           as long as nothing changes it. Now that the carrier
                           has given the number up it says `released` - not
                           `sold` (nobody has it) and not `free` (it cannot be
                           sold: the carrier no longer has it). In the same
                           transaction as the archive: both, or neither and
                           the row is kept for the next night. */
                        if (givenUp) {
                            yield numbersRound3Store.shelfGivenUp(didSnapshot, givenUp, transaction);
                        }
                        const destroyWhere = did.uuid ? { uuid: did.uuid } : { id: did.id };
'''

# A number the job may not release yet is counted, not failed.
COUNTERS_WAS = '''            let processedCount = 0;
            let failedCount = 0;
            for (const did of didRows) {
'''

COUNTERS = '''            let processedCount = 0;
            let failedCount = 0;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* Call numbers past their 30 days that the voice carrier still
               holds and the job may not release (VOICE_NUMBER_RELEASE_MODE).
               They are not failures; they are work waiting on a person, and
               the last line of the run says how many. */
            let voiceHeldCount = 0;
            for (const did of didRows) {
'''

FAILED_WAS = '''                catch (error) {
                    failedCount += 1;
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron failed to archive/purge DID ${didNumber} (uuid=${did.uuid}): ${error === null || error === void 0 ? void 0 : error.message}`);
                }
            }
            console.log(`CRON:- cleanupDeletedDIDNumbersCron completed. Processed=${processedCount}, Failed=${failedCount}.`);
'''

FAILED = '''                catch (error) {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    if (numbersRound3.isVoiceReleaseReport(error)) {
                        voiceHeldCount += 1;
                        console.error(`CRON:- cleanupDeletedDIDNumbersCron ${error.message}`);
                    }
                    else {
                        failedCount += 1;
                        console.error(`CRON:- cleanupDeletedDIDNumbersCron failed to archive/purge DID ${didNumber} (uuid=${did.uuid}): ${error === null || error === void 0 ? void 0 : error.message}`);
                    }
                }
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            /* One line for the whole run: how many call numbers are waiting
               on VOICE_NUMBER_RELEASE_MODE. An error line when there are any,
               so that it stands out where errors are read. */
            (voiceHeldCount > 0 ? console.error : console.log)(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceReleasePendingLine(voiceHeldCount)}`);
            console.log(`CRON:- cleanupDeletedDIDNumbersCron completed. Processed=${processedCount}, Failed=${failedCount}, HeldNotReleased=${voiceHeldCount}.`);
'''

# The routing of the row in hand, and a call menu in a database that is not there.
PURGE_FORWARDING_WAS = '''    releaseDidForwardingForPurge(dbName, didNumber) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const didModel = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number: didNumber,
                    },
                    paranoid: false,
                    transaction,
                });
'''

PURGE_FORWARDING = '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* `rowUuid` is the row the job is working on. This found the number by
       the number alone, released rows included - and could find another row
       of the same number than the one being released. */
    releaseDidForwardingForPurge(dbName, didNumber, rowUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const didModel = yield DIDNumber_1.default.findOne({
                    where: rowUuid ? { uuid: rowUuid } : { did_number: didNumber },
                    paranoid: false,
                    transaction,
                });
'''

PURGE_MENU_WAS = '''                if (ivrs.length) {
                    yield database_1.sequelize.query(`UPDATE ${dbName}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`, {
'''

PURGE_MENU = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The call menus are in the company's own database. When that
                   could not be found this ran against a database called
                   "null", failed, and the row was kept - every night, for
                   ever. The menu is left as it is, a line says so, and the
                   release goes on. */
                if (ivrs.length && !dbName) {
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.menuNotUnlinkedLine({ didNumber })}`);
                }
                if (ivrs.length && dbName) {
                    yield database_1.sequelize.query(`UPDATE ${dbName}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`, {
'''

# Numbers taken off a company whose plan lapsed long ago: the row in hand.
INACTIVE_WAS = '''                            yield CommonHelper_1.default.releaseDidForwarding(company === null || company === void 0 ? void 0 : company.db_name, did === null || did === void 0 ? void 0 : did.did_number);
'''

INACTIVE = '''                            /*MCM_NUMBERS_ROUND3_V1*/
                            /* This company's row, by its id - not whichever
                               row holds the number. */
                            yield CommonHelper_1.default.releaseDidForwarding(company === null || company === void 0 ? void 0 : company.db_name, did === null || did === void 0 ? void 0 : did.did_number, { uuid: did === null || did === void 0 ? void 0 : did.uuid, company_uuid: company === null || company === void 0 ? void 0 : company.uuid });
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
       brought back. Resolves to how the carrier gave the number up:
       "released", "already" or "absent". */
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
                throw numbersRound3.voiceReleaseReport({ didNumber, carrierId: held.id });
            }
            if (step === "keep") {
                throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, carrierId: held.id, error: new Error(numbersRound3.NO_COMPANY_DATABASE) }));
            }
            yield this.releaseDidForwardingForPurge(dbName, didNumber, did.uuid);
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
            const outcome = step === "terminate" ? "released" : step;
            yield numbersRound3Store.recordRelease(numbersRound3.releaseAudit({ didNumber, did, outcome, carrierId: held.id }));
            /* How the carrier gave the number up: the caller marks its stock row by it. */
            return outcome;
        });
    }
'''


def cron_controller(src):
    src = after(src, '/*MCM_FAX_RELEASE_V2*/\nconst faxCarrier = require("../helpers/faxCarrier");\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst numbersRound3 = require("../helpers/numbersRound3");\nconst numbersRound3Store = require("../helpers/numbersRound3Store");\nconst voiceCarrier = require("../helpers/voiceCarrier");\n',
                'cron imports')
    src = edit(src, NO_DATABASE_WAS, NO_DATABASE, 'cron: a company with no database name')
    src = edit(src, CARRIER_BRANCH_WAS, CARRIER_BRANCH, 'cron: the carrier release')
    src = edit(src, SHELF_WAS, SHELF, 'cron: the stock row of a number given up')
    src = edit(src, COUNTERS_WAS, COUNTERS, 'cron: the count of numbers held')
    src = edit(src, FAILED_WAS, FAILED, 'cron: a number held is not a failure, and the summary line')
    # The fax release (the settlement patch's) clears the routing of the row it was given.
    src = edit(src, '            yield this.releaseDidForwardingForPurge(dbName, didNumber);\n            if (!held.listed) {\n',
               '            yield this.releaseDidForwardingForPurge(dbName, didNumber, did.uuid);\n            if (!held.listed) {\n', 'cron: the fax release clears its own row')
    src = edit(src, PURGE_MENU_WAS, PURGE_MENU, 'cron: a call menu with no company database')
    src = edit(src, INACTIVE_WAS, INACTIVE, 'cron: a lapsed company\'s numbers')
    src = edit(src, PURGE_FORWARDING_WAS, VOICE_METHOD + PURGE_FORWARDING, 'cron: the voice release method, and the routing of the row in hand')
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


# --- controllers/Stripe/PaymentController.js ---------------------------------------------
# A lost dispute takes the numbers that payment bought out of service.

def payment_controller(src):
    return edit(src, '''                    yield CommonHelper_1.default.releaseDidForwarding(companyDbName, didNumber);
''', '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The row the payment bought, by its id, on the company
                       that paid - not whichever row holds the number now. The
                       rows read above include released ones; found again by
                       its number alone, a number that had been released and
                       sold on would have been taken from whoever has it now.
                       A row that is already released is not found, and is
                       logged by the catch below. */
                    yield CommonHelper_1.default.releaseDidForwarding(companyDbName, didNumber, { uuid: didModel.uuid, company_uuid: resolvedCompany.uuid });
''', 'a lost dispute: the row the payment bought')


# =====================================================================================
# Plans and add-ons, wired through (W1-W5 of the wiring audit that joined round 3).
# The decisions are in ../plan-wiring/planWiring.js and planWiringStore.js; what
# is patched here is where they are called.
# =====================================================================================

# --- controllers/PlanController.js ---------------------------------------------------
# W1: POST /api/plan/change/request. W4: GET /api/plan/list.

PLAN_CHANGE_WAS = '''            const companyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ['plan_expiration_date', 'licenses'] });
            if (type === 'IMMEDIATE') {
                yield Company_1.default.update({
                    plan_uuid: requested_plan_uuid,
                    plan_duration: duration,
                }, {
                    where: { uuid: company_uuid }
                });
            }
            else {
'''

PLAN_CHANGE = '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* A PLAN IS CHANGED BY PAYING FOR IT. `type: "IMMEDIATE"` wrote the
               company's plan here, there and then: no payment, no check of who
               was asking, no check of what plan. Nothing sends it - the
               portal's "upgrade now" goes through a payment and the back
               office has its own route - so it is refused and nothing is
               written. What is left is a request for the next billing date,
               and that is held to something the renewal can act on: an upgrade
               or a downgrade to a plan this company could have seen in the
               plan list, for a cycle that plan prices - or a cancellation
               (helpers/planWiringStore: planChangeRule). */
            const planChange = yield planWiringStore.planChangeRule(req.auth, req.body);
            if (!planChange.ok) {
                return this.sendError(res, planChange.message, null, planChange.status);
            }
            const companyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ['plan_expiration_date', 'licenses'] });
            if (type === 'IMMEDIATE') {
                /* Not reached: refused above. The statement that wrote the plan is gone. */
                return this.sendError(res, planWiring.PLAN_CHANGE_BY_PAYING, null, 422);
            }
            else {
'''

PLAN_LIST_WAS = '''            const sites = yield Plan_1.default.findAndCountAll(queryOptions);
'''

PLAN_LIST = '''            const sites = yield Plan_1.default.findAndCountAll(queryOptions);
            /*MCM_NUMBERS_ROUND3_V1*/
            /* Each plan says how IT sells each add-on - included, on sale at
               the plan's own price or the catalogue's, or not sold - so the
               pricing page and the plan comparison can show what the back
               office set per plan. Made from the card the tenant catalogue
               answers a company on that plan with, so the two cannot
               disagree; the overrides of every plan in the page are read in
               one query. No switch name and no grants: this list is answered
               to people who are not signed in. */
            sites.rows = yield planWiringStore.plansWithAddons(sites.rows);
'''


def plan_controller(src):
    src = after(src, 'const jsonwebtoken_1 = __importDefault(require("jsonwebtoken")); // plan-list-visibility\n',
                '/*MCM_NUMBERS_ROUND3_V1*/\nconst planWiring = require("../helpers/planWiring");\nconst planWiringStore = require("../helpers/planWiringStore");\n',
                'plan controller imports')
    src = edit(src, PLAN_CHANGE_WAS, PLAN_CHANGE, 'plan change request: IMMEDIATE, and what may be asked')
    return edit(src, PLAN_LIST_WAS, PLAN_LIST, 'plan list: each plan\'s add-ons')


# --- routers/planRoute.js ---------------------------------------------------------------

def plan_route(src):
    src = after(src, 'const PlanValidator_1 = require("../validators/PlanValidator");\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* ASKING for the company's plan to change, or to stop, at its next billing
   date - and withdrawing that - asked only that somebody was signed in: any
   member could schedule the whole company's cancellation with a hand-made
   request. They ask now for the permission the role editor shows for it,
   `billing.action.change_plan` (the key the Billing screen already hides its
   Change plan button by), following PERMISSION_ENFORCE. The account owner
   passes, as everywhere. If an administrator who should be able to is
   refused, PLAN_CHANGE_PERMISSION_MODE=report in .env (and a restart) turns
   these two - and only these - back into log lines until the role is put
   right. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const planChangeGuardMode = String(process.env.PLAN_CHANGE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangePlan = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", planChangeGuardMode);
''', 'plan routes: the guard')
    src = edit(src, 'planRoute.post("/change/request", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.changePlanRequest));\n',
               'planRoute.post("/change/request", AuthMiddleware_1.default, canChangePlan, (0, responseHelper_1.catchErrors)(Main.changePlanRequest));\n', 'plan routes: change request')
    return edit(src, 'planRoute.get("/cancel/request/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.cancelPlanRequest));\n',
                'planRoute.get("/cancel/request/:uuid", AuthMiddleware_1.default, canChangePlan, (0, responseHelper_1.catchErrors)(Main.cancelPlanRequest));\n', 'plan routes: withdraw the request')


# --- controllers/UserController.js: W2, the next bill ---------------------------------------

NEXT_BILL_WAS = '''                const response = {
                    current_plan_details: '''

NEXT_BILL = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* WHAT THE NEXT RENEWAL WILL CHARGE, worked out by the renewal
                   job's own rule (helpers/planWiringStore: nextBill - the job
                   calls the same function for the plan's price, and the
                   add-ons are priced and summed by what the renewal charges
                   them with). The figure below was the plan's price today
                   times the seats: it ignored the price a company bought at,
                   which is what the renewal charges while the company stays on
                   that plan and cycle, the discount carried in that purchase,
                   and every add-on the company holds. */
                const renewalBill = yield require("../helpers/planWiringStore").nextBill(company_uuid, payable_licenses);
                const response = {
                    current_plan_details: '''

NEXT_BILL_FIELDS_WAS = '''                        original_price: requestedPlan
                            ? plan_cost
                            : next_billing_details === null || next_billing_details === void 0 ? void 0 : next_billing_details.original_price,
                        next_billing_amount: requestedPlan
                            ? Number(plan_cost * payable_licenses)
                            : Number((next_billing_details === null || next_billing_details === void 0 ? void 0 : next_billing_details.original_price) *
                                payable_licenses),
'''

NEXT_BILL_FIELDS = '''                        /* the same two fields, by the renewal's rule: what a seat
                           will be charged, and that times the seats - the plan's
                           part of the bill, before tax. Null when it cannot be
                           worked out; never a guess. */
                        original_price: renewalBill.seat_price,
                        next_billing_amount: renewalBill.next_bill.plan_amount,
'''

NEXT_BILL_ANSWER_WAS = '''                    last_billing: lastBilling,
                };
'''

NEXT_BILL_ANSWER = '''                    last_billing: lastBilling,
                    /* { plan_amount, addons: [{ addon_id, name, qty, unit_price,
                         amount, included }], addons_amount, total } - dollars,
                       before tax; a part that cannot be worked out is null. */
                    next_bill: renewalBill.next_bill,
                };
'''


def user_controller_next_bill(src):
    src = edit(src, NEXT_BILL_WAS, NEXT_BILL, 'current plan detail: the next bill, worked out')
    src = edit(src, NEXT_BILL_FIELDS_WAS, NEXT_BILL_FIELDS, 'current plan detail: the two existing figures')
    return edit(src, NEXT_BILL_ANSWER_WAS, NEXT_BILL_ANSWER, 'current plan detail: next_bill in the answer')


# --- controllers/CronController.js: W2 (one rule for the price), W3 (the plan renewed onto) ---

RENEWAL_PRICE_WAS = '''                                let plan_cost_obj;
                                if ((getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.is_trial) === 'Y') {
                                    plan_cost_obj = typeof (getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail) === 'string'
                                        ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                                        : getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail;
                                }
                                else {
                                    /* Charge what they bought, for as long as they are on it.
                                       Editing a plan in super-admin used to reprice every company
                                       already on it at their next renewal. A trial already honoured
                                       the price stored at purchase; a paid renewal now does too,
                                       unless the company has since changed plan or billing cycle. */
                                    const DURATION_TYPE = { 1: "MONTHLY", 3: "QUARTERLY", 6: "SIX_MONTH", 12: "YEARLY" };
                                    let bought = null;
                                    try {
                                        bought = typeof (getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail) === "string"
                                            ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                                            : getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail;
                                    }
                                    catch (e) {
                                        bought = null;
                                    }
                                    const samePlan = bought && String(bought.plan_uuid || "") === String(plan_uuid || "");
                                    const sameCycle = bought && String(bought.type || "") === DURATION_TYPE[Number(plan_duration)];
                                    const priced = bought && Number(bought.original_price) >= 0;
                                    if (samePlan && sameCycle && priced) {
                                        plan_cost_obj = bought;
                                        console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} charged its purchased price (${bought.type} ${bought.original_price}), not the plan's current price.`);
                                    }
                                    else {
                                        plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration);
                                    }
                                }
'''

RENEWAL_PRICE = '''                                /*MCM_NUMBERS_ROUND3_V1*/
                                /* WHICH PRICE THE PLAN RENEWS AT. The rule that was written out
                                   here - a trial at the price it was bought at; a paid company
                                   at the price it bought at while it is on that plan and cycle,
                                   otherwise at the plan's price today - is now in
                                   helpers/planWiring (renewalCostChoice), moved word for word,
                                   and this job calls it. So does the next bill a company is
                                   shown (UserController.userCurrentPlanDetail): what is shown
                                   and what is charged come from one piece of code. */
                                let plan_cost_obj = yield require("../helpers/planWiringStore").renewalPlanCost(getLatestCompanyDetail, plan_uuid, licenses, plan_duration, (bought) => console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} charged its purchased price (${bought.type} ${bought.original_price}), not the plan's current price.`));
'''

RENEWAL_ADDONS_WAS = '''                                        yield (0, AddonRenewal_1.chargeHeldAddons)({ company: getLatestCompanyDetail !== null && getLatestCompanyDetail !== void 0 ? getLatestCompanyDetail : company, paymentMethod, customerId: customerId, today, plan_duration: Number(plan_duration), userUuid: card === null || card === void 0 ? void 0 : card.user_uuid });
'''

RENEWAL_ADDONS = '''                                        /*MCM_NUMBERS_ROUND3_V1*/
                                        /* `plan_uuid` is the plan that has just been charged for - the
                                           one the company is on from now. The company's row read above
                                           still names the plan it was on (the payment webhook moves it),
                                           so an add-on the NEW plan includes was charged for, on the word
                                           of the old plan, at the first renewal after a change. */
                                        yield (0, AddonRenewal_1.chargeHeldAddons)({ company: getLatestCompanyDetail !== null && getLatestCompanyDetail !== void 0 ? getLatestCompanyDetail : company, paymentMethod, customerId: customerId, today, plan_duration: Number(plan_duration), userUuid: card === null || card === void 0 ? void 0 : card.user_uuid, plan_uuid: plan_uuid });
'''


def cron_controller_wiring(src):
    src = edit(src, RENEWAL_PRICE_WAS, RENEWAL_PRICE, 'renewal: which price the plan renews at')
    return edit(src, RENEWAL_ADDONS_WAS, RENEWAL_ADDONS, 'renewal: the plan the add-ons are priced on')


# --- helpers/AddonRenewal.js: W3, the plan the add-ons are priced on ---------------------------

def addon_renewal(src):
    return edit(src, '''        const pricedForPlan = yield faxLicenceStore.rowsForRenewal(plain, company.plan_uuid);
''', '''        /*MCM_NUMBERS_ROUND3_V1*/
        /* The plan being renewed ONTO, when the caller says which (the
           renewal job does): "included" is asked of the plan the company is
           on from now, not the one it is leaving. A caller that says nothing
           is as before. */
        const pricedForPlan = yield faxLicenceStore.rowsForRenewal(plain, args.plan_uuid || company.plan_uuid);
''', 'add-on renewal: the plan the rows are priced on')


# --- controllers/Stripe/PaymentController.js: W3, the three whole-tree writes --------------------

KEEP_SWITCHES = '''                                    /*MCM_NUMBERS_ROUND3_V1*/
                                    /* The company's feature tree has just been replaced with the
                                       plan's own. What the company holds on top of it - its add-ons
                                       - is put back: the switch stored on each held row
                                       (helpers/planWiringStore: keepHeldSwitches). It never throws;
                                       a failure is one line in the log, and the payment goes on. */
                                    yield require("../../helpers/planWiringStore").keepHeldSwitches(%s, "%s");
'''

KEEP_RENEW_WAS = '''                                    yield RequestPlan_1.default.destroy({ where: { company_uuid: (_212 = paymentIntent.metadata) === null || _212 === void 0 ? void 0 : _212.company_uuid } });
'''

KEEP_UPGRADE_WAS = '''                                        where: {
                                            company_uuid: (_232 = paymentIntent.metadata) === null || _232 === void 0 ? void 0 : _232.company_uuid
                                        }
                                    });
'''

KEEP_TRIAL_WAS = '''                                        where: {
                                            uuid: user_uuid
                                        }
                                    });
'''


# W6: the webhook records a paid add-on from its row, not from the minute-old copy.
ADDON_RECORD_WAS = '''                                            const addonDef = (0, AddonCatalogue_1.findAddon)(addonMeta.addon_id);
                                            const addonRow = (0, AddonCatalogue_1.recordShape)(addonMeta, company.uuid, user === null || user === void 0 ? void 0 : user.uuid, paymentIntent.id, today);
'''

ADDON_RECORD = '''                                            /*MCM_NUMBERS_ROUND3_V1*/
                                            /* The add-on's own row, READ NOW, as the quote and the purchase
                                               read it. This looked it up in the copy of the catalogue that
                                               helpers/AddonCatalogue refreshes once a minute: an add-on the
                                               back office had created, or switched back on, inside that
                                               minute was quoted and charged from its row and then not found
                                               here - the ledger row was written and the add-on was not. For
                                               a payment that needed authentication this webhook is the only
                                               thing that records it. What is written is field for field
                                               what it was (faxLicence.recordFor is recordShape with the
                                               add-on handed in). */
                                            const addonDef = yield require("../../helpers/faxLicenceStore").addonDefNow(addonMeta.addon_id);
                                            const addonRow = require("../../helpers/faxLicence").recordFor(addonMeta, addonDef, company.uuid, user === null || user === void 0 ? void 0 : user.uuid, paymentIntent.id, today);
'''


def payment_controller_wiring(src):
    src = edit(src, ADDON_RECORD_WAS, ADDON_RECORD, 'payment webhook: a paid add-on, from its row')
    meta = 'paymentIntent.metadata && paymentIntent.metadata.company_uuid'
    src = after(src, KEEP_RENEW_WAS, KEEP_SWITCHES % (meta, 'a plan renewal'), 'payment webhook: held add-ons after a renewal')
    src = after(src, KEEP_UPGRADE_WAS, KEEP_SWITCHES % (meta, 'a plan upgrade'), 'payment webhook: held add-ons after an upgrade')
    return after(src, KEEP_TRIAL_WAS, KEEP_SWITCHES % ('company && company.uuid', "a trial's upgrade"), 'payment webhook: held add-ons after a trial upgrade')


# --- controllers/Admin/CompanyOpsController.js: W3, the back office moving a plan -----------------

def company_ops_controller(src):
    return after(src, '''        await Company.update({ plan_uuid: value.plan_uuid, licenses: seats, plan_features: plan.features, purchase_plan_detail: costSnapshot }, { where: { uuid: value.uuid } });
''', '''        /*MCM_NUMBERS_ROUND3_V1*/
        /* The tree is the new plan's now; the add-ons the company holds are put
           back on it (helpers/planWiringStore: keepHeldSwitches - it never
           throws, and says in the log what it could not put back). */
        await require("../../helpers/planWiringStore").keepHeldSwitches(value.uuid, "the back office's plan move");
''', 'back office plan move: held add-ons')


# --- helpers/PlanEntitlementGuard.js: W5 -----------------------------------------------------------

def plan_guard(src):
    return edit(src, '''    ["/api/fax", "messages.access.FAX"],
''', '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* /api/fax is NOT tied to a plan switch. It was tied to
       `messages.access.FAX`, a switch in the plan's own tree - but fax is
       sold as a licence on every plan that has a fax rate card, and buying
       one turns on a different switch. The day PLAN_ENFORCE is set, every
       fax route - the licence's own included - would have answered 403 to a
       company that had bought fax on a plan whose tree says FAX false. Who
       may use fax is decided where the licence is counted (helpers/
       faxLicence). */
''', 'plan guard: fax is a licence, not a plan switch')


# =====================================================================================
# Closing data exposure (S2-S7 of the security pass that joined round 3). The
# decisions are in exposure.js and exposureStore.js; what is patched here is
# where they are called.
# =====================================================================================

# --- S2: middlewares/SecurityAlertBarrier.js ------------------------------------------

def security_barrier(src):
    return edit(src, '''    const secureCode = String(req.headers["x-secure-code"] || "").trim() ||
        String(((_a = req.query) === null || _a === void 0 ? void 0 : _a.securityCode) || "").trim() ||
        String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.securityCode) || "").trim();
''', '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* The internal code is taken from the header (or the body) - no longer
       from the address. Every caller sends the header; an address is what
       access logs, proxies and browser histories keep. */
    const secureCode = String(req.headers["x-secure-code"] || "").trim() ||
        String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.securityCode) || "").trim();
''', 'internal-call barrier: the code is not read from the address')


# --- S3: controllers/AuthController.js, POST /api/logout ---------------------------------

def auth_controller(src):
    return edit(src, '''                const normalizedUserUuid = String((_a = user_uuid !== null && user_uuid !== void 0 ? user_uuid : authUser === null || authUser === void 0 ? void 0 : authUser.uuid) !== null && _a !== void 0 ? _a : "").trim();
''', '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* WHOSE SESSIONS ARE ENDED: the caller's own. The person was
                   taken from the body's `user_uuid`, so anybody signed in
                   could end every session of anybody at all, in any company,
                   by naming them. A body that names somebody else is refused
                   and nothing is ended (helpers/exposure: signOutTarget).
                   Ending another person's sessions is an administrator's act
                   with its own route, POST /api/person/sign-out/:uuid. */
                const signOut = require("../helpers/exposure").signOutTarget(authUser, req.body);
                if (!signOut.ok) {
                    return res.status(signOut.status).json({ success: false, message: signOut.message });
                }
                const normalizedUserUuid = signOut.userUuid;
''', 'logout: whose sessions')


# --- S4, S5: routers/didRoute.js -----------------------------------------------------------

DID_ROUTE_GUARDS = '''/*MCM_NUMBERS_ROUND3_V1*/
/* CLOSING DATA EXPOSURE (helpers/exposureStore):
     retired            a route nothing calls any more answers 410 and reads
                        nothing: the legacy order route (it charged the amount
                        the browser sent), the route that ordered a number when
                        the BODY said the payment had succeeded, and the two
                        that answered the carrier account's whole list of
                        numbers - every company's - to anybody at all
     aSessionOrSignup   holding, letting go of and claiming a number from the
                        platform's own stock asked for no sign-in: anybody
                        could mark the whole stock held, or sold to a company
                        of their choosing. A session, or the token the sign-up
                        handed back; and a claim is for the caller's own
                        company, whatever the body says. Reading what is in
                        stock stays open: sign-up has no token yet. */
const exposureStore = require("../helpers/exposureStore");
const aSessionOrSignup = exposureStore.sessionOrSignupToken;
'''


def did_route_exposure(src):
    src = after(src, RELEASE_GUARD, DID_ROUTE_GUARDS, 'number routes: the exposure guards')
    src = edit(src, 'didRoute.get("/list", (0, responseHelper_1.catchErrors)(list));\n',
               'didRoute.get("/list", exposureStore.retired());\n', 'number routes: the carrier account list is retired')
    src = edit(src, 'didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));\n',
               'didRoute.get("/owned-list", exposureStore.retired());\n', 'number routes: the owned list is retired')
    src = edit(src, 'didRoute.post("/create-order", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.buy`, shadow), (0, responseHelper_1.catchErrors)(createOrder));\n',
               'didRoute.post("/create-order", AuthMiddleware_1.default, exposureStore.retired("Numbers are bought with POST /api/didw/create-order."));\n', 'number routes: the legacy order is retired')
    src = edit(src, 'didRoute.post("/inventory/hold", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.hold));\n',
               'didRoute.post("/inventory/hold", RateLimit_1.RateLimit, aSessionOrSignup, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.hold));\n', 'number routes: stock hold')
    src = edit(src, 'didRoute.post("/inventory/release", (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.release));\n',
               'didRoute.post("/inventory/release", aSessionOrSignup, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.release));\n', 'number routes: stock release')
    src = edit(src, 'didRoute.post("/inventory/claim", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.claim));\n',
               'didRoute.post("/inventory/claim", RateLimit_1.RateLimit, aSessionOrSignup, exposureStore.ownCompanyOnly, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.claim));\n', 'number routes: stock claim')
    return edit(src, 'didRoute.post("/complete-did-process", RateLimit_1.RateLimit, AuthMiddleware_1.default, SignupTokenAuth_1.ownCompanyDidProcess, (0, responseHelper_1.catchErrors)(completeDidProcess));\n',
                'didRoute.post("/complete-did-process", RateLimit_1.RateLimit, AuthMiddleware_1.default, exposureStore.retired("A number is ordered when its payment is confirmed; nothing more needs to be sent."));\n', 'number routes: order-on-the-body\'s-word is retired')


# --- S4: routers/didWRoute.js ----------------------------------------------------------------

DIDW_ROUTE_GUARDS = '''/*MCM_NUMBERS_ROUND3_V1*/
/* CLOSING DATA EXPOSURE (helpers/exposureStore). Reserving a number at the
   carrier asked for no sign-in; it asks now for a session or the token the
   sign-up handed back - the two things the pages that reserve always hold. The
   test route that placed a carrier order, and the two that answered the
   carrier account's own list of numbers, are retired: nothing calls them. */
const exposureStore = require("../helpers/exposureStore");
'''


def didw_route_exposure(src):
    src = after(src, "const canReleaseNumbers = (0, PermissionGuard_1.RequirePermission)(\"virtual_numbers.action.release\", numberReleaseGuardMode);\n",
                DIDW_ROUTE_GUARDS, 'didw routes: the exposure guards')
    src = edit(src, 'didRoute.post("/list", (0, responseHelper_1.catchErrors)(list));\n',
               'didRoute.post("/list", exposureStore.retired());\n', 'didw routes: the carrier account list is retired')
    src = edit(src, 'didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));\n',
               'didRoute.get("/owned-list", exposureStore.retired());\n', 'didw routes: the owned list is retired')
    src = edit(src, 'didRoute.post("/reservation/general", (0, responseHelper_1.catchErrors)(reservation)); //used\n',
               'didRoute.post("/reservation/general", exposureStore.sessionOrSignupToken, (0, responseHelper_1.catchErrors)(reservation)); //used\n', 'didw routes: reservation')
    src = edit(src, 'didRoute.post("/reservation/quantity", (0, responseHelper_1.catchErrors)(reservationQuantity)); //used\n',
               'didRoute.post("/reservation/quantity", exposureStore.sessionOrSignupToken, (0, responseHelper_1.catchErrors)(reservationQuantity)); //used\n', 'didw routes: reservation by quantity')
    return edit(src, 'didRoute.post("/order", (0, responseHelper_1.catchErrors)(createOrderNEW)); //used for testing\n',
                'didRoute.post("/order", exposureStore.retired("Numbers are bought with POST /api/didw/create-order."));\n', 'didw routes: the test order is retired')


# --- S4, S7: controllers/DID/DidwwControllerOwn.js ------------------------------------------------

CALLBACK_LOG_WAS = '''                const rawBody = req.body;
                // Log the webhook
                yield WholesaleApiLog_1.default.create({
                    action: "Call Back Webhook",
                    response_payload: rawBody,
                    success: true,
                });
'''

CALLBACK_LOG = '''                const rawBody = req.body;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A CARRIER'S CALLBACK, WITH NO SIGN-IN. It kept a copy of
                   whatever anybody posted and then rewrote `did_numbers` rows
                   by the order id in the body - and a body with no order id
                   matched every row that has none. Nothing registers this
                   address with the carrier any more (an order's number is
                   known when the order is placed), so what is left is the
                   least it must do safely (helpers/exposureStore:
                   applyOrderCallback): act only on an order this platform
                   placed, fill in a number only on a row that is still
                   waiting for one - never rewrite a row that holds a number -
                   and keep a copy only of a callback that is about an order of
                   ours. The answer is the same whatever was done. */
                const orderCallback = yield require("../../helpers/exposureStore").applyOrderCallback(rawBody, (given) => CommonHelper_1.default.normalizePurchasedDidNumber(given) || CommonHelper_1.default.addPlusIfNotExist(String(given !== null && given !== void 0 ? given : "")));
                if (!orderCallback.ours) {
                    res.status(200).send(require("../../helpers/exposure").CALLBACK_ANSWER);
                    return;
                }
'''

CALLBACK_WRITE_WAS = '''                if (type && type == "modify_order_status") {
                    const updateResult = yield DIDNumber_1.default.update({
                        did_status_response: rawBody,
                    }, {
                        where: { did_order_id }
                    });
                }
                else {
                    // ----- UPDATE DB -----
                    const updateResult = yield DIDNumber_1.default.update({
                        did_number: did_number,
                        did_id: did_id,
                    }, {
                        where: { did_order_id }
                    });
                }
'''

CALLBACK_WRITE = '''                /* (What was written here - by the order id alone, onto rows
                   that already held a number - is now applyOrderCallback's,
                   above.) */
'''

PACKAGE_TYPE_WAS = '''                const { packages_type, country_iso } = req.body;
                const { email, company_uuid, uuid: user_uuid } = req.auth;
'''

PACKAGE_TYPE = '''                const { packages_type, country_iso } = req.body;
                const { email, company_uuid, uuid: user_uuid } = req.auth;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* `packages_type` was written into the statement below as
                   text. It is held to the shape a number type has - letters,
                   digits, "_" and "-" - and anything else is refused before
                   any statement is made; and what is left is handed to the
                   statement as a value (below), not pasted into it. */
                if (require("../../helpers/exposure").packageType(packages_type) === null) {
                    return _super.sendError.call(this, res, require("../../helpers/exposure").UNKNOWN_NUMBER_TYPE, null, 422);
                }
'''


def didww_own_exposure(src):
    src = edit(src, CALLBACK_LOG_WAS, CALLBACK_LOG, 'order callback: what is kept, and whose order it is')
    src = edit(src, CALLBACK_WRITE_WAS, CALLBACK_WRITE, 'order callback: the two writes')
    return edit(src, PACKAGE_TYPE_WAS, PACKAGE_TYPE, 'billing details: the number type in the statement')


# --- S5: controllers/DID/DidController.js, POST /api/did/assign-number ---------------------------------

SEAT_WAS = '''                        attributes: ["uuid", "first_name", "last_name", "extension"],
                        transaction,
                    });
                    if (!targetUser) {
                        throw new Error(`User ${currentDid.user_uuid} not found or deleted`);
                    }
'''

SEAT = '''                        attributes: ["uuid", "first_name", "last_name", "extension", "did_entitlement_total", "did_entitlement_used"],
                        transaction,
                        lock: transaction.LOCK.UPDATE,
                    });
                    if (!targetUser) {
                        throw new Error(`User ${currentDid.user_uuid} not found or deleted`);
                    }
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* THIS ROUTE ORDERS A NUMBER AT THE CARRIER AND TAKES NO
                       PAYMENT. That is right for one thing: the number a seat
                       includes. It never looked whether the seat had one left,
                       so anybody who could assign numbers could order as many
                       as they liked, free. The seat is read under a lock, must
                       have an included number left (helpers/exposure:
                       includedNumberLeft - the count POST /api/didw/claim-included
                       keeps), and that number is counted as used below, in the
                       same transaction as the row.
                       THE WAY OUT: INCLUDED_NUMBER_MODE=report in .env turns
                       the refusal back into a log line (INCLUDED_NUMBER_REPORT)
                       - the number is ordered with no payment, as before -
                       until it is decided what such a seat should be offered. */
                    const includedNumber = require("../../helpers/exposure").includedNumberFor(targetUser, process.env.INCLUDED_NUMBER_MODE);
                    if (includedNumber.line) {
                        console.warn(includedNumber.line);
                    }
                    if (!includedNumber.ok) {
                        throw new Error(includedNumber.message);
                    }
'''

SEAT_USED_WAS = '''                    yield transaction.commit();
                    successCount++;
'''

SEAT_USED = '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    if (includedNumber.count) {
                        yield User_1.default.update({ did_entitlement_used: includedNumber.used + 1 }, { where: { uuid: targetUser.uuid, company_uuid }, transaction });
                    }
                    yield transaction.commit();
                    successCount++;
'''


def did_controller_exposure(src):
    src = edit(src, SEAT_WAS, SEAT, 'assign-number: the seat has an included number left')
    src = edit(src, SEAT_USED_WAS, SEAT_USED, 'assign-number: the included number is counted')
    return edit(src, '''            return _super.sendError.call(this, res, "Unable to assign number(s).", {
''', '''            /*MCM_NUMBERS_ROUND3_V1*/ /* the portal shows this sentence and nothing else: say why, when the why is one thing */
            return _super.sendError.call(this, res, require("../../helpers/exposure").assignRefusalMessage(errorMessages), {
''', 'assign-number: what the person is told')


# --- S4: routers/planRoute.js (the tax quote, the contact form) and the renewal session -----------------

def plan_route_exposure(src):
    src = after(src, 'const canChangePlan = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", planChangeGuardMode);\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* The tax quote is asked for by people who have no account yet (the sign-up's
   price), so it has no sign-in - and it answered ANY company's billing address
   and plan price to anybody who put that company's id in the body. A request
   that names no company goes through as it is; one that names a company must
   come with a session or the sign-up's token, and the company must be the
   caller's own (helpers/exposureStore: ownCompanyWhenNamed). The contact form
   on the pricing page is for people who are not signed in by design; it is
   held to the strict per-address limit that guards the other open forms. */
const exposureStore = require("../helpers/exposureStore");
const RateLimit_1 = require("../middlewares/RateLimit");
''', 'plan routes: the exposure guards')
    src = edit(src, 'planRoute.post("/calculate-tax", (0, responseHelper_1.catchErrors)(Main.calculatePlanTax));\n',
               'planRoute.post("/calculate-tax", exposureStore.ownCompanyWhenNamed, (0, responseHelper_1.catchErrors)(Main.calculatePlanTax));\n', 'plan routes: the tax quote')
    return edit(src, 'planRoute.post("/customize-plan", (0, responseHelper_1.catchErrors)(Main.customizePlan));\n',
                'planRoute.post("/customize-plan", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.customizePlan));\n', 'plan routes: the contact form')


def auth_middleware_exposure(src):
    return after(src, '    "POST:/api/payment/plan-renew",\n',
                 '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* The renewal screen prices the renewal before it is paid for, naming its
       own company. That request now has to prove whose it is, so the session
       it is made with must be let through to it. */
    "POST:/api/plan/calculate-tax",
''', 'renewal session: the tax quote for its own renewal')


# --- S6: controllers/Media/MediaController.js --------------------------------------------------------------

UPLOAD_WAS = '''                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", requestData);
'''

UPLOAD = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* WHOSE STORAGE. The company came from the body: a signed-in
                   person could be handed an upload address inside another
                   company's storage by naming it. With a session the company
                   is the session's, and a body that names another is refused
                   (helpers/exposure: mediaCompany). The internal route - which
                   proves itself with the internal secret and has no session -
                   is as it was. */
                const uploadOwner = require("../../helpers/exposure").mediaCompany(request.auth, requestData.uuid);
                if (!uploadOwner.ok) {
                    return response.status(uploadOwner.status).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: { message: uploadOwner.message },
                    }));
                }
                /* what was checked is what is sent */
                if (uploadOwner.session) {
                    requestData.uuid = uploadOwner.company;
                }
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", requestData);
'''

BUCKET_WAS = '''                const requestData = request.body;
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("get-bucket-size", "POST", requestData);
'''

BUCKET = '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* How much a company stores is that company's to ask: the
                   session's company, not one named in the body. */
                const storageOwner = require("../../helpers/exposure").mediaCompany(request.auth || {}, request.body && request.body.uuid, require("../../helpers/exposure").STORAGE_OWN_COMPANY);
                if (!storageOwner.ok) {
                    return response.status(storageOwner.status).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: { message: storageOwner.message },
                    }));
                }
                const requestData = Object.assign({}, request.body, { uuid: storageOwner.company });
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("get-bucket-size", "POST", requestData);
'''


def media_controller(src):
    src = edit(src, UPLOAD_WAS, UPLOAD, 'media: whose storage an upload goes into')
    return edit(src, BUCKET_WAS, BUCKET, 'media: whose storage is measured')


# --- S7: controllers/Admin/PlansController.js ------------------------------------------------------------------

def plans_controller(src):
    return edit(src, '''                    permission: sequelize_2.default.literal(`
                        JSON_MERGE_PATCH(
                            permission,
                            '${JSON.stringify(partialPermission)}'
                        )
                        `),
''', '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The same statement, with the features handed to it as a
                       VALUE. They were pasted between quotes into the
                       statement's own text: a quote or a backslash in a
                       feature's name or label broke the statement, and could
                       have been made to end it and begin another. */
                    permission: sequelize_2.default.fn("JSON_MERGE_PATCH", sequelize_2.default.col("permission"), JSON.stringify(partialPermission)),
''', 'back office: plan features into the role trees')


# =====================================================================================
# What the independent security review added (SR1, SR4, SR5), and the same
# shape wherever else it was found: a row found by its id alone, a list
# narrowed by a column the caller names, a company taken from the body.
# The rules are helpers/exposure.js; the lookups helpers/exposureStore.js.
# =====================================================================================

# --- SR1: routers/numberRoute.js, GET /api/numbers/release/:uuid ---------------------------

def number_route(src):
    return edit(src, 'numberRoute.get("/release/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(release));\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* RETIRED. This emptied the call handling of the number with that uuid - ANY
   company's - for anybody signed in: no company in the match, no permission.
   Nothing in the portal calls it, and no request for it is in any kept log.
   Taking call handling off a number is POST /api/did/remove-forward-call-actions
   (the caller's own number, behind the remove-forwarding permission). The
   handler itself is kept to the caller's company too, should anything ever be
   pointed at it again (controllers/DID/DidController: release). */
numberRoute.get("/release/:uuid", AuthMiddleware_1.default, require("../helpers/exposureStore").retired(require("../helpers/exposure").RELEASE_INSTEAD));
''', 'numbers routes: the release by uuid alone')


# --- SR1: controllers/DID/DidController.js, the release handler and the list's filter -----------

def did_controller_review(src):
    src = edit(src, '                yield DIDNumber_1.default.update({ forward_call_actions: null }, { where: { uuid } });\n',
               '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* (No route reaches this any more - routers/numberRoute.) The
                   number is matched by its uuid AND the caller's company; it
                   was matched by its uuid alone. */
                yield DIDNumber_1.default.update({ forward_call_actions: null }, { where: { uuid, company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
''', 'numbers: the release handler')
    return edit(src, '''            if (Array.isArray(filter) && filter.length) {
                filter.forEach((_value) => {
                    const { key, value } = _value;
                    where[key] = { [sequelize_1.Op.like]: `${value}%` };
                });
            }
''', '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* The filter names the column to narrow by, and was taken at its
               word AFTER the company had been set: { key: "company_uuid",
               value: "" } answered every company's numbers, and "user_uuid"
               let somebody who sees only their own see everybody's. It may
               name only a column this list shows (helpers/exposure:
               listFilter, NUMBER_LIST_COLUMNS); any other pair is dropped. */
            if (Array.isArray(filter) && filter.length) {
                require("../../helpers/exposure").listFilter(filter, require("../../helpers/exposure").NUMBER_LIST_COLUMNS).forEach((_value) => {
                    const { key, value } = _value;
                    where[key] = { [sequelize_1.Op.like]: `${value}%` };
                });
            }
''', 'numbers: the list filter')


# --- SR1: controllers/BillingController.js, the list's filter ---------------------------------------

def billing_controller(src):
    src = edit(src, '''                attributes: {
                    exclude: ["id"], // Exclude company_uuid from the result
                },
                include
''', '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The columns the billing screens read, and no others
                   (helpers/exposure: BILLING_LIST_SHOWN). Every column of the
                   payment was answered - the provider's charge id and
                   payment-method id, the address it was paid from - to any
                   member of the company. */
                attributes: [...require("../helpers/exposure").BILLING_LIST_SHOWN],
                include
''', 'billing: what a row of the list carries')
    return edit(src, '''            if (filter.length > 0) {
                filter.forEach(({ key, value }) => {
                    where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                });
            }
''', '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* The same as the numbers list: { key: "company_uuid", value: "" }
               answered every company's payments. The filter may name only a
               column of the bill that is searched by (helpers/exposure:
               listFilter, BILLING_LIST_COLUMNS - the portal sends bill_no). */
            {
                require("../helpers/exposure").listFilter(filter, require("../helpers/exposure").BILLING_LIST_COLUMNS).forEach(({ key, value }) => {
                    where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                });
            }
''', 'billing: the list filter')


# --- SR1: controllers/UserController.js, the people list, the devices list, a saved card -----------------

def user_controller_review(src):
    src = edit(src, '''            if (Array.isArray(filter) && filter.length) {
                filter.forEach((_value) => {
                    const { key, value } = _value;
                    if (key === "site_name") {
''', '''            /*MCM_NUMBERS_ROUND3_V1*/
            /* A filter pair naming the company column replaced the caller's
               company with "anything" - the list then answered every
               company's people - and one naming a secret column searched it.
               Such a pair is dropped (helpers/exposure: listFilter). */
            if (Array.isArray(filter) && filter.length) {
                require("../helpers/exposure").listFilter(filter).forEach((_value) => {
                    const { key, value } = _value;
                    if (key === "site_name") {
''', 'people: the list filter')
    src = edit(src, '''                if (Array.isArray(filter) && filter.length > 0) {
                    filter.forEach(({ key, value }) => {
                        whereCond[key] = { [sequelize_1.Op.like]: `%${value}%` };
                    });
                }
''', '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* As the people list: a pair naming the company column made
                   this every company's signed-in devices. */
                if (Array.isArray(filter) && filter.length > 0) {
                    require("../helpers/exposure").listFilter(filter).forEach(({ key, value }) => {
                        whereCond[key] = { [sequelize_1.Op.like]: `%${value}%` };
                    });
                }
''', 'people: the devices list filter')
    return edit(src, '''                    const cardDetail = yield Card_1.default.findOne({
                        where: {
                            uuid: payment === null || payment === void 0 ? void 0 : payment.card_id,
                        },
                    });
''', '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* A saved card is the caller's company's, or it is not
                       there. It was found by its uuid alone. */
                    const cardDetail = yield Card_1.default.findOne({
                        where: {
                            uuid: require("../helpers/exposureStore").plainId(payment === null || payment === void 0 ? void 0 : payment.card_id),
                            company_uuid: require("../helpers/exposureStore").callerCompany(req),
                        },
                    });
''', 'licences: the saved card')


# --- SR1: controllers/Ai/AIController.js, a number given to an AI agent --------------------------------------

def ai_controller(src):
    src = edit(src, '''                    // const forward_call_actions = agent?.data?.data?.result?.forward_call_actions
                    forward_call_actions.call_handling.business_hours = {
''', '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The number must be the caller's company's. The call
                       handling in the body was written onto the number with
                       that uuid - ANY company's - so anybody signed in could
                       send another company's calls wherever they liked.
                       Another company's number is answered as one that is not
                       there (helpers/exposureStore: ownNumber). */
                    const ownNumber = yield require("../../helpers/exposureStore").ownNumber(userData, did_uuid);
                    if (!ownNumber) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: require("../../helpers/exposure").NUMBER_NOT_FOUND,
                            },
                        }));
                    }
                    // const forward_call_actions = agent?.data?.data?.result?.forward_call_actions
                    forward_call_actions.call_handling.business_hours = {
''', 'AI: the number an agent is given')
    src = edit(src, '''                        where: { uuid: did_uuid }, // Condition to match the record
''', '''                        where: { uuid: ownNumber.uuid, company_uuid: ownNumber.company_uuid }, // Condition to match the record
''', 'AI: the write onto the number')
    # (R1) the agent is given the id of the row that was found - not the body's value again
    src = edit(src, '''                    const savedAgent = yield AiMongoService_1.default.setAgentDid(userData, agentId, did_uuid);
''', '''                    const savedAgent = yield AiMongoService_1.default.setAgentDid(userData, agentId, ownNumber.uuid);
''', 'AI: the number the agent is told of')
    src = edit(src, '''                    const savedAgent = yield AiMongoService_1.default.removeAgentDid(userData, agentId, did_uuid);
''', '''                    const savedAgent = yield AiMongoService_1.default.removeAgentDid(userData, agentId, findDid.uuid);
''', 'AI: the number the agent is told it gave back')
    src = edit(src, '''                    const findDid = yield DIDNumber_1.default.findOne({
                        where: {
                            uuid: did_uuid,
                        },
                    });
''', '''                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The caller's company's number, or none: this cleared the
                       business-hours handling of any company's number. The id
                       is plain text or it finds nothing - a list found any
                       one of its members (helpers/exposureStore: ownNumber). */
                    const findDid = yield require("../../helpers/exposureStore").ownNumber(userData, did_uuid);
''', 'AI: the number an agent gives back')
    return edit(src, '''                                where: { uuid: did_uuid },
                                attributes: ["uuid", "did_number"],
''', '''                                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's numbers only */
                                where: { uuid: did_uuid, company_uuid: require("../../helpers/exposureStore").callerCompany(userData) },
                                attributes: ["uuid", "did_number"],
''', 'AI: the numbers shown beside an agent', times=2)


# --- SR1: controllers/Stripe/PaymentController.js, a saved card ----------------------------------------------

def payment_controller_review(src):
    # Three handlers (wallet top-up, the end of a trial, a renewal) with the one
    # line; whatever its indentation, the whole of the line's own text is matched.
    return edit(src, '''const cardDetail = yield Card_1.default.findOne({ where: { uuid: card_id } });
''', '''/*MCM_NUMBERS_ROUND3_V1*/ /* a saved card is the caller's company's, or it is not there */ const cardDetail = yield Card_1.default.findOne({ where: { uuid: require("../../helpers/exposureStore").plainId(card_id), company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
''', 'payments: the saved card', times=3)


# --- SR1: routers/paymentRoute.js, the company a payment is for --------------------------------------------------

def payment_route(src):
    src = after(src, 'const RateLimit_1 = require("../middlewares/RateLimit");\n',
                '''/*MCM_NUMBERS_ROUND3_V1*/
/* Two routes took the company to act on from the BODY: anybody signed in
   could pay to change another company's plan and seat count, or to end
   another company's trial, and had their card attached to that company's
   payment account. The company is the caller's own; another is refused
   (helpers/exposureStore: ownCompanyOnly). Changing the plan by paying for it
   also asks for the permission that asking for a plan change does
   (routers/planRoute), in the same mode. */
const exposureStore = require("../helpers/exposureStore");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const planChangeGuardMode = String(process.env.PLAN_CHANGE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangePlan = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", planChangeGuardMode);
''', 'payment routes: the guards')
    src = edit(src, 'PaymentRoute.post("/charge", AuthMiddleware_1.default, paymentActionGuard, (0, responseHelper_1.catchErrors)(Main.charge));\n',
               'PaymentRoute.post("/charge", AuthMiddleware_1.default, exposureStore.ownCompanyOnly, canChangePlan, paymentActionGuard, (0, responseHelper_1.catchErrors)(Main.charge));\n', 'payment routes: the plan change paid for')
    return edit(src, 'PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, renewalActionGuard, (0, responseHelper_1.catchErrors)(Main.upgradeTrialPlan));\n',
                'PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, exposureStore.ownCompanyOnly, renewalActionGuard, (0, responseHelper_1.catchErrors)(Main.upgradeTrialPlan));\n', 'payment routes: the end of a trial')


# --- SR1: controllers/Identity/IdentityController.js, the number an identity is put on --------------------------------

IDENTITY_OWN = 'require("../../helpers/exposureStore").ownRow(req, '

def identity_controller(src):
    # SR1: the number an identity is put on is the caller's company's.
    src = edit(src, '''                const { uuid: user_uuid } = req.auth;
                const didResult = yield DIDNumber_1.default.findOne({
                    where: { did_number },
                });
                if (!didResult) {
                    return _super.sendError.call(this, res, "Didnumber not found");
                }
''', '''                const { uuid: user_uuid } = req.auth;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's company's number, or none. It was found by the
                   number alone, and the carrier was then asked to put the
                   identity on it - another company's number included. */
                const didResult = yield DIDNumber_1.default.findOne({
                    where: { did_number: require("../../helpers/exposureStore").plainId(did_number), company_uuid: require("../../helpers/exposureStore").callerCompany(req) },
                });
                if (!didResult) {
                    return _super.sendError.call(this, res, "Didnumber not found");
                }
                /* ...and the identity and the address put on it are the
                   caller's company's own (Z4): the carrier was handed
                   whatever ids the body named - another company's verified
                   identity could be put on the caller's number. */
                const ownIdentity = yield IDENTITY_OWN_CALL IdentityModel_1.default, { identity_id });
                if (!ownIdentity) {
                    return _super.sendError.call(this, res, "The provided identity ID does not exist.");
                }
                const ownAddress = yield IDENTITY_OWN_CALL IdentityAddressModel_1.default, { address_id });
                if (!ownAddress) {
                    return _super.sendError.call(this, res, "The provided address ID does not exist.");
                }
'''.replace("IDENTITY_OWN_CALL ", IDENTITY_OWN), 'identity: the number, the identity and the address that are put together')

    # Z4: an identity, an address and a proof are found by their id AND by
    # whose they are - the person who made the row must be in the caller's
    # company (helpers/exposureStore: ownRow). Another company's row is
    # answered exactly as one that is not there.
    src = edit(src, '                const identityExist = yield IdentityModel_1.default.findOne({ where: { identity_id: uuid } });\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller\'s company\'s identity, or none */\n'
               '                const identityExist = yield ' + IDENTITY_OWN + 'IdentityModel_1.default, { identity_id: uuid });\n', 'identity: update')
    src = edit(src, '                const identityExist = yield IdentityModel_1.default.findOne({ where: { identity_id } });\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller\'s company\'s identity, or none */\n'
               '                const identityExist = yield ' + IDENTITY_OWN + 'IdentityModel_1.default, { identity_id });\n', 'identity: an address is added to, or changed on, an identity', times=2)
    src = edit(src, '                const identity = yield IdentityModel_1.default.findOne({ where: { identity_id } });\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller\'s company\'s identity, or none */\n'
               '                const identity = yield ' + IDENTITY_OWN + 'IdentityModel_1.default, { identity_id });\n', 'identity: a proof or a document is uploaded to an identity', times=3)
    src = edit(src, '                const identityAddressExist = yield IdentityAddressModel_1.default.findOne({ where: { address_id } });\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller\'s company\'s address, or none */\n'
               '                const identityAddressExist = yield ' + IDENTITY_OWN + 'IdentityAddressModel_1.default, { address_id });\n', 'identity: an address is changed')
    src = edit(src, '                const address = yield IdentityAddressModel_1.default.findOne({ where: { address_id } });\n',
               '                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller\'s company\'s address, or none */\n'
               '                const address = yield ' + IDENTITY_OWN + 'IdentityAddressModel_1.default, { address_id });\n', 'identity: a proof is uploaded to an address')
    src = edit(src, '''                const result = yield IdentityModel_1.default.findOne({
                    where: { identity_id },
                });
''', '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's company's identity, or none. It was found by
                   its id alone: anybody signed in could delete any company's
                   identity - at the carrier too - with its addresses and its
                   proof files. */
                const result = yield ''' + IDENTITY_OWN + '''IdentityModel_1.default, { identity_id });
''', 'identity: delete')
    src = edit(src, '''                const result = yield IdentityAddressModel_1.default.findOne({
                    where: { address_id },
                });
''', '''                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's address, or none */
                const result = yield ''' + IDENTITY_OWN + '''IdentityAddressModel_1.default, { address_id });
''', 'identity: an address is deleted')
    src = edit(src, '''                const proof = yield IdentityProofModel_1.default.findOne({
                    where: {
                        [sequelize_1.Op.or]: [
                            { proof_id }, // match proof_id
                            { uuid: proof_id } // OR match uuid with same incoming value
                        ]
                    }
                });
''', '''                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's proof, or none */
                const proof = yield ''' + IDENTITY_OWN + '''IdentityProofModel_1.default, {
                    [sequelize_1.Op.or]: [
                        { proof_id }, // match proof_id
                        { uuid: proof_id } // OR match uuid with same incoming value
                    ]
                });
''', 'identity: a proof is deleted')

    # R1: WHAT WAS CHECKED IS WHAT IS SENT. An id that is a list, or an operator
    # written as an object, finds nothing (helpers/exposureStore: ownRow). And
    # the carrier is handed the id of the row that was found - not the body's
    # value a second time, and never a field of the body that could stand in
    # for it.
    src = edit(src, '''                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/update`, Object.assign({}, requestData));
''', '''                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/update`, Object.assign({}, requestData, { uuid: identityExist.identity_id }));
''', 'identity: update, what the carrier is handed')
    src = edit(src, '''                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/address/add`, Object.assign({}, req.body));
''', '''                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/address/add`, Object.assign({}, req.body, { identity_id: identityExist.identity_id }));
''', 'identity: an address is added, what the carrier is handed')
    src = edit(src, '''                const payload = Object.assign({ uuid: address_id, identity_id }, addressData);
''', '''                /*MCM_NUMBERS_ROUND3_V1*/
                /* The two ids LAST, and from the rows that were found: the rest
                   of the body came after them, so a `uuid` in it replaced the
                   address that had been checked with any address at all. */
                const payload = Object.assign({}, addressData, { uuid: identityAddressExist.address_id, identity_id: identityExist.identity_id });
''', 'identity: an address is changed, what the carrier is handed')
    src = edit(src, '''                formData.append("identity_id", identity_id);
''', '''                formData.append("identity_id", identity.identity_id);
''', 'identity: an upload, the identity the carrier is handed', times=3)
    src = edit(src, '''                formData.append("address_id", address_id);
''', '''                formData.append("address_id", address.address_id);
''', 'identity: an upload, the address the carrier is handed')
    src = edit(src, '''(`did/assign/identity/address`, Object.assign(Object.assign({}, req.body), { did_id: order_id }));
''', '''(`did/assign/identity/address`, Object.assign(Object.assign({}, req.body), { did_id: order_id, did_number: didResult.did_number, identity_id: ownIdentity.identity_id, address_id: ownAddress.address_id }));
''', 'identity: assign, what the carrier is handed')

    # Z4: the carrier's answer about a verification (no sign-in).
    src = edit(src, '''                const requestData = req.body;
                const address_verification_id = requestData.address_verification_id;
                const status = requestData === null || requestData === void 0 ? void 0 : requestData.status;
                const reject_reasons = requestData.reject_reason;
                const result = yield didAdressVerificationModel_1.default.findOne({
                    where: { address_verification_id },
                });
''', '''                const requestData = req.body;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A CARRIER'S CALLBACK, WITH NO SIGN-IN - and nothing in a
                   request proves it is the carrier's. It kept a copy of
                   whatever anybody posted, whether or not it named anything
                   of ours. It is held to the one thing that can be checked:
                   the verification it names must be one THIS platform
                   started (helpers/exposureStore: startedVerification). One
                   that is not is answered as ever, changes nothing and is not
                   kept. */
                const result = yield require("../../helpers/exposureStore").startedVerification(requestData);
                if (!result) {
                    return _super.sendSuccess.call(this, res, "callback recived");
                }
                const address_verification_id = result.address_verification_id;
                const status = requestData === null || requestData === void 0 ? void 0 : requestData.status;
                const reject_reasons = requestData.reject_reason;
''', 'identity: the carrier callback, whose verification it is')
    return src


# --- SR4: controllers/DID/DidwwControllerOwn.js, the number type as a VALUE ------------------------------------------------

def didww_own_review(src):
    return edit(src, '''                        [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`
                    JSON_CONTAINS(
                        packages_cost,
                        JSON_OBJECT('type', '${packages_type}'),
                        '$'
                    )
                    `)
''', '''                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* The same test, with the type handed to the
                           statement as a VALUE - it is no longer part of the
                           statement's text at all. (The path '$' - the whole
                           document, which is what JSON_CONTAINS looks in when
                           it is given no path - is left out: this library
                           writes a "$" in a function's argument as "$$".) */
                        [sequelize_1.Op.and]: sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("JSON_CONTAINS", sequelize_1.Sequelize.col("packages_cost"), sequelize_1.Sequelize.fn("JSON_OBJECT", "type", String(packages_type))), 1)
''', 'billing details: the number type as a value')


# --- SR5: app.js, the interactive API documents ----------------------------------------------------------------------------

def app_js_docs(src):
    return edit(src, '''    if (String(process.env.ENVIRONMENT || "").toLowerCase() !== "production" ||
        String(process.env.SWAGGER_PUBLIC || "").toLowerCase() === "true") {
''', '''    /*MCM_NUMBERS_ROUND3_V1*/
    /* Served ONLY when SWAGGER_PUBLIC=true is set, on purpose. They were also
       served whenever ENVIRONMENT was anything but "production" - an empty or
       mistyped ENVIRONMENT put every route, with its parameters, on the
       public internet. Without the setting the path does not exist (404). */
    if (String(process.env.SWAGGER_PUBLIC || "").trim().toLowerCase() === "true") {
''', 'the interactive API documents')


# =====================================================================================
# Z1: a stock number an order took, and then went on without, is put back on
# sale only if THAT order took it - and never when a number row holds it. The
# rule is helpers/numbersRound3 (shelfPutBack); the write is
# helpers/numbersRound3Store (putBackOnShelf).
# =====================================================================================

# --- helpers/didInventory.js -------------------------------------------------------------

def did_inventory(src):
    src = edit(src, '''        if (Number(affected) > 0)
            return row;
''', '''        /*MCM_NUMBERS_ROUND3_V1*/
        /* The row says whether THIS call is the one that sold it (the count of
           rows it changed). The answer below - "this company already owns
           it" - is a row that read `sold` before the call began, and must
           never be mistaken for one, by whoever puts a claim back. */
        if (Number(affected) > 0)
            return Object.assign(row, { taken_now: true });
''', 'stock: the claim says whether it took the number')
    return edit(src, '''/** Put a number back, for a purchase that failed after the claim. */
const returnToInventory = (didNumber) => __awaiter(void 0, void 0, void 0, function* () {
    const digits = String(didNumber || "").replace(/[^0-9]/g, "");
    if (!digits)
        return;
    try {
        yield database_1.sequelize.query(`UPDATE did_inventory
                SET status = 'free', company_uuid = NULL, sold_at = NULL,
                    held_until = NULL, held_by = NULL
              WHERE did_number = :number AND status = 'sold'`, { replacements: { number: digits }, type: sequelize_1.QueryTypes.UPDATE });
    }
    catch (error) {
''', '''/** Put a number back, for a purchase that failed after the claim. */
/*MCM_NUMBERS_ROUND3_V1*/
/* PUT BACK ONLY WHAT THIS ORDER TOOK. This set the stock row of the number
   back to on-sale by the number alone, wherever the row read `sold` - which
   is also what the row of a number its company bought long ago reads. An
   order that named a stock number the company already had, beside a carrier
   number, put the customer's live number back on sale. `taken` says whose
   order it was and whether the claim itself took the number; a number that
   any number row holds - on an account, or released - is left where it is
   (helpers/numbersRound3Store: putBackOnShelf). Called with no `taken`, it
   puts nothing back. */
const returnToInventory = (didNumber, taken) => __awaiter(void 0, void 0, void 0, function* () {
    const digits = String(didNumber || "").replace(/[^0-9]/g, "");
    if (!digits)
        return;
    try {
        yield require("./numbersRound3Store").putBackOnShelf(digits, taken);
    }
    catch (error) {
''', 'stock: what is put back on sale')


# --- controllers/DID/DidwwControllerOwn.js: createOrderInternal ------------------------------

def didww_own_stock(src):
    src = edit(src, '''                const claimed = [];
                for (const one of ids) {
                    const row = yield (0, didInventory_1.claimFromInventory)(one, userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                    if (row) {
''', '''                const claimed = [];
                /*MCM_NUMBERS_ROUND3_V1*/
                /* Which of them THIS order took from the shelf - as against a
                   number the company already had, whose row also says sold. */
                const takenNow = new Set();
                for (const one of ids) {
                    const row = yield (0, didInventory_1.claimFromInventory)(one, userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                    if (row && row.taken_now === true)
                        takenNow.add(row.did_number);
                    if (row) {
''', 'stock: which numbers this order took')
    return edit(src, '''                for (const c of claimed) {
                    yield (0, didInventory_1.returnToInventory)(c.didNumber);
                }
''', '''                for (const c of claimed) {
                    /*MCM_NUMBERS_ROUND3_V1*/ /* only what this order took, and only for this company */
                    yield (0, didInventory_1.returnToInventory)(c.didNumber, { company: userData === null || userData === void 0 ? void 0 : userData.company_uuid, takenNow: takenNow.has(c.didNumber) });
                }
''', 'stock: what is put back')


# =====================================================================================
# R2: a number row is written only for a number whose stock row - if it has
# one - is sold to that company: taken again, and read back, when the row is
# written (helpers/numbersRound3Store: holdStockRow). Two orders of one company
# could both believe they held a stock number; the first, failing, put it back
# on sale, and the second then wrote its number row.
# =====================================================================================

# --- models/DIDNumber.js -----------------------------------------------------------------

def did_number_model(src):
    return before(src, 'exports.default = DIDNumber;\n', '''/*MCM_NUMBERS_ROUND3_V1*/
/* A NUMBER THAT IS ON AN ACCOUNT IS NOT ON SALE. Before a number row is
   written - by any of the purchase paths, one row or several - the number's
   row in the platform's own stock (did_inventory), if it has one, is taken for
   the row's company again, in the same transaction, and read back: a number
   the stock says is sold to ANOTHER company is not written, and the order's
   line fails as "That number has just been taken." A number bought at the
   carrier has no stock row, and this changes nothing for it. */
DIDNumber.addHook("beforeCreate", "stockRowIsTheirs", (instance, options) => require("../helpers/numbersRound3Store").holdStockRow(instance, options));
DIDNumber.addHook("beforeBulkCreate", "stockRowsAreTheirs", (instances, options) => __awaiter(void 0, void 0, void 0, function* () {
    for (const instance of instances) {
        yield require("../helpers/numbersRound3Store").holdStockRow(instance, options);
    }
}));
''', 'the number model: its stock row when a number row is written')


def chain(*edits):
    """One file, several edits, in order."""
    def run(src):
        for one in edits:
            src = one(src)
        return src
    return run


# (file, the edit)
FILES = [
    ("controllers/DID/DidController.js", chain(did_controller, did_controller_exposure, did_controller_review)),
    ("controllers/DID/DidwwController.js", release_handler),
    ("controllers/DID/DidwwControllerOwn.js", chain(cooling_off_handler, didww_own_exposure, didww_own_review, didww_own_stock)),
    ("helpers/CommonHelper.js", common_helper),
    ("helpers/didInventory.js", did_inventory),
    ("models/DIDNumber.js", did_number_model),
    ("controllers/Stripe/PaymentController.js", chain(payment_controller, payment_controller_wiring, payment_controller_review)),
    ("controllers/CronController.js", chain(cron_controller, cron_controller_wiring)),
    ("controllers/FaxController.js", fax_controller),
    ("controllers/UserController.js", chain(user_controller, user_controller_next_bill, user_controller_review)),
    ("controllers/PlanController.js", plan_controller),
    ("routers/planRoute.js", chain(plan_route, plan_route_exposure)),
    ("middlewares/SecurityAlertBarrier.js", security_barrier),
    ("controllers/AuthController.js", auth_controller),
    ("controllers/Media/MediaController.js", media_controller),
    ("controllers/Admin/PlansController.js", plans_controller),
    ("routers/numberRoute.js", number_route),
    ("controllers/BillingController.js", billing_controller),
    ("controllers/Ai/AIController.js", ai_controller),
    ("routers/paymentRoute.js", payment_route),
    ("controllers/Identity/IdentityController.js", identity_controller),
    ("helpers/AddonRenewal.js", addon_renewal),
    ("controllers/Admin/CompanyOpsController.js", company_ops_controller),
    ("helpers/PlanEntitlementGuard.js", plan_guard),
    ("routers/faxRoute.js", fax_route),
    ("routers/smsV1Route.js", sms_v1_route),
    ("routers/didRoute.js", chain(did_route, did_route_exposure)),
    ("routers/didWRoute.js", chain(didw_route, didw_route_exposure)),
    ("routers/companyAddonRoute.js", addon_route),
    ("middlewares/AuthMiddleware.js", chain(auth_middleware, auth_middleware_exposure)),
    ("app.js", chain(app_js, app_js_docs)),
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
    ("exposure.js", "helpers/exposure.js"),
    ("exposureStore.js", "helpers/exposureStore.js"),
    ("../plan-wiring/planWiring.js", "helpers/planWiring.js"),
    ("../plan-wiring/planWiringStore.js", "helpers/planWiringStore.js"),
    # Owned by the earlier patches, brought up to the form this round needs.
    ("../fax-licence/faxLicence.js", "helpers/faxLicence.js"),
    ("../fax-licence/faxLicenceStore.js", "helpers/faxLicenceStore.js"),
    ("../fax-settlement/requestLogRedaction.js", "helpers/requestLogRedaction.js"),
]

BACKUP = "bak-numbers3"
# Left beside a helper that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-numbers3"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-numbers3"


def this_cut():
    """Which cut of the patch this file is: a short name for its exact contents.

    Every file this patcher writes is stamped with it. A tree patched by ANOTHER
    cut - an earlier one, with a mistake since put right - carries the marker
    too, and must not be mistaken for a tree that is up to date."""
    import hashlib
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()[:12]


CUT_LABEL = "MCM_NUMBERS_ROUND3_CUT"


def stamp_of(src):
    """The cut a patched file says it was written by, or None if it says none."""
    at = src.rfind("/*%s " % CUT_LABEL)
    if at < 0:
        return None
    end = src.find("*/", at)
    return src[at + len(CUT_LABEL) + 3:end].strip() if end > 0 else None


def stamped(src, cut):
    return "%s%s/*%s %s*/\n" % (src, "" if src.endswith("\n") else "\n", CUT_LABEL, cut)


def missing_groundwork(dist):
    """What this patch stands on and the tree does not have."""
    missing = []
    for rel, token in NEEDS:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path) or token not in open(path).read():
            missing.append("%s (%s)" % (rel, token))
    return missing


def put(path, text):
    """Writes a file whole or not at all: beside its name first, then moved onto
    it. The file keeps the mode and owner it had; a new one takes its folder's
    owner."""
    partial = "%s.%s" % (path, PARTIAL)
    with open(partial, "w") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    like = os.stat(path) if os.path.exists(path) else None
    owner = like or os.stat(os.path.dirname(path))
    os.chmod(partial, (like.st_mode & 0o7777) if like else 0o644)
    try:
        os.chown(partial, owner.st_uid, owner.st_gid)
    except OSError:
        pass  # not root: the file is ours, which is what it would have been
    os.replace(partial, path)


def keep(path, stamp):
    """Keeps the original of a file that is about to be written, whole or not
    at all, with its times, mode and owner."""
    backup = "%s.%s-%s" % (path, BACKUP, stamp)
    partial = "%s.%s" % (backup, PARTIAL)
    shutil.copy2(path, partial)
    like = os.stat(path)
    try:
        os.chown(partial, like.st_uid, like.st_gid)
    except OSError:
        pass
    os.replace(partial, backup)


def restore(dist, stamp):
    """Puts back what an apply with this stamp changed: every original it kept
    goes back over its file, and every helper it created is removed. It reads
    only what that apply left beside the files, so it works on a tree the
    patcher died half-way through - and on one it never started on."""
    put_back = removed = 0
    files = [rel for rel, _ in FILES] + [rel for _, rel in HELPERS]
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        created = "%s.%s-%s" % (path, CREATED, stamp)
        for leftover in ("%s.%s" % (path, PARTIAL), "%s.%s" % (backup, PARTIAL)):
            if os.path.exists(leftover):
                os.remove(leftover)
        if os.path.isfile(backup):
            partial = "%s.%s" % (path, PARTIAL)
            shutil.copy2(backup, partial)
            like = os.stat(backup)
            try:
                os.chown(partial, like.st_uid, like.st_gid)
            except OSError:
                pass
            os.replace(partial, path)
            put_back += 1
        elif os.path.exists(created):
            if os.path.exists(path):
                os.remove(path)
                removed += 1
        if os.path.exists(created):
            os.remove(created)
    print("   restored: %d files put back, %d new helpers removed (stamp %s)" % (put_back, removed, stamp))
    return 0


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    args = sys.argv[2:]
    if args[:1] == ["--restore"]:
        if len(args) != 2 or not args[1].replace("-", "").isalnum():
            sys.stderr.write("STOPPING: --restore takes exactly the stamp of the apply to undo. Nothing was changed.\n")
            return 2
        return restore(dist, args[1])
    extra = [arg for arg in args if arg not in ("--check", "--list")]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    if "--list" in args:
        # For the script that applies this: the files it touches, one per line.
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in args
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this patch goes on top of the fax purchase rules, the fax settlement patch and the fax licence patch, and this tree does not carry them: %s. "
                         "Run apply-fax-purchase-rules.sh, apply-fax-settlement.sh and apply-fax-licence.sh first. Nothing was written.\n" % ", ".join(missing))
        return 4
    cut = this_cut()
    planned = []
    current = []
    stale = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = open(path).read()
            if MARKER in src:
                # Patched already - but by THIS cut? A file another cut wrote
                # cannot be patched over (its anchors are gone) and must not be
                # passed off as up to date.
                if stamp_of(src) == cut:
                    current.append(rel)
                else:
                    stale.append("%s (%s)" % (rel, stamp_of(src) or "an unstamped cut"))
                continue
            planned.append((path, rel, stamped(patch(src), cut)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    if stale:
        sys.stderr.write("STOPPING: this tree carries ANOTHER cut of this same patch (%s) in %d file%s: %s. This is cut %s. "
                         "It is not up to date and it cannot be patched over. Put the originals back first - "
                         "`python3 %s %s --restore <stamp>`, with the stamp in the names of the *.%s-<stamp> files that apply left beside each file "
                         "(check that nothing else has patched those files since) - then run this again. Nothing was written.\n"
                         % (MARKER, len(stale), "" if len(stale) == 1 else "s", ", ".join(stale), cut, os.path.abspath(__file__), dist, BACKUP))
        return 5
    for rel in current:
        print("   already patched: %s" % rel)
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
    # First, every original is kept - before anything is written. A patcher
    # that dies while keeping them has changed nothing; one that dies while
    # writing has every original to put back (--restore).
    if stamp:
        for path, _, _ in helpers:
            if os.path.exists(path):
                keep(path, stamp)
            else:
                open("%s.%s-%s" % (path, CREATED, stamp), "w").close()
        for path, _, _ in planned:
            keep(path, stamp)
    # Then the helpers: a patched file that is loaded before its helper exists
    # cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
