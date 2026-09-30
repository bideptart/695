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
const User_1 = __importDefault(require("../../models/User"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const ContactApiService_1 = require("../../services/ContactApiService");
const WebhookModel_1 = __importDefault(require("../../models/WebhookModel"));
const SmsController_1 = require("../SmsController");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const Company_1 = __importDefault(require("../../models/Company"));
const dotenv = require("dotenv");
dotenv.config();
class ZapierController extends BaseController_1.default {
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
    static checkAuth(api_key) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                if (!api_key) {
                    return { status: 422, success: false, message: "Please provide api key!" };
                }
                const checkUserExist = yield User_1.default.findOne({ where: { uuid: api_key } });
                if (!checkUserExist) {
                    return { status: 422, success: false, message: 'Invalid API key. Please provide a valid one.' };
                }
                return { status: 200, success: true, message: 'User Authorized' };
            }
            catch (error) {
                return { status: 422, success: false, message: error === null || error === void 0 ? void 0 : error.message };
            }
        });
    }
    checkUserAuthorization(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                let api_key = req.query.api_key;
                let response = yield ZapierController.checkAuth(api_key);
                return res.status(((_a = response.status) !== null && _a !== void 0 ? _a : 500)).send(response);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
    getUserDidNumbers(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                if (!req.query.api_key) {
                    return res.status(422).json({ success: false, message: "Please provide api key!" });
                }
                let api_key = (_a = req === null || req === void 0 ? void 0 : req.query) === null || _a === void 0 ? void 0 : _a.api_key;
                const checkUserExist = yield User_1.default.findOne({ where: { uuid: api_key } });
                if (!checkUserExist) {
                    return res.status(422).json({ success: false, message: "You have entered invalid api key. Please enter valid api key" });
                }
                const getDidNumbers = yield DIDNumber_1.default.findAll({ where: { user_uuid: api_key }, attributes: ['uuid', 'did_number'] });
                if (getDidNumbers === null || getDidNumbers === void 0 ? void 0 : getDidNumbers.length) {
                    getDidNumbers.map({
                        uuid: getDidNumbers.did_number,
                        did_number: getDidNumbers.did_number
                    });
                    return res.status(200).send([...getDidNumbers]);
                }
                else {
                    return res.status(200).send({ success: true, message: 'DID number not found!' });
                }
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
    createContact(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                yield WebhookModel_1.default.create({ response: JSON.stringify(req.query) });
                let api_key = req.query.api_key;
                let response = yield ZapierController.checkAuth(api_key);
                if ((response === null || response === void 0 ? void 0 : response.success) === false) {
                    return res.status(422).send(response);
                }
                const getUserInfo = yield User_1.default.findOne({ where: { uuid: api_key }, attributes: { exclude: ["id", "password"] } });
                req.query.phone = yield CommonHelper_1.default.sanitizePhoneNumber(req.query.phone, false);
                req.body = req.query;
                req.auth = getUserInfo;
                if ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.api_key) {
                    delete req.body.api_key;
                } // Deleting in case if the hit came from zapier webhook
                const getCompany = yield Company_1.default.findOne({ where: { uuid: getUserInfo === null || getUserInfo === void 0 ? void 0 : getUserInfo.company_uuid }, attributes: ['db_name'] });
                const domain = getCompany === null || getCompany === void 0 ? void 0 : getCompany.db_name.replace("mcm_", "").concat((_b = process.env.DOMAIN_SUFFIX) !== null && _b !== void 0 ? _b : "").replace("@", ".");
                req.auth.domain = domain;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/add", "POST", req.body, // Data if it's a POST request
                req.auth);
                return res.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
    validateContact(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return res.status(200).json([{
                    name: "heena",
                    lastname: "verma",
                    email: "heena@gmail.com",
                    phone: "+91987543210"
                }]);
        });
    }
    sendSms(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                yield WebhookModel_1.default.create({ response: JSON.stringify(req.query) });
                let api_key = req.query.api_key;
                let response = yield ZapierController.checkAuth(api_key);
                if ((response === null || response === void 0 ? void 0 : response.success) === false) {
                    return res.status(422).send(response);
                }
                const getUserInfo = yield User_1.default.findOne({ where: { uuid: api_key }, attributes: { exclude: ["id", "password"] } });
                let smsController = new SmsController_1.SmsController();
                req.auth = getUserInfo;
                req.query.from = yield CommonHelper_1.default.sanitizePhoneNumber(req.query.from, false);
                req.query.to = yield CommonHelper_1.default.sanitizePhoneNumber(req.query.to, false);
                req.body = req === null || req === void 0 ? void 0 : req.query;
                yield smsController.sendSms(req, res);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Something went wrong");
            }
        });
    }
}
exports.default = ZapierController;
