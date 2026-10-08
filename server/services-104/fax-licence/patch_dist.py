#!/usr/bin/env python3
"""Makes fax a licensed add-on in a default-api dist/ tree.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write

Used twice by apply-fax-licence.sh: on a scratch copy, which the tests then run
against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly once. If default-api
has changed underneath, this stops and names the anchor rather than guessing,
and writes nothing at all: every file is worked out before the first is written.
A file that already carries the marker is left alone.

It sits ON TOP of the fax settlement patch (MCM_FAX_SETTLEMENT_V1,
MCM_FAX_RELEASE_V1, MCM_FAX_RELEASE_V2, helpers/faxCarrier.js): it uses text
that patch wrote as anchors, and its helper to find a number at the carrier. A
tree without it - or with an earlier form of it - is refused before anything
is worked out: exit 4, nothing written.

Marker: MCM_FAX_LICENCE_V1. docs/FAX-LICENCE-MODEL.md is the specification.

MCM_FAX_LICENCE_V2 (third round, docs/FAX-ROUND-3.md) is in the two helpers
only - no patched file changed for it: a spare licence is one that is staying
(`spare = continuing - consumed`), and a plan with no fax rate card is not sold
a licence. The helpers are installed whenever what is on the tree differs from
what is in this folder, so running this again on a tree that carries the V1
helpers brings them up to V2 and touches nothing else; a tree that has them
already is left alone. apply-numbers-round-3.sh installs the same two files.
"""
import os
import shutil
import sys

