"use strict";
/* Proxies for the company settings endpoints in tenant-api.
 *
 * Same shape as TenantUserTemplateController: the caller's auth record supplies the
 * tenant database name and the identity headers, the body goes through untouched,
 * and the tenant service's reply is handed straight back. Reached by the browser as
 * `/api/tenant/user/company-settings/{list|get|save|history|policy}`.
 *
 * One difference. TenantApiService turns any non-200 reply into a TenantApiError
 * that keeps the status and message but drops the body, and a refused save (409)
 * needs its body: it carries the row somebody else saved, which is what the screen
 * shows the admin so they can decide. So on a 409 this asks tenant-api for the
 * current row and returns it alongside the message.
 */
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
const TenantApiService_1 = require("../../services/TenantApiService");
const BASE = "user/company-settings";
const passThrough = (req, res, endpoint, body) => __awaiter(void 0, void 0, void 0, function* () {
    const { db_name } = req.auth;
    try {
        const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/${endpoint}`, "POST", body, req === null || req === void 0 ? void 0 : req.auth);
        return res.status(200).json(tenantApiResponse.data);
    }
    catch (error) {
        if (error instanceof TenantApiService_1.TenantApiError) {
            return res.status(error.statusCode).json({
                message: error.message,
                service: error === null || error === void 0 ? void 0 : error.service,
            });
        }
        return res.status(500).json({ message: "Something went wrong" });
    }
});
class TenantCompanySettingsController extends BaseController_1.default {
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
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "list", req.body || {});
        });
    }
    get(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "get", req.body || {});
        });
    }
    history(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "history", req.body || {});
        });
    }
    policy(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "policy", {});
        });
    }
    save(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { db_name } = req.auth;
            const body = req.body || {};
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/save`, "POST", body, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    let current = null;
                    if (error.statusCode === 409 && (body === null || body === void 0 ? void 0 : body.section)) {
                        try {
                            const currentResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/get`, "POST", { section: body.section }, req === null || req === void 0 ? void 0 : req.auth);
                            current = (_c = (_b = (_a = currentResponse === null || currentResponse === void 0 ? void 0 : currentResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) !== null && _c !== void 0 ? _c : null;
                        }
                        catch (readError) {
                            current = null;
                        }
                    }
                    return res.status(error.statusCode).json(Object.assign({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service }, (error.statusCode === 409 ? { conflict: true, current } : {})));
                }
                return res.status(500).json({ message: "Something went wrong" });
            }
        });
    }
}
exports.default = TenantCompanySettingsController;
