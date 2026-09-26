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
exports.OtpCountryService = void 0;
const Country_1 = __importDefault(require("../models/Country"));
const SecurityAlertApiService_1 = require("../services/SecurityAlertApiService");
let otpCountryBootstrapPromise = null;
let otpCountryBootstrapCompleted = false;
const createServiceError = (message, statusCode = 422) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};
const normalizeOtpCountry = (value) => {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim().toUpperCase();
    if (!trimmed) {
        return null;
    }
    return trimmed === "UK" ? "GB" : trimmed;
};
class OtpCountryService {
    static normalizeCountry(...values) {
        for (const value of values) {
            const normalizedValue = normalizeOtpCountry(value);
            if (normalizedValue) {
                return normalizedValue;
            }
        }
        return null;
    }
    static ensureSeeded() {
        return __awaiter(this, arguments, void 0, function* (force = false) {
            if (otpCountryBootstrapCompleted && !force) {
                return true;
            }
            if (otpCountryBootstrapPromise && !force) {
                return otpCountryBootstrapPromise;
            }
            otpCountryBootstrapPromise = (() => __awaiter(this, void 0, void 0, function* () {
                try {
                    const countries = yield Country_1.default.findAll({
                        attributes: [
                            "id",
                            "countrycode",
                            "alpha2code",
                            "countryprefix",
                            "currency",
                            "countryname",
                        ],
                        order: [["countryname", "ASC"]],
                        raw: true,
                    });
                    if (!(countries === null || countries === void 0 ? void 0 : countries.length)) {
                        throw createServiceError("No countries found for OTP bootstrap");
                    }
                    const result = yield SecurityAlertApiService_1.SecurityAlertApiService.bootstrapOtpCountries({
                        countries: countries.map((country) => ({
                            source_id: country === null || country === void 0 ? void 0 : country.id,
                            countrycode: (country === null || country === void 0 ? void 0 : country.countrycode) || null,
                            alpha2code: (country === null || country === void 0 ? void 0 : country.alpha2code) || null,
                            countryprefix: (country === null || country === void 0 ? void 0 : country.countryprefix) || null,
                            currency: (country === null || country === void 0 ? void 0 : country.currency) || null,
                            countryname: (country === null || country === void 0 ? void 0 : country.countryname) || null,
                        })),
                    });
                    otpCountryBootstrapCompleted = true;
                    return result;
                }
                catch (error) {
                    otpCountryBootstrapCompleted = false;
                    throw error;
                }
                finally {
                    otpCountryBootstrapPromise = null;
                }
            }))();
            return otpCountryBootstrapPromise;
        });
    }
    static listCountries() {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.ensureSeeded();
            return SecurityAlertApiService_1.SecurityAlertApiService.listOtpCountries();
        });
    }
    static saveCountries(requestData, actorUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.ensureSeeded();
            return SecurityAlertApiService_1.SecurityAlertApiService.saveOtpCountries(Object.assign(Object.assign({}, requestData), { actor_uuid: actorUuid || null }));
        });
    }
    static checkCountry(country) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedCountry = this.normalizeCountry(country);
            if (!normalizedCountry) {
                throw createServiceError("Country is required");
            }
            yield this.ensureSeeded();
            return SecurityAlertApiService_1.SecurityAlertApiService.checkOtpCountry({
                country: normalizedCountry,
            });
        });
    }
    static assertCountryAllowed(...values) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedCountry = this.normalizeCountry(...values);
            if (!normalizedCountry) {
                throw createServiceError("Country is required");
            }
            const result = yield this.checkCountry(normalizedCountry);
            if (!(result === null || result === void 0 ? void 0 : result.allowed)) {
                throw createServiceError((result === null || result === void 0 ? void 0 : result.message) || "OTP service is not available for this country");
            }
            return result;
        });
    }
}
exports.OtpCountryService = OtpCountryService;
