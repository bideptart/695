"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ContactRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const ContactModel_1 = require("../models/ContactModel");
class ContactRepository {
}
exports.ContactRepository = ContactRepository;
_a = ContactRepository;
ContactRepository.list = async (tenantDbName, request, authUser) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        const { limit = 100, page = 1, sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : { key: "created_at", desc: true } } = request;
        const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "created_at";
        const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
        const offset = (page - 1) * limit;
        const where = {
            user_uuid: authUser.userUuid
        };
        const queryObject = { where, limit, offset, order: [[sortBy, sortOrder]] };
        const { count, rows } = await ContactModel.findAndCountAll(queryObject);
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
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ContactRepository.bulkUpsert = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        const { uuid = null, name, user_uuid, email, phone, address, country, state, city, zip, profile } = request;
        let contact = null;
        if (uuid) {
            contact = await ContactModel.update({ name, user_uuid, email, phone: phone.replace("+", ""), address, country, state, city, zip, profile }, { where: { uuid } });
        }
        else {
            contact = await ContactModel.create(request);
        }
        return contact;
    }
    catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            // Handle Sequelize unique constraint errors
            const uniqueField = (_c = (_b = error.errors) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.path; // Field causing the error
            const errorMessage = uniqueField
                ? `${uniqueField} must be unique.`
                : "A unique constraint error occurred.";
            throw new Error(errorMessage);
        }
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ContactRepository.upsert = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        const { uuid = null, name, user_uuid, email, phone, address, country, state, city, zip, profile } = request;
        let contact = null;
        if (uuid) {
            contact = await ContactModel.update({ name, user_uuid, email, phone: phone.replace("+", ""), address, country, state, city, zip, profile }, { where: { uuid } });
        }
        else {
            contact = await ContactModel.create(request);
        }
        return contact;
    }
    catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            // Handle Sequelize unique constraint errors
            const uniqueField = (_c = (_b = error.errors) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.path; // Field causing the error
            const errorMessage = uniqueField
                ? `${uniqueField} must be unique.`
                : "A unique constraint error occurred.";
            throw new Error(errorMessage);
        }
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ContactRepository.remove = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        let response = await ContactModel.destroy({
            where: { uuid },
        });
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ContactRepository.markFav = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        let response = await ContactModel.findOne({ where: { uuid } });
        if (response) {
            response.favourite = response.favourite === 0 ? 1 : 0;
            await response.save();
        }
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
ContactRepository.info = async (tenantDbName, phone) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const ContactModel = (0, ContactModel_1.Contact)(sequelizeInstance);
        let response = await ContactModel.findOne({ where: { phone: phone.replace("+", "") } });
        return { name: response.name, profile: response.profile };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch contact info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=ContactRepository.js.map