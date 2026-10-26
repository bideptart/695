"use strict";
/* MCM_GATEWAY_DUTY_AGENTS_V1 / MCM_AGENTS_ALL_ROLES_V1 (24 Oct 2026, Analytics fix P18).
 * POST /api/tenant/report/agents (and report/agent/analytics) listed only users whose role is AGENT
 * (TenantController.invitedAgentReportList / invitedAgentReportExtensions, role: "AGENT"): in UCaaS 3 one
 * person, while the calls were made by the owner and sub-admins. With body.all_roles === true (sent by
 * Analytics > Contact centre > Agent performance) the list is every person of the company who has an
 * extension, whatever the role, NARROWED TO THE CALLER'S REACH (AiAccessScope.resolveAiScope - the same reach
 * as the call reports: ADMIN the company, MANAGER / SUB-ADMIN / SUPERVISOR their people, anyone else
 * themself), so no one sees people outside it. Same paging, sort and first_name filter, same row shape
 * (User model instances). Without all_roles nothing changes (Reports > Agents keeps the AGENT list).
 * all_roles is taken off the body before it goes on to tenant-api (its report/agents schema refuses unknown keys;
 * sent to a gateway WITHOUT this kit, the flag makes tenant-api answer 422) - so the page sends it only when
 * GET /api/analytics/capabilities says "agents-all-roles": true (a getter put on GATEWAY_CAPABILITIES when this
 * file loads; TenantController requires it at start-up).
 */
var __importDefault = (this && this.__importDefault) || function (mod) { return (mod && mod.__esModule) ? mod : { "default": mod }; };
Object.defineProperty(exports, "__esModule", { value: true });
exports.extensions = exports.list = exports.whereFor = void 0;
const sequelize_1 = require("sequelize");
const User_1 = __importDefault(require("../../models/User"));
const AiAccessScope_1 = require("../ai/AiAccessScope");
const SORTABLE = ["first_name", "last_name", "extension", "email", "role", "created_at"];
const whereFor = async (request, userData) => {
    const where = { company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid, extension: { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: "" }] } };
    const filters = Array.isArray(request === null || request === void 0 ? void 0 : request.filters) ? request.filters : [];
    filters.forEach((f) => { if ((f === null || f === void 0 ? void 0 : f.key) == "first_name") where.first_name = { [sequelize_1.Op.like]: `${String(f.value == null ? "" : f.value)}%` }; });
    const scope = await (0, AiAccessScope_1.resolveAiScope)(userData);
    if (!scope || scope.level !== "company") {
        const uuids = (scope && Array.isArray(scope.user_uuids) ? scope.user_uuids : []).filter(Boolean);
        const exts = (scope && Array.isArray(scope.extensions) ? scope.extensions : []).filter(Boolean);
        const or = [];
        if (uuids.length) or.push({ uuid: { [sequelize_1.Op.in]: uuids } });
        if (exts.length) or.push({ extension: { [sequelize_1.Op.in]: exts } });
        where[sequelize_1.Op.and] = [or.length ? { [sequelize_1.Op.or]: or } : { uuid: null }];
    }
    return { where, level: scope ? scope.level : "none" };
};
exports.whereFor = whereFor;
const order = (request) => {
    const sort = (request === null || request === void 0 ? void 0 : request.sort) || { key: "first_name", desc: false };
    const key = SORTABLE.includes(sort === null || sort === void 0 ? void 0 : sort.key) ? sort.key : "first_name";
    return [[key, (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC"]];
};
const list = async (request, userData) => {
    const page = Math.max(1, Number(request === null || request === void 0 ? void 0 : request.page) || 1);
    const limit = Math.max(1, Math.min(500, Number(request === null || request === void 0 ? void 0 : request.limit) || 10));
    const { where, level } = await whereFor(request, userData);
    const { count, rows } = await User_1.default.findAndCountAll({
        attributes: ["uuid", "company_uuid", "role", "first_name", "last_name", "extension", "email", "phone", "caller_id", "created_at"],
        where, limit, offset: (page - 1) * limit, order: order(request), distinct: true,
    });
    return { limit, currentPage: page, totalItems: count, totalPages: Math.ceil(count / limit), rows, all_roles: true, reach: level === "company" ? "company" : "scoped" };
};
exports.list = list;
const extensions = async (request, userData) => {
    const { where } = await whereFor(request, userData);
    const rows = await User_1.default.findAll({ attributes: ["extension"], where, order: order(request), raw: true });
    return rows.map((r) => String((r === null || r === void 0 ? void 0 : r.extension) || "").trim()).filter(Boolean);
};
exports.extensions = extensions;
exports.CAPABILITY_KEY = "agents-all-roles";
try {
    const caps = require("../../controllers/Tenant/AnalyticsGatewayController").GATEWAY_CAPABILITIES;
    if (caps && typeof caps === "object" && !Object.getOwnPropertyDescriptor(caps, exports.CAPABILITY_KEY))
        Object.defineProperty(caps, exports.CAPABILITY_KEY, { enumerable: true, configurable: true, get: () => true });
}
catch (error) {
    console.warn("[MCM_AGENTS_ALL_ROLES_V1] GATEWAY_CAPABILITIES not found - capability agents-all-roles not announced:", (error === null || error === void 0 ? void 0 : error.message) || error);
}
