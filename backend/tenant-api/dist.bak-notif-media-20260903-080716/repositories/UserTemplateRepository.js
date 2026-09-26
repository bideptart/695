"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserTemplateRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const companyDefaults_1 = require("../helpers/companyDefaults");
const UserTemplateModel_1 = require("../models/UserTemplateModel");
const sequelize_1 = require("sequelize");
class UserTemplateRepository {
}
exports.UserTemplateRepository = UserTemplateRepository;
_a = UserTemplateRepository;
UserTemplateRepository.list = async (tenantDbName, request, authUser) => {
    var _b, _c, _d;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const UserTemplateModel = (0, UserTemplateModel_1.UserTemplate)(sequelizeInstance);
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
        const { count, rows } = await UserTemplateModel.findAndCountAll(queryObject);
        /* The company's own rules live on one reserved row called
           "Company Default". The query above only returns rows the person
           asking created, which is right for the presets people make for
           themselves and wrong for a rule that belongs to the company: a
           second admin saw nothing, was told nothing had been saved, and
           saved a second copy. Two of the nineteen live companies already
           have their rules split across two rows because of this.

           withCompanyDefaultRow folds every copy into one and puts it in the
           list for everybody, so every admin edits the same record and the
           next save heals the split. It only ever adds or replaces a row,
           never removes one, and never throws — so if it cannot read, the
           list comes back exactly as it would have. */
        const nameFilter = (_d = (filter || []).find((entry) => entry && entry.key === "name")) === null || _d === void 0 ? void 0 : _d.value;
        const withCompanyRow = await (0, companyDefaults_1.withCompanyDefaultRow)(tenantDbName, rows, page, nameFilter);
        const totalItems = count + withCompanyRow.added;
        const totalPages = Math.ceil(totalItems / limit);
        return {
            limit,
            currentPage: page,
            totalItems,
            totalPages,
            rows: withCompanyRow.rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch record info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
UserTemplateRepository.upsert = async (tenantDbName, request, authUser) => {
    var _b, _c, _d;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const UserTemplateModel = (0, UserTemplateModel_1.UserTemplate)(sequelizeInstance);
        const { uuid = null, name, greetings, settings } = request;
        /* The company's rules are held in memory for a minute so they are not
           re-read on every request. Forgetting them here is what stops an
           admin saving a change and then not seeing it take effect for the
           next minute. Cheap, and only ever costs one extra read. */
        const touchesCompanyRules = String(name || "") === companyDefaults_1.COMPANY_DEFAULT_TEMPLATE_NAME || !!uuid;
        let record = null;
        if (uuid) {
            await UserTemplateModel.update({ name, greetings, settings }, { where: { uuid } });
            if (touchesCompanyRules)
                (0, companyDefaults_1.invalidateCompanyDefaults)(tenantDbName);
            return { uuid };
        }
        else {
            record = await UserTemplateModel.create({ name, greetings, settings, created_by: (_b = authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) !== null && _b !== void 0 ? _b : "" });
        }
        if (touchesCompanyRules)
            (0, companyDefaults_1.invalidateCompanyDefaults)(tenantDbName);
        return record;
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
        throw new Error(`Failed to fetch record info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
UserTemplateRepository.remove = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const handlingModel = (0, UserTemplateModel_1.UserTemplate)(sequelizeInstance);
        let response = await handlingModel.destroy({
            where: { uuid },
        });
        /* A deleted row might have been the company's rules, and this is not
           able to tell after the fact, so the held copy is forgotten either
           way. The cost of being wrong is one extra database read. */
        (0, companyDefaults_1.invalidateCompanyDefaults)(tenantDbName);
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch handling info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
UserTemplateRepository.info = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const UserTemplateModel = (0, UserTemplateModel_1.UserTemplate)(sequelizeInstance);
        let response = await UserTemplateModel.findOne({ where: { uuid } });
        return { response };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch record info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=UserTemplateRepository.js.map