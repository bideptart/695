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
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const emailHelper_1 = require("../../helpers/emailHelper");
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const User_1 = __importDefault(require("../../models/User"));
const Company_1 = __importDefault(require("../../models/Company"));
const TenantApiService_1 = require("../../services/TenantApiService");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
class V1Controller extends BaseController_1.default {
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
    sendMessage(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const { uuid: from_user_uuid, db_name } = req.auth;
            const { from, to, text, to_user: to_user_uuid = null, service_type = "telnyx" } = req.body;
            let contact_info = {
                contactName: "",
                contactProfilePic: ""
            };
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `contact/info/${to.replace("+", "")}`, // Tenant API endpoint
                "GET", {}, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                contact_info = {
                    contactName: (_c = (_b = (_a = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.name,
                    contactProfilePic: (_f = (_e = (_d = tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result) === null || _f === void 0 ? void 0 : _f.profile
                };
            }
            catch (error) {
            }
            let response = yield (0, emailHelper_1.sendSMS)(Object.assign({ from: from.startsWith("+") ? from : "+" + from, to: to.startsWith("+") ? to : "+" + from, text, to_user_uuid, from_user_uuid, service_type }, contact_info));
            if (response.success) {
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
            }
            return _super.sendError.call(this, res, (_h = (_g = response === null || response === void 0 ? void 0 : response.data) === null || _g === void 0 ? void 0 : _g.message) !== null && _h !== void 0 ? _h : globalResponse_1.default.FAILURE);
        });
    }
    smsList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid: user_uuid } = req.auth;
            const { did_number = null } = req.body;
            let params = { user_uuid, did_number: null };
            if (did_number) {
                params.did_number = did_number.startsWith("+") ? did_number : '+' + did_number;
            }
            let response = yield (0, emailHelper_1.smsList)(params);
            if (response.success) {
                let _data = response === null || response === void 0 ? void 0 : response.data;
                let numbers = _data.map((_value) => _value.to.replace("+", ""));
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response === null || response === void 0 ? void 0 : response.data);
            }
            return _super.sendError.call(this, res, (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.message) !== null && _b !== void 0 ? _b : "Unable to retrieved sms list");
        });
    }
    chatList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { chat_id } = req.body;
            let response = yield (0, emailHelper_1.chatList)({ chat_id });
            if (response.success) {
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response === null || response === void 0 ? void 0 : response.data);
            }
            return _super.sendError.call(this, res, (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.message) !== null && _b !== void 0 ? _b : "Unable to retrieved chat list");
        });
    }
    incomingSms(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const { data } = req.body;
            if ((data === null || data === void 0 ? void 0 : data.event_type) === "message.received" && ((_a = data === null || data === void 0 ? void 0 : data.payload) === null || _a === void 0 ? void 0 : _a.to)) {
                let to_user = CommonHelper_1.default.sanitizePhoneNumber((_b = data === null || data === void 0 ? void 0 : data.payload) === null || _b === void 0 ? void 0 : _b.to, false);
                const source = CommonHelper_1.default.sanitizePhoneNumber((_d = (_c = data === null || data === void 0 ? void 0 : data.payload) === null || _c === void 0 ? void 0 : _c.from) === null || _d === void 0 ? void 0 : _d.phone_number, false);
                const findDid = yield DIDNumber_1.default.findOne({
                    where: { did_number: to_user }
                });
                if (findDid) {
                    const findCompany = yield Company_1.default.findOne({ where: { uuid: (_e = findDid === null || findDid === void 0 ? void 0 : findDid.company_uuid) !== null && _e !== void 0 ? _e : "" } });
                    const findUser = yield User_1.default.findOne({ where: { uuid: (_f = findDid === null || findDid === void 0 ? void 0 : findDid.user_uuid) !== null && _f !== void 0 ? _f : findDid === null || findDid === void 0 ? void 0 : findDid.created_by } });
                    let from_contact_uuid = "";
                    let from_contact_name = "";
                    let contactProfilePic = "";
                    // if (findUser) {
                    //     const ContactApiResponse: any = await ContactApiService.fetchContactByPhone(
                    //         `find/${source}`,
                    //         {
                    //             company_uuid: findUser.company_uuid,
                    //             uuid: findUser.uuid
                    //         }
                    //     );
                    //     if (ContactApiResponse?.data?.phone) {
                    //         from_contact_uuid = ContactApiResponse?.data?.uuid ?? "";
                    //         from_contact_name = `${ContactApiResponse?.data?.first_name ?? ""} ${ContactApiResponse?.data?.last_name ?? ""}`;
                    //         contactProfilePic = ContactApiResponse?.data?.profile ?? "";
                    //     }
                    // }
                    let to_company_uuid = findDid.company_uuid;
                    let to_user_uuid = (_g = findDid.user_uuid) !== null && _g !== void 0 ? _g : findDid.created_by;
                    let to_user_name = (findUser === null || findUser === void 0 ? void 0 : findUser.first_name) ? (findUser === null || findUser === void 0 ? void 0 : findUser.first_name) + " " + (findUser === null || findUser === void 0 ? void 0 : findUser.last_name) : "";
                    let to_user_profile = findUser === null || findUser === void 0 ? void 0 : findUser.profile;
                    let to_user_extension = (_h = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _h !== void 0 ? _h : "";
                    let to_did_uuid = findDid.uuid;
                    let to_did_name = findDid.did_name;
                    let to_domain = findCompany === null || findCompany === void 0 ? void 0 : findCompany.db_name.replace("mcm_", "").concat((_j = process.env.DOMAIN_SUFFIX) !== null && _j !== void 0 ? _j : "").replace("@", ".");
                    let response = yield (0, emailHelper_1.inboundSms)(Object.assign(Object.assign({}, req.body), { from_user_uuid: null, to_user_uuid, to_user_name, to_user_profile, to_did_name, to_did_uuid, to_domain, from_contact_uuid, from_contact_name, to_user_extension, to_company_uuid, contactName: from_contact_name, contactProfilePic }));
                    if (response.success) {
                        return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response === null || response === void 0 ? void 0 : response.data);
                    }
                }
                return _super.sendError.call(this, res, globalResponse_1.default.NO_RECORD);
            }
        });
    }
}
exports.default = V1Controller;
