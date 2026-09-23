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
const Company_1 = __importDefault(require("../../models/Company"));
const tenantHelper_1 = require("../../helpers/tenantHelper");
const TenantApiService_1 = require("../../services/TenantApiService");
const MediaApiService_1 = require("../../services/MediaApiService");
const DidController_1 = __importDefault(require("../DID/DidController"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const User_1 = __importDefault(require("../../models/User"));
const Role_1 = __importDefault(require("../../models/Role"));
const RoleFeature_1 = __importDefault(require("../../models/RoleFeature"));
const CustomRole_1 = __importDefault(require("../../models/CustomRole"));
const database_1 = require("../../config/database");
const request_1 = require("../../utils/request");
const sequelize_1 = require("sequelize");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const crypto_1 = require("crypto");
const commonUtils_1 = require("../../utils/commonUtils");
const QueueModel_1 = __importDefault(require("../../models/QueueModel"));
const QueueAgentModel_1 = __importDefault(require("../../models/QueueAgentModel"));
const queueTargets_1 = require("../../helpers/queueTargets");
const AzureTtsVoice_1 = __importDefault(require("../../models/AzureTtsVoice"));
const axios_1 = __importDefault(require("axios"));
const azureTtsHelper_1 = require("../../helpers/azureTtsHelper");
const inputSecurity_1 = require("../../utils/inputSecurity");
class TenantController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.callHistory = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-history", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.localCallList = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            const getUserPlan = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                },
                attributes: ['plan_uuid']
            });
            // let userDetail: any = await User.findOne({
            //     where: {
            //         uuid: req?.auth?.uuid
            //     },
            //     attributes: ['first_name', 'last_name', 'role_uuid'],
            //     include: [
            //         {
            //             model: Role,
            //             as: "role_data",
            //             required: false,
            //             include: [
            //                 {
            //                     model: RoleFeature,
            //                     as: "plan_role_feature",
            //                     where: {
            //                         plan_uuid: getUserPlan?.plan_uuid
            //                     },
            //                     attributes: ["permission"]
            //                 },
            //             ],
            //             attributes: ["name", "description"],
            //         },
            //         {
            //             model: CustomRole,
            //             as: "custom_role_data",
            //             required: false,
            //             attributes: ["name", "permission", "description"],
            //         },
            //     ],
            //     raw: true
            // });
            const userDetail = yield User_1.default.findOne({
                where: {
                    uuid: (_b = req === null || req === void 0 ? void 0 : req.auth) === null || _b === void 0 ? void 0 : _b.uuid
                },
                attributes: ["first_name", "last_name", "role_uuid"],
                include: [
                    {
                        model: Role_1.default,
                        as: "role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                    {
                        model: CustomRole_1.default,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                ],
                raw: true,
            });
            let permission = ((_c = userDetail['custom_role_data.permission']) !== null && _c !== void 0 ? _c : userDetail['role_data.plan_role_feature.permission']);
            callListRequest.permission = permission;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/local-call-list", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                yield this.appendCallDisplayNames(tenantApiResponse, company_uuid);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callList = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            const getUserPlan = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                },
                attributes: ['plan_uuid']
            });
            // let userDetail: any = await User.findOne({
            //     where: {
            //         uuid: req?.auth?.uuid
            //     },
            //     attributes: ['first_name', 'last_name', 'role_uuid'],
            //     include: [{
            //         model: Role,
            //         as: "role_data",
            //         required: false,
            //         include: [{
            //             model: RoleFeature,
            //             as: "plan_role_feature",
            //             where: {
            //                 plan_uuid: getUserPlan?.plan_uuid
            //             },
            //             attributes: ["permission"]
            //         },],
            //         attributes: ["name", "description"],
            //     },
            //     {
            //         model: CustomRole,
            //         as: "custom_role_data",
            //         required: false,
            //         attributes: ["name", "permission", "description"]
            //     },
            //     ],
            //     raw: true
            // });
            const userDetail = yield User_1.default.findOne({
                where: {
                    uuid: (_b = req === null || req === void 0 ? void 0 : req.auth) === null || _b === void 0 ? void 0 : _b.uuid
                },
                attributes: ["first_name", "last_name", "role_uuid"],
                include: [
                    {
                        model: Role_1.default,
                        as: "role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                    {
                        model: CustomRole_1.default,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                ],
                raw: true,
            });
            let permission = ((_c = userDetail['custom_role_data.permission']) !== null && _c !== void 0 ? _c : userDetail['role_data.permission']);
            callListRequest.permission = permission;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-list", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                yield this.appendCallDisplayNames(tenantApiResponse, company_uuid);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.phoneCallList = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            const getUserPlan = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                },
                attributes: ['plan_uuid']
            });
            const userDetail = yield User_1.default.findOne({
                where: {
                    uuid: (_b = req === null || req === void 0 ? void 0 : req.auth) === null || _b === void 0 ? void 0 : _b.uuid
                },
                attributes: ["first_name", "last_name", "role_uuid"],
                include: [
                    {
                        model: Role_1.default,
                        as: "role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                    {
                        model: CustomRole_1.default,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                ],
                raw: true,
            });
            let permission = ((_c = userDetail['custom_role_data.permission']) !== null && _c !== void 0 ? _c : userDetail['role_data.permission']);
            callListRequest.permission = permission;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/phone-call-list", "POST", callListRequest, req === null || req === void 0 ? void 0 : req.auth);
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callAnalytics = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const requestData = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-analytics", "POST", requestData, req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.inboundCalls = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/inbound-calls", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                yield this.appendCallDisplayNames(tenantApiResponse, company_uuid);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callVolume = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-volume", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.reportAgents = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            let callListRequest = req.body;
            let userData = req.auth;
            /* Two ways to ask. The Reports > Agents page sends no extensions and
               gets the company's AGENT-role people, a page at a time. A campaign's
               Agents tab names the extensions of its members - who are often
               admins or sub-admins, not AGENT-role - and until now those were
               thrown away and replaced by the first page of agents, so the tab
               showed 0 calls for a person who had made two. Named extensions are
               looked up in this company whatever their role, and the call figures
               come back flat on the row as well as under `stats`. */
            const requestedExtensions = this.reportExtensionsFrom(callListRequest);
            const agentsData = requestedExtensions.length
                ? yield this.usersByExtension(requestedExtensions, userData)
                : yield this.invitedAgentReportList(callListRequest, userData);
            const extensions = agentsData.rows.map((u) => { var _a; return u.extension || ((_a = u.dataValues) === null || _a === void 0 ? void 0 : _a.extension); }).filter(Boolean);
            callListRequest = Object.assign(Object.assign({}, callListRequest), { extensions: extensions });
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/agents", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                const rowsData = tenantApiResponse.data;
                const tenantResult = ((_b = rowsData === null || rowsData === void 0 ? void 0 : rowsData.data) === null || _b === void 0 ? void 0 : _b.result) || {};
                let agents = [];
                let tenantRows = (tenantResult === null || tenantResult === void 0 ? void 0 : tenantResult.rows) || [];
                for (let data of agentsData.rows) {
                    agents.push(data.dataValues);
                }
                const mergedRows = agents.map((agent) => {
                    const tenantRow = tenantRows.find((r) => String(r.extension) === String(agent.extension));
                    /* Named extensions: the figures sit on the row itself too,
                       which is what the campaign's Agents tab reads. */
                    return Object.assign(Object.assign(Object.assign({}, agent), (requestedExtensions.length && tenantRow ? tenantRow : {})), { stats: tenantRow || null });
                });
                return response.status(200).json(Object.assign(Object.assign({}, rowsData), { data: Object.assign(Object.assign({}, rowsData === null || rowsData === void 0 ? void 0 : rowsData.data), { result: Object.assign(Object.assign(Object.assign({}, tenantResult), agentsData), { rows: mergedRows }) }) }));
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.agentCallAnalytics = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            let callListRequest = req.body;
            const userData = req.auth;
            const agentsData = yield this.invitedAgentReportList(callListRequest, userData);
            const extensions = yield this.invitedAgentReportExtensions(callListRequest, userData);
            callListRequest = Object.assign(Object.assign({}, callListRequest), { extensions });
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/agent/analytics", "POST", callListRequest, req === null || req === void 0 ? void 0 : req.auth);
                const tenantResult = ((_c = (_b = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result) || {};
                const tenantRows = (tenantResult === null || tenantResult === void 0 ? void 0 : tenantResult.rows) || [];
                const agents = agentsData.rows.map((data) => (data === null || data === void 0 ? void 0 : data.get) ? data.get({ plain: true }) : (data === null || data === void 0 ? void 0 : data.dataValues) || data);
                const mergedRows = agents.map((agent) => {
                    const tenantRow = tenantRows.find((row) => String((row === null || row === void 0 ? void 0 : row.extension) || "") === String((agent === null || agent === void 0 ? void 0 : agent.extension) || ""));
                    return Object.assign(Object.assign({}, agent), { stats: tenantRow || null });
                });
                return response.status(200).json(Object.assign(Object.assign({}, agentsData), { analytics: (tenantResult === null || tenantResult === void 0 ? void 0 : tenantResult.analytics) || null, rows: mergedRows }));
            }
            catch (error) {
                console.error("🚀 ~ TenantController ~ reportAgents ~ error:", error);
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callQueueList = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            let userData = req === null || req === void 0 ? void 0 : req.auth;
            const result = yield this.getCallQueueReportList(req.body, userData);
            const queueUuidsAr = ((_b = result === null || result === void 0 ? void 0 : result.rows) === null || _b === void 0 ? void 0 : _b.map((row) => row === null || row === void 0 ? void 0 : row.uuid)) || [];
            /* Each queue's own answering target, for the service level in the report.
               Off, missing or nonsense means the queue is not sent and tenant-api keeps
               the platform's 20 seconds. */
            const serviceLevels = {};
            /* The floor under which a hang-up is a misdial, not an abandon. Applies
               whether or not the target is switched on. */
            const shortAbandons = {};
            ((result)?.rows || []).forEach((row) => {
                const plain = row?.get ? row.get({ plain: true }) : row;
                let settings = plain?.settings || {};
                if (typeof settings === "string") {
                    /* One queue with malformed settings must not take the whole report
                       down; it simply keeps the default target. */
                    try { settings = JSON.parse(settings || "{}"); } catch (e) { settings = {}; }
                }
                const level = settings?.after_call?.service_level;
                const floor = Number(level?.short_abandon_seconds);
                if (plain?.uuid && Number.isFinite(floor) && floor >= 0) {
                    shortAbandons[String(plain.uuid)] = Math.min(60, Math.round(floor));
                }
                const seconds = Number(level?.seconds);
                if (level?.enabled && plain?.uuid && Number.isFinite(seconds) && seconds > 0) {
                    serviceLevels[String(plain.uuid)] = Math.min(600, Math.round(seconds));
                }
            });
            const callQueueRequest = Object.assign(Object.assign({}, req.body), { queue_uuids: queueUuidsAr, service_levels: serviceLevels, short_abandons: shortAbandons });
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-queue/list", // Tenant API endpoint
                "POST", callQueueRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                const rowsData = (_e = (_d = (_c = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.rows;
                const mergedRows = ((_f = result.rows) === null || _f === void 0 ? void 0 : _f.map((localRow) => {
                    const plainLocalRow = localRow.get ? localRow.get({
                        plain: true
                    }) : localRow;
                    const tenantRow = rowsData.find((r) => r.queue_uuid === plainLocalRow.uuid);
                    return Object.assign(Object.assign({}, plainLocalRow), { queue_stats: tenantRow || null });
                })) || [];
                return response.status(200).json(Object.assign(Object.assign({}, result), { rows: mergedRows }));
                // Handle the response (pass it back to client)
                // response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        /**
         * Service level by hour or by day, per queue and summed, from totals.
         *
         * The queues come from Mongo (every queue of the company, or the ones
         * asked for), each one's own target and floor are read from its settings,
         * and tenant-api does the counting. The response is tenant-api's, with
         * each queue's name added so a screen need not fetch the list again.
         */
        this.callQueueSeries = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid } = req.auth;
            const model = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const body = (req.body || {});
            const wanted = new Set((body.queue_uuids || []).map((uuid) => String(uuid || "").trim()).filter(Boolean));
            const queueRows = yield QueueModel_1.default.find({ company_uuid, type: "QUEUE" })
                .select("_id uuid name settings")
                .lean();
            const queues = queueRows
                .map((row) => (Object.assign(Object.assign({}, row), { uuid: String((row === null || row === void 0 ? void 0 : row.uuid) || (row === null || row === void 0 ? void 0 : row._id) || "") })))
                .filter((row) => row.uuid && (!wanted.size || wanted.has(row.uuid)));
            const maps = (0, queueTargets_1.queueTargetMaps)(queues);
            const seriesRequest = Object.assign({ timezone: body.timezone, filter_date: body.filter_date, granularity: body.granularity, queue_uuids: queues.map((row) => row.uuid) }, maps);
            if (!((_b = seriesRequest.queue_uuids) === null || _b === void 0 ? void 0 : _b.length)) {
                return response.status(200).json({
                    success: true,
                    data: { message: "Success.", result: { granularity: body.granularity || "hour", buckets: [], queues: [], totals: null } },
                });
            }
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-queue/series", "POST", seriesRequest, req === null || req === void 0 ? void 0 : req.auth);
                const payload = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data;
                const result = (_c = payload === null || payload === void 0 ? void 0 : payload.data) === null || _c === void 0 ? void 0 : _c.result;
                if (result && Array.isArray(result.queues)) {
                    const nameOf = {};
                    queues.forEach((row) => { nameOf[row.uuid] = String((row === null || row === void 0 ? void 0 : row.name) || ""); });
                    result.queues = result.queues.map((queue) => (Object.assign(Object.assign({}, queue), { queue_name: nameOf[queue === null || queue === void 0 ? void 0 : queue.queue_uuid] || "" })));
                }
                return response.status(200).json(payload);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                return response.status(500).json({ message: "Something went wrong" });
            }
        });
        this.callQueue = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callQueueRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-queue", // Tenant API endpoint
                "POST", callQueueRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callListStats = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            try {
                let didController = new DidController_1.default();
                const total_did = yield didController.getDidCount(req, response);
                const getUserPlan = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid
                    },
                    attributes: ['plan_uuid']
                });
                let userDetail = yield User_1.default.findOne({
                    where: {
                        uuid: (_b = req === null || req === void 0 ? void 0 : req.auth) === null || _b === void 0 ? void 0 : _b.uuid
                    },
                    attributes: ['first_name', 'last_name', 'role_uuid'],
                    include: [
                        {
                            model: Role_1.default,
                            as: "role_data",
                            required: false,
                            include: [
                                {
                                    model: RoleFeature_1.default,
                                    as: "plan_role_feature",
                                    where: {
                                        plan_uuid: getUserPlan === null || getUserPlan === void 0 ? void 0 : getUserPlan.plan_uuid
                                    },
                                    attributes: ["permission"]
                                },
                            ],
                            attributes: ["name", "description"],
                        },
                        {
                            model: CustomRole_1.default,
                            as: "custom_role_data",
                            required: false,
                            attributes: ["name", "permission", "description"],
                        },
                    ],
                    raw: true
                });
                let permission = ((_c = userDetail['custom_role_data.permission']) !== null && _c !== void 0 ? _c : userDetail['role_data.plan_role_feature.permission']);
                callListRequest.permission = permission;
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "calls/graph", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Add total_did to the call_stats object
                const responseData = tenantApiResponse.data;
                if (((_f = (_e = (_d = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.call_stats) &&
                    typeof ((_g = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _g === void 0 ? void 0 : _g.result.data.call_stats) === "object") {
                    responseData.data.result.data.call_stats.total_did = total_did;
                }
                // Send the modified response
                response.status(200).json(responseData);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callHistoryById = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, uuid } = req.auth;
            const requestUuid = (_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_b = model === null || model === void 0 ? void 0 : model.db_name) !== null && _b !== void 0 ? _b : "";
            const callHistoryByIdRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `report/history/${requestUuid}`, // Tenant API endpoint
                "POST", callHistoryByIdRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.callListDelete = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, } = req.auth;
            const requestUuid = (_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_b = model === null || model === void 0 ? void 0 : model.db_name) !== null && _b !== void 0 ? _b : "";
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `report/history/delete/${requestUuid}`, // Tenant API endpoint
                "GET", null, // null if it's a DELETE request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        //sms list
        this.smsList = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const callListRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/sms-list", // Tenant API endpoint
                "POST", callListRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // Handle the response (pass it back to client)
                response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return response.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                else {
                    // Handle generic errors
                    return response.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
        this.getAiAgentData = (req, response) => __awaiter(this, void 0, void 0, function* () {
            return response.status(410).json({
                success: false,
                message: "Legacy AI tenant agent data has been removed.",
            });
        });
    }
    appendCallDisplayNames(tenantApiResponse, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const dataRows = (_c = (_b = (_a = tenantApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.rows;
            if (!Array.isArray(dataRows) || !dataRows.length) {
                return;
            }
            const normalizeExtension = (value) => String(value !== null && value !== void 0 ? value : "").replace(/\D/g, "").trim();
            const extensions = [
                ...new Set(dataRows
                    .flatMap((row) => [row === null || row === void 0 ? void 0 : row.extension, row === null || row === void 0 ? void 0 : row.display_caller_number, row === null || row === void 0 ? void 0 : row.destination_number, row === null || row === void 0 ? void 0 : row.caller_id_number])
                    .map((value) => normalizeExtension(value))
                    .filter(Boolean)),
            ];
            const users = extensions.length ? yield User_1.default.findAll({
                where: {
                    company_uuid,
                    extension: { [sequelize_1.Op.in]: extensions },
                },
                attributes: ["first_name", "last_name", "extension"],
                raw: true,
            }) : [];
            const extensionUserMap = new Map();
            users.forEach((user) => {
                const extensionKey = normalizeExtension(user === null || user === void 0 ? void 0 : user.extension);
                const displayName = `${(user === null || user === void 0 ? void 0 : user.first_name) || ""} ${(user === null || user === void 0 ? void 0 : user.last_name) || ""}`.trim();
                if (extensionKey)
                    extensionUserMap.set(extensionKey, displayName);
            });
            tenantApiResponse.data.data.result.rows = dataRows.map((row) => (Object.assign(Object.assign({}, row), { from_display_name: extensionUserMap.get(normalizeExtension(row === null || row === void 0 ? void 0 : row.extension)) || "", caller_id_display_name: extensionUserMap.get(normalizeExtension(row === null || row === void 0 ? void 0 : row.caller_id_number)) || "", to_display_name: extensionUserMap.get(normalizeExtension(row === null || row === void 0 ? void 0 : row.display_caller_number)) ||
                    extensionUserMap.get(normalizeExtension(row === null || row === void 0 ? void 0 : row.destination_number)) ||
                    "" })));
        });
    }
    fetchApi(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            // const { action } = req.params;
            const action = (0, request_1.getString)(req.params.action);
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const tenantResponse = yield (0, tenantHelper_1.executeTenant)({
                action
            }, Object.assign(Object.assign({}, req.body), { uuid }), db_name);
            res.send(tenantResponse);
        });
    }
    createIvrFile(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const newGreeting = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "greeting/create", // Tenant API endpoint
                "POST", newGreeting, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    greetingList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const greeting = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "greeting/listing", // Tenant API endpoint
                "POST", greeting, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    greetingVoiceList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const voiceRequest = req.body;
            const targetLocale = String((_a = voiceRequest === null || voiceRequest === void 0 ? void 0 : voiceRequest.locale) !== null && _a !== void 0 ? _a : "").trim();
            if (!targetLocale) {
                return res.status(422).json({
                    message: "locale is required"
                });
            }
            try {
                const localeLower = targetLocale.toLowerCase();
                const rows = yield AzureTtsVoice_1.default.findAll({
                    where: sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("locale")), localeLower),
                    attributes: [
                        "display_name",
                        "local_name",
                        "short_name",
                        "gender",
                        "locale"
                    ],
                    order: [["display_name", "ASC"]],
                    raw: true
                });
                return res.status(200).json({
                    success: true,
                    message: "Voice list fetched successfully",
                    data: {
                        locale: targetLocale,
                        total: rows.length,
                        voices: rows
                    }
                });
            }
            catch (error) {
                return res.status(500).json({
                    message: "Internal server error"
                });
            }
        });
    }
    greetingUploadV2(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const requestData = req.body;
            const text = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.text) !== null && _a !== void 0 ? _a : "").trim();
            const short_name = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.short_name) !== null && _b !== void 0 ? _b : "hi-IN-AaravNeural").trim();
            const locale = String((_c = requestData === null || requestData === void 0 ? void 0 : requestData.locale) !== null && _c !== void 0 ? _c : "hi-IN").trim();
            if (!text) {
                return res.status(422).json({
                    message: "text is required"
                });
            }
            if (text.length > 300) {
                return res.status(422).json({
                    message: "Max text lenght 300 is allowed."
                });
            }
            if (!short_name) {
                return res.status(422).json({
                    message: "short_name is required"
                });
            }
            if (!locale) {
                return res.status(422).json({
                    message: "locale is required"
                });
            }
            const audioBuffer = yield (0, azureTtsHelper_1.synthesizeAzureTtsSpeech)({
                text,
                shortName: short_name,
                locale,
            });
            return res.status(200).json({
                success: true,
                data: {
                    message: "Success.",
                    result: audioBuffer.toString("base64")
                }
            });
        });
    }
    greetingVoiceBase64Upload(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x;
            const requestData = req.body;
            const company_uuid = String((_b = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const rawBase64 = String((_c = requestData === null || requestData === void 0 ? void 0 : requestData.audio_base64) !== null && _c !== void 0 ? _c : "").trim();
            const uploadType = String((_d = requestData === null || requestData === void 0 ? void 0 : requestData.type) !== null && _d !== void 0 ? _d : "").trim() || "greeting";
            const greetingName = String((_e = requestData === null || requestData === void 0 ? void 0 : requestData.name) !== null && _e !== void 0 ? _e : "").trim() || "Greeting";
            const isDefault = Boolean((_f = requestData === null || requestData === void 0 ? void 0 : requestData.is_default) !== null && _f !== void 0 ? _f : false);
            const requestSize = Number(requestData === null || requestData === void 0 ? void 0 : requestData.size);
            const requestDuration = Number(requestData === null || requestData === void 0 ? void 0 : requestData.duration);
            if (!company_uuid) {
                return res.status(422).json({
                    message: "company_uuid is required"
                });
            }
            if (!rawBase64) {
                return res.status(422).json({
                    message: "audio_base64 is required"
                });
            }
            if (!Number.isFinite(requestSize) || requestSize <= 0) {
                return res.status(422).json({
                    message: "size is required and must be greater than 0"
                });
            }
            if (!Number.isFinite(requestDuration) || requestDuration < 0) {
                return res.status(422).json({
                    message: "duration is required and must be 0 or greater"
                });
            }
            const dataUriMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/i);
            const normalizedBase64 = String((_g = dataUriMatch === null || dataUriMatch === void 0 ? void 0 : dataUriMatch[2]) !== null && _g !== void 0 ? _g : rawBase64).replace(/\s/g, "");
            const mimeType = String((_j = (_h = requestData === null || requestData === void 0 ? void 0 : requestData.mime_type) !== null && _h !== void 0 ? _h : dataUriMatch === null || dataUriMatch === void 0 ? void 0 : dataUriMatch[1]) !== null && _j !== void 0 ? _j : "audio/mpeg").trim().toLowerCase();
            if (!/^[A-Za-z0-9+/=]+$/.test(normalizedBase64)) {
                return res.status(422).json({
                    message: "Invalid base64 payload"
                });
            }
            const audioBuffer = Buffer.from(normalizedBase64, "base64");
            if (!audioBuffer.length) {
                return res.status(422).json({
                    message: "Decoded audio is empty"
                });
            }
            const normalizedDuration = Math.round(requestDuration);
            const normalizedSize = Math.round(requestSize);
            const extensionByMime = {
                "audio/mpeg": "mp3",
                "audio/mp3": "mp3",
                "audio/wav": "wav",
                "audio/x-wav": "wav",
                "audio/ogg": "ogg",
                "audio/webm": "webm",
                "audio/mp4": "m4a",
                "audio/aac": "aac"
            };
            const extension = (_k = extensionByMime[mimeType]) !== null && _k !== void 0 ? _k : "mp3";
            const fileName = `${(0, crypto_1.randomUUID)()}.${extension}`;
            try {
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid
                    },
                    attributes: ["db_name"]
                });
                const db_name = String((_l = company === null || company === void 0 ? void 0 : company.db_name) !== null && _l !== void 0 ? _l : "").trim();
                if (!db_name) {
                    return res.status(422).json({
                        message: "Tenant database not found for company"
                    });
                }
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", {
                    uuid: company_uuid,
                    type: uploadType,
                    file_name: fileName
                });
                const mediaResult = (_r = (_p = (_o = (_m = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.result) !== null && _p !== void 0 ? _p : (_q = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _q === void 0 ? void 0 : _q.result) !== null && _r !== void 0 ? _r : {};
                const signedUploadUrl = String(mediaResult === null || mediaResult === void 0 ? void 0 : mediaResult.url).trim();
                const uploadedFileName = String(mediaResult === null || mediaResult === void 0 ? void 0 : mediaResult.file_name).trim();
                if (!signedUploadUrl) {
                    return res.status(502).json({
                        message: "Unable to fetch signed upload URL from media service"
                    });
                }
                yield axios_1.default.put(signedUploadUrl, audioBuffer, {
                    headers: {
                        "Content-Type": mimeType,
                        "Content-Length": audioBuffer.length.toString()
                    },
                    timeout: 30000,
                    maxBodyLength: Infinity
                });
                const greetingCreatePayload = {
                    name: greetingName,
                    filename: uploadedFileName,
                    size: normalizedSize,
                    duration: normalizedDuration,
                    type: uploadType,
                    is_default: isDefault
                };
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "greeting/create", "POST", greetingCreatePayload, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service
                    });
                }
                if (axios_1.default.isAxiosError(error)) {
                    return res.status((_t = (_s = error.response) === null || _s === void 0 ? void 0 : _s.status) !== null && _t !== void 0 ? _t : 500).json({
                        message: (_x = (_w = (_v = (_u = error.response) === null || _u === void 0 ? void 0 : _u.data) === null || _v === void 0 ? void 0 : _v.message) !== null && _w !== void 0 ? _w : error.message) !== null && _x !== void 0 ? _x : "Unable to upload audio file"
                    });
                }
                return res.status(500).json({
                    message: "Internal server error"
                });
            }
        });
    }
    greetingDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const deleteGreeting = req.body;
            try {
                // Call the tenant API using the service. tenant-api applies the owner
                // rule (admin, or the person who uploaded it) and answers 403 otherwise.
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "greeting/delete", // Tenant API endpoint
                "DELETE", deleteGreeting, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                /* The row is gone; take the audio down with it, here, while the row's
                   file name is still known. The website's own follow-up call to
                   `DELETE /api/media/delete` is refused for a non-admin uploader once
                   the row no longer exists, so this is the one place a non-admin's
                   file is removed. Every upload is stored under `greeting/` whatever
                   its type (the website's add-greeting says why); the row's own
                   folder is tried too, in case that ever changes. Best effort: a
                   leftover object is housekeeping, not a failed deletion. */
                const removed = (_c = (_b = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result;
                const filename = String((_d = removed === null || removed === void 0 ? void 0 : removed.filename) !== null && _d !== void 0 ? _d : "").trim();
                if (filename) {
                    const folders = Array.from(new Set(["greeting", String((_e = removed === null || removed === void 0 ? void 0 : removed.type) !== null && _e !== void 0 ? _e : "").trim().toLowerCase()].filter(Boolean)));
                    for (const folder of folders) {
                        try {
                            yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", {
                                uuid: company_uuid,
                                type: folder,
                                file_name: filename,
                            });
                        }
                        catch (mediaError) {
                            console.error(`greetingDelete: row ${removed === null || removed === void 0 ? void 0 : removed.uuid} removed but ${company_uuid}/${folder}/${filename} was not:`, (mediaError === null || mediaError === void 0 ? void 0 : mediaError.message) || mediaError);
                        }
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    upsertIvr(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const ivr = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "ivr/upsert", // Tenant API endpoint
                "POST", ivr, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    ivrList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const listIvr = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "ivr/listing", // Tenant API endpoint
                "POST", listIvr, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    ivrDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const listIvr = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "ivr/delete", // Tenant API endpoint
                "DELETE", listIvr, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                const deletedIvrUuid = String((_b = listIvr === null || listIvr === void 0 ? void 0 : listIvr.uuid) !== null && _b !== void 0 ? _b : "").trim();
                if (deletedIvrUuid) {
                    yield DIDNumber_1.default.update({ forward_call_actions: null }, {
                        where: {
                            company_uuid,
                            forward_call_actions: { [sequelize_1.Op.ne]: "", [sequelize_1.Op.not]: null },
                            [sequelize_1.Op.or]: [
                                database_1.sequelize.where(database_1.sequelize.literal(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) ELSE NULL END`), deletedIvrUuid),
                                database_1.sequelize.where(database_1.sequelize.literal(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) ELSE NULL END`), deletedIvrUuid),
                            ],
                        },
                    });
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    ivrInfo(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const IvrRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `ivr/info/${uuid}`, "POST", IvrRequest, req === null || req === void 0 ? void 0 : req.auth);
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    /******
     * CONTACT APIS
     */
    contactList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const contacts = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "contact/list", // Tenant API endpoint
                "POST", contacts, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    contactUpsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, db_name, uuid: user_uuid } = req.auth;
            const { uuid = null } = req.params;
            const contact = req.body;
            if ((0, inputSecurity_1.hasHtmlMarkup)(contact === null || contact === void 0 ? void 0 : contact.name) || (0, inputSecurity_1.hasUnsafeContactText)(contact)) {
                return this.sendError(res, "Contact fields cannot contain HTML, SQL, or template expressions.");
            }
            if (uuid) {
                contact.uuid = uuid;
            }
            contact.user_uuid = user_uuid;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "contact/upsert", // Tenant API endpoint
                "POST", contact, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    contactDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const { uuid } = req.params;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `contact/delete/${uuid}`, // Tenant API endpoint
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    contactFav(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const { uuid } = req.params;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `contact/favourite/${uuid}`, // Tenant API endpoint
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    updateIvrFile(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            const model = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid
                }
            });
            const db_name = (_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "";
            const updateGreeting = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "greeting/update", // Tenant API endpoint
                "POST", updateGreeting, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    callContactActivity(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, db_name, uuid: user_uuid } = req.auth;
            const contact = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "calls/contact/activity", // Tenant API endpoint
                "POST", contact, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    xmlBasedCallLogs(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const xmlCallLogRequest = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "xml/call-logs", // Tenant API endpoint
                "POST", xmlCallLogRequest, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                // if (tenantApiResponse?.data?.data?.result?.result?.length == 0) {
                //     let rows = tenantApiResponse?.data?.data?.result.calls;
                //     let callQueueId: any = null;
                //     for (let callHistory of rows) {
                //         if (xmlCallLogRequest?.type === 'QUEUE' && callHistory?.forward_type === xmlCallLogRequest?.type && callHistory?.forward_value) {
                //             callQueueId = callHistory?.forward_value;
                //             break;
                //         }
                //     }
                //     const getCallQueues = await Queue.findOne({
                //         where: {
                //             uuid: callQueueId
                //         },
                //         include: [{
                //             model: Agent,
                //             as: 'agent'
                //         }, {
                //             model: Site,
                //             as: 'site'
                //         }]
                //     });
                //     if (getCallQueues) {
                //         let queue_name = `${getCallQueues?.extension}@${getCallQueues?.domain}`
                //         const agents: any = await Agent.findAndCountAll({
                //             where: {
                //                 queue_uuid: callQueueId
                //             }
                //         });
                //         const members: any = await Member.findAndCountAll({
                //             where: {
                //                 queue: queue_name,
                //                 // state: {
                //                 //   [Op.not]: 'Abandoned'
                //                 // }
                //             }
                //         });
                //         tenantApiResponse.data.data.result.result = {
                //             queue: getCallQueues,
                //             members,
                //             agents
                //         };
                //     }
                // }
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    userInvolvement(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            const requestBody = req.body;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "user/involvement", // Tenant API endpoint
                "POST", requestBody, // Data if it's a POST request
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
                    return res.status(500).json({
                        message: "Something went wrong"
                    });
                }
            }
        });
    }
    getCallQueueReportList(req, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const page = req.page || 1;
                const limit = req.limit || 10;
                const offset = (page - 1) * limit;
                const sort = (req === null || req === void 0 ? void 0 : req.sort) ? req === null || req === void 0 ? void 0 : req.sort : {
                    key: "created_at",
                    desc: true
                };
                const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "created_at";
                const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === true || String(sort === null || sort === void 0 ? void 0 : sort.desc).toUpperCase() === "DESC" ? -1 : 1;
                const filters = (req === null || req === void 0 ? void 0 : req.filter) || [];
                const where = {
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    type: "QUEUE"
                };
                if ((filters === null || filters === void 0 ? void 0 : filters.length) > 0) {
                    filters.forEach(({ key, value }) => {
                        if (key === 'name') {
                            const escapedValue = String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                            where[key] = { $regex: escapedValue, $options: "i" };
                        }
                    });
                }
                const [count, queueRows] = yield Promise.all([
                    QueueModel_1.default.countDocuments(where),
                    QueueModel_1.default.find(where)
                        .select("_id user_uuid name extension created_at settings")
                        .sort({ [sortBy]: sortOrder })
                        .skip(offset)
                        .limit(limit || 25)
                        .lean(),
                ]);
                const queueIds = queueRows.map((queue) => queue === null || queue === void 0 ? void 0 : queue._id).filter(Boolean);
                const queueAgents = queueIds.length
                    ? yield QueueAgentModel_1.default.find({
                        queue_uuid: { $in: queueIds },
                    }).lean()
                    : [];
                const agentsByQueueId = new Map();
                queueAgents.forEach((agent) => {
                    var _a;
                    const queueId = String((agent === null || agent === void 0 ? void 0 : agent.queue_uuid) || "");
                    if (!queueId)
                        return;
                    if (!agentsByQueueId.has(queueId)) {
                        agentsByQueueId.set(queueId, []);
                    }
                    (_a = agentsByQueueId.get(queueId)) === null || _a === void 0 ? void 0 : _a.push(agent);
                });
                const rows = queueRows.map((queue) => {
                    const queueId = String((queue === null || queue === void 0 ? void 0 : queue._id) || "");
                    return Object.assign(Object.assign({}, queue), { uuid: queueId, agent: agentsByQueueId.get(queueId) || [] });
                });
                const totalPages = Math.ceil(count / limit);
                return {
                    limit,
                    currentPage: page,
                    totalItems: count,
                    totalPages,
                    rows
                };
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    /** The extensions a caller named, cleaned: digits only, no blanks, no repeats, at most 200. */
    reportExtensionsFrom(request) {
        const raw = Array.isArray(request === null || request === void 0 ? void 0 : request.extensions) ? request.extensions : [];
        return [...new Set(raw.map((value) => String(value !== null && value !== void 0 ? value : "").replace(/\D/g, "").trim()).filter((value) => value.length >= 2 && value.length <= 10))].slice(0, 200);
    }
    /** The people behind named extensions in this company, whatever their role, in the report list's shape. */
    usersByExtension(extensions, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const rows = yield User_1.default.findAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "role",
                    "first_name",
                    "last_name",
                    "extension",
                    "email",
                    "phone",
                    "caller_id",
                    "created_at",
                ],
                where: {
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    extension: { [sequelize_1.Op.in]: extensions },
                },
                order: [["first_name", "ASC"]],
            });
            return {
                limit: Math.max(1, rows.length),
                currentPage: 1,
                totalItems: rows.length,
                totalPages: 1,
                rows,
            };
        });
    }
    invitedAgentReportList(request, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
            const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
            const sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : {
                key: "first_name",
                desc: false
            };
            const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "first_name";
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
            const filters = (request === null || request === void 0 ? void 0 : request.filters) || [];
            const whereFilter = {};
            if (filters && (filters === null || filters === void 0 ? void 0 : filters.length) > 0) {
                filters.forEach((filter) => {
                    if ((filter === null || filter === void 0 ? void 0 : filter.key) == "first_name") {
                        whereFilter[filter === null || filter === void 0 ? void 0 : filter.key] = {
                            [sequelize_1.Op.like]: `${filter.value}%`,
                        };
                    }
                });
            }
            const { count, rows } = yield User_1.default.findAndCountAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "role",
                    "first_name",
                    "last_name",
                    "extension",
                    "email",
                    "phone",
                    "caller_id",
                    "created_at",
                ],
                where: Object.assign({ company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid, role: "AGENT" }, whereFilter),
                limit,
                offset: (page - 1) * limit,
                order: [
                    [sortBy, sortOrder]
                ],
                distinct: true
            });
            const totalPages = Math.ceil(count / limit);
            return {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows,
            };
        });
    }
    invitedAgentReportExtensions(request, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : {
                key: "first_name",
                desc: false
            };
            const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "first_name";
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
            const filters = (request === null || request === void 0 ? void 0 : request.filters) || [];
            const whereFilter = {};
            if (filters && (filters === null || filters === void 0 ? void 0 : filters.length) > 0) {
                filters.forEach((filter) => {
                    if ((filter === null || filter === void 0 ? void 0 : filter.key) == "first_name") {
                        whereFilter[filter === null || filter === void 0 ? void 0 : filter.key] = {
                            [sequelize_1.Op.like]: `${filter.value}%`,
                        };
                    }
                });
            }
            const rows = yield User_1.default.findAll({
                attributes: ["extension"],
                where: Object.assign({ company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid, role: "AGENT" }, whereFilter),
                order: [[sortBy, sortOrder]],
                raw: true,
            });
            return rows.map((row) => String((row === null || row === void 0 ? void 0 : row.extension) || "").trim()).filter(Boolean);
        });
    }
    runCallHistorySentimentMigrationAllTenant(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const companies = yield Company_1.default.findAll({
                    attributes: ["uuid", "db_name"],
                    raw: true,
                });
                const migrationFilePath = path_1.default.join(__dirname, "../../../migrations/tenant/20260508133000-add-sentiment-column-to-call-history-table.js");
                if (!fs_1.default.existsSync(migrationFilePath) || !fs_1.default.statSync(migrationFilePath).isFile()) {
                    return response.status(404).json({
                        success: false,
                        message: `Migration file not found: ${migrationFilePath}`,
                    });
                }
                delete require.cache[require.resolve(migrationFilePath)];
                // eslint-disable-next-line @typescript-eslint/no-var-requires
                const migration = require(migrationFilePath);
                if (!migration || typeof migration.up !== "function") {
                    return response.status(422).json({
                        success: false,
                        message: "Invalid migration module. Expected an 'up' function.",
                    });
                }
                const results = [];
                for (const company of companies) {
                    const dbName = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
                    const companyUuid = String((_b = company === null || company === void 0 ? void 0 : company.uuid) !== null && _b !== void 0 ? _b : "").trim();
                    if (!dbName) {
                        results.push({
                            company_uuid: companyUuid || null,
                            db_name: null,
                            status: "skipped",
                            message: "db_name missing",
                        });
                        continue;
                    }
                    const sequelizeConCreateTables = new sequelize_1.Sequelize(dbName, process.env.DB_USER, process.env.DB_PASSWORD, {
                        host: process.env.DB_HOST,
                        dialect: "mysql",
                        port: Number(process.env.DB_PORT),
                        logging: false,
                        dialectOptions: {
                            multipleStatements: true,
                        },
                        define: {
                            charset: "utf8mb4",
                            collate: "utf8mb4_unicode_ci",
                        },
                    });
                    try {
                        yield migration.up(sequelizeConCreateTables.getQueryInterface(), sequelize_1.Sequelize);
                        results.push({
                            company_uuid: companyUuid || null,
                            db_name: dbName,
                            status: "success",
                            message: "Migration executed",
                        });
                    }
                    catch (error) {
                        results.push({
                            company_uuid: companyUuid || null,
                            db_name: dbName,
                            status: "failed",
                            message: (_c = error === null || error === void 0 ? void 0 : error.message) !== null && _c !== void 0 ? _c : "Unknown migration error",
                        });
                    }
                    finally {
                        yield sequelizeConCreateTables.close();
                        yield (0, commonUtils_1.sleep)(100);
                    }
                }
                const successCount = results.filter((item) => item.status === "success").length;
                const failedCount = results.filter((item) => item.status === "failed").length;
                const skippedCount = results.filter((item) => item.status === "skipped").length;
                return response.status(failedCount ? 207 : 200).json({
                    success: failedCount === 0,
                    message: "Tenant call_history migrations completed.",
                    data: {
                        total: results.length,
                        success: successCount,
                        failed: failedCount,
                        skipped: skippedCount,
                        results,
                    },
                });
            }
            catch (error) {
                return response.status(500).json({
                    success: false,
                    message: (_d = error === null || error === void 0 ? void 0 : error.message) !== null && _d !== void 0 ? _d : "Unable to execute tenant migration.",
                });
            }
        });
    }
    /* Voicemail workflow: pass-through to tenant-api (POST "voicemail/action"). */
    voicemailActionUpsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "voicemail/action", "POST", req.body, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
                }
                return res.status(500).json({ message: "Something went wrong" });
            }
        });
    }
    /* Voicemail workflow: pass-through to tenant-api (GET `voicemail/action/${encodeURIComponent(String(req.params.call_uuid || ""))}`). */
    voicemailActionGet(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `voicemail/action/${encodeURIComponent(String(req.params.call_uuid || ""))}`, "GET", undefined, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
                }
                return res.status(500).json({ message: "Something went wrong" });
            }
        });
    }
    /* Voicemail workflow: pass-through to tenant-api (POST "voicemail/actions"). */
    voicemailActionList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { db_name } = req.auth;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "voicemail/actions", "POST", req.body, req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
                }
                return res.status(500).json({ message: "Something went wrong" });
            }
        });
    }
}
exports.default = TenantController;
