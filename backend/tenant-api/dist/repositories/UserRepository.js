"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserRepository = void 0;
const database_1 = __importStar(require("../config/database"));
const CallHistoryOld_1 = require("../models/CallHistoryOld");
const DepartmentModel_1 = require("../models/DepartmentModel");
const sequelize_1 = require("sequelize");
class UserRepository {
}
exports.UserRepository = UserRepository;
_a = UserRepository;
UserRepository.userInvolvement = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const { limit = 100, page = 1, sort, filter = [], search } = request;
        const offset = (page - 1) * limit;
        // if (filter.length) {
        //     filter.forEach(({ key, value }: { key: string, value: string }): void => {
        //         if (key === 'name') {
        //             where[key] = { [Op.like]: `%${value}%` }
        //         } else {
        //             where[key] = value
        //         }
        //     })
        // }
        let where = {
            [sequelize_1.Op.or]: [
                (0, sequelize_1.literal)(`JSON_CONTAINS(members, JSON_OBJECT('user_uuid', '${authUser.userUuid}'))`),
                (0, sequelize_1.literal)(`JSON_EXTRACT(manager, '$.user_uuid') = '${authUser.userUuid}'`)
            ]
        };
        if (search) {
            where = Object.assign(Object.assign({}, where), { name: { [sequelize_1.Op.like]: `%${search}%` } });
        }
        const queryObject = {
            where: where,
            attributes: ['uuid', 'manager', 'members', 'name', 'description', 'extension', 'site'],
            limit,
            offset,
            order: [[(_b = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _b !== void 0 ? _b : 'created_at', (_c = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _c !== void 0 ? _c : 'desc']],
        };
        const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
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
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
UserRepository.tenantCompanyList = async (tenantDbs) => {
    try {
        const results = await Promise.all(tenantDbs.map(async (dbName) => {
            const sequelizeInstance = (0, database_1.getSequelizeInstanceCache)(dbName);
            const CallHistory = (0, CallHistoryOld_1.CallHistoryModel)(sequelizeInstance);
            const record = await CallHistory.findOne({
                attributes: ['accountcode']
            });
            return {
                dbName,
                company_uuid: (record === null || record === void 0 ? void 0 : record.accountcode) || null,
                hasCalls: !!record
            };
        }));
        return results;
    }
    catch (error) {
        console.error("Error fetching tenant company list:", error);
        throw new Error(`Failed to fetch tenant company list. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=UserRepository.js.map