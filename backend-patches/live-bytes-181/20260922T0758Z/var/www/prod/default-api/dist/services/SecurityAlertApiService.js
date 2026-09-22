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
exports.SecurityAlertApiService = void 0;
const axios_1 = __importDefault(require("axios"));
class SecurityAlertApiService {
    static getBaseUrl() {
        return String(process.env.SECURITY_ALERT_API_URL || "http://127.0.0.1:3022/api/v1").replace(/\/+$/, "");
    }
    static getHeaders() {
        return {
            "Content-Type": "application/json",
            "x-secure-code": String(process.env.PRIVATE_CALL_SECRET || "").trim(),
        };
    }
    static extractResult(response) {
        var _a, _b, _c, _d, _e;
        return ((_e = (_c = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) !== null && _c !== void 0 ? _c : (_d = response === null || response === void 0 ? void 0 : response.data) === null || _d === void 0 ? void 0 : _d.result) !== null && _e !== void 0 ? _e : response === null || response === void 0 ? void 0 : response.data);
    }
    static request(path, method, data) {
        return __awaiter(this, void 0, void 0, function* () {
            const response = yield (0, axios_1.default)({
                url: `${this.getBaseUrl()}${path}`,
                method,
                data,
                timeout: 15000,
                headers: this.getHeaders(),
            });
            return this.extractResult(response);
        });
    }
    static ingestAlert(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/alerts/ingest", "POST", data);
        });
    }
    static checkActionBlock(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/actions/check", "POST", data);
        });
    }
    static evaluateAction(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/actions/evaluate", "POST", data);
        });
    }
    static evaluateGuard(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/guards/evaluate", "POST", data);
        });
    }
    static bootstrapOtpCountries(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/otp/countries/bootstrap", "POST", data);
        });
    }
    static checkOtpCountry(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/otp/countries/check", "POST", data);
        });
    }
    static validateOtpDestination(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/internal/otp/destination/validate", "POST", data);
        });
    }
    static listAlerts(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/alerts/list", "POST", data);
        });
    }
    static getAlertDetail(uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/admin/alerts/${uuid}`, "GET");
        });
    }
    static getAlertRules() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/alerts/rules", "GET");
        });
    }
    static saveAlertRules(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/alerts/rules", "PUT", data);
        });
    }
    static getAlertRecipients() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/alerts/recipients", "GET");
        });
    }
    static saveAlertRecipients(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/alerts/recipients", "PUT", data);
        });
    }
    static listOtpCountries() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/otp/countries", "GET");
        });
    }
    static saveOtpCountries(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/admin/otp/countries", "PUT", data);
        });
    }
    static acknowledgeAlert(uuid, actorUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/admin/alerts/${uuid}/acknowledge`, "POST", {
                actor_uuid: actorUuid || null,
            });
        });
    }
    static resolveAlert(uuid, actorUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/admin/alerts/${uuid}/resolve`, "POST", {
                actor_uuid: actorUuid || null,
            });
        });
    }
    static releaseAlertBlock(uuid, actorUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/admin/alerts/${uuid}/release-block`, "POST", {
                actor_uuid: actorUuid || null,
            });
        });
    }
}
exports.SecurityAlertApiService = SecurityAlertApiService;
