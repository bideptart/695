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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelnyxService = void 0;
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const commonUtils_1 = require("../utils/commonUtils");
const telnyx_1 = __importDefault(require("telnyx"));
class TelnyxSearchError extends Error {
    constructor(status, message) {
        super(message);
        this.name = "TelnyxSearchError";
        this.status = status;
    }
}
class TelnyxService {
    static reserveFaxDidNumber(didNumber, company_uuid, user_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(company_uuid);
                const apiKey = String((_a = telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_api_key) !== null && _a !== void 0 ? _a : "").trim();
                if (!apiKey) {
                    throw new TelnyxSearchError(422, "Fax configuration not found for company.");
                }
                const client = new telnyx_1.default({ apiKey });
                const reservation = yield client.numberReservations.create({
                    phone_numbers: [{ phone_number: didNumber }],
                    customer_reference: user_uuid,
                });
                if (!((_b = reservation === null || reservation === void 0 ? void 0 : reservation.data) === null || _b === void 0 ? void 0 : _b.id)) {
                    throw new TelnyxSearchError(502, "Service did not return a reservation id.");
                }
                return reservation.data;
            }
            catch (error) {
                if (error instanceof TelnyxSearchError) {
                    throw error;
                }
                const providerError = ((_d = (_c = error === null || error === void 0 ? void 0 : error.raw) === null || _c === void 0 ? void 0 : _c.errors) === null || _d === void 0 ? void 0 : _d[0]) || ((_e = error === null || error === void 0 ? void 0 : error.rawErrors) === null || _e === void 0 ? void 0 : _e[0]) || ((_f = error === null || error === void 0 ? void 0 : error.errors) === null || _f === void 0 ? void 0 : _f[0]);
                const status = this.getProviderStatusCode(error) || 502;
                throw new TelnyxSearchError(status, (providerError === null || providerError === void 0 ? void 0 : providerError.detail) || "Service reservation failed.");
            }
        });
    }
    static availableDidNumbers(requestData, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(company_uuid);
                const telnyxApiKey = String((_a = telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_api_key) !== null && _a !== void 0 ? _a : "").trim();
                if (!telnyxApiKey) {
                    throw new TelnyxSearchError(422, "Service configuration error. Please contact support.");
                }
                const client = new telnyx_1.default({ apiKey: telnyxApiKey });
                const didFilter = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.did_filter_type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
                const filters = {
                    country_code: String(requestData.country_code).trim().toUpperCase(),
                    phone_number_type: String(requestData.number_type).trim().toLowerCase(),
                    best_effort: true,
                    exclude_held_numbers: true,
                    quickship: true,
                    reservable: true,
                    limit: 20,
                    features: didFilter === "fax" ? ["fax"] : ["sms", "mms", "voice", "emergency"],
                };
                if (requestData.locality) {
                    filters.locality = requestData.locality;
                }
                if (requestData.administrative_area && requestData.rate_center) {
                    filters.administrative_area = requestData.administrative_area;
                    filters.rate_center = requestData.rate_center;
                }
                if (requestData.national_destination_code) {
                    filters.national_destination_code = requestData.national_destination_code;
                }
                if (requestData.state) {
                    filters.administrative_area = requestData.state;
                }
                let response;
                try {
                    response = yield this.listAvailablePhoneNumbersWithRetry(client, filters);
                }
                catch (searchError) {
                    const hasDetailedLocationFilters = Boolean(requestData.locality
                        || requestData.national_destination_code
                        || (requestData.administrative_area && requestData.rate_center));
                    if (!hasDetailedLocationFilters || !this.isRetryableAvailableNumberSearchError(searchError)) {
                        throw searchError;
                    }
                    const relaxedFilters = Object.assign({}, filters);
                    delete relaxedFilters.locality;
                    delete relaxedFilters.national_destination_code;
                    delete relaxedFilters.rate_center;
                    delete relaxedFilters.administrative_area;
                    if (requestData.state) {
                        relaxedFilters.administrative_area = requestData.state;
                    }
                    response = yield this.listAvailablePhoneNumbersWithRetry(client, relaxedFilters);
                }
                if (!Array.isArray(response === null || response === void 0 ? void 0 : response.data)) {
                    return [];
                }
                return response.data.map((_a) => {
                    var _b;
                    var { cost_information } = _a, rest = __rest(_a, ["cost_information"]);
                    return (Object.assign(Object.assign({}, rest), { features: ((_b = rest.features) !== null && _b !== void 0 ? _b : [])
                            .map((feature) => typeof feature === "string" ? feature : feature === null || feature === void 0 ? void 0 : feature.name)
                            .filter(Boolean)
                            .filter((name) => didFilter === "fax" ? name === "fax" : name !== "fax") }));
                });
            }
            catch (error) {
                throw this.toSearchError(error);
            }
        });
    }
    static buyFaxDidNumber(requestData, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(company_uuid);
            const apiKey = String((_a = telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_api_key) !== null && _a !== void 0 ? _a : "").trim();
            const connectionId = String((_b = telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_fax_connection_id) !== null && _b !== void 0 ? _b : "").trim();
            if (!apiKey || !connectionId) {
                throw new TelnyxSearchError(422, "Fax configuration not found for company.");
            }
            const client = new telnyx_1.default({ apiKey });
            const reservationId = String((_c = requestData.reservation_id) !== null && _c !== void 0 ? _c : "").trim();
            if (reservationId) {
                const reservationResponse = yield client.numberReservations.retrieve(reservationId);
                const reservation = reservationResponse === null || reservationResponse === void 0 ? void 0 : reservationResponse.data;
                const reservedNumber = (_d = reservation === null || reservation === void 0 ? void 0 : reservation.phone_numbers) === null || _d === void 0 ? void 0 : _d.find((item) => (item === null || item === void 0 ? void 0 : item.phone_number) === requestData.did_number);
                const expiresAt = Date.parse(String((_e = reservedNumber === null || reservedNumber === void 0 ? void 0 : reservedNumber.expired_at) !== null && _e !== void 0 ? _e : ""));
                const inactiveStatuses = ["expired", "failed", "released", "unavailable", "canceled", "cancelled"];
                const status = String((_g = (_f = reservedNumber === null || reservedNumber === void 0 ? void 0 : reservedNumber.status) !== null && _f !== void 0 ? _f : reservation === null || reservation === void 0 ? void 0 : reservation.status) !== null && _g !== void 0 ? _g : "").toLowerCase();
                if (!(reservation === null || reservation === void 0 ? void 0 : reservation.id) || !reservedNumber || inactiveStatuses.includes(status) || (Number.isFinite(expiresAt) && expiresAt <= Date.now())) {
                    throw new TelnyxSearchError(410, "The reserved number is no longer available. Please reserve it again.");
                }
            }
            const order = yield client.numberOrders.create({
                phone_numbers: [{ phone_number: requestData.did_number }],
                connection_id: connectionId,
                customer_reference: `company_uuid_${company_uuid}`,
            });
            if (!((_h = order === null || order === void 0 ? void 0 : order.data) === null || _h === void 0 ? void 0 : _h.id)) {
                throw new TelnyxSearchError(502, "Fax did not return an order id.");
            }
            return order.data;
        });
    }
    static releaseFaxDidNumber(phoneNumberId, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(company_uuid);
            const apiKey = String((_a = telnyxDetails === null || telnyxDetails === void 0 ? void 0 : telnyxDetails.telnyx_api_key) !== null && _a !== void 0 ? _a : "").trim();
            const resolvedPhoneNumberId = String(phoneNumberId !== null && phoneNumberId !== void 0 ? phoneNumberId : "").trim();
            if (!apiKey || !resolvedPhoneNumberId) {
                return;
            }
            const client = new telnyx_1.default({ apiKey });
            yield client.phoneNumbers.delete(resolvedPhoneNumberId);
        });
    }
    static extractTelnyxErrorCode(error) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        const firstProviderError = ((_a = error === null || error === void 0 ? void 0 : error.rawErrors) === null || _a === void 0 ? void 0 : _a[0]) || ((_b = error === null || error === void 0 ? void 0 : error.errors) === null || _b === void 0 ? void 0 : _b[0]) || ((_e = (_d = (_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.errors) === null || _e === void 0 ? void 0 : _e[0]) || null;
        const rawMessage = String((_f = error === null || error === void 0 ? void 0 : error.message) !== null && _f !== void 0 ? _f : "").trim();
        const serializedError = String((_g = error === null || error === void 0 ? void 0 : error.raw) !== null && _g !== void 0 ? _g : "").trim();
        const hasProviderCode = `${rawMessage} ${serializedError}`.includes("10007");
        return String((_j = (_h = firstProviderError === null || firstProviderError === void 0 ? void 0 : firstProviderError.code) !== null && _h !== void 0 ? _h : error === null || error === void 0 ? void 0 : error.code) !== null && _j !== void 0 ? _j : (hasProviderCode ? "10007" : "")).trim() || undefined;
    }
    static getProviderStatusCode(error) {
        var _a, _b, _c, _d;
        return Number((_d = (_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.statusCode) !== null && _c !== void 0 ? _c : error === null || error === void 0 ? void 0 : error.status) !== null && _d !== void 0 ? _d : 0);
    }
    static isRetryableAvailableNumberSearchError(error) {
        var _a;
        const statusCode = this.getProviderStatusCode(error);
        const providerErrorCode = this.extractTelnyxErrorCode(error);
        const networkCode = String((_a = error === null || error === void 0 ? void 0 : error.code) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
        const retryableNetworkCodes = new Set([
            "ENOTFOUND",
            "ETIMEDOUT",
            "ECONNREFUSED",
            "ECONNRESET",
            "EAI_AGAIN",
        ]);
        return providerErrorCode === "10007" || statusCode === 429 || statusCode >= 500 || retryableNetworkCodes.has(networkCode);
    }
    static listAvailablePhoneNumbersWithRetry(client, filters) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            let lastError = null;
            for (let attempt = 1; attempt <= this.AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS; attempt++) {
                try {
                    return yield client.availablePhoneNumbers.list({
                        filter: filters,
                    });
                }
                catch (error) {
                    console.error("Telnyx available-number search failed:", {
                        type: (_b = (_a = error === null || error === void 0 ? void 0 : error.rawType) !== null && _a !== void 0 ? _a : error === null || error === void 0 ? void 0 : error.type) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.name,
                        status: this.getProviderStatusCode(error),
                        code: this.extractTelnyxErrorCode(error),
                        message: String((_c = error === null || error === void 0 ? void 0 : error.message) !== null && _c !== void 0 ? _c : "").trim(),
                        provider_errors: (_g = (_d = error === null || error === void 0 ? void 0 : error.rawErrors) !== null && _d !== void 0 ? _d : (_f = (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.errors) !== null && _g !== void 0 ? _g : null,
                    });
                    lastError = error;
                    if (!this.isRetryableAvailableNumberSearchError(error)
                        || attempt === this.AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS) {
                        break;
                    }
                    const retryDelay = Math.min(this.AVAILABLE_NUMBER_SEARCH_RETRY_BASE_DELAY_MS * Math.pow(2, Math.max(attempt - 1, 0)), this.AVAILABLE_NUMBER_SEARCH_RETRY_MAX_DELAY_MS);
                    yield (0, commonUtils_1.sleep)(retryDelay);
                }
            }
            throw lastError;
        });
    }
    static toSearchError(error) {
        var _a, _b, _c, _d;
        if (error instanceof TelnyxSearchError) {
            return error;
        }
        const telnyxErrorType = String((_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.rawType) !== null && _a !== void 0 ? _a : error === null || error === void 0 ? void 0 : error.type) !== null && _b !== void 0 ? _b : error === null || error === void 0 ? void 0 : error.name) !== null && _c !== void 0 ? _c : "");
        const providerErrorCode = this.extractTelnyxErrorCode(error);
        const networkCode = String((_d = error === null || error === void 0 ? void 0 : error.code) !== null && _d !== void 0 ? _d : "").toUpperCase();
        let statusCode = this.getProviderStatusCode(error) || 500;
        let message = "An unexpected error occurred. Please try again.";
        if (["AuthenticationError", "TelnyxAuthenticationError"].includes(telnyxErrorType) || statusCode === 401 || statusCode === 403) {
            message = "Service configuration error. Please contact support.";
            statusCode = statusCode === 403 ? 403 : 422;
        }
        else if (telnyxErrorType === "RateLimitError" || statusCode === 429) {
            message = "The system is busy. Please try your search again in a moment.";
            statusCode = 429;
        }
        else if (["ENOTFOUND", "ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "EAI_AGAIN"].includes(networkCode)) {
            message = "Connection to provider lost. Please try again later.";
            statusCode = 503;
        }
        else if (providerErrorCode === "10007" || statusCode >= 500) {
            message = "Number search service is temporarily unavailable. Please try again shortly.";
            statusCode = 503;
        }
        else if (telnyxErrorType === "InvalidRequestError" || statusCode === 400 || statusCode === 422) {
            message = "Invalid search criteria. Please check your filters.";
            statusCode = statusCode === 400 ? 400 : 422;
        }
        return new TelnyxSearchError(statusCode, message);
    }
}
exports.TelnyxService = TelnyxService;
TelnyxService.AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS = 3;
TelnyxService.AVAILABLE_NUMBER_SEARCH_RETRY_BASE_DELAY_MS = 400;
TelnyxService.AVAILABLE_NUMBER_SEARCH_RETRY_MAX_DELAY_MS = 1600;
