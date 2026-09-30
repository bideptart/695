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
const TenantApiService_1 = require("../../services/TenantApiService");
class TenantCallHandlingController extends BaseController_1.default {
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
            const { db_name } = req.auth;
            const body = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "call-handling/template/listing", // Tenant API endpoint
                "POST", body, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, db_name, uuid: user_uuid } = req.auth;
            const { uuid = null } = req.params;
            const body = req.body;
            body.forward_call_actions = JSON.stringify(body.forward_call_actions);
            if (uuid) {
                body.uuid = uuid;
            }
            body.created_by = user_uuid;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "call-handling/template/upsert", // Tenant API endpoint
                "POST", body, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const { uuid } = req.params;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `call-handling/template/delete/${uuid}`, // Tenant API endpoint
                "DELETE", {}, req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const { uuid } = req.params;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `call-handling/template/info/${uuid}`, // Tenant API endpoint
                "GET", {}, req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
}
exports.default = TenantCallHandlingController;
