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
const User_1 = __importDefault(require("../models/User"));
const userResponse_1 = __importDefault(require("../responses/userResponse"));
const BaseController_1 = __importDefault(require("./BaseController"));
const Company_1 = __importDefault(require("../models/Company"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const sequelize_1 = require("sequelize");
const Plan_1 = __importDefault(require("../models/Plan"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const authResponse_1 = __importDefault(require("../responses/authResponse"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
class ValidatorController extends BaseController_1.default {
    did(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { did_number } = req.body;
            const count = yield DIDNumber_1.default.count({ where: { did_number } });
            if (count > 0)
                return _super.sendError.call(this, res, authResponse_1.default.DID_NOT_UNIQUE);
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    account(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const headerOrgId = req.headers["x-org-id"];
            const normalizedWebsiteUuid = typeof headerOrgId === "string" ? headerOrgId.trim() : "";
            const { email, company_name, plan_uuid, phone, } = req.body;
            const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            const userLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        { email }, // Check for the provided email
                        { phone: normalizedPhone }, // Check for the provided phone
                    ],
                },
            };
            if (normalizedWebsiteUuid) {
                userLookup.include = [
                    {
                        model: Company_1.default,
                        as: "company",
                        attributes: ["uuid", "website_uuid"],
                        where: {
                            website_uuid: normalizedWebsiteUuid,
                        },
                        required: true,
                    },
                ];
            }
            let _user = yield User_1.default.findOne(userLookup);
            if (_user)
                return _super.sendError.call(this, res, _user.email === email ? authResponse_1.default.EMAIL_NOT_UNIQUE : authResponse_1.default.PHONE_NOT_UNIQUE);
            const companyWhere = { name: company_name };
            if (normalizedWebsiteUuid) {
                companyWhere.website_uuid = normalizedWebsiteUuid;
            }
            let count = yield Company_1.default.count({ where: companyWhere });
            if (count > 0)
                return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            let model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!model)
                return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
            // const license_cost = parseFloat(plan_cost) * licenses;
            // let total_cost = license_cost;
            // total_cost = parseFloat(total_cost.toFixed(2));
            // if (total_cost != parseFloat(amount))
            //   return super.sendSuccess(res, USER.PRICE_MISMATCH, {
            //     plan_cost,
            //     license_cost,
            //     total_cost,
            //   });
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
}
exports.default = ValidatorController;
