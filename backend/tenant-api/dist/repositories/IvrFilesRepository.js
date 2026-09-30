"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.IvrFilesRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const GreetingModel_1 = require("../models/GreetingModel");
const HttpException_1 = require("../exceptions/HttpException");
const mediaOwnership_1 = require("../helpers/mediaOwnership");
const sequelize_1 = require("sequelize");
class IvrFilesRepository {
}
exports.IvrFilesRepository = IvrFilesRepository;
_a = IvrFilesRepository;
IvrFilesRepository.createGreeting = async (tenantDbName, tenantUserUuid, greetingData) => {
    var _b;
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    try {
        const newRingGroup = await Greeting.create({
            user_uuid: tenantUserUuid,
            name: greetingData.name,
            filename: greetingData.filename,
            duration: greetingData.duration,
            size: greetingData.size,
            /* The client's choice when it is greeting / prompt / voicemail,
               else "greeting". Never anything outside the library. */
            type: (0, mediaOwnership_1.normaliseLibraryType)(greetingData === null || greetingData === void 0 ? void 0 : greetingData.type),
            is_default: ((_b = greetingData === null || greetingData === void 0 ? void 0 : greetingData.is_default) !== null && _b !== void 0 ? _b : false)
        }, { transaction });
        // Commit the transaction
        await transaction.commit();
        return newRingGroup;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        console.error("Error creating Greeting: ", error);
        return null;
    }
};
IvrFilesRepository.updateGreeting = async (tenantDbName, tenantUserUuid, greetingData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    try {
        const checkGreetingExist = await Greeting.findOne({
            where: {
                uuid: greetingData === null || greetingData === void 0 ? void 0 : greetingData.greeting_uuid
            }
        });
        if (!checkGreetingExist)
            throw new HttpException_1.HttpException(422, `Greeting does not exist`);
        await Greeting.update({
            name: greetingData === null || greetingData === void 0 ? void 0 : greetingData.name
        }, {
            where: {
                uuid: greetingData === null || greetingData === void 0 ? void 0 : greetingData.greeting_uuid
            }
        });
        // Commit the transaction
        await transaction.commit();
        return true;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
IvrFilesRepository.greetingList = async (tenantDbName, tenantUserUuid, greetingData) => {
    var _b, _c;
    const page = greetingData.page || 1;
    const limit = greetingData.limit || 10;
    const sort = (greetingData === null || greetingData === void 0 ? void 0 : greetingData.sort)
        ? greetingData === null || greetingData === void 0 ? void 0 : greetingData.sort
        : { key: "created_at", desc: true };
    const sortBy = (sort === null || sort === void 0 ? void 0 : sort.key) || "created_at";
    const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
    const type = (_b = greetingData === null || greetingData === void 0 ? void 0 : greetingData.type) !== null && _b !== void 0 ? _b : "all";
    const search = (_c = greetingData === null || greetingData === void 0 ? void 0 : greetingData.search) !== null && _c !== void 0 ? _c : null;
    const where = {};
    if (type != "all") {
        where.type = type;
    }
    if (search) {
        where.name = { [sequelize_1.Op.like]: `%${search}%` };
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    const { count, rows: greetings } = await Greeting.findAndCountAll({
        distinct: true,
        attributes: ["uuid", "user_uuid", "name", "filename", "duration", "size", "is_default", "type", "created_at",],
        where,
        limit,
        offset: (page - 1) * limit,
        order: [[sortBy, sortOrder]],
    });
    const totalPages = Math.ceil(count / limit);
    return {
        limit,
        currentPage: page,
        totalItems: count,
        totalPages,
        rows: greetings,
    };
};
/* The row for one file name, or null. The bucket key is
   `<company>/<folder>/<filename>` and `filename` is unique per upload, so this
   is how the file-delete route finds out who uploaded a file. */
IvrFilesRepository.findByFilename = async (tenantDbName, request) => {
    var _b;
    const filename = String((_b = request === null || request === void 0 ? void 0 : request.filename) !== null && _b !== void 0 ? _b : "").trim();
    if (!filename)
        return null;
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    return Greeting.findOne({
        attributes: ["uuid", "user_uuid", "name", "filename", "type", "is_default", "created_at"],
        where: { filename },
    });
};
/**
 * Delete one row, if the caller may.
 *
 * The rule (helpers/mediaOwnership.ts): an admin may delete any recording in
 * the company; anyone else only what they uploaded; stock recordings never.
 * Returns the row that was removed so the caller can take the file down too.
 */
IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    const row = await Greeting.findOne({
        attributes: ["uuid", "user_uuid", "name", "filename", "type", "is_default"],
        where: { uuid: greetingData === null || greetingData === void 0 ? void 0 : greetingData.uuid },
    });
    if (!row) {
        throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
    }
    const decision = (0, mediaOwnership_1.libraryDeleteDecision)({ uuid: caller === null || caller === void 0 ? void 0 : caller.user_uuid, role: caller === null || caller === void 0 ? void 0 : caller.role }, { user_uuid: row.user_uuid, is_default: row.is_default });
    if (!decision.allowed) {
        throw new HttpException_1.HttpException(403, decision.reason);
    }
    const transaction = await sequelizeInstance.transaction();
    try {
        const deleted = await Greeting.destroy({
            where: { uuid: row.uuid },
            transaction,
        });
        if (deleted === 0) {
            throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
        }
        await transaction.commit();
        return {
            deleted,
            uuid: row.uuid,
            filename: row.filename,
            type: row.type,
            user_uuid: row.user_uuid,
        };
    }
    catch (error) {
        await transaction.rollback();
        if (error instanceof HttpException_1.HttpException)
            throw error;
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=IvrFilesRepository.js.map