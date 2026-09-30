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
const database_1 = require("../../config/database");
const AISettingsModel_1 = __importDefault(require("../../models/AISettingsModel"));
const dotenv = require("dotenv");
dotenv.config();
class AISettingController extends BaseController_1.default {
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
    aiSetting(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            const { type, name, agentId } = req.body;
            let customerTxn = yield database_1.sequelize.transaction();
            try {
                const existing = yield AISettingsModel_1.default.findOne({ where: { type: type, name: name, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid }, transaction: customerTxn });
                if (existing) {
                    yield AISettingsModel_1.default.update({ agentId: agentId, name: name, type: type }, { where: { type: type, name: name, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid }, transaction: customerTxn });
                }
                else {
                    yield AISettingsModel_1.default.create({ agentId: agentId, name: name, type: type, created_by_uuid: userData === null || userData === void 0 ? void 0 : userData.uuid, company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid }, { transaction: customerTxn });
                }
                yield customerTxn.commit();
                return response.status(200).json({ status: true, message: 'AI setting saved successfull' });
            }
            catch (err) {
                yield customerTxn.rollback();
                console.error("AI setting Transaction failed:", err);
                return _super.sendError.call(this, response, `Failed to save AI setting due to a server error. Please try again.`);
            }
        });
    }
    aiSettingList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                const getList = yield AISettingsModel_1.default.findAll({
                    where: { company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid },
                    attributes: ["company_uuid", "agentId", "name", "type"],
                    order: [["created_at", "ASC"]],
                });
                return response.status(200).json({
                    status: true,
                    message: "AI settings fetched successfully.",
                    data: getList,
                });
            }
            catch (err) {
                console.error("AI setting list fetch failed:", err);
                return _super.sendError.call(this, response, "Failed to retrieve AI setting data due to a server error. Please try again later.");
            }
        });
    }
}
exports.default = AISettingController;
