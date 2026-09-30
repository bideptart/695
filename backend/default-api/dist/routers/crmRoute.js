"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const CRMController_1 = __importDefault(require("../controllers/CRM/CRMController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const crmRoute = express_1.default.Router();
crmRoute.use((req, res, next) => {
    var _a;
    const validationToken = (_a = req.query) === null || _a === void 0 ? void 0 : _a.validationToken;
    if (validationToken) {
        const token = Array.isArray(validationToken) ? validationToken[0] : validationToken;
        return res.status(200).type("text/plain").send(String(token));
    }
    next();
});
const validator_1 = require("../middlewares/validator");
const CRMValidator_1 = require("../validators/CRMValidator");
const Main = new CRMController_1.default();
crmRoute.get("/auth", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.auth));
crmRoute.post("/get-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getToken));
crmRoute.get("/is-connected", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.isConnected));
crmRoute.post("/disconnect", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.disconnect));
crmRoute.post("/hubspot/create-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.createContact));
crmRoute.post("/hubspot/get-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getContact));
crmRoute.post("/hubspot/contact-info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.contactInfo));
crmRoute.post("/hubspot/log-call", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.logCall));
crmRoute.post("/hubspot/dialer-configuration", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.dialerConfiguration));
crmRoute.get("/hubspot/search-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.searchContact));
crmRoute.get("/hubspot/search-contact/:objectId", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.searchContactByObjectId));
crmRoute.post("/hubspot/create-call-log", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.createCallLog));
//webhooks to fetch contacts
crmRoute.post("/hubspot/webhook", (0, responseHelper_1.catchErrors)(Main.hubspotWebhook));
crmRoute.post("/salesforce/webhook", (0, responseHelper_1.catchErrors)(Main.salesforceWebhook));
crmRoute.post("/zoho/webhook", (0, responseHelper_1.catchErrors)(Main.webhookZOHO));
crmRoute.post("/pipedrive/webhook", (0, responseHelper_1.catchErrors)(Main.webhookPipeDrive));
crmRoute.get("/ms_teams/outlook/webhook", (0, responseHelper_1.catchErrors)(Main.webhookMsTeams));
crmRoute.post("/ms_teams/outlook/webhook", (0, responseHelper_1.catchErrors)(Main.webhookMsTeamPost));
crmRoute.post("/monday/webhook", (0, responseHelper_1.catchErrors)(Main.webhookMonday)); // not implemented yet due to not have account
crmRoute.post("/zenddesk/webhook", (0, responseHelper_1.catchErrors)(Main.webhookZenddesk)); // not implemented yet due to not have account
//zoho
crmRoute.post("/zoho/get-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getTokenZoho));
crmRoute.post("/zoho/create-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.createContactZoho));
crmRoute.get("/zoho/get-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getContactZoho));
//pipedrive
crmRoute.post("/pipedrive/get-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getTokenPipedrive));
crmRoute.post("/pipedrive/create-call-log", AuthMiddleware_1.default, (0, validator_1.validate)(CRMValidator_1.createCallLogs), (0, responseHelper_1.catchErrors)(Main.createCallLogsPipedrive));
//monday
crmRoute.post("/monday/create-contact", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.createContactMonday));
crmRoute.get("/monday/get-contacts", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.fetchMondayContacts));
crmRoute.get("/monday/get-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getTokenMonday));
crmRoute.post("/settings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.crmSettings));
crmRoute.get("/settings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.crmSettingsGet));
crmRoute.get("/settings-all", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.crmSettingsAllGet));
crmRoute.post("/create-call-log", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.createCallLog));
crmRoute.get("/callback", (0, responseHelper_1.catchErrors)(Main.callback));
crmRoute.post("/get-all-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getAllTokens));
crmRoute.get("/logs", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getCRMLogs));
crmRoute.get("/logs/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.deleteCRMLogs));
exports.default = crmRoute;
