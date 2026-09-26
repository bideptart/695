"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallHandlingRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const CallHandlingModel_1 = require("../models/CallHandlingModel");
const sequelize_1 = require("sequelize");
class CallHandlingRepository {
}
exports.CallHandlingRepository = CallHandlingRepository;
_a = CallHandlingRepository;
CallHandlingRepository.list = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const CallHandlingModel = (0, CallHandlingModel_1.CallHandling)(sequelizeInstance);
        const { limit = 100, page = 1, sort, filter = [] } = request;
        const offset = (page - 1) * limit;
        const where = {
            created_by: authUser.userUuid
        };
        if (filter.length) {
            filter.forEach(({ key, value }) => {
                if (key === 'name') {
                    where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                }
                else {
                    where[key] = value;
                }
            });
        }
        const queryObject = { where, limit, offset, order: [[(_b = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _b !== void 0 ? _b : "created_at", (_c = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _c !== void 0 ? _c : "desc"]] };
        const { count, rows } = await CallHandlingModel.findAndCountAll(queryObject);
        const totalPages = Math.ceil(count / limit);
        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch call_handling info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallHandlingRepository.upsert = async (tenantDbName, request, authUser) => {
    var _b, _c, _d;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const CallHandlingModel = (0, CallHandlingModel_1.CallHandling)(sequelizeInstance);
        const { uuid = null, name, forward_call_actions } = request;
        let call_handling = null;
        if (uuid) {
            await CallHandlingModel.update({ name, forward_call_actions }, { where: { uuid } });
            return { uuid };
        }
        else {
            call_handling = await CallHandlingModel.create({ name, forward_call_actions, created_by: (_b = authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) !== null && _b !== void 0 ? _b : "" });
        }
        return call_handling;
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
        throw new Error(`Failed to fetch call_handling info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallHandlingRepository.remove = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const handlingModel = (0, CallHandlingModel_1.CallHandling)(sequelizeInstance);
        let response = await handlingModel.destroy({
            where: { uuid },
        });
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch handling info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallHandlingRepository.info = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const CallHandlingModel = (0, CallHandlingModel_1.CallHandling)(sequelizeInstance);
        let response = await CallHandlingModel.findOne({ where: { uuid } });
        return { response };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch call_handling info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=CallHandlingRepository.js.map