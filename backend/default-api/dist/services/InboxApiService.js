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
exports.InboxApiService = void 0;
const axios_1 = __importDefault(require("axios"));
/**
 * Thin outbound client for inbox-api's service-to-service tier
 * (Api::Internal::SmppGatewaysController), used by
 * Admin::SmppGatewayController below. admin-portal never calls inbox-api
 * directly -- see the implementation plan's architecture-decision answer
 * (confirmed with the user before this build): admin-portal keeps calling
 * default-api exactly as today (same JWT/adminAuth), and this service is
 * the thin proxy hop that forwards to inbox-api using the same
 * PRIVATE_CALL_SECRET shared-secret convention PrivateCallAuth already
 * enforces on default-api's own /internal routes (see
 * middlewares/PrivateCallAuth.ts) -- so no new secret ever reaches the
 * browser.
 *
 * Modeled on SecurityAlertApiService's shape (base-URL + headers + one
 * `request` helper), but with `Authorization: Bearer <token>` instead of
 * that service's `x-secure-code` header -- inbox-api's
 * InternalServiceAuthenticatable concern (app/controllers/concerns/
 * internal_service_authenticatable.rb) expects the Bearer scheme
 * specifically, matching how Api::Internal::ProvisioningController's
 * pre-existing authenticate_internal! already worked.
 */
class InboxApiService {
    static getBaseUrl() {
        return String(process.env.INBOX_API_URL || "http://localhost:3002").replace(/\/+$/, "");
    }
    static getHeaders() {
        return {
            "Content-Type": "application/json",
            Authorization: `Bearer ${String(process.env.PRIVATE_CALL_SECRET || "").trim()}`,
        };
    }
    static extractData(response) {
        var _a, _b;
        return (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) !== null && _b !== void 0 ? _b : response === null || response === void 0 ? void 0 : response.data;
    }
    static request(path, method, data) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const response = yield (0, axios_1.default)({
                    url: `${this.getBaseUrl()}/api/internal${path}`,
                    method,
                    data,
                    timeout: 15000,
                    headers: this.getHeaders(),
                });
                return this.extractData(response);
            }
            catch (error) {
                // Surface inbox-api's own { success: false, error: { message } }
                // body (or a plain-text/connection failure) as a normal thrown
                // Error -- catchErrors (helpers/responseHelper.ts) turns this
                // into the same 4xx/5xx shape every other admin endpoint returns,
                // using err.statusCode the way it already reads
                // err.statusCode/err.status off any thrown error.
                const message = ((_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.error) === null || _c === void 0 ? void 0 : _c.message) ||
                    ((_e = (_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.message) ||
                    (error === null || error === void 0 ? void 0 : error.message) ||
                    "inbox-api request failed";
                const err = new Error(message);
                err.statusCode = ((_f = error === null || error === void 0 ? void 0 : error.response) === null || _f === void 0 ? void 0 : _f.status) || 502;
                throw err;
            }
        });
    }
    static listGateways() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/smpp_gateways", "GET");
        });
    }
    static getGateway(id) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/smpp_gateways/${id}`, "GET");
        });
    }
    static createGateway(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/smpp_gateways", "POST", data);
        });
    }
    static updateGateway(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/smpp_gateways/${id}`, "PUT", data);
        });
    }
    static deleteGateway(id) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/smpp_gateways/${id}`, "DELETE");
        });
    }
    static testGateway(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/smpp_gateways/test", "POST", data);
        });
    }
    static gatewayStatus() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request("/smpp_gateways/status", "GET");
        });
    }
    // --- SMS compliance (DLT / sender IDs / templates) ---
    static listDltEntities(params) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/dlt_entities${this.toQuery(params)}`, "GET");
        });
    }
    static approveDltEntity(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/dlt_entities/${id}/approve`, "POST", data);
        });
    }
    static rejectDltEntity(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/dlt_entities/${id}/reject`, "POST", data);
        });
    }
    static listSmsSenderIds(params) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_sender_ids${this.toQuery(params)}`, "GET");
        });
    }
    static approveSmsSenderId(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_sender_ids/${id}/approve`, "POST", data);
        });
    }
    static rejectSmsSenderId(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_sender_ids/${id}/reject`, "POST", data);
        });
    }
    static listSmsTemplates(params) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_templates${this.toQuery(params)}`, "GET");
        });
    }
    static approveSmsTemplate(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_templates/${id}/approve`, "POST", data);
        });
    }
    static rejectSmsTemplate(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/sms_templates/${id}/reject`, "POST", data);
        });
    }
    // --- RCS sender compliance (rcs-sender-super-admin-only.md) ---
    // Same shape as the three above; approve is the one that does real
    // work on inbox-api's side (calls Infobip), this hop doesn't need to
    // know that -- it's still just a POST/response passthrough.
    static listRcsSenders(params) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/rcs_senders${this.toQuery(params)}`, "GET");
        });
    }
    static approveRcsSender(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/rcs_senders/${id}/approve`, "POST", data);
        });
    }
    static rejectRcsSender(id, data) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.request(`/rcs_senders/${id}/reject`, "POST", data);
        });
    }
    /** Raw document bytes from inbox-api (ActiveStorage). */
    static downloadDltDocument(entityId_1, documentId_1) {
        return __awaiter(this, arguments, void 0, function* (entityId, documentId, disposition = "inline") {
            var _a, _b, _c, _d;
            try {
                const response = yield (0, axios_1.default)({
                    url: `${this.getBaseUrl()}/api/internal/dlt_entities/${entityId}/documents/${documentId}`,
                    method: "GET",
                    params: { disposition },
                    responseType: "arraybuffer",
                    timeout: 60000,
                    headers: this.getHeaders(),
                });
                const contentType = String(response.headers["content-type"] || "application/octet-stream").split(";")[0];
                const dispositionHeader = String(response.headers["content-disposition"] || "");
                const match = dispositionHeader.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i);
                const filename = match ? decodeURIComponent(match[1]) : `document-${documentId}`;
                return { data: response.data, contentType, filename };
            }
            catch (error) {
                const message = ((_c = (_b = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.error) === null || _c === void 0 ? void 0 : _c.message) ||
                    (error === null || error === void 0 ? void 0 : error.message) ||
                    "inbox-api document download failed";
                const err = new Error(typeof message === "string" ? message : "inbox-api document download failed");
                err.statusCode = ((_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.status) || 502;
                throw err;
            }
        });
    }
    static toQuery(params) {
        if (!params)
            return "";
        const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
        if (!entries.length)
            return "";
        return `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}`;
    }
}
exports.InboxApiService = InboxApiService;
