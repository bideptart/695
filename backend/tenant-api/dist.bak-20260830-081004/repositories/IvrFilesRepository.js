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
            type: (greetingData === null || greetingData === void 0 ? void 0 : greetingData.type) ? greetingData === null || greetingData === void 0 ? void 0 : greetingData.type : "greeting",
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
IvrFilesRepository.deleteGreeting = async (tenantDbName, tenantUserUuid, greetingData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const Greeting = (0, GreetingModel_1.initGreetingModel)(sequelizeInstance);
    try {
        const deleteGreeting = await Greeting.destroy({
            where: {
                uuid: greetingData === null || greetingData === void 0 ? void 0 : greetingData.uuid,
            },
        });
        if (deleteGreeting > 0) {
            await transaction.commit();
            return deleteGreeting;
        }
        else {
            throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
        }
    }
    catch (error) {
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=IvrFilesRepository.js.map