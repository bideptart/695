import express, { Router } from "express";
import Validator from "@/middleware/Validator";
import { CRMAuth } from "@/middleware/CRMAuth";
import { Routes } from "./interfaces/IRoutesInterface";
import { ApiErrors } from "@/constants/ApiErrors";
import { CRMController } from "@/controllers/CRMController";
import {
  callLogValidation,
  getTokenValidation,
  onlyTypeValidation,
} from "@/schemas/CRMValidation";
import { callLogValidationPipeDrive } from "@/schemas/PipeDriveValidation";
import { SalesforceController } from "@/controllers/SalesforceController";
import { HubspotController } from "@/controllers/HubspotController";
import { ZohoController } from "@/controllers/ZohoController";
import { PipedriveController } from "@/controllers/PipedriveController";
import { MondayController } from "@/controllers/MondayController";
import { MSController } from "@/controllers/MSController";
import { ZenddeskController } from "@/controllers/ZenddeskController";
import {
  salesforceCallbackValidation,
  salesforceCreateContactValidation,
  salesforceDisconnectValidation,
  salesforceGetContactValidation,
  salesforceListContactsValidation,
  salesforceRemoveContactValidation,
  salesforceSearchContactValidation,
  salesforceTokenValidation,
} from "@/schemas/SalesforceValidation";
import {
  integrationRemoveContactValidation,
  mondayCreateContactValidation,
  mondayGetContactsValidation,
  mondayRemoveContactValidation,
  mondaySyncContactsValidation,
  oauthCodeBodyValidation,
  oauthCodeQueryValidation,
} from "@/schemas/IntegrationValidation";

export class ApiRoute implements Routes {
  public path = "/api/v1";
  public router = Router();
  public crm = new CRMController();
  public salesforce = new SalesforceController();
  public hubspotIntegration = new HubspotController();
  public zohoIntegration = new ZohoController();
  public pipedriveIntegration = new PipedriveController();
  public mondayIntegration = new MondayController();
  public msIntegration = new MSController();
  public zendeskIntegration = new ZenddeskController();

  constructor() {
    this.initializeRoutes();
  }

