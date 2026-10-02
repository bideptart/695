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
                const reservation = yield this.reserveFaxUsage(companyUuid, faxCost, faxRateDetails.allowCredits);
                let faxApiResponse;
                try {
                    faxApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("fax/send", "POST", Object.assign(Object.assign({}, fax), { telnyx_details: telnyxDetails, usage_charge_deducted: true, usage_webhook_fulfilled: false, usage_deducted_amount: reservation.totalCharge, usage_credits_deducted: reservation.creditsDeducted, usage_wallet_deducted: reservation.walletDeducted }), req);
                }
                catch (error) {
                    yield this.rollbackFaxUsage(companyUuid, reservation);
                    throw error;
                }
                return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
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
        this.handleInboundFaxWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const webhookData = request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(webhookData) });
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
            if ((billingAction === null || billingAction === void 0 ? void 0 : billingAction.action) === "refund") {
                yield this.rollbackFaxUsage(faxUser.company_uuid, {
                    creditsDeducted: Number(billingAction.credits_deducted || 0),
                    walletDeducted: Number(billingAction.wallet_deducted || 0),
                });
            }
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "FAX",
                    getResponseData: webhookData,
                },
            }));
        });
        this.handleFaxFailoverWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const webhookData = request.body;
            yield WebhookModel_1.default.create({ response: JSON.stringify(webhookData) });
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "FAX",
                    getResponseData: webhookData,
                },
            }));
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
                throw this.createAppError("FAX rate card is not configured for the company plan.", 422);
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
