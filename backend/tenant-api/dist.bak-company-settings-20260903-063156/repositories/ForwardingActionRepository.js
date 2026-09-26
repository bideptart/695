"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ForwardingActionRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const DepartmentModel_1 = require("../models/DepartmentModel");
const IvrModel_1 = require("../models/IvrModel");
const sequelize_1 = require("sequelize");
class ForwardingActionRepository {
}
exports.ForwardingActionRepository = ForwardingActionRepository;
_a = ForwardingActionRepository;
ForwardingActionRepository.siteFilter = (sequelizeInstance, siteUuid) => {
    const escapedSiteUuid = sequelizeInstance.escape(siteUuid);
    return sequelize_1.Sequelize.literal(`(site = ${escapedSiteUuid} OR JSON_UNQUOTE(JSON_EXTRACT(CASE WHEN JSON_VALID(site) THEN site ELSE '{}' END, '$.value')) = ${escapedSiteUuid})`);
};
ForwardingActionRepository.forwardingActionList = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const { limit = 100, page = 1, sort, site_uuid, type } = request;
        const offset = (page - 1) * limit;
        let where = {};
        let queryObject;
        let responseData = { count: 0, rows: [] };
        queryObject = { where, limit, offset, order: [[(_b = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _b !== void 0 ? _b : "created_at", (_c = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _c !== void 0 ? _c : "desc"]] };
        if (type == 'DEPARTMENT') {
            const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
            queryObject.where = {
                site: _a.siteFilter(sequelizeInstance, site_uuid),
            };
            const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
            responseData.count = count;
            responseData.rows = rows;
        }
        else if (type == 'IVR') {
            const IvrModel = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
            queryObject.where = {
                site: _a.siteFilter(sequelizeInstance, site_uuid),
            };
            const { count, rows } = await IvrModel.findAndCountAll(queryObject);
            responseData.count = count;
            responseData.rows = rows;
        }
        const totalPages = Math.ceil((responseData === null || responseData === void 0 ? void 0 : responseData.count) / limit);
        return {
            limit,
            currentPage: page,
            totalItems: responseData === null || responseData === void 0 ? void 0 : responseData.count,
            totalPages,
            rows: responseData === null || responseData === void 0 ? void 0 : responseData.rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ForwardingActionRepository.upsert = async (tenantDbName, request, authUser) => {
    var _b, _c, _d;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const { uuid = null, name, members, manager, description, caller_id, timeout, forward_call_actions, site } = request;
        let model = null;
        if (uuid) {
            await DepartmentModel.update({ name, members, manager, description, forward_call_actions, caller_id, site }, { where: { uuid } });
            model = await DepartmentModel.findOne({
                where: {
                    uuid
                }
            });
        }
        else {
            model = await DepartmentModel.create({ name, members, manager, created_by: (_b = authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) !== null && _b !== void 0 ? _b : "", description, forward_call_actions, caller_id, site });
        }
        return model;
    }
    catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            // Handle Sequelize unique constraint errors
            const uniqueField = (_d = (_c = error.errors) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.path; // Field causing the error
            const errorMessage = uniqueField
                ? `${uniqueField} must be unique.`
                : "A unique constraint error occurred.";
            throw new Error(errorMessage);
        }
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ForwardingActionRepository.remove = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const handlingModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        let response = await handlingModel.destroy({
            where: { uuid },
        });
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ForwardingActionRepository.info = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        let response = await DepartmentModel.findOne({ where: { uuid } });
        return { response };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=ForwardingActionRepository.js.map