  private initializeRoutes() {
    const mondayWebhookTextParser = express.text({ type: "*/*" });

    this.router.get(`/`, this.crm.serverVersion);

    /** Hubspot Endpoints  */
    this.router.get(
      `${this.path}/hubspot/auth`,
      CRMAuth,
      this.hubspotIntegration.Auth,
    ); //used
    this.router.post(
      `${this.path}/hubspot/get-token`,
      CRMAuth,
      Validator(getTokenValidation, "body"),
      this.hubspotIntegration.getToken,
    );
    this.router.post(
      `${this.path}/hubspot/create-contact`,
      CRMAuth,
      this.hubspotIntegration.createContact,
    );
    this.router.post(
      `${this.path}/hubspot/update-contact`,
      CRMAuth,
      this.hubspotIntegration.updateContact,
    );
    this.router.delete(
      `${this.path}/hubspot/delete-contact`,
      CRMAuth,
      this.hubspotIntegration.removeContact,
    );
    this.router.post(
      `${this.path}/hubspot/search-contact-multiple`,
      CRMAuth,
      this.hubspotIntegration.searchContactMultiple,
    );
    this.router.post(
      `${this.path}/hubspot/search-contact`,
      CRMAuth,
      this.hubspotIntegration.searchContact,
    );
    this.router.get(
      `${this.path}/hubspot/search-contact/:objectId`,
      CRMAuth,
      this.hubspotIntegration.searchContactByObjectId,
    );
    this.router.post(
      `${this.path}/hubspot/contact-info`,
      CRMAuth,
      this.hubspotIntegration.contactInfo,
    );
    this.router.post(
      `${this.path}/hubspot/is-connected`,
      CRMAuth,
      this.hubspotIntegration.isConnected,
    );
    this.router.post(
      `${this.path}/hubspot/disconnect`,
      CRMAuth,
      this.hubspotIntegration.disconnect,
    );
    this.router.get(
      `${this.path}/hubspot/contact/:phonenumber`,
      this.hubspotIntegration.findContactByPhone,
    ); //to get contact
    this.router.post(
      `${this.path}/hubspot/log-call`,
      CRMAuth,
      this.hubspotIntegration.logCall,
    ); //used to get hubspot call logs or add call log
    this.router.post(
      `${this.path}/hubspot/create-contact-multiple`,
      CRMAuth,
      this.hubspotIntegration.createMultipleContacts,
    );
    this.router.post(
      `${this.path}/hubspot/account-detail`,
      CRMAuth,
      this.hubspotIntegration.accountDetailHubspot,
    );
    this.router.post(
      `${this.path}/hubspot/dialer-configuration`,
      CRMAuth,
      this.hubspotIntegration.dialerConfiguration,
    );
    this.router.post(
      `${this.path}/hubspot/dialer-configuration-delete`,
      CRMAuth,
      this.hubspotIntegration.dialerConfigurationDelete,
    );
    this.router.post(
      `${this.path}/hubspot/upload-call-record`,
      CRMAuth,
      this.hubspotIntegration.uploadCallRecord,
    );
    this.router.post(
      `${this.path}/hubspot/create-call-log`,
      CRMAuth,
      this.hubspotIntegration.createCallLog,
    ); //create log hubspot using call history
    this.router.post(
      `${this.path}/hubspot/webhook`,
      this.hubspotIntegration.webhook,
    ); //to get contact
    /** Hubspot Endpoints  */

    /** salesfors Endpoints  */
    this.router.get(`${this.path}/salesforce/auth`, this.salesforce.Auth);
    this.router.post(
      `${this.path}/salesforce/get-token`,
      CRMAuth,
      Validator(salesforceTokenValidation, "body"),
      this.salesforce.getToken,
    );
    this.router.get(
      `${this.path}/salesforce/callback`,
      Validator(salesforceCallbackValidation, "query"),
      this.salesforce.callback,
    );
    this.router.post(
      `${this.path}/salesforce/create-contact`,
      CRMAuth,
      this.salesforce.createContact,
    );
    this.router.post(
      `${this.path}/salesforce/update-contact`,
      CRMAuth,
      this.salesforce.updateContact,
    );
    this.router.post(
      `${this.path}/salesforce/get-contact`,
      CRMAuth,
      Validator(salesforceGetContactValidation, "body"),
      this.salesforce.getContact,
    );
    this.router.post(
      `${this.path}/salesforce/get-contacts`,
      CRMAuth,
      Validator(salesforceListContactsValidation, "body"),
      this.salesforce.listContacts,
    );
    this.router.delete(
      `${this.path}/salesforce/delete-contact`,
      CRMAuth,
      this.salesforce.removeContact,
    );
    this.router.post(
      `${this.path}/salesforce/search-contact`,
      CRMAuth,
      Validator(salesforceSearchContactValidation, "body"),
      this.salesforce.searchContact,
    );
    this.router.post(
      `${this.path}/salesforce/account-detail`,
      CRMAuth,
      this.salesforce.accountDetail,
    );
    this.router.post(
      `${this.path}/salesforce/is-connected`,
      CRMAuth,
      this.salesforce.isConnected,
    );
    this.router.post(
      `${this.path}/salesforce/disconnect`,
      CRMAuth,
      Validator(salesforceDisconnectValidation, "body"),
      this.salesforce.disconnect,
    );
    this.router.post(
      `${this.path}/salesforce/create-call-log`,
      CRMAuth,
      this.salesforce.createCallLog,
    );
    this.router.post(
      `${this.path}/salesforce/webhook`,
      this.salesforce.webhook,
    );
    /** salesfors Endpoints  */

    /** monday Endpoints  */
    this.router.post(
      `${this.path}/monday/webhook`,
      mondayWebhookTextParser,
      this.mondayIntegration.mondayWebhook,
    );
    // Backward-compatible webhook path for existing Monday app configs.
    this.router.post(
      `/api/crm/monday/webhook`,
      mondayWebhookTextParser,
      this.mondayIntegration.mondayWebhook,
    );
    this.router.get(`${this.path}/monday/auth`, this.mondayIntegration.Auth);
    this.router.post(
      `${this.path}/monday/get-token`,
      CRMAuth,
      Validator(oauthCodeQueryValidation, "body"),
      this.mondayIntegration.getToken,
    );
    this.router.get(
      `${this.path}/monday/callback`,
      Validator(oauthCodeQueryValidation, "query"),
      this.mondayIntegration.callback,
    );
    this.router.post(
      `${this.path}/monday/create-contact`,
      CRMAuth,
      Validator(mondayCreateContactValidation, "body"),
      this.mondayIntegration.createContact,
    );
    this.router.post(
      `${this.path}/monday/update-contact`,
      CRMAuth,
      Validator(mondayCreateContactValidation, "body"),
      this.mondayIntegration.updateContact,
    );
    this.router.post(
      `${this.path}/monday/get-contacts`,
      CRMAuth,
      Validator(mondayGetContactsValidation, "body"),
      this.mondayIntegration.getContacts,
    );
    this.router.delete(
      `${this.path}/monday/remove-contact`,
      CRMAuth,
      Validator(mondayRemoveContactValidation, "body"),
      this.mondayIntegration.removeContact,
    );
    this.router.post(
      `${this.path}/monday/sync-contacts`,
      CRMAuth,
      Validator(mondaySyncContactsValidation, "body"),
      this.mondayIntegration.syncContacts,
    );
    this.router.post(
      `${this.path}/monday/is-connected`,
      CRMAuth,
      this.mondayIntegration.isConnected,
    );
    this.router.post(
      `${this.path}/monday/disconnect`,
      CRMAuth,
      this.mondayIntegration.disconnect,
    );
    this.router.post(
      `${this.path}/monday/create-call-log`,
      CRMAuth,
      this.mondayIntegration.createCallLog,
    );
    /** monday Endpoints  */

    /** ZOHO Endpoints  */
    this.router.get(`${this.path}/zoho/auth`, this.zohoIntegration.Auth);
    this.router.post(
      `${this.path}/zoho/get-token`,
      CRMAuth,
      Validator(oauthCodeBodyValidation, "body"),
      this.zohoIntegration.getToken,
    );
    this.router.post(
      `${this.path}/zoho/create-contact`,
      CRMAuth,
      this.zohoIntegration.createContact,
    );
    this.router.post(
      `${this.path}/zoho/update-contact`,
      CRMAuth,
      this.zohoIntegration.updateContact,
    );
    this.router.delete(
      `${this.path}/zoho/delete-contact`,
      CRMAuth,
      this.zohoIntegration.deleteContact,
    );
    this.router.post(
      `${this.path}/zoho/create-call-log`,
      CRMAuth,
      this.zohoIntegration.createCallLog,
    );
    this.router.post(
      `${this.path}/zoho/account-detail`,
      CRMAuth,
      this.zohoIntegration.accountDetail,
    );
    this.router.post(
      `${this.path}/zoho/is-connected`,
      CRMAuth,
      this.zohoIntegration.isConnected,
    );
    this.router.post(
      `${this.path}/zoho/disconnect`,
      CRMAuth,
      this.zohoIntegration.disconnect,
    );
    this.router.post(`${this.path}/zoho/webhook`, this.zohoIntegration.webhook);
    this.router.post(
      `${this.path}/zoho/renew-webhooks`,
      this.zohoIntegration.renewWebhooks,
    );
    /** ZOHO Endpoints  */

    /** pipedrive Endpoints  */
    this.router.get(
      `${this.path}/pipedrive/auth`,
      this.pipedriveIntegration.Auth,
    );
    this.router.post(
      `${this.path}/pipedrive/get-token`,
      CRMAuth,
      Validator(oauthCodeBodyValidation, "body"),
      this.pipedriveIntegration.getToken,
    );
    this.router.post(
      `${this.path}/pipedrive/create-contact`,
      CRMAuth,
      this.pipedriveIntegration.createContact,
    );
    this.router.post(
      `${this.path}/pipedrive/get-contacts`,
      CRMAuth,
      this.pipedriveIntegration.getContacts,
    );
    this.router.post(
      `${this.path}/pipedrive/get-contact`,
      CRMAuth,
      this.pipedriveIntegration.getContactById,
    );
    this.router.post(
      `${this.path}/pipedrive/update-contact`,
      CRMAuth,
      this.pipedriveIntegration.updateContact,
    );
    this.router.delete(
      `${this.path}/pipedrive/delete-contact`,
      CRMAuth,
      this.pipedriveIntegration.deleteContact,
    );
    this.router.post(
      `${this.path}/pipedrive/upsert-contact`,
      CRMAuth,
      this.pipedriveIntegration.upsertContact,
    );
    this.router.post(
      `${this.path}/pipedrive/create-call-log`,
      CRMAuth,
      this.pipedriveIntegration.createCallLog,
    );
    this.router.post(
      `${this.path}/pipedrive/account-detail`,
      CRMAuth,
      this.pipedriveIntegration.accountDetail,
    );
    this.router.post(
      `${this.path}/pipedrive/is-connected`,
      CRMAuth,
      this.pipedriveIntegration.isConnected,
    );
    this.router.post(
      `${this.path}/pipedrive/disconnect`,
      CRMAuth,
      this.pipedriveIntegration.disconnect,
    );
    this.router.post(
      `${this.path}/pipedrive/webhook`,
      this.pipedriveIntegration.webhook,
    );
    /** pipedrive Endpoints  */

    /** zendesk Endpoints  */
    this.router.get(`${this.path}/zendesk/auth`, this.zendeskIntegration.Auth);
    this.router.post(
      `${this.path}/zendesk/get-token`,
      CRMAuth,
      Validator(oauthCodeBodyValidation, "body"),
      this.zendeskIntegration.getToken,
    );
    this.router.post(
      `${this.path}/zendesk/get-contacts`,
      CRMAuth,
      this.zendeskIntegration.getContacts,
    );
    this.router.post(
      `${this.path}/zendesk/create-contact`,
      CRMAuth,
      this.zendeskIntegration.createContact,
    );
    this.router.post(
      `${this.path}/zendesk/get-contact`,
      CRMAuth,
      this.zendeskIntegration.getContactById,
    );
    this.router.post(
      `${this.path}/zendesk/update-contact`,
      CRMAuth,
      this.zendeskIntegration.updateContact,
    );
    this.router.delete(
      `${this.path}/zendesk/delete-contact`,
      CRMAuth,
      this.zendeskIntegration.deleteContact,
    );
    this.router.post(
      `${this.path}/zendesk/upsert-contact`,
      CRMAuth,
      this.zendeskIntegration.upsertContact,
    );
    this.router.post(
      `${this.path}/zendesk/webhook`,
      CRMAuth,
      this.zendeskIntegration.webhook,
    );
    /** zendesk Endpoints  */

    /** ms Endpoints  */
    this.router.get(`${this.path}/ms_teams/auth`, this.msIntegration.Auth);
    this.router.post(
      `${this.path}/ms_teams/get-token`,
      CRMAuth,
      Validator(oauthCodeBodyValidation, "body"),
      this.msIntegration.getToken,
    );
    this.router.post(
      `${this.path}/ms_teams/outlook/webhook`,
      this.msIntegration.webhook,
    );
    this.router.post(
      `/api/crm/ms_teams/outlook/webhook`,
      this.msIntegration.webhook,
    );
    this.router.post(
      `${this.path}/ms_teams/account-detail`,
      CRMAuth,
      this.msIntegration.accountDetail,
    );
    this.router.post(
      `${this.path}/ms_teams/create-contact`,
      CRMAuth,
      this.msIntegration.createContact,
    );
    this.router.post(
      `${this.path}/ms_teams/update-contact`,
      CRMAuth,
      this.msIntegration.updateContact,
    );
    this.router.delete(
      `${this.path}/ms_teams/delete-contact`,
      CRMAuth,
      this.msIntegration.deleteContact,
    );
    this.router.post(
      `${this.path}/ms_teams/create-call-log`,
      CRMAuth,
      this.msIntegration.createCallLog,
    );
    this.router.post(
      `${this.path}/ms_teams/is-connected`,
      CRMAuth,
      this.msIntegration.isConnected,
    );
    this.router.post(
      `${this.path}/ms_teams/disconnect`,
      CRMAuth,
      this.msIntegration.disconnect,
    );
    this.router.post(
      `${this.path}/ms_teams/setup-webhook`,
      CRMAuth,
      this.msIntegration.setupHook,
    );
    /** ms Endpoints  */

    /** settings Endpoints  */
    this.router.post(`${this.path}/settings`, CRMAuth, this.crm.settings);
    this.router.get(
      `${this.path}/get-settings`,
      CRMAuth,
      Validator(onlyTypeValidation, "query"),
      this.crm.settingsGet,
    ); //get crm settings based on type
    this.router.get(
      `${this.path}/get-settings-all`,
      CRMAuth,
      this.crm.settingsGetAll,
    );
    /** settings Endpoints  */

    //common api to create app on integrated crm
    this.router.post(
      `${this.path}/create-call-log`,
      CRMAuth,
      this.crm.createCallLog,
    );
    this.router.post(
      `${this.path}/get-all-tokens`,
      CRMAuth,
      this.crm.getAllCRMTokens,
    );
    this.router.post(
      `${this.path}/refresh-tokens`,
      CRMAuth,
      this.crm.refreshToken,
    );
    this.router.post(
      `${this.path}/is-connected`,
      CRMAuth,
      this.crm.isConnected,
    );

    //log route
    this.router.get(`${this.path}/crm/logs`, this.crm.viewLogs);
    this.router.get(`${this.path}/crm/logs/delete`, this.crm.deleteLogs);

    //calls logs
    this.router.post(`${this.path}/crm/call/logs`, CRMAuth, this.crm.callLogs);
    this.router.post(
      `${this.path}/crm/call/logs/all`,
      CRMAuth,
      Validator(callLogValidation, "body"),
      this.crm.callLogsAll,
    );

    this.router.use(`/*`, (req, res) => {
      res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
    });
  }
}
