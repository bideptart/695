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
const BaseController_1 = __importDefault(require("../BaseController"));
const axios_1 = __importDefault(require("axios"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const didHelper_1 = require("../../helpers/didHelper");
const Company_1 = __importDefault(require("../../models/Company"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const userResponse_1 = __importDefault(require("../../responses/userResponse"));
const stripeHelper_1 = require("../../helpers/stripeHelper");
const wwConfig_1 = require("../../config/wwConfig");
const User_1 = __importDefault(require("../../models/User"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const commonUtils_1 = require("../../utils/commonUtils");
const inputSecurity_1 = require("../../utils/inputSecurity");
/*MCM_FAX_RELEASE_V1*/
const faxSettlement = require("../../helpers/faxSettlement");
/*MCM_NUMBERS_ROUND3_V1*/
const numbersRound3 = require("../../helpers/numbersRound3");
class DidwwController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    groupTypes(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_group_types `, {
                headers: didHelper_1.WW_HEADER,
                httpAgent: didHelper_1.HTTP_AGENT
            });
            const information = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: information });
        });
    }
    countryList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}countries`, {
                    headers: didHelper_1.WW_HEADER,
                });
                const countries = response.data.data;
                const desiredCountries = ['United States', 'Canada', 'United Kingdom'];
                const filteredCountries = countries.filter(country => desiredCountries.includes(country.attributes.name) ||
                    desiredCountries.includes(country.attributes.iso));
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, filteredCountries);
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (countryList):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (countryList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching country list.");
            }
        });
    }
    countryListNEW(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}country`, {
                    headers: didHelper_1.WW_HEADER2,
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response.data);
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (countryList):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (countryList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching country list.");
            }
        });
    }
    regionList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id } = req.query;
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}regions`, {
                headers: didHelper_1.WW_HEADER,
                params: {
                    "filter[country.id]": country_id,
                },
            });
            const regions = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: regions });
        });
    }
    regionListNEW(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id } = req.query;
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}region`, {
                headers: didHelper_1.WW_HEADER2,
                params: {
                    "filter[country.id]": country_id,
                },
            });
            const regions = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: regions });
        });
    }
    cityList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, region_id = null } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            axios_1.default
                .get(`${wwConfig_1.DID_WW_URL}cities`, {
                headers: didHelper_1.WW_HEADER,
                params,
            })
                .then((_data) => {
                const cities = _data.data.data;
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: cities });
            })
                .catch((error) => {
                return _super.sendSuccess.call(this, res, "Unable to retrieve city list");
            });
        });
    }
    areaList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, city_id = null, name = null, } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (city_id) {
                params["id"] = city_id;
            }
            if (name) {
                params["name"] = name;
            }
            axios_1.default
                .get(`${wwConfig_1.DID_WW_URL}areas`, {
                headers: didHelper_1.WW_HEADER,
                params,
            })
                .then((_data) => {
                const cities = _data.data.data;
                return _super.sendSuccess.call(this, res, "Area list retrieved successfully", { rows: cities });
            })
                .catch((error) => {
                return _super.sendSuccess.call(this, res, "Unable to retrieved area list");
            });
        });
    }
    owned(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, city_id, region_id, group_id, number, awaiting_registration = "N", } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            if (city_id) {
                params["filter[city.id]"] = city_id;
            }
            if (group_id) {
                params["filter[did_group.id]"] = group_id;
            }
            if (number) {
                params["number"] = number;
            }
            //awaiting_registration,pending_removal
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids`, {
                headers: didHelper_1.WW_HEADER,
                params,
            });
            const ownedNumbers = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: ownedNumbers });
        });
    }
    groupList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { is_available, country_id, city_id, region_id, prefix_id, group_id } = req.query;
            const params = {};
            if (is_available) {
                params["filter[did_group.is_available]"] = is_available === "Y";
            }
            if (country_id) {
                params["filter[country.id]"] = country_id;
            }
            if (city_id) {
                params["filter[city.id]"] = city_id;
            }
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            if (prefix_id) {
                params["filter[nanpa_prefix.id]"] = prefix_id;
            }
            if (group_id) {
                params["filter[did_group_type.id]"] = group_id;
            }
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_groups`, {
                headers: didHelper_1.WW_HEADER,
                params,
            });
            const information = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: information });
        });
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, city_id, awaiting_registration = "N", } = req.query;
            //awaiting_registration,pending_removal
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids`, {
                headers: didHelper_1.WW_HEADER,
                params: {
                    "filter[country.id]": country_id,
                    "filter[region.id]": city_id,
                    "filter[awaiting_registration]": awaiting_registration === "Y",
                },
            });
            const didNumbers = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: didNumbers });
        });
    }
    createOrder(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            let errorMessage = "";
            let errorCount = 0;
            let successCount = 0;
            const userData = req.auth;
            const { email, company_uuid, uuid: user_uuid } = req.auth;
            const requestedData = req.body;
            if ((0, inputSecurity_1.hasHtmlMarkup)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) && (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) == 'stripe') {
                const didIds = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_ids;
                const getCompanyDetails = yield Company_1.default.findOne({
                    where: { uuid: company_uuid },
                    attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
                });
                let saveCard = yield CommonHelper_1.default.saveCard(userData, requestedData === null || requestedData === void 0 ? void 0 : requestedData.payment_method_id, ((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.save) !== null && _a !== void 0 ? _a : false));
                let caller_ids = [];
                for (const currentDidId of didIds) {
                    let findValue = yield (0, didHelper_1.findDID)(currentDidId);
                    caller_ids.push(findValue === null || findValue === void 0 ? void 0 : findValue.number);
                }
                if ((didIds === null || didIds === void 0 ? void 0 : didIds.length) > 0 && getCompanyDetails) {
                    const placeOrder = yield (0, stripeHelper_1.createPaymentIntent)(Number(requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) * 100, "usd", (_b = saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id) !== null && _b !== void 0 ? _b : "", requestedData.payment_method_id, {
                        purpose: 'DID Purchase',
                        triggered_by: 'did_purchase',
                        user_uuid: user_uuid,
                        did_ids: didIds.join(','),
                        company_uuid: company_uuid,
                        cost: Number(requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount),
                        notification_message: `You've successfully purchased DID${caller_ids.length > 1 ? 's' : ''}: ${caller_ids.join(", ")}.You're all set!`
                    }, company_uuid);
                    if (placeOrder.success) {
                        let paymentResponse = placeOrder.data;
                        let responsePayload = {
                            success: false,
                            message: "",
                            requires_action: false,
                            payment_intent: null
                        };
                        if (paymentResponse.status === "succeeded" || paymentResponse.status === 'requires_action') {
                            responsePayload.success = true;
                            responsePayload.message = "Payment Intent created successfully";
                            responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false;
                            responsePayload.payment_intent = paymentResponse.client_secret;
                            let didProcessObj = {
                                company_uuid,
                                user_uuid,
                                requestedData
                            };
                            if (paymentResponse.status === "succeeded") {
                                let didResult = yield CommonHelper_1.default.buyDidProcess(didIds, didProcessObj);
                                const createdDidUuids = Array.isArray(didResult === null || didResult === void 0 ? void 0 : didResult.created_dids)
                                    ? didResult.created_dids
                                        .map((did) => { var _a; return String((_a = did === null || did === void 0 ? void 0 : did.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                                        .filter(Boolean)
                                    : [];
                                const resolvedPaymentIntentId = String((_d = (_c = paymentResponse === null || paymentResponse === void 0 ? void 0 : paymentResponse.id) !== null && _c !== void 0 ? _c : paymentResponse === null || paymentResponse === void 0 ? void 0 : paymentResponse.client_secret) !== null && _d !== void 0 ? _d : "").trim().split("_secret_")[0];
                                if (resolvedPaymentIntentId && createdDidUuids.length > 0) {
                                    const metadataPatch = (0, stripeHelper_1.buildMetadataListPatch)("dispute_did_uuids", createdDidUuids);
                                    const metadataUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(resolvedPaymentIntentId, metadataPatch, company_uuid);
                                    if (!metadataUpdate.success) {
                                        console.error(`Failed to save DID dispute metadata for payment intent ${resolvedPaymentIntentId}:`, metadataUpdate.message);
                                    }
                                }
                                if (didResult.success === true) {
                                    successCount++;
                                }
                                // const stripe = new Stripe(stripeSecretKey);
                                // const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(requestedData.payment_method_id);
                                // await Billing.create({
                                //   bill_no: await CommonHelper.generateUniqueTimeString(),
                                //   user_uuid: user_uuid,
                                //   company_uuid: company_uuid,
                                //   type: 'Account Refill',
                                //   mode: 'Credit Card',
                                //   desc: `DID Purchase`,
                                //   amount: requestedData?.amount,
                                //   total_amount: requestedData?.amount,
                                //   payment_method_id: requestedData.payment_method_id,
                                //   paid_date: new Date(moment().format("YYYY-MM-DD")),
                                //   last_four_digit: paymentMethodDetail.card.last4,
                                //   brand: paymentMethodDetail.card.brand,
                                //   status: 'completed',
                                //   total_license: 0
                                // });
                            }
                            else {
                                responsePayload.didProcessObj = didProcessObj;
                                successCount++;
                            }
                            // Process after all operations
                            if (successCount > 0 && errorCount === 0) {
                                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, responsePayload);
                            }
                            else if (errorCount > 0) {
                                const addCost = 0.0;
                                const companyAmount = yield Company_1.default.findOne({
                                    where: { uuid: company_uuid },
                                    attributes: ["amount"],
                                });
                                yield Company_1.default.update({ amount: ((_e = companyAmount === null || companyAmount === void 0 ? void 0 : companyAmount.amount) !== null && _e !== void 0 ? _e : 0) + addCost }, { where: { uuid: company_uuid } });
                                if (successCount > 0) {
                                    return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                                        errorCount,
                                        errorMessage,
                                        successCount,
                                    });
                                }
                                else {
                                    return _super.sendError.call(this, res, "Unable to create order", {
                                        errorMessage,
                                        successCount,
                                    });
                                }
                            }
                        }
                        else {
                            return _super.sendError.call(this, res, ((_f = paymentResponse.last_payment_error) === null || _f === void 0 ? void 0 : _f.message) || userResponse_1.default.PAYMENT_FAILURE);
                        }
                    }
                    else {
                        return _super.sendError.call(this, res, (_g = placeOrder === null || placeOrder === void 0 ? void 0 : placeOrder.message) !== null && _g !== void 0 ? _g : userResponse_1.default.PAYMENT_FAILURE);
                    }
                    // } else {
                    //   return super.sendError(res, USER.PRICE_MISMATCH);
                    // }
                }
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    buyFreeVirtualNumber(data) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            let responseObj = {};
            let company_uuid = data.company_uuid;
            let didIds = data.didIds;
            let user_uuid = data.user_uuid;
            const getCompanyDetails = yield Company_1.default.findOne({
                where: { uuid: company_uuid },
                attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
            });
            if ((didIds === null || didIds === void 0 ? void 0 : didIds.length) > 0 && getCompanyDetails) {
                for (const currentDidId of didIds) {
                    try {
                        // Check availability
                        const findValue = yield (0, didHelper_1.findDID)(currentDidId);
                        // Place order
                        const orderValue = yield (0, didHelper_1.placeDidOrder)(findValue.id, findValue.sku);
                        yield (0, commonUtils_1.sleep)(1000);
                        if ((_a = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _a === void 0 ? void 0 : _a.id) {
                            const responseDidFilter = yield (0, didHelper_1.callDidwwGetRequest)(`?filter[order.id]=${(_b = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _b === void 0 ? void 0 : _b.id}`);
                            const didUniqueId = (_d = (_c = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.id;
                            const didNumber = (_f = (_e = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.attributes.number;
                            if (!didNumber) {
                                // return "We're unable to process the purchase for this DID number"
                                responseObj = {
                                    success: false,
                                    message: "We're unable to process the purchase for this DID number",
                                };
                            }
                            const addTrunkValue = yield (0, didHelper_1.addTrunk)(didUniqueId);
                        }
                        responseObj = {
                            success: true,
                            message: globalResponse_1.default.SUCCESS,
                            data: findValue,
                        };
                        return responseObj;
                    }
                    catch (error) {
                        responseObj = {
                            success: true,
                            message: error === null || error === void 0 ? void 0 : error.message,
                        };
                        return responseObj;
                    }
                }
            }
        });
    }
    AvailableSingleDid(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { did_id } = req.query;
            const response = yield (0, didHelper_1.findDID)(did_id !== null && did_id !== void 0 ? did_id : "");
            if (response) {
            }
        });
    }
    AvailableDidNumbers(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { needs_registration, country_id, city_id, region_id, prefix_id = null, number_contains = null, group_id = null } = req.query;
            const params = {};
            if (group_id) {
                params["filter[did_group.id]"] = group_id;
            }
            if (country_id) {
                params["filter[country.id]"] = country_id;
            }
            if (city_id) {
                params["filter[city.id]"] = city_id;
            }
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            if (prefix_id) {
                params["filter[nanpa_prefix.id]"] = prefix_id;
            }
            if (needs_registration) {
                params["filter[did_group.needs_registration]"] = needs_registration === "Y";
            }
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}available_dids`, {
                headers: didHelper_1.WW_HEADER,
                params,
            });
            const information = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: information });
        });
    }
    deleteDIDNumber(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            let { did_number } = req.params;
            if (did_number) {
                did_number = did_number.replace(/\D/g, "");
                /*MCM_FAX_RELEASE_V1*/
                /* Whose number is it? Nothing here asked: anybody signed in
                   could have any company's number terminated at the carrier
                   by naming it. It is looked up on the caller's own account
                   first, in both forms a number is stored in, and a number
                   that is not theirs is answered like one that does not
                   exist - before any carrier is called. */
                const releaseCompany = String((req.auth && req.auth.company_uuid) || "").trim();
                const releaseForms = faxSettlement.storedNumberForms(did_number);
                const ownedNumber = releaseCompany && releaseForms.length
                    ? yield DIDNumber_1.default.findOne({
                        where: { company_uuid: releaseCompany, did_number: releaseForms, deleted_at: null },
                        attributes: ["uuid", "did_number", "is_fax_enabled"],
                    })
                    : null;
                if (!ownedNumber) {
                    return _super.sendError.call(this, res, faxSettlement.NUMBER_NOT_ON_ACCOUNT, null, 404);
                }
                /* A fax number is not at the voice carrier, so asking it could
                   only fail. It gets what every released number gets: out of
                   service now - assignment, routing and caller ID cleared, as
                   the 30-day release in DidwwControllerOwn does - restorable
                   from Numbers > Released for 30 days, and given back to
                   Telnyx by the nightly job after that. No carrier is called
                   here. Only this one row, on this one account. */
                /*MCM_NUMBERS_ROUND3_V1*/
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
            }
            return _super.sendError.call(this, res, "Invalid request");
        });
    }
}
exports.default = DidwwController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
