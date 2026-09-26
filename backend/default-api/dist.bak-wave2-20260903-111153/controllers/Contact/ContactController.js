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
const ResponseModel_1 = require("../../base/ResponseModel");
const ContactApiService_1 = require("../../services/ContactApiService");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const User_1 = __importDefault(require("../../models/User"));
const ContactValidator_1 = require("../../validators/ContactValidator");
const UserController_1 = __importDefault(require("../UserController"));
const Company_1 = __importDefault(require("../../models/Company"));
const TenantApiService_1 = require("../../services/TenantApiService");
const SmsApiService_1 = require("../../services/SmsApiService");
const inputSecurity_1 = require("../../utils/inputSecurity");
const dotenv = require("dotenv");
dotenv.config();
const userMethods = new UserController_1.default();
const CONTACT_NAME_PATHS = [
    ["first_name"],
    ["last_name"],
    ["firstName"],
    ["lastName"],
    ["name"],
    ["name", "first"],
    ["name", "last"],
    ["name", "firstName"],
    ["name", "lastName"],
];
const getValueAtPath = (payload, path) => path.reduce((value, key) => value === null || value === void 0 ? void 0 : value[key], payload);
const hasUnsafeContactName = (payload) => {
    if (Array.isArray(payload)) {
        return payload.some(hasUnsafeContactName);
    }
    if (!payload || typeof payload !== "object") {
        return false;
    }
    return CONTACT_NAME_PATHS.some((path) => (0, inputSecurity_1.hasHtmlMarkup)(getValueAtPath(payload, path))) ||
        Object.values(payload).some((value) => hasUnsafeContactName(value));
};
const hasUnsafeContactInput = (payload) => hasUnsafeContactName(payload) || (0, inputSecurity_1.hasUnsafeContactText)(payload);
class ContactController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.contactList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/list", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.bulkUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                if (hasUnsafeContactInput(request.body)) {
                    return response.status(422).json({
                        success: false,
                        message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                    });
                }
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/bulk/upsert", "POST", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                const result = ((_b = (_a = apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.data) || ((_e = (_d = (_c = apiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if (result) {
                    // await TenantApiService.callTenantApi(
                    //     request.auth?.db_name!,
                    //     "update/contact-data", // Tenant API endpoint
                    //     "POST",
                    //     {
                    //         contact_uuid: result._id, phone: result?.contact?.phone, name: `${result?.name?.first || ''} ${result?.name?.last || ''}`
                    //     },
                    //     request?.auth,
                    // );
                }
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.upsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            try {
                if (hasUnsafeContactInput(request.body)) {
                    return response.status(422).json({
                        success: false,
                        message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                    });
                }
                const crmDetails = yield CommonHelper_1.default.getCrmDetails(((_a = request.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || null, ((_b = request.auth) === null || _b === void 0 ? void 0 : _b.website_uuid) || null);
                let requestBody = Object.assign(Object.assign({}, request.body), { crm_details: crmDetails });
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/upsert", "POST", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                const result = ((_d = (_c = apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) || ((_g = (_f = (_e = apiResponse.data) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result);
                if (result) {
                    const contactName = `${((_h = result === null || result === void 0 ? void 0 : result.name) === null || _h === void 0 ? void 0 : _h.first) || ''} ${((_j = result === null || result === void 0 ? void 0 : result.name) === null || _j === void 0 ? void 0 : _j.last) || ''}`.trim();
                    const contactData = {
                        contact_uuid: result._id,
                        phone: (_k = result === null || result === void 0 ? void 0 : result.contact) === null || _k === void 0 ? void 0 : _k.phone,
                        name: contactName,
                        deleted: false,
                        type: result === null || result === void 0 ? void 0 : result.type,
                    };
                    void (() => __awaiter(this, void 0, void 0, function* () {
                        var _a;
                        try {
                            const syncResults = yield Promise.allSettled([
                                TenantApiService_1.TenantApiService.callTenantApi((_a = request.auth) === null || _a === void 0 ? void 0 : _a.db_name, "update/contact-data", // Tenant API endpoint
                                "POST", contactData, request === null || request === void 0 ? void 0 : request.auth),
                                SmsApiService_1.SmsApiService.callSmsApi("sms/update-contact-data", "POST", {
                                    to: contactData.phone,
                                    contact_uuid: contactData.contact_uuid,
                                    name: contactData.name,
                                    deleted: contactData.deleted,
                                }, request === null || request === void 0 ? void 0 : request.auth),
                            ]);
                            syncResults.forEach((syncResult, index) => {
                                if (syncResult.status === "rejected") {
                                    const service = index === 0 ? "tenant" : "SMS";
                                    console.error(`ContactController ~ ${service} contact sync error:`, syncResult.reason);
                                }
                            });
                        }
                        catch (error) {
                            console.error("ContactController ~ contact sync error:", error);
                        }
                    }))();
                }
                // const contactResponse = await CRMApiService.callCRMApi(
                //     "crm/integrated/create-contact",
                //     "POST",
                //     requestBody, // Data if it's a POST request
                //     req?.user,
                // );
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.addAiContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                let requestData = request.body;
                if (hasUnsafeContactInput(requestData)) {
                    return response.status(422).json({
                        success: false,
                        message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                    });
                }
                const companyUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) || (requestData === null || requestData === void 0 ? void 0 : requestData.companyUuid) || "").trim();
                if (!companyUuid) {
                    return response.status(422).json({ message: `company_uuid is required` });
                }
                const company = yield Company_1.default.findOne({ where: { uuid: companyUuid } });
                if (!company) {
                    return response.status(422).json({ message: `Company not found` });
                }
                const domain = company === null || company === void 0 ? void 0 : company.db_name.replace("mcm_", "").concat((_a = process.env.DOMAIN_SUFFIX) !== null && _a !== void 0 ? _a : "").replace("@", ".");
                const postedData = Object.assign(Object.assign({}, requestData), { company_uuid: company === null || company === void 0 ? void 0 : company.uuid, domain: domain, db_name: company === null || company === void 0 ? void 0 : company.db_name });
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/add/ai", "POST", postedData);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.updateContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                if (hasUnsafeContactInput(request.body)) {
                    return response.status(422).json({
                        success: false,
                        message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                    });
                }
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/update", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.deleteContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            try {
                const req = request.auth;
                const crmDetails = yield CommonHelper_1.default.getCrmDetails((req === null || req === void 0 ? void 0 : req.company_uuid) || null, (req === null || req === void 0 ? void 0 : req.website_uuid) || null);
                let requestData = Object.assign(Object.assign({}, request.body), { crm_details: crmDetails });
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/delete", "DELETE", requestData, // Data if it's a POST request
                req);
                const result = ((_a = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) || ((_c = (_b = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.data) || ((_f = (_e = (_d = contactApiResponse.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.result);
                if (result && result.deleted_count) {
                    for (const user of result === null || result === void 0 ? void 0 : result.deleted_users) {
                        try {
                            TenantApiService_1.TenantApiService.callTenantApi((_g = request.auth) === null || _g === void 0 ? void 0 : _g.db_name, "update/contact-data", // Tenant API endpoint
                            "POST", {
                                contact_uuid: user === null || user === void 0 ? void 0 : user._id,
                                phone: user === null || user === void 0 ? void 0 : user.phone,
                                name: null,
                                deleted: true
                            }, request === null || request === void 0 ? void 0 : request.auth);
                            SmsApiService_1.SmsApiService.callSmsApi("sms/update-contact-data", // SMS API endpoint
                            "POST", {
                                to: user === null || user === void 0 ? void 0 : user.phone
                            }, request === null || request === void 0 ? void 0 : request.auth);
                        }
                        catch (error) {
                            console.error(" ContactController ~ error:", error);
                        }
                    }
                }
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.contactDetails = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/detail", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.contactDialerPhoneInfo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/dialer-phone-info", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        // public contactActivityNoteSave = async (request: IRequest, response: Response): Promise<any> => {
        //     try {
        //         const req = request.auth as IAuth;
        //         let requestData: IContactActivityNoteSaveRequest = request.body;
        //         const contactApiResponse = await ContactApiService.callContactApi(
        //             "contact/activity-note/save",
        //             "POST",
        //             requestData, // Data if it's a POST request
        //             req,
        //         );
        //         return response.status(200).json(contactApiResponse.data);
        //     } catch (error: any) {
        //         if (error instanceof ContactApiError) {
        //             return response.status(error.statusCode).send(
        //                 new ResponseModel({
        //                     success: false,
        //                     error: {
        //                         message: error?.message,
        //                     }
        //                 })
        //             );
        //         } else {
        //             return response.status(500).send(
        //                 new ResponseModel({
        //                     success: false,
        //                     error: {
        //                         message: `${error?.message}`,
        //                     }
        //                 })
        //             );
        //         }
        //     }
        // };
        this.contactActivityList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/activity/list", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.contactCampaignActivityList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/campaign-activity/list", "POST", requestData, // Data if it's a POST request
                req);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.contactActivityCallSave = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestData = request.body;
                const getUser = yield UserController_1.default.getContactActivityUserData(requestData);
                let callReceivers = [];
                if (requestData === null || requestData === void 0 ? void 0 : requestData.extension) {
                    let getExtensionUser = yield User_1.default.findOne({ where: { extension: requestData === null || requestData === void 0 ? void 0 : requestData.extension, company_uuid: requestData === null || requestData === void 0 ? void 0 : requestData.accountcode } });
                    callReceivers.push({
                        user_uuid: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.uuid,
                        first_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.first_name,
                        last_name: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.last_name,
                        email: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.email,
                        extension: getExtensionUser === null || getExtensionUser === void 0 ? void 0 : getExtensionUser.extension
                    });
                    requestData.callReceivers = callReceivers;
                }
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/activity-call/save", "POST", requestData, // Data if it's a POST request
                getUser);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.searchContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/search", "POST", requestData);
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.contactActivityCallTranscriptionSave = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestData = request.body;
                const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/activity-call-transcription/save", "POST", requestData // Data if it's a POST request
                );
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.phoneInfo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const { error, value } = ContactValidator_1.userPhoneInfo.validate(request.body);
                if (error) {
                    return BaseController_1.default.sendErrorStatic(response, error.details[0].message, 422);
                }
                const requestData = value;
                const req = request.auth;
                // if (requestData?.ext?.length > 4 && !requestData?.ext.includes('+')) {
                //     requestData.ext = CommonHelper.sanitizePhoneNumber(requestData?.ext);
                // }
                // const contactApiResponse = await ContactApiService.callContactApi(
                //     "contact/find/info",
                //     "POST",
                //     requestData, // Data if it's a POST request
                //     req,
                // ); 
                // if (contactApiResponse?.data?.data?.result != null) {
                //     return response.status(200).json(contactApiResponse.data);
                // }
                // const plainPhone = requestData?.phone?.startsWith('+')
                //     ? requestData.phone.slice(1)
                //     : requestData.phone;
                // const plusPhone = `+${plainPhone}`;
                const result = yield User_1.default.findOne({
                    attributes: [
                        "first_name",
                        "last_name",
                    ],
                    where: {
                        company_uuid: req === null || req === void 0 ? void 0 : req.company_uuid,
                        extension: requestData === null || requestData === void 0 ? void 0 : requestData.ext
                    }
                });
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    },
                }));
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                        }
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.groupUpsert = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/add", "POST", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.groupList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/list", "POST", requestBody, request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.groupContactLeadList = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/contact-lead/list", "POST", requestBody, request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.groupDelete = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/delete", "POST", requestBody, request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.sync = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/sync", "POST", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.updateTag = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/tag", "POST", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.sourceUpdate = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/source/update", "DELETE", requestBody, // Data if it's a POST request
                request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.contactUpload = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                if (!(request === null || request === void 0 ? void 0 : request.file)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    }));
                }
                const requestObj = { file: request.file, body: request.body };
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/upload", "POST", requestObj, request === null || request === void 0 ? void 0 : request.auth);
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.contactExport = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/export", "GET", request.query, request === null || request === void 0 ? void 0 : request.auth, { responseType: "stream" });
                const format = `${((_a = request === null || request === void 0 ? void 0 : request.query) === null || _a === void 0 ? void 0 : _a.format) || "csv"}`.toLowerCase() === "xlsx" ? "xlsx" : "csv";
                const fallbackFileName = `contacts_export.${format}`;
                const rawContentType = (_b = apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.headers) === null || _b === void 0 ? void 0 : _b["content-type"];
                const contentType = typeof rawContentType === "string" || typeof rawContentType === "number"
                    ? rawContentType
                    : "application/octet-stream";
                const rawContentDisposition = (_c = apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.headers) === null || _c === void 0 ? void 0 : _c["content-disposition"];
                const contentDisposition = typeof rawContentDisposition === "string" || typeof rawContentDisposition === "number"
                    ? rawContentDisposition
                    : `attachment; filename="${fallbackFileName}"`;
                const contentDispositionText = String(contentDisposition);
                const fileNameMatch = contentDispositionText.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
                const safeFileName = (fileNameMatch === null || fileNameMatch === void 0 ? void 0 : fileNameMatch[1]) ? decodeURIComponent(fileNameMatch[1]) : fallbackFileName;
                const exportTotal = (_d = apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.headers) === null || _d === void 0 ? void 0 : _d["x-export-total"];
                response.setHeader("Content-Type", contentType);
                response.setHeader("Content-Disposition", contentDisposition);
                response.setHeader("X-File-Name", safeFileName);
                response.setHeader("Access-Control-Expose-Headers", "Content-Disposition,Content-Type,X-Export-Total,X-File-Name");
                if (exportTotal !== undefined) {
                    response.setHeader("X-Export-Total", String(exportTotal));
                }
                const upstreamStream = apiResponse.data;
                return yield new Promise((resolve, reject) => {
                    upstreamStream.on("error", (streamError) => {
                        if (!response.headersSent) {
                            reject(streamError);
                            return;
                        }
                        response.destroy(streamError);
                    });
                    response.on("finish", () => resolve(response));
                    upstreamStream.pipe(response);
                });
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
        this.info1 = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                let requestBody = request.body;
                let apiResponse;
                if ((requestBody === null || requestBody === void 0 ? void 0 : requestBody.type) === "phone") {
                    requestBody === null || requestBody === void 0 ? true : delete requestBody.type;
                    requestBody === null || requestBody === void 0 ? true : delete requestBody.extension;
                    apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/info", "POST", requestBody, request === null || request === void 0 ? void 0 : request.auth);
                }
                else {
                    apiResponse = yield (userMethods === null || userMethods === void 0 ? void 0 : userMethods.getUserByExtension(request, response));
                }
                return response.status(200).json(apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.data);
            }
            catch (error) {
                const statusCode = error instanceof ContactApiService_1.ContactApiError ? error.statusCode : 500;
                const message = error instanceof Error ? error.message : "Unknown error occurred";
                const service = error instanceof ContactApiService_1.ContactApiError ? error : undefined;
                return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }));
            }
        });
    }
    contactFetch(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                // Call the tenant API using the service
                const ContactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/fetch", // Tenant API endpoint
                "GET", null, //data
                req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(ContactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({ message: error.message });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
    // public async callNotesBySipCallId(req: IRequest, res: Response) {
    //     try {
    //         let requestData: any = req.body;
    //         // Call the tenant API using the service
    //         const ContactApiResponse = await ContactApiService.callContactApi(
    //             "contact/call-notes", // Tenant API endpoint
    //             "POST",
    //             requestData, //data
    //             req?.auth
    //         );
    //         return res.status(200).json(ContactApiResponse.data);
    //     } catch (error) {
    //         if (error instanceof ContactApiError) {
    //             // Handle tenant API-specific errors
    //             return res.status(error.statusCode).json({ message: error.message });
    //         } else {
    //             // Handle generic errors
    //             return res.status(500).json({ message: "Something went wrong" });
    //         }
    //     }
    // }
    getCallNotes(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                let requestData = req.body;
                // Call the tenant API using the service
                const ContactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/call-notes", // Tenant API endpoint
                "POST", requestData, //data
                req === null || req === void 0 ? void 0 : req.auth);
                return res.status(200).json(ContactApiResponse.data);
            }
            catch (error) {
                if (error instanceof ContactApiService_1.ContactApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({ message: error.message });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
}
exports.default = ContactController;
