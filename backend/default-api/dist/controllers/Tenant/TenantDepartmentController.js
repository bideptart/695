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
const SmsController_1 = require("../SmsController");
const database_1 = require("../../config/database");
class TenantDepartmentController extends BaseController_1.default {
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
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/listing", // Tenant API endpoint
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
            var _a;
            const { db_name, uuid: user_uuid, domain, extension, first_name, last_name, company_uuid } = req.auth;
            const { uuid = null } = req.params;
            const body = req.body;
            body.members = JSON.stringify(body.members);
            body.manager = JSON.stringify(body.manager);
            if (uuid) {
                body.uuid = uuid;
            }
            body.created_by = user_uuid;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/upsert", // Tenant API endpoint
                "POST", body, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                if ((_a = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _a === void 0 ? void 0 : _a.success) { //New department case
                    let notificationMessage;
                    if (uuid) {
                        notificationMessage = `Your membership in the department ${body.name} has been updated by ${first_name} ${last_name}. Please review the changes, as they may impact your responsibilities within the department.`;
                    }
                    else {
                        notificationMessage = `You've been added to the department ${body.name} created by ${first_name} ${last_name}. Calls and tasks for this department may now be routed to you.`;
                    }
                    let members = JSON.parse(body.members);
                    for (let member of members) {
                        let notificationPayloadData = {
                            type: 'department_create',
                            email_notification: null,
                            socket_notification: {
                                data: {
                                    domain: domain,
                                    extension: member === null || member === void 0 ? void 0 : member.value,
                                    type: 'department_create',
                                    from: 'INTERNAL',
                                    time: new Date(),
                                    description: notificationMessage
                                }
                            },
                            sms_notification: null
                        };
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, member === null || member === void 0 ? void 0 : member.email, null, req, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null);
                    }
                }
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
            const { db_name, company_uuid } = req.auth;
            const { uuid } = req.params;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/delete/${uuid}`, // Tenant API endpoint
                "DELETE", {}, req === null || req === void 0 ? void 0 : req.auth);
                yield database_1.sequelize.query(`
                    UPDATE did_numbers
                    SET forward_call_actions = NULL
                    WHERE deleted_at IS NULL
                      AND company_uuid = :companyUuid
                      AND forward_call_actions IS NOT NULL
                      AND JSON_VALID(forward_call_actions)
                      AND (
                        JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) = :departmentUuid
                        OR JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) = :departmentUuid
                      )
                `, {
                    replacements: {
                        companyUuid: company_uuid,
                        departmentUuid: uuid,
                    },
                });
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
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/info/${uuid}`, // Tenant API endpoint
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
    roleBasedDepartment(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const body = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/role-based-list", // Tenant API endpoint
                "GET", body, // Data if it's a POST request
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
}
exports.default = TenantDepartmentController;
