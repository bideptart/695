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
const BaseController_1 = __importDefault(require("./BaseController"));
const RequestPlan_1 = __importDefault(require("../models/RequestPlan"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const Company_1 = __importDefault(require("../models/Company"));
const moment_1 = __importDefault(require("moment"));
const Plan_1 = __importDefault(require("../models/Plan"));
const User_1 = __importDefault(require("../models/User"));
const Card_1 = __importDefault(require("../models/Card"));
const sequelize_1 = require("sequelize");
const paginate_1 = require("../utils/paginate");
const SmsController_1 = require("./SmsController");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const joi_1 = __importDefault(require("joi"));
const PlanRequest_1 = __importDefault(require("../models/PlanRequest"));
const MediaApiService_1 = require("../services/MediaApiService");
const stripeHelper_1 = require("../helpers/stripeHelper");
const CallRate_1 = __importDefault(require("../models/Admin/CallRate"));
const SmsRate_1 = __importDefault(require("../models/Admin/SmsRate"));
const database_1 = require("../config/database");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken")); // plan-list-visibility
/*MCM_NUMBERS_ROUND3_V1*/
const planWiring = require("../helpers/planWiring");
const planWiringStore = require("../helpers/planWiringStore");
class PlanController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.info = this.info.bind(this);
        this.changePlanRequest = this.changePlanRequest.bind(this);
        this.cancelPlanRequest = this.cancelPlanRequest.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            // const rawData = fs.readFileSync(`documents/plans.json`, "utf-8");
            // const jsonData = JSON.parse(rawData);
            // const activePlans = jsonData.filter((plan: any) => plan.status === 'A');
            // return this.sendSuccess(res, "Success", { data: activePlans });
            var _a, _b;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "ASC", } = req.body;
            const limit = parseInt(length, 25) || 25;
            const offset = (parseInt(page, 25) - 1) * limit;
            // plan-list-visibility: the public list is what is for sale (show_on_pricing).
            // A signed-in caller also gets the plan their company is on, even when it is
            // hidden from new customers - the Plan, Storage and Change plan screens look
            // their own plan up in this list. An invalid or absent token means the public
            // list, never an error: the pricing page calls this with no token at all.
            let ownPlanUuid = null;
            try {
                const header = String(((_a = req.headers) === null || _a === void 0 ? void 0 : _a.authorization) || "");
                const parts = header.split(" ");
                if (parts.length === 2 && parts[0] === "Bearer" && process.env.JWT_SECRET) {
                    const decoded = jsonwebtoken_1.default.verify(parts[1], process.env.JWT_SECRET);
                    const userUuid = String((_b = decoded === null || decoded === void 0 ? void 0 : decoded.uuid) !== null && _b !== void 0 ? _b : "").trim();
                    if (userUuid) {
                        const user = yield User_1.default.findOne({ where: { uuid: userUuid }, attributes: ["uuid", "company_uuid"] });
                        if (user === null || user === void 0 ? void 0 : user.company_uuid) {
                            const company = yield Company_1.default.findOne({ where: { uuid: user.company_uuid }, attributes: ["uuid", "plan_uuid"] });
                            ownPlanUuid = (company === null || company === void 0 ? void 0 : company.plan_uuid) ? String(company.plan_uuid) : null;
                        }
                    }
                }
            }
            catch (_c) {
                ownPlanUuid = null;
            }
            // own-plan-bypasses-status: a customer's OWN plan is always visible to
            // them - whatever its status, and whatever show_on_pricing says.
            //
            // The grandfathering exception above was built over show_on_pricing
            // only. `status: 'A'` used to sit here as a top-level key on the same
            // where-object, and a top-level key is ANDed with everything; the OR
            // keys on the Op.or SYMBOL, so the two could never collide:
            //
            //   before: deleted_at IS NULL
            //           AND (show_on_pricing = 1 OR uuid = own) AND status = 'A'
            //
            // So the exception worked on show_on_pricing but NOT on status, and the
            // moment a plan was deactivated it vanished from this list for the very
            // customer paying for it - blanking the Plan, Storage and Change plan
            // screens, which all look their own plan up here. 79 companies sit on
            // four such plans, so this blocked retiring any of them.
            //
            // status now sits INSIDE the OR, next to show_on_pricing: one branch is
            // "what is still for sale", the other is "the plan you are on".
            //
            //   after:  deleted_at IS NULL
            //           AND ((status = 'A' AND show_on_pricing = 1) OR uuid = own)
            //
            // Verified against sequelize 6.37.8 (the copy in this tree's
            // node_modules) rather than assumed: an Op.or array ANDs the keys WITHIN
            // each element and ORs the elements, correctly parenthesised; and the
            // model is paranoid:true, so _paranoidClause adds deleted_at IS NULL
            // OUTSIDE the OR - a soft-DELETED plan therefore stays hidden even from
            // its own customer, which is intended. Deleting a plan and deactivating
            // one are different acts; only the second is grandfathered here.
            //
            // Keep exactly ONE Op.or in this object: Object.assign OVERWRITES a
            // repeated symbol key rather than merging it.
            //
            // The anonymous branch is unchanged in meaning and in SQL: it is still
            // status = 'A' AND show_on_pricing = 1.
            /*MCM_BACK_OFFICE_API_V1*/
            /* What "for sale" means is asked of helpers/backOffice
               (publicPlanWhere: status 'A' and show_on_pricing 1 - what was
               written here, twice). The back office tells an administrator
               whether a plan is on the pricing page by holding that same
               object against the plan's row, so the two cannot come to
               disagree: change it there and both change. The statement this
               builds is the one it built before. */
            const forSale = require("../helpers/backOffice").publicPlanWhere();
            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [forSale, { uuid: ownPlanUuid }] }
                : forSale;
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })), visibility),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["company_uuid"], // Exclude company_uuid from the result
                },
            };
            // Execute query
            const sites = yield Plan_1.default.findAndCountAll(queryOptions);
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
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page) }), 200);
        });
    }
    // Should be releasedd in future
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { plan_uuid } = req.params;
                const planDetail = yield Plan_1.default.findOne({
                    attributes: ['uuid', 'plan_name', 'cost', 'licenses', 'did_countries'],
                    where: { uuid: plan_uuid }
                });
                if (!planDetail) {
                    return this.sendError(res, "Plan does not exist");
                }
                return this.sendSuccess(res, "Plan details retrieved successfully", planDetail);
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    changePlanRequest(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, domain, extension, caller_id, email } = req.auth;
            const { requested_plan_uuid, type, duration, action_type } = req.body;
            /*MCM_NUMBERS_ROUND3_V1*/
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
                // const company_licenses = await CompanyLicense.findAll({
                //   where: { company_uuid }
                // });
                // let revoked_licenses = 0;
                // let free_licenses = 0;
                // let free_revoked_licenses = 0;
                // let user_revoked_licenses = 0;
                // let used_licenses = 0;
                // for (let license of company_licenses) {
                //   if (license?.user_uuid && !license?.is_license_revoked) {
                //     used_licenses++;
                //   }
                //   if (license?.is_license_revoked) {
                //     revoked_licenses++;
                //   }
                //   if (!license?.is_license_revoked && !license?.user_uuid) {
                //     free_licenses++;
                //   }
                //   if (license?.is_license_revoked && !license?.user_uuid) {
                //     free_revoked_licenses++;
                //   }
                //   if (license?.is_license_revoked && license?.user_uuid) {
                //     user_revoked_licenses++;
                //   }
                // }
                // let downgrade_limit: any;
                // if (action_type === "DOWNGRADE") {
                //   const upcoming_plan_detail: any = await Plan.findOne({
                //     where: { uuid: requested_plan_uuid },
                //     attributes: ["licenses"]
                //   });
                //   if (upcoming_plan_detail) {
                //     let allowed_licenses = Number(upcoming_plan_detail.licenses);
                //     let current_licenses = used_licenses + free_licenses;
                //     if (allowed_licenses !== current_licenses) {
                //       let revoke_license_request =
                //         Number(companyDetail.licenses) - allowed_licenses;
                //       let min_user_downgrade =
                //         used_licenses > allowed_licenses
                //           ? used_licenses - allowed_licenses
                //           : 0;
                //       downgrade_limit = {
                //         min_user_downgrade,
                //         free_downgrade:
                //           revoke_license_request - min_user_downgrade
                //       };
                //       return super.sendSuccess(res, "Success", downgrade_limit);
                //     }
                //   }
                // }
                let notification_message = `We received your plan change request. It’ll apply from the next billing date unless cancelled.`;
                if (action_type === 'CANCEL') {
                    notification_message = `We received your plan cancel request. It’ll apply from the next billing date unless cancelled.`;
                }
                let notificationPayloadData = {
                    type: 'change_plan_request',
                    // email_notification: {
                    //   subject: 'Password Reset',
                    //   body: 'FORGOT_PASSWORD_NOTIFICATION',
                    //   template: true,
                    //   data: {
                    //     name: `${getUser.first_name} ${getUser.last_name}`,
                    //     forgot_password_link: verificationLink
                    //   }
                    // },
                    email_notification: null,
                    socket_notification: {
                        data: {
                            domain: domain,
                            extension: extension,
                            type: 'change_plan_request',
                            from: 'INTERNAL',
                            didNumber: caller_id,
                            time: new Date(),
                            description: notification_message
                        }
                    },
                    sms_notification: {
                        data: {
                            body: notification_message
                        }
                    }
                };
                yield SmsController_1.SmsController.sendNotification(notificationPayloadData, email, null, req, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null);
                const checkDuplicate = yield RequestPlan_1.default.findOne({
                    where: {
                        company_uuid,
                        status: "P",
                    },
                });
                if (!checkDuplicate) {
                    yield RequestPlan_1.default.create({
                        company_uuid,
                        plan_uuid: requested_plan_uuid,
                        type,
                        duration,
                        status: "P",
                        action_type,
                        next_billing_date: new Date(moment_1.default.utc(companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_expiration_date, 'YYYY-MM-DD').add(1, 'day').format('YYYY-MM-DD')),
                        description: 'Plan request',
                    });
                }
                else {
                    yield RequestPlan_1.default.update({
                        plan_uuid: requested_plan_uuid,
                        type,
                        duration,
                        status: "P",
                        action_type,
                        next_billing_date: new Date(moment_1.default.utc(companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_expiration_date, 'YYYY-MM-DD').add(1, 'day').format('YYYY-MM-DD')),
                        description: 'Plan request'
                    }, {
                        where: {
                            company_uuid: company_uuid
                        }
                    });
                }
            }
            return _super.sendSuccess.call(this, res, "Success");
        });
    }
    cancelPlanRequest(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { company_uuid } = req.auth;
            const model = yield RequestPlan_1.default.findOne({ where: { uuid, company_uuid } });
            if (model) {
                yield RequestPlan_1.default.destroy({ where: { uuid, company_uuid } });
                return this.sendSuccess(res, "Request cancelled successfully.");
            }
            return this.sendError(res, "Not found");
        });
    }
    calculatePlanTax(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const req = request;
                const headerOrgId = req.headers["x-org-id"];
                const resolvedHeaderOrgId = typeof headerOrgId === "string" ? headerOrgId.trim() : "";
                let { plan_uuid, company_uuid, website_uuid, org_id, licenses, plan_duration, line1, country, city, state, postal_code, type, } = req.body;
                const resolvedCompanyUuid = String((_b = company_uuid !== null && company_uuid !== void 0 ? company_uuid : (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) !== null && _b !== void 0 ? _b : "").trim() || null;
                const resolvedWebsiteUuid = String((_e = (_c = website_uuid !== null && website_uuid !== void 0 ? website_uuid : org_id) !== null && _c !== void 0 ? _c : (_d = req.auth) === null || _d === void 0 ? void 0 : _d.org_id) !== null && _e !== void 0 ? _e : resolvedHeaderOrgId).trim() || null;
                let taxResponse = yield CommonHelper_1.default.calculatePlanTax(plan_uuid, resolvedCompanyUuid, licenses, plan_duration, line1, country, city, state, postal_code, null, type, resolvedWebsiteUuid);
                return _super.sendSuccess.call(this, response, "Tax details retrieved successfully", taxResponse);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    customizePlan(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request;
                const schema = joi_1.default.object({
                    name: joi_1.default.string().trim().min(2).max(255).required(),
                    email: joi_1.default.string().email().required(),
                    contact: joi_1.default.string().trim().optional(),
                    message: joi_1.default.alternatives().try(joi_1.default.object(), joi_1.default.string()).required(),
                    website_uuid: joi_1.default.string().uuid().optional().allow(null, ""),
                });
                const { error, value } = schema.validate(req.body);
                if (error) {
                    return _super.sendError.call(this, response, error.details[0].message, 422);
                }
                const { name, email, contact, message, website_uuid } = value;
                const normalizedWebsiteUuid = String(website_uuid !== null && website_uuid !== void 0 ? website_uuid : "").trim() || null;
                const planRequest = yield PlanRequest_1.default.create({
                    website_uuid: normalizedWebsiteUuid,
                    full_name: name,
                    email,
                    contact,
                    message,
                });
                return _super.sendSuccess.call(this, response, "Plan request submitted successfully", planRequest, 201);
            }
            catch (error) {
                console.error("Customize plan error:", error);
                return _super.sendError.call(this, response, error.message || "Something went wrong", 500);
            }
        });
    }
    getCompanyBucketSize(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                const req = request;
                const companyUuid = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid;
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "plan_uuid", "extra_storage_space"],
                });
                if (!company) {
                    return _super.sendError.call(this, response, "Company not found", null, 422);
                }
                const plan = yield Plan_1.default.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "free_storage"],
                });
                if (!plan) {
                    return _super.sendError.call(this, response, "Plan not found", null, 422);
                }
                const requestData = {
                    uuid: companyUuid
                };
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("get-bucket-size", "POST", requestData);
                const responseData = {
                    used_storage: (_c = (_b = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result,
                    extra_storage_space_gb: Number((_d = company.extra_storage_space) !== null && _d !== void 0 ? _d : 0),
                    plan_free_storage_gb: Number((_e = plan.free_storage) !== null && _e !== void 0 ? _e : 0),
                    total_allowed_storage_gb: Number((_f = plan.free_storage) !== null && _f !== void 0 ? _f : 0) + Number((_g = company.extra_storage_space) !== null && _g !== void 0 ? _g : 0)
                };
                return _super.sendSuccess.call(this, response, "Success", responseData, 200);
            }
            catch (error) {
                return _super.sendError.call(this, response, error === null || error === void 0 ? void 0 : error.message, null, 500);
            }
        });
    }
    buyExtraStorage(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            try {
                const req = request;
                const requestedData = req.body;
                const companyUuid = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid;
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "plan_uuid", "extra_storage_space", "stripe_token"],
                });
                if (!company) {
                    return _super.sendError.call(this, response, "Company not found", null, 422);
                }
                const plan = yield Plan_1.default.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "free_storage", "per_gb_price"],
                });
                if (!plan) {
                    return _super.sendError.call(this, response, "Plan not found", null, 422);
                }
                const requestedExtraStorageSpace = Number((_b = requestedData === null || requestedData === void 0 ? void 0 : requestedData.extra_storage_space) !== null && _b !== void 0 ? _b : 0);
                if (!Number.isFinite(requestedExtraStorageSpace) || requestedExtraStorageSpace <= 0) {
                    return _super.sendError.call(this, response, "extra_storage_space must be a valid number greater than 0", null, 422);
                }
                const currentExtraStorageSpace = Number((_c = company.extra_storage_space) !== null && _c !== void 0 ? _c : 0);
                const extraStorageSpace = requestedExtraStorageSpace + currentExtraStorageSpace;
                const perGbPrice = Number((_d = plan.per_gb_price) !== null && _d !== void 0 ? _d : 0);
                const price = Number((requestedExtraStorageSpace * perGbPrice).toFixed(2));
                const getMonthlyProratedCost = yield CommonHelper_1.default.getMonthlyProratedCost(price);
                const proratedCost = Number((_e = getMonthlyProratedCost === null || getMonthlyProratedCost === void 0 ? void 0 : getMonthlyProratedCost.proratedCost) !== null && _e !== void 0 ? _e : 0);
                const chargeAmountInCents = Number((_f = getMonthlyProratedCost === null || getMonthlyProratedCost === void 0 ? void 0 : getMonthlyProratedCost.proratedCostInCents) !== null && _f !== void 0 ? _f : 0);
                const proratedPerGbPrice = Number((proratedCost / requestedExtraStorageSpace).toFixed(2));
                if (chargeAmountInCents <= 0) {
                    return _super.sendError.call(this, response, "Calculated amount must be greater than 0", null, 422);
                }
                const requestedPaymentMethodId = String((_g = requestedData === null || requestedData === void 0 ? void 0 : requestedData.payment_method_id) !== null && _g !== void 0 ? _g : "").trim();
                const requestedCardId = String((_h = requestedData === null || requestedData === void 0 ? void 0 : requestedData.card_id) !== null && _h !== void 0 ? _h : "").trim();
                let paymentMethodId = requestedPaymentMethodId;
                if (!paymentMethodId && requestedCardId) {
                    const selectedCard = yield Card_1.default.findOne({
                        where: {
                            company_uuid: companyUuid,
                            [sequelize_1.Op.or]: [{ uuid: requestedCardId }, { card_id: requestedCardId }],
                        },
                        attributes: ["payment_method_id"],
                    });
                    paymentMethodId = String((_j = selectedCard === null || selectedCard === void 0 ? void 0 : selectedCard.payment_method_id) !== null && _j !== void 0 ? _j : "").trim();
                }
                if (!paymentMethodId) {
                    return _super.sendError.call(this, response, "Please provide payment_method_id or card_id", null, 422);
                }
                const customerId = String((_k = company.stripe_token) !== null && _k !== void 0 ? _k : "").trim();
                if (!customerId) {
                    return _super.sendError.call(this, response, "Payment customer not found", null, 422);
                }
                let paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(chargeAmountInCents, "usd", customerId, paymentMethodId, {
                    purpose: "buy_extra_storage",
                    triggered_by: "buy_extra_storage",
                    user_id: (_l = req.auth) === null || _l === void 0 ? void 0 : _l.uuid,
                    company_uuid: companyUuid,
                    company_id: companyUuid,
                    current_extra_storage_space_gb: currentExtraStorageSpace,
                    requested_extra_storage_space_gb: requestedExtraStorageSpace,
                    total_extra_storage_space_gb: extraStorageSpace,
                    amount: proratedPerGbPrice,
                    per_gb_price: perGbPrice,
                    prorated_per_gb_price: proratedPerGbPrice,
                    totalAmount: proratedCost,
                    actual_totalAmount: price,
                    prorated_cost_in_cents: chargeAmountInCents,
                    notification_message: `Extra storage purchase initiated for ${requestedExtraStorageSpace}GB.`,
                }, companyUuid);
                if (!paymentRequest.success) {
                    return _super.sendError.call(this, response, String((_m = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _m !== void 0 ? _m : "Unable to create payment intent"), null, 422);
                }
                const paymentResponse = paymentRequest.data;
                if (!paymentResponse) {
                    return _super.sendError.call(this, response, "Payment intent response not found", null, 422);
                }
                if (paymentResponse.status !== "succeeded" && paymentResponse.status !== "requires_action") {
                    return _super.sendError.call(this, response, `Payment failed with status: ${paymentResponse.status}`, null, 422);
                }
                const responseData = {
                    requested_extra_storage_space_gb: requestedExtraStorageSpace,
                    current_extra_storage_space_gb: currentExtraStorageSpace,
                    extra_storage_space_gb: extraStorageSpace,
                    per_gb_price: perGbPrice,
                    prorated_per_gb_price: proratedPerGbPrice,
                    price,
                    prorated_cost: proratedCost,
                    prorated_cost_in_cents: chargeAmountInCents,
                    requires_action: paymentResponse.status === "requires_action",
                    payment_intent_id: paymentResponse.client_secret,
                    payment_verified: paymentResponse.status === "succeeded",
                };
                return _super.sendSuccess.call(this, response, "Success", responseData, 200);
            }
            catch (error) {
                return _super.sendError.call(this, response, error === null || error === void 0 ? void 0 : error.message, null, 500);
            }
        });
    }
    getProratedCost(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request;
                const requestedData = req.body;
                const getMonthlyProratedCost = yield CommonHelper_1.default.getMonthlyProratedCost(requestedData === null || requestedData === void 0 ? void 0 : requestedData.cost);
                return _super.sendSuccess.call(this, response, "Success", getMonthlyProratedCost, 200);
            }
            catch (error) {
                return _super.sendError.call(this, response, error === null || error === void 0 ? void 0 : error.message, null, 500);
            }
        });
    }
    getCountryMinutesRate(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { price, alpha2code, ratecard_uuid, type } = request.body;
                const usesSmsRates = type === "sms" || type === "fax" || type === "mms";
                const model = usesSmsRates ? SmsRate_1.default : CallRate_1.default;
                const perUnitAlias = type === "sms"
                    ? "sms_per_unit"
                    : type === "fax"
                        ? "fax_per_unit"
                        : type === "mms"
                            ? "mms_per_unit"
                            : "minutes_per_unit";
                const rateDetails = yield model.findAll({
                    attributes: [
                        "ratecard_uuid",
                        "alpha2code",
                        "country_name",
                        "type",
                        [(0, sequelize_1.fn)("MIN", (0, sequelize_1.col)("country_prefix")), "country_prefix"],
                        [(0, sequelize_1.literal)(`CEIL(${Number(price)} / NULLIF(MAX(rate), 0))`), perUnitAlias],
                        [(0, sequelize_1.fn)("MAX", (0, sequelize_1.col)("rate")), "rate"],
                    ],
                    where: Object.assign(Object.assign({ ratecard_uuid }, (usesSmsRates && { service: String(type).toUpperCase() })), { alpha2code: {
                            [sequelize_1.Op.in]: alpha2code,
                        } }),
                    group: ["type", "country_name", "alpha2code", "ratecard_uuid"],
                    order: [["country_name", "ASC"]],
                    raw: true,
                });
                return _super.sendSuccess.call(this, response, "Success", rateDetails);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    getSmsRate(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { company_uuid } = request.auth;
                const { phone, segment, alpha2code } = request.body;
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid,
                    },
                    attributes: ["uuid", "plan_uuid", "credits", "allow_sms_countries"],
                    raw: true,
                });
                if (!company) {
                    return _super.sendError.call(this, response, "Company not found.", null, 422);
                }
                const plan = yield Plan_1.default.findOne({
                    where: {
                        uuid: company.plan_uuid,
                    },
                    attributes: ["uuid", "sms_rate_card_uuid"],
                    raw: true,
                });
                if (!(plan === null || plan === void 0 ? void 0 : plan.sms_rate_card_uuid)) {
                    return _super.sendError.call(this, response, "SMS rate card is not configured for the company plan.", null, 422);
                }
                const normalizedPhone = String(phone !== null && phone !== void 0 ? phone : "").replace(/\D/g, "");
                const smsRate = yield SmsRate_1.default.findOne({
                    where: {
                        [sequelize_1.Op.and]: (0, sequelize_1.literal)(`${database_1.sequelize.escape(normalizedPhone)} LIKE CONCAT(\`dialprefix\`, '%')`),
                        ratecard_uuid: plan.sms_rate_card_uuid,
                        service: "SMS",
                        status: "A",
                        alpha2code
                    },
                    attributes: [
                        "uuid",
                        "ratecard_uuid",
                        "dialprefix",
                        "destination",
                        "rate",
                        "type",
                        "alpha2code",
                        "country_prefix",
                        "country_name",
                        "billingblock",
                        "progressiveblock",
                        "description",
                    ],
                    order: [
                        [(0, sequelize_1.fn)("CHAR_LENGTH", (0, sequelize_1.col)("dialprefix")), "DESC"],
                        ["rate", "DESC"],
                    ],
                    raw: true,
                });
                if (!smsRate) {
                    return _super.sendError.call(this, response, "No active SMS rate was found for the destination.", null, 422);
                }
                const smsRateValue = Number(smsRate.rate || 0);
                if (!Number.isFinite(smsRateValue) || smsRateValue <= 0) {
                    return _super.sendError.call(this, response, "No active SMS rate was found for the destination.", null, 422);
                }
                const requestedSegments = Number(segment || 1);
                const segments = Number.isFinite(requestedSegments) && requestedSegments > 0 ? requestedSegments : 1;
                const smsCost = Number((smsRateValue * segments).toFixed(4));
                const credits = Number(company.credits || 0);
                const destinationCountryCode = String((_a = smsRate === null || smsRate === void 0 ? void 0 : smsRate.alpha2code) !== null && _a !== void 0 ? _a : "")
                    .trim()
                    .toUpperCase();
                const allowedSmsCountries = Array.isArray(company.allow_sms_countries)
                    ? company.allow_sms_countries
                    : [];
                const isSmsCountryAllowed = allowedSmsCountries.some((country) => {
                    var _a;
                    return String((_a = country === null || country === void 0 ? void 0 : country.country_code_iso2) !== null && _a !== void 0 ? _a : "").trim().toUpperCase() ===
                        destinationCountryCode;
                });
                const appliedCredits = isSmsCountryAllowed ? Math.min(credits, smsCost) : 0;
                const appliedSmsCost = Number(Math.max(smsCost - appliedCredits, 0).toFixed(4));
                const rateDetails = {
                    phone,
                    segments,
                    sms_rate: smsRateValue,
                    sms_cost: smsCost,
                    credits,
                    applied_credits: Number(appliedCredits.toFixed(4)),
                    is_sms_country_allowed: isSmsCountryAllowed,
                    destination_country: destinationCountryCode || null,
                    applied_sms_cost: appliedSmsCost,
                    rate: smsRate,
                };
                return _super.sendSuccess.call(this, response, "Success", rateDetails);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
}
exports.default = PlanController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_BACK_OFFICE_API_CUT 22b8deea0512*/
