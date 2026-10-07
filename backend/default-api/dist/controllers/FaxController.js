"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const TelnyxService_1 = require("../services/TelnyxService");
const DidCountryModel_1 = __importDefault(require("../models/Admin/DidCountryModel"));
const SmsRate_1 = __importDefault(require("../models/Admin/SmsRate"));
const Company_1 = __importDefault(require("../models/Company"));
const Plan_1 = __importDefault(require("../models/Plan"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const User_1 = __importDefault(require("../models/User"));
const WebhookModel_1 = __importDefault(require("../models/WebhookModel"));
const sequelize_1 = require("sequelize");
const BaseController_1 = __importDefault(require("./BaseController"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const paginate_1 = require("../utils/paginate");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const DidController_1 = __importDefault(require("./DID/DidController"));
const SmsApiService_1 = require("../services/SmsApiService");
const ResponseModel_1 = require("../base/ResponseModel");
const stripeHelper_1 = require("../helpers/stripeHelper");
const CompanyUsageBillingHelper_1 = __importDefault(require("../helpers/CompanyUsageBillingHelper"));
/*MCM_FAX_SETTLEMENT_V1*/
const faxSettlement = require("../helpers/faxSettlement");
/*MCM_FAX_LICENCE_V1*/
const faxLicence = require("../helpers/faxLicence");
const faxLicenceStore = require("../helpers/faxLicenceStore");
const faxCarrier = require("../helpers/faxCarrier");
/*MCM_NUMBERS_ROUND3_V1*/
const numbersRound3 = require("../helpers/numbersRound3");
const numbersRound3Store = require("../helpers/numbersRound3Store");
/*MCM_FAX_PURCHASE_RULES_V1*/
const faxPurchaseRules = require("../helpers/faxPurchaseRules");
class FaxController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.sendFax = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let fax = request.body;
                if (!(fax === null || fax === void 0 ? void 0 : fax.from) || !(fax === null || fax === void 0 ? void 0 : fax.to) || !(fax === null || fax === void 0 ? void 0 : fax.mediaUrl)) {
                    throw this.createAppError("From, to and mediaUrl are required.", 422);
                }
                const pageCount = Number(fax.pageCount);
                if (!Number.isInteger(pageCount) || pageCount < 1) {
                    throw this.createAppError("Page count must be a positive integer.", 422);
                }
                const companyUuid = String((req === null || req === void 0 ? void 0 : req.company_uuid) || "").trim();
                if (!companyUuid) {
                    throw this.createAppError("Company UUID not found for logged in user.", 422);
                }
                const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(companyUuid);
                if (!(telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_api_key) || !(telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_fax_connection_id)) {
                    throw this.createAppError("Telnyx fax configuration not found for company.", 422);
                }
                const from = CommonHelper_1.default.sanitizePhoneNumber(fax.from, false);
                const to = CommonHelper_1.default.sanitizePhoneNumber(fax.to, false);
                if (!from || !to) {
                    throw this.createAppError("Valid from and to phone numbers are required.", 422);
                }
                if (from === to) {
                    throw this.createAppError("Message sender and Receiver phone number should not be same.", 422);
                }
                const [receiver, senderDid, receiverDid, faxRateDetails] = yield Promise.all([
                    DidController_1.default.getToNumberData(to),
                    DIDNumber_1.default.findOne({
                        where: {
                            company_uuid: companyUuid,
                            did_number: from,
                            deleted_at: null,
                        },
                        /*MCM_FAX_SENDER_OWNERSHIP_V1*/
                        attributes: ["company_uuid", "did_number", "is_fax_enabled", "user_uuid"],
                    }),
                    DIDNumber_1.default.findOne({
                        where: {
                            did_number: to,
                            deleted_at: null,
                        },
                        attributes: ["company_uuid", "did_number"],
                    }),
                    this.getFaxRate(to, companyUuid),
                ]);
                const faxRate = faxRateDetails.rate;
                const faxCost = CompanyUsageBillingHelper_1.default.normalizeCharge(faxRate * pageCount);
                /* The sender has to own the number it is sending from.

                   `senderDid` is looked up scoped to the caller's company, but
                   its only use was the same-company test below - which is
                   SKIPPED when the lookup finds nothing. So a `from` the caller
                   did not own fell straight through, and the composer's
                   dropdown was the only thing deciding whose number went on the
                   fax. A dropdown is not a control. */
                if (!senderDid) {
                    throw this.createAppError("That fax number is not on this account.", 403);
                }
                /* A voice number cannot send a fax. Telnyx rejects it further
                   down the line with a message nobody outside this building can
                   read, and only after the usage has been reserved. */
                if (!senderDid.is_fax_enabled) {
                    throw this.createAppError("That number is not set up for fax.", 422);
                }
                /*MCM_FAX_PURCHASE_RULES_V2*/
                /* The line is the licence: only the person it is assigned to
                   sends from it. Checked here, before anything is charged. */
                if (String(senderDid.user_uuid || "").trim() !== String((req === null || req === void 0 ? void 0 : req.uuid) || "").trim()) {
                    throw this.createAppError("That fax number is not assigned to you.", 403);
                }
                if (receiverDid && String(senderDid.company_uuid) === String(receiverDid.company_uuid)) {
                    throw this.createAppError("You can not send fax to your own company DID number.", 422);
                }
                const receiverData = receiver;
                fax = Object.assign(Object.assign({}, fax), { from,
                    to, receiver_uuid: receiverData.user_uuid, receiver_companyId: receiverData.tenant_uuid, receiver_full_name: receiverData.user_name, receiver_profile: receiverData.user_profile, pageCount, fax_rate: faxRate, fax_cost: faxCost });
                /*MCM_FAX_LICENCE_V1*/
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
                /*MCM_FAX_SETTLEMENT_V1*/
                /* The SMS service had already sent this very fax - same
                   idempotency key - and did not send it again. The charge
                   taken a moment ago paid for nothing, so it goes straight
                   back, and the answer says so. If it cannot be given back
                   that is an error, not a success: one line names what is
                   still held, and the caller is not told "not charged". */
                if (faxSettlement.isDuplicateSend(faxApiResponse)) {
                    /*MCM_FAX_LICENCE_V1*/
                    /* Nothing was sent for this request, so the pages it
                       claimed from the line's allowance go back as well. */
                    yield this.releaseFaxAllowance(req, companyUuid, from, allowanceClaim);
                    try {
                        yield this.rollbackFaxUsage(companyUuid, reservation);
                    }
                    catch (refundError) {
                        console.error(faxSettlement.duplicateRefundFailedLine({ companyUuid, reservation, error: refundError }));
                        throw refundError;
                    }
                    return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
                            fax_details: faxSettlement.duplicateFaxDetails({ faxRate: fax.fax_rate, pageCount }),
                        } }));
                }
                /*MCM_FAX_LICENCE_V1*/
                /* The same fields as before, and how the pages were split:
                   included_pages_used, charged_pages, allowance_remaining. */
                return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
                        fax_details: faxLicence.sendDetails({ faxRate: fax.fax_rate, pageCount, reservation, claim: allowanceClaim }),
                    } }));
            }
            catch (error) {
                const requestedStatus = error instanceof SmsApiService_1.SmsApiError
                    ? error.statusCode
                    : Number((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || 500);
                const statusCode = Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: Object.assign({ message: (error === null || error === void 0 ? void 0 : error.message) || globalResponse_1.default.FAILURE }, (error instanceof SmsApiService_1.SmsApiError
                        ? { service: error.service }
                        : {})),
                }));
            }
        });
        this.faxToNumberList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const faxApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/to-number-list", "POST", request.body, req);
                return response.status(200).json(faxApiResponse.data);
            }
            catch (error) {
                const requestedStatus = error instanceof SmsApiService_1.SmsApiError ? error.statusCode : 500;
                const statusCode = Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: Object.assign({ message: (error === null || error === void 0 ? void 0 : error.message) || globalResponse_1.default.FAILURE }, (error instanceof SmsApiService_1.SmsApiError
                        ? { service: error.service }
                        : {})),
                }));
            }
        });
        this.faxList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const faxApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/list", "POST", request.body, req);
                return response.status(200).json(faxApiResponse.data);
            }
            catch (error) {
                const requestedStatus = error instanceof SmsApiService_1.SmsApiError ? error.statusCode : 500;
                const statusCode = Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: Object.assign({ message: (error === null || error === void 0 ? void 0 : error.message) || globalResponse_1.default.FAILURE }, (error instanceof SmsApiService_1.SmsApiError
                        ? { service: error.service }
                        : {})),
                }));
            }
        });
        this.reserveFaxDidNumber = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid: user_uuid } = req.auth;
            const didNumber = CommonHelper_1.default.sanitizePhoneNumber(req.body.did_number, false);
            if (!company_uuid || !user_uuid || !didNumber) {
                throw this.createAppError("Invalid fax DID reservation request.", 422);
            }
            /* A reservation takes the number off the carrier's shelf, so it is
               held to the same rules as the purchase it leads to. */
            const reserveRule = faxPurchaseRules.checkUsLocalNumber(didNumber);
            if (!reserveRule.ok) {
                throw this.createAppError(reserveRule.message, 422);
            }
            yield this.assertFaxPurchaseAllowed(company_uuid);
            const existingDid = yield DIDNumber_1.default.findOne({
                where: { did_number: didNumber },
                attributes: ["uuid"],
            });
            if (existingDid) {
                throw this.createAppError("DID already in use. Please choose another number.", 422);
            }
            const reservation = yield TelnyxService_1.TelnyxService.reserveFaxDidNumber(didNumber, company_uuid, user_uuid);
            return this.sendSuccess(res, "Fax DID reserved successfully.", reservation);
        });
        this.faxAssignedNumberList = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid: user_uuid } = req.auth;
            const page = Number(req.body.page) || 1;
            const standardLimit = Number(req.body.limit) || 25;
            const firstPageLimit = 200;
            const limit = page === 1 ? firstPageLimit : standardLimit;
            const offset = page === 1 ? 0 : firstPageLimit + (page - 2) * standardLimit;
            const search = String((_a = req.body.search) !== null && _a !== void 0 ? _a : "").trim();
            const where = {
                company_uuid,
                user_uuid,
                is_fax_enabled: true,
            };
            if (search) {
                where.did_number = { [sequelize_1.Op.like]: `%${search.replace(/\s/g, "")}%` };
            }
            const result = yield DIDNumber_1.default.findAndCountAll({
                where,
                attributes: ["uuid", "did_number", "did_name"],
                order: [["created_at", "DESC"]],
                offset,
                limit,
            });
            const totalPages = result.count <= firstPageLimit
                ? 1
                : 1 + Math.ceil((result.count - firstPageLimit) / standardLimit);
            return this.sendSuccess(res, "Assigned DID Number List", {
                rows: result.rows,
                pagination: {
                    total: result.count,
                    page,
                    limit,
                    totalPages,
                },
            });
        });
        this.faxDidCountryList = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { page = 1, limit = 10, search, sort, filters, } = req.body;
                const pageNumber = Number(page) || 1;
                const limitNumber = Number(limit) || 10;
                const where = { status: 1 };
                const andConditions = [];
                if (search) {
                    where[sequelize_1.Op.or] = [
                        { country_name: { [sequelize_1.Op.like]: `%${String(search).trim()}%` } },
                        { country_code_iso2: { [sequelize_1.Op.like]: `%${String(search).trim()}%` } },
                    ];
                }
                if (Array.isArray(filters)) {
                    for (const { key, value } of filters) {
                        if (!key || value === undefined || value === null) {
                            continue;
                        }
                        const normalizedValue = typeof value === "string"
                            ? value.trim().toLowerCase()
                            : value;
                        let booleanValue = null;
                        if (typeof normalizedValue === "boolean") {
                            booleanValue = normalizedValue;
                        }
                        else if (typeof normalizedValue === "number") {
                            booleanValue = normalizedValue === 1;
                        }
                        else if (["true", "1", "yes", "active"].includes(String(normalizedValue))) {
                            booleanValue = true;
                        }
                        else if (["false", "0", "no", "inactive"].includes(String(normalizedValue))) {
                            booleanValue = false;
                        }
                        if (key === "status") {
                            where.status = (booleanValue !== null && booleanValue !== void 0 ? booleanValue : true) ? 1 : 0;
                        }
                        else if (key === "isInTop") {
                            where.is_top_country = booleanValue !== null && booleanValue !== void 0 ? booleanValue : false;
                        }
                        else if (key === "availableStatus.LOCAL_DID") {
                            andConditions.push(sequelize_1.Sequelize.where(sequelize_1.Sequelize.json("local.isAvailable"), booleanValue !== null && booleanValue !== void 0 ? booleanValue : false));
                        }
                        else if (key === "availableStatus.TOLLFREE_DID") {
                            andConditions.push(sequelize_1.Sequelize.where(sequelize_1.Sequelize.json("toll_free.isAvailable"), booleanValue !== null && booleanValue !== void 0 ? booleanValue : false));
                        }
                        else if (key === "availableStatus.MOBILE_DID"
                            && (booleanValue !== null && booleanValue !== void 0 ? booleanValue : false)) {
                            where.uuid = null;
                        }
                    }
                }
                if (andConditions.length > 0) {
                    where[sequelize_1.Op.and] = andConditions;
                }
                const sortKeyMap = {
                    created_at: "created_at",
                    updated_at: "updated_at",
                    country_name: "country_name",
                    country_code_iso2: "country_code_iso2",
                    status: "status",
                    isInTop: "is_top_country",
                    display_order: "display_order",
                    "availableStatus.LOCAL_DID": "local.isAvailable",
                    "availableStatus.TOLLFREE_DID": "toll_free.isAvailable",
                    "local.cost": "local.cost",
                    "toll_free.cost": "toll_free.cost",
                };
                const safeSortKey = sortKeyMap[String((_a = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _a !== void 0 ? _a : "created_at")] || "created_at";
                const safeSortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === false ? "ASC" : "DESC";
                const isJsonSort = safeSortKey.includes(".");
                const order = [
                    [isJsonSort ? sequelize_1.Sequelize.json(safeSortKey) : safeSortKey, safeSortOrder],
                    ["uuid", safeSortOrder],
                ];
                const result = yield DidCountryModel_1.default.findAndCountAll({
                    attributes: [
                        "uuid",
                        "country_code_iso2",
                        "country_name",
                        "local",
                        "toll_free",
                        "display_order",
                        "is_top_country",
                    ],
                    where,
                    order,
                    offset: (pageNumber - 1) * limitNumber,
                    limit: limitNumber,
                    raw: true,
                });
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, result, { page: pageNumber, limit: limitNumber }), 200);
            }
            catch (error) {
                return this.sendError(res, (error === null || error === void 0 ? void 0 : error.message) || globalResponse_1.default.FAILURE);
            }
        });
        this.forFaxAvailableDidNumbers = (request, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const req = request.auth;
                const companyUuid = String((_a = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _a !== void 0 ? _a : "").trim();
                if (!companyUuid) {
                    return this.sendError(res, "Company UUID not found for logged in user.", null, 422);
                }
                const searchRule = faxPurchaseRules.checkFaxOffer({ countryIso: request.body.country_code, numberType: request.body.number_type });
                if (!searchRule.ok) {
                    return this.sendError(res, searchRule.message, null, 422);
                }
                const result = yield TelnyxService_1.TelnyxService.availableDidNumbers(request.body, companyUuid);
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, result, 200);
            }
            catch (error) {
                const requestedStatus = Number((_c = (_b = error === null || error === void 0 ? void 0 : error.status) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.statusCode) !== null && _c !== void 0 ? _c : 500);
                const status = Number.isInteger(requestedStatus) && requestedStatus >= 400 ? requestedStatus : 500;
                return this.sendError(res, (error === null || error === void 0 ? void 0 : error.message) || globalResponse_1.default.FAILURE, null, status);
            }
        });
        this.buyFaxDidNumber = (request, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const req = request.auth;
            const companyUuid = String((_a = req === null || req === void 0 ? void 0 : req.company_uuid) !== null && _a !== void 0 ? _a : "").trim();
            const userUuid = String((_b = req === null || req === void 0 ? void 0 : req.uuid) !== null && _b !== void 0 ? _b : "").trim();
            const didNumber = CommonHelper_1.default.sanitizePhoneNumber(request.body.did_number, false);
            if (!companyUuid || !userUuid || !didNumber) {
                throw this.createAppError("Invalid fax DID purchase request.", 422);
            }
            const offerRule = faxPurchaseRules.checkFaxOffer({ countryIso: request.body.country_iso, didType: request.body.did_type || "L" });
            if (!offerRule.ok) {
                throw this.createAppError(offerRule.message, 422);
            }
            const numberRule = faxPurchaseRules.checkUsLocalNumber(didNumber);
            if (!numberRule.ok) {
                throw this.createAppError(numberRule.message, 422);
            }
            yield this.assertFaxPurchaseAllowed(companyUuid);
            /* Who the line is for. The number used to be provisioned to whoever
               paid, and the browser then moved it - which never happened if the
               tab was closed first. Named here, checked here, and carried on the
               payment so the webhook can provision it to the right person. */
            const assignToUserUuid = String(request.body.assign_to_user_uuid === null || request.body.assign_to_user_uuid === undefined ? "" : request.body.assign_to_user_uuid).trim();
            if (assignToUserUuid) {
                const assignee = yield User_1.default.findOne({
                    where: { uuid: assignToUserUuid },
                    attributes: ["uuid", "company_uuid"],
                });
                const assigneeRule = faxPurchaseRules.checkAssignee(assignee, companyUuid);
                if (!assigneeRule.ok) {
                    throw this.createAppError(assigneeRule.message, 422);
                }
            }
            const existingDid = yield DIDNumber_1.default.findOne({
                where: { did_number: didNumber },
                attributes: ["uuid"],
            });
            if (existingDid) {
                throw this.createAppError("DID already in use. Please choose another number.", 422);
            }
            const didType = String((_c = request.body.did_type) !== null && _c !== void 0 ? _c : "L").toUpperCase();
            const didPackage = yield DidCountryModel_1.default.findOne({
                where: { uuid: request.body.package_uuid, status: 1 },
                attributes: ["uuid", "country_code_iso2", "country_name", "local", "toll_free"],
                raw: true,
            });
            if (!didPackage) {
                throw this.createAppError("Selected DID package was not found or is inactive.", 422);
            }
            if (String((_d = didPackage.country_code_iso2) !== null && _d !== void 0 ? _d : "").toUpperCase() !== String(request.body.country_iso).toUpperCase()) {
                throw this.createAppError("Selected DID package does not match the requested country.", 422);
            }
            const packageCost = CommonHelper_1.default.safeParseJSON(didType === "T" ? didPackage.toll_free : didPackage.local, {});
            if (!(packageCost === null || packageCost === void 0 ? void 0 : packageCost.isAvailable)) {
                throw this.createAppError("Selected fax DID type is not available for this package.", 422);
            }
            const monthlyCost = Math.max(Number(packageCost.cost) || 0, 0);
            const setupCost = Math.max(Number(packageCost.setupFee) || 0, 0);
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "plan_duration", "plan_expiration_date"],
            });
            if (!company) {
                throw this.createAppError("Company does not exist.", 422);
            }
            const { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(company.plan_expiration_date, Number(company.plan_duration));
            const proratedMonthlyCost = yield CommonHelper_1.default.calculateDeductCost(monthlyCost, planDays, remainingDays, "DID");
            const payableCost = Number((proratedMonthlyCost + setupCost).toFixed(2));
            if (!Number.isFinite(payableCost) || payableCost <= 0) {
                throw this.createAppError("Selected fax DID package has no payable cost.", 422);
            }
            const savedCard = yield CommonHelper_1.default.saveCard(req, request.body.payment_method_id, request.body.save);
            if (!(savedCard === null || savedCard === void 0 ? void 0 : savedCard.success) || !(savedCard === null || savedCard === void 0 ? void 0 : savedCard.customer_id)) {
                throw this.createAppError((savedCard === null || savedCard === void 0 ? void 0 : savedCard.message) || "Unable to prepare payment method.", 422);
            }
            const features = JSON.stringify(request.body.features || []);
            const payment = yield (0, stripeHelper_1.createPaymentIntent)(Math.round(payableCost * 100), "usd", savedCard.customer_id, request.body.payment_method_id, {
                purpose: "DID Purchase",
                triggered_by: "did_purchase",
                did_provider: "TELNYX",
                is_fax_enabled: "true",
                user_uuid: userUuid,
                company_uuid: companyUuid,
                did_ids: didNumber,
                did_assign_user_uuid: assignToUserUuid,
                did_country: String(didPackage.country_name || request.body.country_name).trim(),
                did_country_iso: String(request.body.country_iso).toUpperCase(),
                did_city: String((_e = request.body.city) !== null && _e !== void 0 ? _e : "").trim(),
                did_state: String((_f = request.body.state) !== null && _f !== void 0 ? _f : "").trim(),
                did_name: "Fax DID",
                did_site_uuid: String((_g = req.site_uuid) !== null && _g !== void 0 ? _g : "").trim(),
                did_type: didType,
                did_package_uuid: didPackage.uuid,
                did_reservation_id: String((_h = request.body.reservation_id) !== null && _h !== void 0 ? _h : "").trim(),
                did_features: features.length <= 450 ? features : "[]",
                did_monthly_cost: monthlyCost,
                did_setup_cost: setupCost,
                remaining_days: remainingDays,
                original_price: monthlyCost,
                cost: payableCost,
                ip_address: yield CommonHelper_1.default.getClientIp(request),
                user_agent: request.headers["user-agent"] || "Unknown",
            }, companyUuid, false, undefined, { manualCapture: true });
            if (!payment.success || !payment.data) {
                throw this.createAppError(payment.message || "Unable to authorize fax DID payment.", 422);
            }
            const paymentIntent = payment.data;
            if (!["requires_capture", "requires_action"].includes(paymentIntent.status)) {
                throw this.createAppError(((_j = paymentIntent.last_payment_error) === null || _j === void 0 ? void 0 : _j.message) || "Unable to authorize fax DID payment.", 422);
            }
            const requiresAction = paymentIntent.status === "requires_action";
            return this.sendSuccess(res, requiresAction
                ? "Payment requires additional action."
                : "Payment authorized successfully. Fax DID purchase is being processed.", {
                success: true,
                requires_action: requiresAction,
                payment_intent: paymentIntent.client_secret,
                payment_status: requiresAction ? "action_required" : "authorized",
                did_status: "processing",
                amount: payableCost,
            });
        });
        /*MCM_FAX_LICENCE_V1*/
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
        /*MCM_NUMBERS_ROUND3_V1*/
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
        this.handleInboundFaxWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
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
            const direction = String(payload.direction || "").toLowerCase();
            const senderIdentifier = this.getFaxWebhookNumber(payload.from);
            const toNumber = this.getFaxWebhookNumber(payload.to);
            const isPhoneNumber = /^\+\d{8,15}$/.test(senderIdentifier);
            let senderPhoneNumber = isPhoneNumber ? senderIdentifier : "";
            if (!isPhoneNumber && ((_b = payload === null || payload === void 0 ? void 0 : payload.tags) === null || _b === void 0 ? void 0 : _b[0])) {
                try {
                    const tagData = JSON.parse(payload.tags[0]);
                    senderPhoneNumber = String((tagData === null || tagData === void 0 ? void 0 : tagData.senderPhoneNumber) || "").trim();
                }
                catch (_f) {
                    senderPhoneNumber = "";
                }
            }
            const localNumber = direction === "outbound" ? senderPhoneNumber : toNumber;
            const remoteNumber = direction === "outbound" ? toNumber : senderPhoneNumber;
            if (!localNumber) {
                throw this.createAppError("Invalid fax webhook payload.", 422);
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            if (!webhookSigned && (yield numbersRound3Store.isOurNumber(localNumber))) {
                yield WebhookModel_1.default.create({ response: webhookAsReceived });
            }
            const [faxUser, remoteUserDetails] = yield Promise.all([
                this.getFaxWebhookUser(localNumber, remoteNumber),
                remoteNumber ? DidController_1.default.getToNumberData(remoteNumber) : Promise.resolve({}),
            ]);
            const remoteUser = remoteUserDetails;
            webhookData.fromNumber = localNumber;
            webhookData.toNumber = remoteNumber;
            webhookData.direction = direction;
            webhookData.SMS_ID = yield CommonHelper_1.default.generateUniqueTimeString();
            webhookData.receiver_user_uuid = remoteUser.user_uuid || "";
            webhookData.receiver_company_uuid = remoteUser.tenant_uuid || "";
            webhookData.receiver_full_name = remoteUser.user_name || "";
            webhookData.sender_user_uuid = faxUser.uuid;
            webhookData.sender_company_uuid = faxUser.company_uuid;
            webhookData.sender_full_name = [
                faxUser.first_name,
                faxUser.last_name,
            ].filter(Boolean).join(" ").trim();
            const faxWebhookResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/webhook/inbound", "POST", webhookData, faxUser);
            const billingAction = (_e = (_d = (_c = faxWebhookResponse === null || faxWebhookResponse === void 0 ? void 0 : faxWebhookResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.billing;
            /*MCM_NUMBERS_ROUND3_V1*/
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
            if ((billingAction === null || billingAction === void 0 ? void 0 : billingAction.action) === "refund") {
                yield this.rollbackFaxUsage(faxUser.company_uuid, {
                    creditsDeducted: Number(billingAction.credits_deducted || 0),
                    walletDeducted: Number(billingAction.wallet_deducted || 0),
                });
            }
            /*MCM_FAX_SETTLEMENT_V1*/
            /* The carrier sent more pages than were charged for when the fax
               was sent. The difference is taken the way a send takes its
               charge: from credits if the destination is one the plan covers
               and they stretch to it, otherwise from the wallet. If it cannot
               be taken - no balance, no rate - the fax has still gone: one
               line in the log, and the event is acknowledged all the same.
               Refusing it would only make the carrier send it again, and the
               SMS service settles a fax once. */
            const extraCharge = faxSettlement.extraChargeFrom(billingAction);
            if (extraCharge) {
                try {
                    if (direction !== "outbound") {
                        throw this.createAppError("An extra charge was asked for a fax this account did not send.", 422);
                    }
                    const settlementRate = yield this.getFaxRate(remoteNumber, faxUser.company_uuid);
                    yield this.reserveFaxUsage(faxUser.company_uuid, extraCharge.amount, settlementRate.allowCredits);
                }
                catch (settlementError) {
                    console.error(faxSettlement.shortfallLine({
                        companyUuid: faxUser.company_uuid,
                        faxId: payload.fax_id,
                        amount: extraCharge.amount,
                        billedPages: extraCharge.billedPages,
                        carrierPages: extraCharge.carrierPages,
                        error: settlementError,
                    }));
                }
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The carrier is told the event was taken, and nothing else. This
               sent the whole event back, with whose line it was added to it
               (helpers/numbersRound3: WEBHOOK_ANSWER). The router answers for
               this handler in any case (carrierWebhook); this is so that the
               handler cannot say more even if it is bound some other way. */
            return response.status(200).json(numbersRound3.WEBHOOK_ANSWER);
        });
        this.handleFaxFailoverWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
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
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The carrier is told the event was taken, and nothing else. This
               sent the whole event back, with whose line it was added to it
               (helpers/numbersRound3: WEBHOOK_ANSWER). The router answers for
               this handler in any case (carrierWebhook); this is so that the
               handler cannot say more even if it is bound some other way. */
            return response.status(200).json(numbersRound3.WEBHOOK_ANSWER);
        });
    }
    /* Trial and expired plans cannot add numbers. The portal says so before the
       request is sent; this is the same rule for a request sent by hand. */
    assertFaxPurchaseAllowed(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "is_trial", "plan_status"],
            });
            const planRule = faxPurchaseRules.checkPlanState(company);
            if (!planRule.ok) {
                throw this.createAppError(planRule.message, 403);
            }
        });
    }
    /*MCM_FAX_LICENCE_V1*/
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
    createAppError(message, statusCode) {
        const error = new Error(message);
        error.statusCode = statusCode;
        return error;
    }
    getFaxRate(to, companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["plan_uuid", "allow_fax_countries"],
            });
            if (!company) {
                throw this.createAppError("Company not found.", 422);
            }
            const plan = yield Plan_1.default.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["fax_rate_card_uuid"],
            });
            const faxRateCardUuid = String((plan === null || plan === void 0 ? void 0 : plan.fax_rate_card_uuid) || "").trim();
            if (!faxRateCardUuid) {
                /*MCM_NUMBERS_ROUND3_V1*/
                throw this.createAppError(faxLicence.NO_RATE_CARD_SEND, 422);
            }
            const prefixes = yield CommonHelper_1.default.advanceNumberFilter(to);
            const rate = prefixes.length
                ? yield SmsRate_1.default.findOne({
                    where: {
                        ratecard_uuid: faxRateCardUuid,
                        dialprefix: { [sequelize_1.Op.in]: prefixes },
                        service: "FAX",
                        status: "A",
                    },
                    attributes: ["rate", "alpha2code"],
                    order: [
                        [
                            sequelize_1.Sequelize.fn("CHAR_LENGTH", sequelize_1.Sequelize.col("dialprefix")),
                            "DESC",
                        ],
                        ["rate", "DESC"],
                    ],
                })
                : null;
            const resolvedRate = Number((rate === null || rate === void 0 ? void 0 : rate.rate) || 0);
            if (!Number.isFinite(resolvedRate) || resolvedRate <= 0) {
                throw this.createAppError("No active FAX rate was found for the destination.", 422);
            }
            const destinationCountry = String((rate === null || rate === void 0 ? void 0 : rate.alpha2code) || "").trim().toUpperCase();
            const allowedFaxCountries = Array.isArray(company.allow_fax_countries) ? company.allow_fax_countries : [];
            const allowCredits = allowedFaxCountries.some((country) => String((country === null || country === void 0 ? void 0 : country.country_code_iso2) || "").trim().toUpperCase() === destinationCountry);
            return { rate: resolvedRate, allowCredits };
        });
    }
    reserveFaxUsage(companyUuid, faxCost, allowCredits) {
        return __awaiter(this, void 0, void 0, function* () {
            return CompanyUsageBillingHelper_1.default.reserve(companyUuid, faxCost, "fax", allowCredits);
        });
    }
    rollbackFaxUsage(companyUuid, charge) {
        return __awaiter(this, void 0, void 0, function* () {
            yield CompanyUsageBillingHelper_1.default.rollback(companyUuid, charge);
        });
    }
    getFaxWebhookNumber(value) {
        var _a;
        return String((value === null || value === void 0 ? void 0 : value.phone_number) || ((_a = value === null || value === void 0 ? void 0 : value[0]) === null || _a === void 0 ? void 0 : _a.phone_number) || value || "").trim();
    }
    getFaxWebhookUser(localNumber, remoteNumber) {
        return __awaiter(this, void 0, void 0, function* () {
            const sanitizedLocalNumber = CommonHelper_1.default.sanitizePhoneNumber(localNumber, false);
            const sanitizedRemoteNumber = remoteNumber
                ? CommonHelper_1.default.sanitizePhoneNumber(remoteNumber, false)
                : null;
            const did = yield DIDNumber_1.default.findOne({
                where: {
                    did_number: sanitizedLocalNumber,
                    deleted_at: null,
                },
                attributes: ["company_uuid", "user_uuid", "created_by"],
            });
            if (!did) {
                throw this.createAppError("DID details not found.", 404);
            }
            const companyUuid = String(did.company_uuid || "").trim();
            if (!companyUuid) {
                throw this.createAppError("Fax company UUID not found.", 404);
            }
            if (sanitizedRemoteNumber) {
                const sameCompanyDid = yield DIDNumber_1.default.findOne({
                    where: {
                        company_uuid: companyUuid,
                        did_number: sanitizedRemoteNumber,
                        deleted_at: null,
                    },
                    attributes: ["uuid"],
                });
                if (sameCompanyDid) {
                    throw this.createAppError("You can not send fax to your own company DID number.", 422);
                }
            }
            const user = yield User_1.default.findOne({
                where: { uuid: did.user_uuid || did.created_by },
                attributes: [
                    "uuid",
                    "company_uuid",
                    "site_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "caller_id",
                    "extension",
                    "role",
                    "status",
                ],
            });
            if (!user) {
                throw this.createAppError("Fax user details not found.", 404);
            }
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["db_name"],
            });
            if (!(company === null || company === void 0 ? void 0 : company.db_name)) {
                throw this.createAppError("Fax company database not found.", 404);
            }
            const domain = company.db_name
                .replace("mcm_", "")
                .concat(process.env.DOMAIN_SUFFIX || "")
                .replace("@", ".");
            return {
                uuid: user.uuid,
                company_uuid: user.company_uuid,
                site_uuid: user.site_uuid,
                first_name: user.first_name,
                last_name: user.last_name,
                email: user.email,
                caller_id: user.caller_id,
                extension: user.extension,
                role: user.role,
                status: user.status,
                db_name: company.db_name,
                domain,
            };
        });
    }
}
exports.default = FaxController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
