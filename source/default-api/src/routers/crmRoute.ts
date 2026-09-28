import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import CRMController from "../controllers/CRM/CRMController";
import auth from "../middlewares/AuthMiddleware";
import roleRoute from "./rolesRoute";
const crmRoute = express.Router();

crmRoute.use((req, res, next) => {
    const validationToken = req.query?.validationToken;
    if (validationToken) {

        const token = Array.isArray(validationToken) ? validationToken[0] : validationToken;
        return res.status(200).type("text/plain").send(String(token));
    }

    next();
});
import { rateDetailValidation, validateUser } from "@/validators/UserValidator";
import { validate } from "@/middlewares/validator";
import { createCallLogs } from "@/validators/CRMValidator";


const Main = new CRMController();

crmRoute.get("/auth", auth, catchErrors(Main.auth));
crmRoute.post("/get-token", auth, catchErrors(Main.getToken));
crmRoute.get("/is-connected", auth, catchErrors(Main.isConnected));
crmRoute.post("/disconnect", auth, catchErrors(Main.disconnect));

crmRoute.post("/hubspot/create-contact", auth, catchErrors(Main.createContact));
crmRoute.post("/hubspot/get-contact", auth, catchErrors(Main.getContact));
crmRoute.post("/hubspot/contact-info", auth, catchErrors(Main.contactInfo));
crmRoute.post("/hubspot/log-call", auth, catchErrors(Main.logCall));
crmRoute.post("/hubspot/dialer-configuration", auth, catchErrors(Main.dialerConfiguration));
crmRoute.get("/hubspot/search-contact", auth, catchErrors(Main.searchContact));
crmRoute.get("/hubspot/search-contact/:objectId", auth, catchErrors(Main.searchContactByObjectId));
crmRoute.post("/hubspot/create-call-log", auth, catchErrors(Main.createCallLog));

//webhooks to fetch contacts
crmRoute.post("/hubspot/webhook", catchErrors(Main.hubspotWebhook));
crmRoute.post("/salesforce/webhook", catchErrors(Main.salesforceWebhook));
crmRoute.post("/zoho/webhook", catchErrors(Main.webhookZOHO));
crmRoute.post("/pipedrive/webhook", catchErrors(Main.webhookPipeDrive));
crmRoute.get("/ms_teams/outlook/webhook", catchErrors(Main.webhookMsTeams));
crmRoute.post("/ms_teams/outlook/webhook", catchErrors(Main.webhookMsTeamPost));
crmRoute.post("/monday/webhook", catchErrors(Main.webhookMonday)); // not implemented yet due to not have account
crmRoute.post("/zenddesk/webhook", catchErrors(Main.webhookZenddesk)); // not implemented yet due to not have account

//zoho
crmRoute.post("/zoho/get-token", auth, catchErrors(Main.getTokenZoho));
crmRoute.post("/zoho/create-contact", auth, catchErrors(Main.createContactZoho));
crmRoute.get("/zoho/get-contact", auth, catchErrors(Main.getContactZoho));

//pipedrive
crmRoute.post("/pipedrive/get-token", auth, catchErrors(Main.getTokenPipedrive));
crmRoute.post("/pipedrive/create-call-log", auth, validate(createCallLogs), catchErrors(Main.createCallLogsPipedrive));

//monday
crmRoute.post("/monday/create-contact", auth, catchErrors(Main.createContactMonday));
crmRoute.get("/monday/get-contacts", auth, catchErrors(Main.fetchMondayContacts));
crmRoute.get("/monday/get-token", auth, catchErrors(Main.getTokenMonday));


crmRoute.post("/settings", auth, catchErrors(Main.crmSettings));
crmRoute.get("/settings", auth, catchErrors(Main.crmSettingsGet));
crmRoute.get("/settings-all", auth, catchErrors(Main.crmSettingsAllGet));
crmRoute.post("/create-call-log", catchErrors(Main.createCallLog));

crmRoute.get("/callback", catchErrors(Main.callback));
crmRoute.post("/get-all-token", auth, catchErrors(Main.getAllTokens));
crmRoute.get("/logs", catchErrors(Main.getCRMLogs));
crmRoute.get("/logs/delete", catchErrors(Main.deleteCRMLogs));




export default crmRoute;
