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
const ICRM_1 = require("../../interfaces/ICRM");
const ContactApiService_1 = require("../../services/ContactApiService");
const CRMApiService_1 = require("../../services/CRMApiService");
const Company_1 = __importDefault(require("../../models/Company"));
const User_1 = __importDefault(require("../../models/User"));
const TenantApiService_1 = require("../../services/TenantApiService");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const dotenv = require("dotenv");
dotenv.config();
class CRMController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.appendIntegrationDetails = (payload, auth, request) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            let requestData = payload && typeof payload === "object" ? payload : {};
            const crmType = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.type) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
            const requestOriginHeader = (_b = request === null || request === void 0 ? void 0 : request.headers) === null || _b === void 0 ? void 0 : _b.origin;
            const requestRefererHeader = (_c = request === null || request === void 0 ? void 0 : request.headers) === null || _c === void 0 ? void 0 : _c.referer;
            const origin = Array.isArray(requestOriginHeader) ? requestOriginHeader[0] : requestOriginHeader;
            const referer = Array.isArray(requestRefererHeader) ? requestRefererHeader[0] : requestRefererHeader;
            let callbackUrl = null;
            try {
                if (origin) {
                    const parsedOrigin = new URL(origin);
                    callbackUrl = `${parsedOrigin.protocol}//${parsedOrigin.host}/integration`;
                }
                else if (referer) {
                    const parsedReferer = new URL(referer);
                    callbackUrl = `${parsedReferer.protocol}//${parsedReferer.host}/integration`;
                }
            }
            catch (error) {
                callbackUrl = null;
            }
            const companyUuid = String((_e = (_d = auth === null || auth === void 0 ? void 0 : auth.company_uuid) !== null && _d !== void 0 ? _d : requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) !== null && _e !== void 0 ? _e : "").trim();
            const websiteUuid = String((_g = (_f = auth === null || auth === void 0 ? void 0 : auth.website_uuid) !== null && _f !== void 0 ? _f : requestData === null || requestData === void 0 ? void 0 : requestData.website_uuid) !== null && _g !== void 0 ? _g : "").trim();
            if (!companyUuid && !websiteUuid) {
                return Object.assign(Object.assign({}, requestData), { callback_url: (_h = requestData === null || requestData === void 0 ? void 0 : requestData.callback_url) !== null && _h !== void 0 ? _h : callbackUrl });
            }
            if (crmType === ICRM_1.CRMAuthEnum.MS_TEAMS) {
                const crmDetails = yield CommonHelper_1.default.getAzureDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { azure_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.ZOHO) {
                const crmDetails = yield CommonHelper_1.default.getZohoDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { zoho_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.HUBSPOT) {
                const crmDetails = yield CommonHelper_1.default.getHubspotDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { hubspot_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.MONDAY) {
                const crmDetails = yield CommonHelper_1.default.getMondayDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { monday_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.PIPEDRIVE) {
                const crmDetails = yield CommonHelper_1.default.getPipedriveDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { pipedrive_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.ZENDESK) {
                const crmDetails = yield CommonHelper_1.default.getZenddeskDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { zenddesk_details: crmDetails });
            }
            if (crmType === ICRM_1.CRMAuthEnum.SALESFORCE) {
                const crmDetails = yield CommonHelper_1.default.getSalesforceDetails(companyUuid || null, websiteUuid || null);
                requestData = Object.assign(Object.assign({}, requestData), { salesforce_details: crmDetails });
            }
            const response = Object.assign(Object.assign({}, requestData), { callback_url: (_j = requestData === null || requestData === void 0 ? void 0 : requestData.callback_url) !== null && _j !== void 0 ? _j : callbackUrl });
            console.log("CRMController ~ appendIntegrationDetails ~ response:", response);
            return response;
        });
        this.appendWebhookIntegrationDetails = (payload, crmType, auth, request) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const requestData = Array.isArray(payload)
                ? {
                    events: payload,
                    type: crmType,
                }
                : Object.assign(Object.assign({}, (payload && typeof payload === "object" ? payload : {})), { type: (_a = payload === null || payload === void 0 ? void 0 : payload.type) !== null && _a !== void 0 ? _a : crmType });
            return this.appendIntegrationDetails(requestData, auth, request);
        });
        this.auth = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                console.log("CRMController ~ auth ~ req:", req);
                const rawType = request.query.type;
                if (typeof rawType !== "string") {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    }));
                }
                const normalizedType = rawType.toUpperCase();
                const validTypes = Object.values(ICRM_1.CRMAuthEnum);
                const isCRMAuthType = (value) => validTypes.includes(value);
                if (!isCRMAuthType(normalizedType)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    }));
                }
                const requestData = yield this.appendIntegrationDetails({ type: normalizedType }, req, request);
                console.log("CRMController ~ auth ~ requestData:", requestData);
                const crmIdentifier = requestData.type.toLowerCase();
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi(`${crmIdentifier}/auth`, "GET", requestData, // Data if it's a POST request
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
        this.getToken = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const rawType = request.body.type;
                if (typeof rawType !== "string") {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    }));
                }
                const normalizedType = rawType.toUpperCase();
                const validTypes = Object.values(ICRM_1.CRMAuthEnum);
                const isCRMAuthType = (value) => validTypes.includes(value);
                if (!isCRMAuthType(normalizedType)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    }));
                }
                const crmIdentifier = requestData.type.toLowerCase();
                const url = `${crmIdentifier}/get-token`;
                requestData = yield this.appendIntegrationDetails(requestData, req, request);
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi(url, "POST", requestData, // Data if it's a POST request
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
        this.isConnected = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendIntegrationDetails(requestData, req, request);
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("is-connected", "POST", requestData, // Data if it's a POST request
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
        this.disconnect = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const rawType = request.body.type;
                if (typeof rawType !== "string") {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    }));
                }
                const normalizedType = rawType.toUpperCase();
                const validTypes = Object.values(ICRM_1.CRMAuthEnum);
                const isCRMAuthType = (value) => validTypes.includes(value);
                if (!isCRMAuthType(normalizedType)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    }));
                }
                const crmIdentifier = requestData.type.toLowerCase();
                requestData = yield this.appendIntegrationDetails(requestData, req, request);
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi(`${crmIdentifier}/disconnect`, "POST", requestData, // Data if it's a POST request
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
        this.getTokenZoho = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zoho/callback", "POST", requestData, // Data if it's a POST request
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
        this.getTokenPipedrive = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("pipedrive/get-token", "POST", requestData, // Data if it's a POST request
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
        this.createCallLogsPipedrive = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("pipedrive/create-call-log", "POST", requestData, // Data if it's a POST request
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
        this.createContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/create-contact", "POST", requestData, // Data if it's a POST request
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
        this.getContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/create-contact", "POST", requestData, // Data if it's a POST request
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
        this.hubspotWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x;
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.HUBSPOT, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/webhook", "POST", requestData, req);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    console.error("CRMController ~ webhookMsTeamPost ~ CRM API failed, skipping contact webhook");
                    return;
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                const hubspotResults = Array.isArray(result === null || result === void 0 ? void 0 : result.results) && result.results.length
                    ? result.results
                    : [result];
                console.log("CRMController ~ hubspotResults:", hubspotResults);
                for (const hubspotResult of hubspotResults) {
                    if ((hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.settings) && ((_f = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                        const company = yield Company_1.default.findOne({
                            where: {
                                uuid: ((_g = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.hubspotAccount) === null || _g === void 0 ? void 0 : _g.companyId) || ((_h = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.account) === null || _h === void 0 ? void 0 : _h.companyId)
                            }
                        });
                        if (!company) {
                            console.error("CRMController ~ hubspotWebhook ~ Company not found");
                            continue;
                        }
                        const hubspotUserId = ((_j = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.hubspotAccount) === null || _j === void 0 ? void 0 : _j.userId) || ((_k = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.account) === null || _k === void 0 ? void 0 : _k.userId);
                        const userWhere = { company_uuid: company === null || company === void 0 ? void 0 : company.uuid };
                        if (hubspotUserId) {
                            userWhere.uuid = hubspotUserId;
                        }
                        const userDetails = yield User_1.default.findOne({
                            where: userWhere,
                            attributes: ["caller_id", "extension", "role"],
                        });
                        const payload = Object.assign(Object.assign({}, hubspotResult), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                        let domain = ((_l = company === null || company === void 0 ? void 0 : company.db_name) !== null && _l !== void 0 ? _l : "").replace("mcm_", "") +
                            ".mycountrymobile.com";
                        const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("hubspot/contact/webhook", "POST", payload, { company_uuid: company === null || company === void 0 ? void 0 : company.uuid, db_name: company === null || company === void 0 ? void 0 : company.db_name, uuid: hubspotUserId, domain });
                        const contactResult = ((_o = (_m = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) || ((_r = (_q = (_p = contactApiResponse.data) === null || _p === void 0 ? void 0 : _p.data) === null || _q === void 0 ? void 0 : _q.data) === null || _r === void 0 ? void 0 : _r.result);
                        console.log("🚀 ~ CRMController ~ contactResult:", contactResult);
                        const isDeleted = (hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.subscriptionType) === "contact.deletion" ||
                            ((_s = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.event) === null || _s === void 0 ? void 0 : _s.subscriptionType) === "contact.deletion" ||
                            ((_t = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.event) === null || _t === void 0 ? void 0 : _t.changeFlag) === "DELETED" ||
                            ((_u = hubspotResult === null || hubspotResult === void 0 ? void 0 : hubspotResult.events) === null || _u === void 0 ? void 0 : _u.some((event) => (event === null || event === void 0 ? void 0 : event.subscriptionType) === "contact.deletion" ||
                                (event === null || event === void 0 ? void 0 : event.changeFlag) === "DELETED"));
                        if (contactResult) {
                            yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                            "POST", {
                                contact_uuid: contactResult._id,
                                phone: (_v = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _v === void 0 ? void 0 : _v.phone,
                                name: `${((_w = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _w === void 0 ? void 0 : _w.first) || ''} ${((_x = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _x === void 0 ? void 0 : _x.last) || ''}`,
                                deleted: Boolean(isDeleted)
                            }, {
                                company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                db_name: company === null || company === void 0 ? void 0 : company.db_name,
                                uuid: hubspotUserId,
                                domain,
                                caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                                extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                                role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                            });
                        }
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ hubspotWebhook ~ error:", error);
            }
            finally {
                return response.status(200).json({ success: true });
            }
        });
        this.salesforceWebhook = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.SALESFORCE, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("salesforce/webhook", "POST", requestData, req);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    return response.status(422).json({
                        success: false,
                        message: "CRM API failed, skipping contact webhook",
                    });
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                    const company = yield Company_1.default.findOne({
                        where: {
                            uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                        }
                    });
                    if (!company) {
                        return response.status(404).json({
                            success: false,
                            message: "Company not found",
                        });
                    }
                    const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                    const userDetails = accountUserId
                        ? yield User_1.default.findOne({
                            where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;
                    const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                    let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("salesforce/contact/webhook", "POST", payload, {
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        db_name: company === null || company === void 0 ? void 0 : company.db_name,
                        uuid: accountUserId,
                        domain,
                    });
                    const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                    if (contactResult) {
                        void TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                        "POST", {
                            contact_uuid: contactResult._id,
                            phone: (_q = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _q === void 0 ? void 0 : _q.phone,
                            name: `${((_r = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _r === void 0 ? void 0 : _r.first) || ''} ${((_s = result === null || result === void 0 ? void 0 : result.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                            deleted: false
                        }, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                            extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                            role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                        }).catch((error) => {
                            console.error("CRMController ~ salesforceWebhook ~ TenantApiService.callTenantApi error:", error);
                        });
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ salesforceWebhook ~ error:", error);
            }
            finally {
                return response.status(200).json({ success: true });
            }
        });
        this.webhookPipeDrive = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                void (() => __awaiter(this, void 0, void 0, function* () {
                    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
                    requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.PIPEDRIVE, req, request);
                    const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("pipedrive/webhook", "POST", requestData, req);
                    if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                        console.error("CRMController ~ webhookPipeDrive ~ error:", "CRM API failed, skipping contact webhook");
                        return;
                    }
                    const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                    if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                        const company = yield Company_1.default.findOne({
                            where: {
                                uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                            }
                        });
                        if (!company) {
                            console.error("CRMController ~ webhookPipeDrive ~ error:", "Company not found");
                            return;
                        }
                        const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                        const userDetails = accountUserId
                            ? yield User_1.default.findOne({
                                where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                                attributes: ["caller_id", "extension", "role"],
                            })
                            : null;
                        const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                        let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                            ".mycountrymobile.com";
                        const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("pipedrive/contact/webhook", "POST", payload, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                        });
                        const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                        if (contactResult) {
                            void TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                            "POST", {
                                contact_uuid: contactResult._id,
                                phone: (_q = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _q === void 0 ? void 0 : _q.phone,
                                name: `${((_r = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _r === void 0 ? void 0 : _r.first) || ''} ${((_s = result === null || result === void 0 ? void 0 : result.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                                deleted: false
                            }, {
                                company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                db_name: company === null || company === void 0 ? void 0 : company.db_name,
                                uuid: accountUserId,
                                domain,
                                caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                                extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                                role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                            }).catch((error) => {
                                console.error("CRMController ~ webhookPipeDrive ~ TenantApiService.callTenantApi error:", error);
                            });
                        }
                    }
                }))().catch((error) => {
                    console.error("CRMController ~ webhookPipeDrive ~ async processing error:", error);
                });
                return response.sendStatus(204);
            }
            catch (error) {
                console.error("CRMController ~ webhookPipeDrive ~ error:", error);
                console.error("CRMController ~ webhookPipeDrive ~ response:", {
                    statusCode: 204,
                });
                return response.sendStatus(204);
            }
        });
        this.webhookZOHO = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.ZOHO, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zoho/webhook", "POST", requestData, // Data if it's a POST request
                req);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    return response.status(422).json({
                        success: false,
                        message: "CRM API failed, skipping contact webhook",
                    });
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                    const company = yield Company_1.default.findOne({
                        where: {
                            uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                        }
                    });
                    if (!company) {
                        return response.status(404).json({
                            success: false,
                            message: "Company not found",
                        });
                    }
                    const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                    const userDetails = accountUserId
                        ? yield User_1.default.findOne({
                            where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;
                    const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                    let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("zoho/contact/webhook", "POST", payload, {
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        db_name: company === null || company === void 0 ? void 0 : company.db_name,
                        uuid: accountUserId,
                        domain,
                    });
                    const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                    if (contactResult) {
                        yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                        "POST", {
                            contact_uuid: contactResult._id,
                            phone: (_q = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _q === void 0 ? void 0 : _q.phone,
                            name: `${((_r = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _r === void 0 ? void 0 : _r.first) || ''} ${((_s = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                            deleted: false
                        }, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                            extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                            role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                        });
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ webhookZOHO ~ error:", error);
            }
            finally {
                return response.status(200).json({ success: true });
            }
        });
        this.webhookMonday = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.MONDAY, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("monday/webhook", "POST", requestData, // Data if it's a POST request
                req);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    return response.status(422).json({
                        success: false,
                        message: "CRM API failed, skipping contact webhook",
                    });
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                    const company = yield Company_1.default.findOne({
                        where: {
                            uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                        }
                    });
                    if (!company) {
                        return response.status(404).json({
                            success: false,
                            message: "Company not found",
                        });
                    }
                    const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                    const userDetails = accountUserId
                        ? yield User_1.default.findOne({
                            where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;
                    const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                    let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("monday/contact/webhook", "POST", payload, {
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        db_name: company === null || company === void 0 ? void 0 : company.db_name,
                        uuid: accountUserId,
                        domain,
                    });
                    const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                    if (contactResult) {
                        yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                        "POST", {
                            contact_uuid: contactResult._id,
                            phone: (_q = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _q === void 0 ? void 0 : _q.phone,
                            name: `${((_r = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _r === void 0 ? void 0 : _r.first) || ''} ${((_s = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                            deleted: false
                        }, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                            extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                            role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                        });
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ webhookMonday ~ error:", error);
            }
            finally {
                return response.status(200).json({ success: true });
            }
        });
        this.webhookZenddesk = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const req = request.auth;
                let requestData = request.body;
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.ZENDESK, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zendesk/webhook", "POST", requestData, // Data if it's a POST request
                req);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    return response.status(422).json({
                        success: false,
                        message: "CRM API failed, skipping contact webhook",
                    });
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                    const company = yield Company_1.default.findOne({
                        where: {
                            uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                        }
                    });
                    if (!company) {
                        return response.status(404).json({
                            success: false,
                            message: "Company not found",
                        });
                    }
                    const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                    const userDetails = accountUserId
                        ? yield User_1.default.findOne({
                            where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;
                    const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                    let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("zenddesk/contact/webhook", "POST", payload, {
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        db_name: company === null || company === void 0 ? void 0 : company.db_name,
                        uuid: accountUserId,
                        domain,
                    });
                    const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                    if (contactResult) {
                        yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                        "POST", {
                            contact_uuid: contactResult._id,
                            phone: (_q = contactResult === null || contactResult === void 0 ? void 0 : contactResult.contact) === null || _q === void 0 ? void 0 : _q.phone,
                            name: `${((_r = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _r === void 0 ? void 0 : _r.first) || ''} ${((_s = contactResult === null || contactResult === void 0 ? void 0 : contactResult.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                            deleted: false
                        }, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                            extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                            role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                        });
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ webhookMonday ~ error:", error);
            }
            finally {
                return response.status(200).json({ success: true });
            }
        });
        this.webhookMsTeams = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const req = request.auth;
                let requestData = request.query;
                console.log("CRMController ~ webhookMsTeams ~ requestData:", requestData);
                // const contactApiResponse = await CRMApiService.callCRMApi(
                //     "ms_teams/webhook",
                //     "POST",
                //     requestData, // Data if it's a POST request
                //     req,
                // );
                requestData = {
                    validationToken: Array.isArray(requestData.validationToken) ? requestData.validationToken[0] : requestData.validationToken
                };
                requestData = yield this.appendWebhookIntegrationDetails(requestData, ICRM_1.CRMAuthEnum.MS_TEAMS, req, request);
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("ms_teams/outlook/webhook", "POST", requestData, // Data if it's a POST request
                req);
                response.set("Content-Type", "text/plain");
                return response.status(202).send((_b = (_a = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result);
            }
            catch (error) {
                console.error("CRMController ~ webhookMsTeams ~ error:", error);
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
            finally {
                response.set("Content-Type", "text/plain");
                return response.status(202).send({});
            }
        });
        this.webhookMsTeamPost = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const req = request.auth;
                let requestData = request.query;
                let requestBody = request.body;
                console.log("CRMController ~ webhookMsTeams ~ requestData:", requestData);
                console.log("CRMController ~ webhookMsTeams ~ requestBody:", requestBody);
                requestData = {
                    validationToken: Array.isArray(requestData.validationToken) ? requestData.validationToken[0] : requestData.validationToken
                };
                requestBody = yield this.appendWebhookIntegrationDetails(requestBody, ICRM_1.CRMAuthEnum.MS_TEAMS, req, request);
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("ms_teams/outlook/webhook", "POST", requestBody, // Data if it's a POST request
                req, requestData);
                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    console.error("CRMController ~ webhookMsTeamPost ~ error:", "CRM API failed, skipping contact webhook");
                }
                const result = ((_b = (_a = crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result);
                if ((result === null || result === void 0 ? void 0 : result.settings) && ((_f = result === null || result === void 0 ? void 0 : result.settings) === null || _f === void 0 ? void 0 : _f.contacts2WaySync)) {
                    const company = yield Company_1.default.findOne({
                        where: {
                            uuid: (_g = result === null || result === void 0 ? void 0 : result.account) === null || _g === void 0 ? void 0 : _g.companyId
                        }
                    });
                    if (!company) {
                        console.error("CRMController ~ webhookMsTeamPost ~ error:", "Company not found");
                        return;
                    }
                    const accountUserId = (_h = result === null || result === void 0 ? void 0 : result.account) === null || _h === void 0 ? void 0 : _h.userId;
                    const userDetails = accountUserId
                        ? yield User_1.default.findOne({
                            where: { uuid: accountUserId, company_uuid: company === null || company === void 0 ? void 0 : company.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;
                    const payload = Object.assign(Object.assign({}, result), { db_name: (company === null || company === void 0 ? void 0 : company.db_name) || null });
                    let domain = ((_j = company === null || company === void 0 ? void 0 : company.db_name) !== null && _j !== void 0 ? _j : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    const contactApiResponse = yield ContactApiService_1.ContactApiService.callContactApi("ms_teams/contact/webhook", "POST", payload, {
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        db_name: company === null || company === void 0 ? void 0 : company.db_name,
                        uuid: accountUserId,
                        domain,
                    });
                    const contactResult = ((_l = (_k = contactApiResponse === null || contactApiResponse === void 0 ? void 0 : contactApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.data) || ((_p = (_o = (_m = contactApiResponse.data) === null || _m === void 0 ? void 0 : _m.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result);
                    /* update call history */
                    if (contactResult) {
                        yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, "update/contact-data", // Tenant API endpoint
                        "POST", {
                            contact_uuid: contactResult === null || contactResult === void 0 ? void 0 : contactResult._id,
                            phone: `+${(_q = result === null || result === void 0 ? void 0 : result.contact) === null || _q === void 0 ? void 0 : _q.mobilePhone}`,
                            name: `${((_r = result === null || result === void 0 ? void 0 : result.contact) === null || _r === void 0 ? void 0 : _r.displayName) || ''} ${((_s = result === null || result === void 0 ? void 0 : result.name) === null || _s === void 0 ? void 0 : _s.last) || ''}`,
                            deleted: false
                        }, {
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            db_name: company === null || company === void 0 ? void 0 : company.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails === null || userDetails === void 0 ? void 0 : userDetails.caller_id,
                            extension: userDetails === null || userDetails === void 0 ? void 0 : userDetails.extension,
                            role: userDetails === null || userDetails === void 0 ? void 0 : userDetails.role,
                        });
                    }
                }
            }
            catch (error) {
                console.error("CRMController ~ webhookMsTeamPost ~ error:", error);
            }
            finally {
                response.set("Content-Type", "text/plain");
                return response.status(202).send({});
            }
        });
        this.contactInfo = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/contact-info", "POST", requestData, // Data if it's a POST request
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
        this.logCall = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/log-call", "POST", requestData, // Data if it's a POST request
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
        this.dialerConfiguration = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/dialer-configuration", "POST", requestData, // Data if it's a POST request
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
        this.searchContact = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.params.objectId ? request.params : request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/search-contact/", "POST", requestData, // Data if it's a POST request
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
                            message: `${error} || ${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.searchContactByObjectId = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.params.objectId ? request.params : request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("hubspot/search-contact/" + requestData.objectId, "GET", requestData, // Data if it's a POST request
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
                            message: `${error} || ${error === null || error === void 0 ? void 0 : error.message}`,
                        }
                    }));
                }
            }
        });
        this.createCallLogLegacy = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const req = request.auth;
                let requestData = request.body;
                if (!requestData.sourceCrm.trim()) {
                    return;
                }
                const source = (requestData.sourceCrm).toLowerCase();
                const uriToCreateCallLog = `${source}/create-call-log`;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi(uriToCreateCallLog, "POST", requestData, // Data if it's a POST request
                {
                    company_uuid: (_a = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _a === void 0 ? void 0 : _a.companyId,
                    uuid: (_b = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _b === void 0 ? void 0 : _b.userId,
                    first_name: (_c = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _c === void 0 ? void 0 : _c.first_name,
                    last_name: (_d = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _d === void 0 ? void 0 : _d.last_name,
                    role: (_e = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _e === void 0 ? void 0 : _e.role,
                    extension: (_f = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _f === void 0 ? void 0 : _f.extension,
                    domain: (_g = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _g === void 0 ? void 0 : _g.domain,
                    caller_id: (_h = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _h === void 0 ? void 0 : _h.callerId
                });
                return response.status(200).json(contactApiResponse.data);
            }
            catch (error) {
                console.error("CRMController ~ createCallLogs ~ error:", error);
                // if (error instanceof ContactApiError) {
                //     return response.status(error.statusCode).send(
                //         new ResponseModel({
                //             success: false,
                //             error: {
                //                 message: error?.message,
                //             }
                //         })
                //     );
                // } else {
                //     return response.status(500).send(
                //         new ResponseModel({
                //             success: false,
                //             error: {
                //                 message: `${error}`,
                //             }
                //         })
                //     );
                // }
            }
        });
        this.createCallLog = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const req = request.auth;
                let requestData = request.body;
                if (!requestData.sourceCrm.trim()) {
                    return;
                }
                const source = (requestData.sourceCrm).toLowerCase();
                const uriToCreateCallLog = `${source}/create-call-log`;
                yield CRMApiService_1.CRMApiService.callCRMApi(uriToCreateCallLog, "POST", requestData, // Data if it's a POST request
                {
                    company_uuid: (_a = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _a === void 0 ? void 0 : _a.companyId,
                    uuid: (_b = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _b === void 0 ? void 0 : _b.userId,
                    first_name: (_c = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _c === void 0 ? void 0 : _c.first_name,
                    last_name: (_d = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _d === void 0 ? void 0 : _d.last_name,
                    role: (_e = requestData === null || requestData === void 0 ? void 0 : requestData.user) === null || _e === void 0 ? void 0 : _e.role,
                    extension: (_f = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _f === void 0 ? void 0 : _f.extension,
                    domain: (_g = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _g === void 0 ? void 0 : _g.domain,
                    caller_id: (_h = requestData === null || requestData === void 0 ? void 0 : requestData.userDetail) === null || _h === void 0 ? void 0 : _h.callerId
                });
            }
            catch (error) {
                console.error("CRMController ~ createCallLogs ~ error:", error);
            }
            finally {
                return response.status(200).json({});
            }
        });
        this.createContactZoho = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zoho/create-contact", "POST", requestData, // Data if it's a POST request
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
        this.createContactMonday = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("monday/create-contact", "POST", requestData, // Data if it's a POST request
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
        this.fetchMondayContacts = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestData = request.query;
                if (!requestData.board_id) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required parameter: board_id",
                        }
                    }));
                }
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("monday/get-contacts", "POST", requestData, // Data if it's a POST request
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
        this.getContactZoho = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zoho/create-contact", "POST", requestData, // Data if it's a POST request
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
        this.crmSettings = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.body;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("settings", "POST", requestData, // Data if it's a POST request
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
        this.crmSettingsGet = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("get-settings", "GET", requestData, // Data if it's a POST request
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
        this.crmSettingsAllGet = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("get-settings-all", "GET", requestData, // Data if it's a POST request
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
        this.callback = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("callback", "GET", requestData, // Data if it's a POST request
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
        this.getAllTokens = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("get-all-tokens", "POST", requestData, // Data if it's a POST request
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
        this.getCRMLogs = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("crm/logs", "GET", requestData, // Data if it's a POST request
                req);
                return response.send(`${contactApiResponse.data}`);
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
        this.deleteCRMLogs = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("crm/logs/delete", "GET", requestData, // Data if it's a POST request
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
        this.getTokenMonday = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                let requestData = request.query;
                const contactApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("monday/get-token", "GET", requestData, // Data if it's a POST request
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
    }
}
exports.default = CRMController;
