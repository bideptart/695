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
            var _a, _b;
            const headerOrgId = req.headers["x-org-id"];
            const normalizedWebsiteUuid = typeof headerOrgId === "string" ? headerOrgId.trim() : "";
            const { email, company_name, plan_uuid, phone, } = req.body;
            const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            // One person, one account: the email is matched without regard to case or
            // surrounding spaces, the way every mainstream provider treats it.
            const normalizedEmail = String(email !== null && email !== void 0 ? email : "").trim().toLowerCase();
            const userLookup = {
                where: {
                    // signup-email-first: the pop-up asks about the email on its own, so
                    // only what the body carries is looked up. An empty phone must not be
                    // matched against users whose phone column is empty.
                    [sequelize_1.Op.or]: normalizedPhone
                        ? [{ email: normalizedEmail }, { phone: normalizedPhone }]
                        : [{ email: normalizedEmail }],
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
                return _super.sendError.call(this, res, String((_a = _user.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase() === normalizedEmail
                    ? authResponse_1.default.EMAIL_NOT_UNIQUE
                    : authResponse_1.default.PHONE_NOT_UNIQUE);
            // signup-email-first: a company name and a plan are checked when the body
            // names them. The details screen sends both, and the sign-up itself checks
            // them again before it creates anything. The seat ceiling stays inside the
            // plan block - it reads `model`, which only exists there.
            if (company_name) {
                const companyWhere = { name: company_name };
                if (normalizedWebsiteUuid) {
                    companyWhere.website_uuid = normalizedWebsiteUuid;
                }
                let count = yield Company_1.default.count({ where: companyWhere });
                if (count > 0)
                    return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
            }
            if (plan_uuid) {
                let model = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
                if (!model)
                    return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
                // Seats never above the plan ceiling.
                if (Number(model.licenses) > 0 && Number((_b = req.body) === null || _b === void 0 ? void 0 : _b.licenses) > Number(model.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
            }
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