MARKER = "MCM_FAX_LICENCE_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# What must already be on the tree, and where.
NEEDS = [
    ("controllers/FaxController.js", "MCM_FAX_SETTLEMENT_V1"),
    ("controllers/CronController.js", "MCM_FAX_SETTLEMENT_V1"),
    ("controllers/CronController.js", "MCM_FAX_RELEASE_V1"),
    ("controllers/CronController.js", "MCM_FAX_RELEASE_V2"),
    ("helpers/faxCarrier.js", "waitForNumber"),
    ("controllers/DID/DidwwController.js", "MCM_FAX_RELEASE_V1"),
    ("controllers/DID/DidwwControllerOwn.js", "MCM_FAX_RELEASE_V1"),
    ("helpers/faxSettlement.js", "isDuplicateSend"),
    ("helpers/faxPurchaseRules.js", "checkUsLocalNumber"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label):
    if src.count(anchor) != 1:
        raise Stop("anchor '%s' found %d times, wanted exactly 1" % (label, src.count(anchor)))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


def before(src, anchor, addition, label):
    return edit(src, anchor, addition + anchor, label)


# --- controllers/FaxController.js ---------------------------------------------

SEND_CHARGE_WAS = '''                const reservation = yield this.reserveFaxUsage(companyUuid, faxCost, faxRateDetails.allowCredits);
                let faxApiResponse;
                try {
                    faxApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/send", "POST", Object.assign(Object.assign({}, fax), { telnyx_details: telnyxDetails, usage_charge_deducted: true, usage_webhook_fulfilled: false, usage_deducted_amount: reservation.totalCharge, usage_credits_deducted: reservation.creditsDeducted, usage_wallet_deducted: reservation.walletDeducted }), req);
                }
                catch (error) {
                    yield this.rollbackFaxUsage(companyUuid, reservation);
                    throw error;
                }
'''

SEND_CHARGE = '''                /*MCM_FAX_LICENCE_V1*/
                /* The licence decides two things about a send, and both are
                   the provider's settings, read now (docs/FAX-LICENCE-MODEL.md):

                   the most pages in one fax   more is refused here, before
                                               anything is claimed or charged
                   the pages a line includes   claimed from the SMS service,
                                               which keeps the count per line
                                               per month. Only the pages beyond
                                               the allowance are charged; a fax
                                               wholly inside it is charged
                                               nothing and needs no balance

                   A claim that cannot be made fails the send (see
                   claimFaxAllowance). A claim that was made is given back if
                   the charge fails, if the send fails, and if the send turns
                   out to be one already sent. */
                const faxLicenceConfig = yield faxLicenceStore.configForCompany(companyUuid);
                const pagesRule = faxLicence.checkPagesPerFax(pageCount, faxLicenceConfig.max_pages_per_fax);
                if (!pagesRule.ok) {
                    throw this.createAppError(pagesRule.message, 422);
                }
                const allowanceClaim = yield this.claimFaxAllowance(req, companyUuid, from, pageCount, faxLicenceConfig.included_pages);
                let reservation;
                try {
                    const chargedCost = CompanyUsageBillingHelper_1.default.normalizeCharge(faxRate * allowanceClaim.charged);
                    fax = Object.assign(Object.assign(Object.assign({}, fax), { fax_cost: chargedCost }), faxLicence.sendAllowanceFields(allowanceClaim));
                    /* The billing helper refuses a charge of nothing, so a fax
                       with no page to pay for does not go near it. */
                    reservation = allowanceClaim.charged > 0
                        ? yield this.reserveFaxUsage(companyUuid, chargedCost, faxRateDetails.allowCredits)
                        : faxLicence.noCharge();
                }
                catch (chargeError) {
                    yield this.releaseFaxAllowance(req, companyUuid, from, allowanceClaim);
                    throw chargeError;
                }
                let faxApiResponse;
                try {
                    faxApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/send", "POST", Object.assign(Object.assign({}, fax), { telnyx_details: telnyxDetails, usage_charge_deducted: reservation.totalCharge > 0, usage_webhook_fulfilled: false, usage_deducted_amount: reservation.totalCharge, usage_credits_deducted: reservation.creditsDeducted, usage_wallet_deducted: reservation.walletDeducted }), req);
                }
                catch (error) {
                    yield this.releaseFaxAllowance(req, companyUuid, from, allowanceClaim);
                    yield this.rollbackFaxUsage(companyUuid, reservation);
                    throw error;
                }
'''

DUPLICATE_WAS = '''                if (faxSettlement.isDuplicateSend(faxApiResponse)) {
                    try {
                        yield this.rollbackFaxUsage(companyUuid, reservation);
                    }
'''

DUPLICATE = '''                if (faxSettlement.isDuplicateSend(faxApiResponse)) {
                    /*MCM_FAX_LICENCE_V1*/
                    /* Nothing was sent for this request, so the pages it
                       claimed from the line's allowance go back as well. */
                    yield this.releaseFaxAllowance(req, companyUuid, from, allowanceClaim);
                    try {
                        yield this.rollbackFaxUsage(companyUuid, reservation);
                    }
'''

SEND_ANSWER_WAS = '''                return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
                        fax_details: {
                            fax_rate: fax.fax_rate,
                            page_count: pageCount,
                            fax_cost: reservation.totalCharge,
                            credits_used: reservation.creditsDeducted,
                            credits_remaining: reservation.creditsRemaining,
                            wallet_amount_used: reservation.walletDeducted,
                            usage_charge_deducted: true,
                            usage_webhook_fulfilled: false,
                        },
                    } }));
'''

SEND_ANSWER = '''                /*MCM_FAX_LICENCE_V1*/
                /* The same fields as before, and how the pages were split:
                   included_pages_used, charged_pages, allowance_remaining. */
                return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
                        fax_details: faxLicence.sendDetails({ faxRate: fax.fax_rate, pageCount, reservation, claim: allowanceClaim }),
                    } }));
'''

HANDLERS = '''        /*MCM_FAX_LICENCE_V1*/
        /* POST /api/fax/licence - what a fax licence is on this company's
           plan, what the company holds, and what one more would cost today.
           Every figure is the back office's; null is "not set". */
        this.faxLicence = (request, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = request.auth || {};
            const companyUuid = String(auth.company_uuid || "").trim();
            if (!companyUuid) {
                throw this.createAppError("Company UUID not found for logged in user.", 422);
            }
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "plan_uuid", "plan_duration", "plan_expiration_date", "is_trial", "plan_status"],
            });
            if (!company) {
                throw this.createAppError("Company does not exist.", 422);
            }
            const period = yield CommonHelper_1.default.calculateRemainingAndPlanDays(company.plan_expiration_date, Number(company.plan_duration || 1));
            const [config, capacity, mayBuy, mayAssign] = yield Promise.all([
                faxLicenceStore.configForPlan(company.plan_uuid),
                faxLicenceStore.capacityFor(companyUuid),
                faxLicenceStore.mayDo(auth, "virtual_numbers.action.buy"),
                faxLicenceStore.mayDo(auth, "virtual_numbers.action.assign_number"),
            ]);
            const dueToday = yield faxLicenceStore.dueTodayForOne(company, period, config);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, {
                on_sale: config.on_sale,
                reason: config.reason,
                price: config.price,
                setup_fee: config.setup_fee,
                included_pages: config.included_pages,
                max_pages_per_fax: config.max_pages_per_fax,
                max_lines: config.max_lines,
                held: capacity.held,
                consumed: capacity.consumed,
                spare: capacity.spare,
                can_buy: mayBuy && mayAssign,
                plan_days: period.planDays,
                remaining_days: period.remainingDays,
                due_today_for_one: dueToday,
            });
        });
        /* POST /api/fax/assign-line - adds a fax line with a spare licence.
           No payment is taken here, ever: the licence was the purchase. The
           rules are the ones the old purchase had - a US local number, not on
           a trial or an expired plan, the person in this company - and one
           more: a licence must be spare. */
        this.assignFaxLine = (request, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = request.auth || {};
            const companyUuid = String(auth.company_uuid || "").trim();
            const callerUuid = String(auth.uuid || "").trim();
            const asked = faxLicence.assignRequest(request.body);
            if (!asked.ok) {
                throw this.createAppError(asked.message, 422);
            }
            const didNumber = asked.didNumber ? CommonHelper_1.default.sanitizePhoneNumber(asked.didNumber, false) : "";
            if (!companyUuid || !callerUuid || !didNumber) {
                throw this.createAppError("Invalid fax line request.", 422);
            }
            const numberRule = faxPurchaseRules.checkUsLocalNumber(didNumber);
            if (!numberRule.ok) {
                throw this.createAppError(numberRule.message, 422);
            }
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "is_trial", "plan_status", "plan_uuid"],
            });
            const planRule = faxPurchaseRules.checkPlanState(company);
            if (!planRule.ok) {
                throw this.createAppError(planRule.message, 422);
            }
            if (asked.assignee) {
                const assignee = yield User_1.default.findOne({
                    where: { uuid: asked.assignee },
                    attributes: ["uuid", "company_uuid"],
                });
                const assigneeRule = faxPurchaseRules.checkAssignee(assignee, companyUuid);
                if (!assigneeRule.ok) {
                    throw this.createAppError(assigneeRule.message, 422);
                }
            }
            /* Not on sale - no row, switched off, not sold on this plan - means
               no new lines either. Lines that exist keep working. */
            const config = yield faxLicenceStore.configForPlan(company.plan_uuid);
            if (!config.on_sale) {
                throw this.createAppError(config.reason || faxLicence.NOT_ON_SALE, 422);
            }
            const added = yield faxLicenceStore.withLineLock(companyUuid, () => this.addFaxLineWithLicence({
                companyUuid,
                callerUuid,
                ownerUuid: asked.assignee,
                siteUuid: String(auth.site_uuid || "").trim(),
                didNumber,
                reservationId: asked.reservationId,
            }));
            return this.sendSuccess(res, "Fax line added.", added);
        });
        /* POST /api/fax/usage - pages used of pages included, per line, for a
           month. A person sees their own lines; somebody who may buy numbers
           sees every fax line of the company. The count is the SMS service's;
           what a line includes is the back office's. */
        this.faxUsage = (request, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = request.auth || {};
            const companyUuid = String(auth.company_uuid || "").trim();
            const callerUuid = String(auth.uuid || "").trim();
            if (!companyUuid || !callerUuid) {
                throw this.createAppError("Company UUID not found for logged in user.", 422);
            }
            const askedPeriod = request.body ? request.body.period : undefined;
            const period = askedPeriod === undefined || askedPeriod === null || askedPeriod === "" ? null : askedPeriod;
            if (period !== null && !faxLicence.isPeriod(period)) {
                throw this.createAppError("The period must be a month written as YYYY-MM.", 422);
            }
            const seesAll = yield faxLicenceStore.mayDo(auth, "virtual_numbers.action.buy", { strict: true });
            const where = { company_uuid: companyUuid, is_fax_enabled: true, deleted_at: null };
            if (!seesAll) {
                where.user_uuid = callerUuid;
            }
            const [config, numbers] = yield Promise.all([
                faxLicenceStore.configForCompany(companyUuid),
                DIDNumber_1.default.findAll({
                    where,
                    attributes: ["uuid", "did_number", "user_uuid"],
                    order: [["created_at", "ASC"]],
                }),
            ]);
            let usage = { period: period || faxLicence.currentPeriod(), lines: [] };
            const people = {};
            if (numbers.length) {
                const answer = faxLicence.readUsage(yield SmsApiService_1.SmsApiService.callSmsApi("fax/usage", "POST", Object.assign({ lines: numbers.map((number) => number.did_number) }, (period ? { period } : {})), auth));
                if (!answer) {
                    throw this.createAppError("The fax usage could not be read. Please try again.", 502);
                }
                usage = { period: answer.period || usage.period, lines: answer.lines };
                const owners = [...new Set(numbers.map((number) => number.user_uuid).filter(Boolean))];
                if (owners.length) {
                    const users = yield User_1.default.findAll({
                        where: { uuid: owners, company_uuid: companyUuid },
                        attributes: ["uuid", "first_name", "last_name"],
                    });
                    for (const user of users) {
                        people[user.uuid] = user;
                    }
                }
            }
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, {
                period: usage.period,
                included_pages: config.included_pages,
                lines: faxLicence.usageLines(numbers, people, usage.lines, config.included_pages),
            });
        });
        /* POST /api/fax/reassign-line { uuid, assign_to_user_uuid } - gives a
           fax line to another person in the company, or to nobody (null). It
           changes who the line is for and nothing else: no call handling, no
           caller ID, no licence used, no money. The general "assign this
           number" action does all of the first three, which is why a fax line
           is refused there (DidController.assignDid) and has this instead.
           The row is saved as an instance, so the model's own hook keeps its
           owner columns in step. */
        this.reassignFaxLine = (request, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = request.auth || {};
            const companyUuid = String(auth.company_uuid || "").trim();
            if (!companyUuid) {
                throw this.createAppError("Company UUID not found for logged in user.", 422);
            }
            const asked = faxLicence.reassignRequest(request.body);
            if (!asked.ok) {
                throw this.createAppError(asked.message, asked.status);
            }
            /* The caller's own company, and not a released number: anything
               else is answered as a line that is not there. */
            const line = yield DIDNumber_1.default.findOne({
                where: { uuid: asked.uuid, company_uuid: companyUuid, deleted_at: null },
            });
            const target = faxLicence.checkReassignTarget(line);
            if (!target.ok) {
                throw this.createAppError(target.message, target.status);
            }
            if (asked.assignee) {
                const assignee = yield User_1.default.findOne({
                    where: { uuid: asked.assignee },
                    attributes: ["uuid", "company_uuid"],
                });
                const assigneeRule = faxPurchaseRules.checkAssignee(assignee, companyUuid);
                if (!assigneeRule.ok) {
                    throw this.createAppError(assigneeRule.message, 422);
                }
            }
            line.user_uuid = asked.assignee;
            yield line.save();
            return this.sendSuccess(res, asked.assignee ? "Fax line assigned." : "Fax line unassigned.", {
                uuid: line.uuid,
                did_number: line.did_number,
                user_uuid: line.user_uuid || null,
            });
        });
        /* POST /api/fax/buy-did-numbers is retired. It authorised a card and
           left the payment webhook to order the number; a payment that
           succeeded and a number that failed left somebody charged for nothing
           they could see. A licence is bought as an add-on, and the line is
           added with it. Nothing is reserved, authorised or charged here. */
        this.buyFaxDidNumberRetired = (request, res) => __awaiter(this, void 0, void 0, function* () {
            return this.sendError(res, faxLicence.RETIRED, null, 409);
        });
'''

METHODS = '''    /*MCM_FAX_LICENCE_V1*/
    /* Takes this fax's pages from the line's allowance for the month. The SMS
       service keeps the count and decides, atomically, how many of the pages
       are free.

       If it cannot be asked, or what it answers cannot be read, the fax is NOT
       sent. The other two things this could do are both wrong: send without
       charging (pages that should be paid for go out free), or charge for
       every page (pages the line includes get paid for). One line in the log
       says what happened; nothing was charged, and nothing is given back by
       guesswork, because whether the claim was recorded is not known. */
    claimFaxAllowance(auth, companyUuid, line, pages, includedPages) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!faxLicence.hasAllowance(includedPages)) {
                return faxLicence.unclaimed(pages);
            }
            let answer;
            try {
                answer = yield SmsApiService_1.SmsApiService.callSmsApi("fax/allowance/claim", "POST", { line, pages, included: includedPages }, auth);
            }
            catch (claimError) {
                /* 422 is the SMS service refusing the request itself - nothing
                   was claimed, and its sentence says why. */
                const refusal = faxLicence.claimRefusal(claimError);
                if (!refusal.known) {
                    console.error(faxLicence.allowanceUnknownLine({ companyUuid, line, pages, error: claimError }));
                }
                throw this.createAppError(refusal.message, refusal.status);
            }
            const claim = faxLicence.readClaim(answer, pages, includedPages);
            if (!claim) {
                console.error(faxLicence.allowanceUnknownLine({ companyUuid, line, pages }));
                throw this.createAppError(faxLicence.ALLOWANCE_UNAVAILABLE, 503);
            }
            return claim;
        });
    }
    /* Gives a claim back. It never throws: it runs on the way out of a send
       that has already failed, and must not hide why. A claim that cannot be
       given back is one line in the log. */
    releaseFaxAllowance(auth, companyUuid, line, claim) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!claim || !claim.claimed || !(claim.free > 0)) {
                return;
            }
            try {
                yield SmsApiService_1.SmsApiService.callSmsApi("fax/allowance/release", "POST", { line, pages: claim.free, period: claim.period }, auth);
            }
            catch (releaseError) {
                console.error(faxLicence.allowanceNotReturnedLine({ companyUuid, line, claim, error: releaseError }));
            }
        });
    }
    /* The part of adding a line that runs one at a time per company
       (faxLicenceStore.withLineLock): is a licence spare, order the number on
       the company's fax application, record it. The row is created through
       the model, so its owner columns are filled by the model's own hook. If
       the row cannot be written the number goes straight back to the carrier
       - the licence was never used, and nothing was paid here. */
    addFaxLineWithLicence({ companyUuid, callerUuid, ownerUuid, siteUuid, didNumber, reservationId }) {
        return __awaiter(this, void 0, void 0, function* () {
            const existingDid = yield DIDNumber_1.default.findOne({
                where: { did_number: didNumber },
                attributes: ["uuid"],
            });
            if (existingDid) {
                throw this.createAppError("DID already in use. Please choose another number.", 422);
            }
            const capacity = yield faxLicenceStore.capacityFor(companyUuid);
            if (capacity.spare < 1) {
                throw this.createAppError(faxLicence.NO_SPARE, 409);
            }
            let order;
            try {
                order = yield TelnyxService_1.TelnyxService.buyFaxDidNumber({
                    did_number: didNumber,
                    country_name: "United States",
                    country_iso: faxPurchaseRules.FAX_OFFER.countryIso,
                    did_type: faxPurchaseRules.FAX_OFFER.didType,
                    features: ["fax"],
                    reservation_id: reservationId,
                }, companyUuid);
            }
            catch (orderError) {
                const refused = faxLicence.carrierOrderError(orderError);
                throw this.createAppError(refused.message, refused.status);
            }
            /* The id an order answers with is the order line's, not the
               number's: a release by it fails. The number's own id comes
               from the carrier's list of numbers, where a number just
               ordered can take a moment to appear - so it is waited for, a
               few short tries (helpers/faxCarrier). If it is still not
               listed the row is written without an id rather than with a
               wrong one: a release finds the number by itself anyway. */
            const atCarrier = yield faxCarrier.waitForNumber(didNumber, companyUuid);
            const row = faxLicence.lineRow(Object.assign({ companyUuid, siteUuid, ownerUuid, callerUuid, didNumber, order, carrierId: atCarrier.listed ? atCarrier.id : null }, faxLicenceStore.lineDates()));
            try {
                const created = yield DIDNumber_1.default.create(row);
                return { did_number: created.did_number || didNumber, uuid: created.uuid };
            }
            catch (recordError) {
                const about = { companyUuid, didNumber, carrierId: row.did_id, orderId: row.did_order_id };
                console.error(faxLicence.lineNotRecordedLine(Object.assign({ error: recordError }, about)));
                /* Given back by its number: the carrier is asked for it again
                   and it is released by the id that answer carries. */
                let givenBack = false;
                try {
                    const back = yield faxCarrier.releaseNumber(didNumber, companyUuid);
                    givenBack = back.released === true;
                    if (!givenBack) {
                        console.error(faxLicence.lineNotReturnedLine(Object.assign({ notListed: true }, about)));
                    }
                }
                catch (releaseError) {
                    console.error(faxLicence.lineNotReturnedLine(Object.assign({ error: releaseError }, about)));
                }
                throw this.createAppError(givenBack ? faxLicence.LINE_GIVEN_BACK : faxLicence.LINE_NOT_GIVEN_BACK, 500);
            }
        });
    }
'''


def fax_controller(src):
    src = after(src, '/*MCM_FAX_SETTLEMENT_V1*/\nconst faxSettlement = require("../helpers/faxSettlement");\n',
                '/*MCM_FAX_LICENCE_V1*/\nconst faxLicence = require("../helpers/faxLicence");\nconst faxLicenceStore = require("../helpers/faxLicenceStore");\nconst faxCarrier = require("../helpers/faxCarrier");\n',
                'controller imports')
    src = edit(src, SEND_CHARGE_WAS, SEND_CHARGE, 'send: the charge and the SMS service call')
    src = edit(src, DUPLICATE_WAS, DUPLICATE, 'send: a fax already sent')
    src = edit(src, SEND_ANSWER_WAS, SEND_ANSWER, 'send: the answer')
    src = before(src, '        this.handleInboundFaxWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {\n',
                 HANDLERS, 'controller: before the webhook handler')
    src = before(src, '    createAppError(message, statusCode) {\n', METHODS, 'controller methods')
    return src


# --- routers/faxRoute.js --------------------------------------------------------

def fax_route(src):
    return edit(src, '''faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, validator_1.validate)(FaxValidator_1.buyFaxDidNumberValidation), (0, responseHelper_1.catchErrors)(fax.buyFaxDidNumber));
''', '''/*MCM_FAX_LICENCE_V1*/
/* Fax is a licence now (docs/FAX-LICENCE-MODEL.md). The old purchase answers
   409 to anybody who could have used it, whatever they send - so its validator
   is gone and its handler is the retired one. Adding a line, and giving one
   to somebody else, keep the two buying permissions; reading the licence and
   one's own usage needs only a session, and the controller decides how much
   of either the caller sees. */
faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.buyFaxDidNumberRetired));
faxRoute.post("/licence", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxLicence));
faxRoute.post("/assign-line", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.assignFaxLine));
faxRoute.post("/usage", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxUsage));
faxRoute.post("/reassign-line", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.reassignFaxLine));
''', 'routes: the purchase')


# --- controllers/DID/DidController.js --------------------------------------------

def did_controller(src):
    """POST /api/did/assign-did/:uuid - the general "give this number to a
    person". A fax line is refused before anything is changed."""
    src = after(src, 'const inputSecurity_1 = require("../../utils/inputSecurity");\n',
                '/*MCM_FAX_LICENCE_V1*/\nconst faxLicence = require("../../helpers/faxLicence");\n', 'number controller imports')
    return before(src, '''                if (type == "re-assign") {
                    const unassignResult = yield unassignDidNumber(did_number);
''', '''                /*MCM_FAX_LICENCE_V1*/
                /* A fax line is not a call number. What follows would give it
                   call handling that rings this person's extension, mark it
                   as included with the plan (type F), and perhaps make it
                   their outgoing caller ID - and with "re-assign" would first
                   take it from whoever has it. So a fax line stops here,
                   before anything is changed; it is given to somebody with
                   POST /api/fax/reassign-line. Another company's fax line is
                   answered as a number that is not there, and is not touched
                   (helpers/faxLicence: callNumberRefusal). */
                const faxLineRow = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: did_number },
                                { [sequelize_1.Op.eq]: sanitizeNumber },
                            ],
                        },
                        is_fax_enabled: true,
                    },
                    attributes: ["uuid", "company_uuid"],
                });
                const faxLineRefusal = faxLicence.callNumberRefusal(faxLineRow, company_uuid, type);
                if (faxLineRefusal) {
                    return _super.sendError.call(this, res, faxLineRefusal.message, null, faxLineRefusal.status);
                }
''', 'assign-did: before the number is touched')


# --- controllers/CompanyAddonController.js ------------------------------------

QUOTE_BLOCK = '''            const addon = (0, AddonCatalogue_1.findAddon)(addon_id);
            if (!addon)
                return (0, responseHelper_1.sendError)(res, "Unknown add-on.");
            const q = (0, AddonCatalogue_1.quoteFor)(addon, qty, planDays, remainingDays);
            if (!q.ok)
                return (0, responseHelper_1.sendError)(res, q.error);
'''

PRICED = '''            /*MCM_FAX_LICENCE_V1*/
            /* The add-on as this company's PLAN sees it, read now from
               addon_catalogue and addon_plan_overrides: not sold on the plan,
               sold at the plan's own price, or included in it. The price of
               the rest of the period is worked out so that it agrees with what
               a renewal charges (helpers/faxLicence: prorate), and for fax the
               licences held may not pass the most a company may hold. */
            const priced = yield faxLicenceStore.quoteForCompany(company, addon_id, qty, { planDays, remainingDays });
            if (!priced.ok)
                return (0, responseHelper_1.sendError)(res, priced.error);
            const addon = priced.addon;
            const q = priced.quote;
'''


def addon_controller(src):
    src = after(src, 'const AddonCatalogue_1 = require("../helpers/AddonCatalogue");\n',
                '/*MCM_FAX_LICENCE_V1*/\nconst faxLicenceStore = require("../helpers/faxLicenceStore");\n', 'add-on imports')

    src = edit(src, QUOTE_BLOCK + '            let tax = {', PRICED + '''            /* Included in the plan: nothing is due, so there is no tax to ask
               about. */
            if (q.free) {
                return (0, responseHelper_1.sendSuccess)(res, "Success", Object.assign(Object.assign({}, q), { tax_calculation_id: null, tax_amount: 0, tax_percentage: 0, total_amount: 0, tax_note: null, period_end: company.plan_expiration_date }));
            }
            let tax = {''', 'add-on quote')

    src = edit(src, QUOTE_BLOCK + '            /* Account-wide add-ons can be held once. */\n',
               PRICED + '            /* Account-wide add-ons can be held once. */\n', 'add-on purchase: the price')

    src = edit(src, '''                    return (0, responseHelper_1.sendError)(res, "This add-on is already on your account.");
            }
            let payment_method;
''', '''                    return (0, responseHelper_1.sendError)(res, "This add-on is already on your account.");
            }
            /*MCM_FAX_LICENCE_V1*/
            /* Included in the plan: there is nothing to pay, so there is no
               payment and no payment webhook to record the add-on. It is
               recorded here instead, with a ledger row for no charge
               (faxLicenceStore.grantIncluded). No card is asked for. */
            if (q.free) {
                const granted = yield faxLicenceStore.grantIncluded({ company, userUuid: uuid, addon, quote: q, request: req });
                return (0, responseHelper_1.sendSuccess)(res, "This add-on is included in your plan. It has been added at no charge.", { requires_action: false, payment_intent: null, payment_verified: true, free: true, addon: granted });
            }
            let payment_method;
''', 'add-on purchase: included in the plan')

    src = edit(src, '''            return (0, responseHelper_1.sendSuccess)(res, "Success", { addons: AddonCatalogue_1.ADDON_CATALOGUE });
''', '''            /*MCM_FAX_LICENCE_V1*/
            /* Each add-on as THIS company would be sold it: the price after
               its plan's override, "Not available on your plan." where the
               plan does not sell it, price 0 and `included` where the plan
               includes it - so a card says what the quote will charge. Every
               field that was here is still here; `included` is new. If the
               overrides cannot be read the list as it was is answered, and
               one line says so: the quote is still what decides a price. */
            let addons;
            try {
                addons = yield faxLicenceStore.catalogueForCompany(req.auth && req.auth.company_uuid);
            }
            catch (catalogueError) {
                console.error("ADDON_CATALOGUE_PLAN_UNREAD the add-on list was answered without the plan's overrides:", (catalogueError && catalogueError.message) || catalogueError);
                addons = AddonCatalogue_1.ADDON_CATALOGUE.map((addon) => Object.assign({}, addon, { included: false }));
            }
            return (0, responseHelper_1.sendSuccess)(res, "Success", { addons });
''', 'add-on catalogue')

    src = after(src, '''            else if (intent.status === "succeeded") {
                responsePayload.payment_verified = true;
                message = "Payment completed successfully";
''', '''                /*MCM_FAX_LICENCE_V1*/
                /* The payment has succeeded, so the add-on is recorded now,
                   in this request, rather than left to a payment webhook that
                   may be late or may never arrive. It writes what the webhook
                   writes and is idempotent on the same ledger row
                   (faxLicenceStore.fulfilPaidAddon), so whichever of the two
                   runs second does nothing. Any other status - a card that
                   needs authentication, a payment still processing - is left
                   to the webhook exactly as before.

                   If it cannot be recorded here the card has still been
                   charged: the answer is still a success for the payment - it
                   must not invite a second purchase - it says the add-on will
                   appear shortly, and one line is logged. */
                try {
                    yield faxLicenceStore.fulfilPaidAddon({ intent, company, userUuid: uuid });
                    responsePayload.fulfilled = true;
                }
                catch (fulfilError) {
                    console.error(require("../helpers/faxLicence").fulfilDeferredLine({ intent, companyUuid: company_uuid, error: fulfilError }));
                    responsePayload.fulfilled = false;
                    message = "Payment completed successfully. The add-on will appear on your account shortly.";
                }
''', 'add-on purchase: the payment succeeded')

    src = after(src, '''            if (!row)
                return (0, responseHelper_1.sendError)(res, "Add-on not found.");
''', '''            /*MCM_FAX_LICENCE_V1*/
            /* A fax licence that a line is using cannot be removed: release a
               line first. Every other add-on is cancelled as before. */
            const cancelRule = yield faxLicenceStore.cancelRuleFor(row, company_uuid);
            if (!cancelRule.ok)
                return (0, responseHelper_1.sendError)(res, cancelRule.message, null, 422);
''', 'add-on cancel')
    return src


# --- helpers/AddonRenewal.js ----------------------------------------------------

def addon_renewal(src):
    src = after(src, 'const AddonCatalogue_1 = require("./AddonCatalogue");\n',
                '/*MCM_FAX_LICENCE_V1*/\nconst faxLicence = require("./faxLicence");\nconst faxLicenceStore = require("./faxLicenceStore");\n',
                'renewal imports')
    return edit(src, '''        const due = (0, AddonCatalogue_1.renewalLines)(plain, months);
''', '''        /*MCM_FAX_LICENCE_V1*/
        /* An add-on the company's plan INCLUDES is not charged for at
           renewal. Every other row renews at the price it was bought at, as
           before. The plan renewal has just reset companies.plan_features,
           and the payment webhook puts back only the switches of the add-ons
           that were charged for - so the switches of the included ones are
           put back here. If that fails it is logged; the charge for the
           others still goes ahead. */
        const pricedForPlan = yield faxLicenceStore.rowsForRenewal(plain, company.plan_uuid);
        const includedSwitches = faxLicence.includedSwitches(pricedForPlan);
        if (includedSwitches.length) {
            try {
                yield faxLicenceStore.switchOn(company.uuid, includedSwitches);
            }
            catch (switchError) {
                console.error(`CRON:- addon renewal for ${company.uuid}: the switches of the add-ons its plan includes could not be put back (${includedSwitches.join(", ")}):`, (switchError && switchError.message) || switchError);
            }
        }
        const due = (0, AddonCatalogue_1.renewalLines)(pricedForPlan, months);
''', 'renewal: what is due')


# --- helpers/AddonCatalogue.js --------------------------------------------------

def addon_catalogue(src):
    return edit(src, '''        unit_price: addon.price,
        setup_fee: addon.setup_fee || 0,
''', '''        /*MCM_FAX_LICENCE_V1*/
        /* The price the purchase was quoted at, which the payment carries:
           a plan's own price (addon_plan_overrides) is what the row holds
           and what every renewal charges. The catalogue's when the payment
           carries none. */
        unit_price: require("./faxLicence").recordedUnitPrice(meta, addon.price),
        setup_fee: addon.setup_fee || 0,
''', 'the held row: its price')


# (file, the edit)
FILES = [
    ("controllers/FaxController.js", fax_controller),
    ("routers/faxRoute.js", fax_route),
    ("controllers/DID/DidController.js", did_controller),
    ("controllers/CompanyAddonController.js", addon_controller),
    ("helpers/AddonRenewal.js", addon_renewal),
    ("helpers/AddonCatalogue.js", addon_catalogue),
]
# (file in this folder, where it is installed)
HELPERS = [
    ("faxLicence.js", "helpers/faxLicence.js"),
    ("faxLicenceStore.js", "helpers/faxLicenceStore.js"),
]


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
    extra = [arg for arg in sys.argv[2:] if arg != "--check"]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    check_only = "--check" in sys.argv[2:]
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this patch goes on top of the fax purchase rules and the fax settlement patch, and this tree does not carry them: %s. "
                         "Run apply-fax-purchase-rules.sh and apply-fax-settlement.sh first. Nothing was written.\n" % ", ".join(missing))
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
            shutil.copy2(path, "%s.bak-faxlicence-%s" % (path, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    for path, _, new_src in planned:
        if stamp:
            shutil.copy2(path, "%s.bak-faxlicence-%s" % (path, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
