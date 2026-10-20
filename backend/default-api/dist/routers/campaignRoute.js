"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const upload_1 = require("../middlewares/upload");
const campaignController_1 = require("../controllers/Campaign/campaignController");
const DialTierGuard_1 = require("../helpers/DialTierGuard"); // sell-dial-tiers
const mcmDialTier = (0, DialTierGuard_1.dialTierGuard)({ Plan: require("../models/Plan").default, CampaignApiService: require("../services/CampaignApiService").CampaignApiService }); // sell-dial-tiers
const campaignRoute = express_1.default.Router();
const campaign = new campaignController_1.CampaignController();
/**Campaign Routes**/
campaignRoute.post("/user/context", (0, responseHelper_1.catchErrors)(campaign.campaignUserContextByUuid));
campaignRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignList));
campaignRoute.post("/upsert", AuthMiddleware_1.default, mcmDialTier, (0, responseHelper_1.catchErrors)(campaign.campaignUpsert));
campaignRoute.post("/join/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignJoinUpsert));
/* MCM_CAMPAIGN_TEAM_LEADS_V1 - team changes without a re-save, lead actions, import history, DNC holds today.
   campaign-api decides who may (its own Auth, company and role); the gateway only forwards. */
const McmTeamLeadsApi = require("../services/CampaignApiService");
const McmTeamLeadsResponse = require("../base/ResponseModel");
["members/update", "members/move", "members/join-self", "lead/reset-attempts", "lead/assign", "lead/callback", "lead/call-now", "lead/campaign-state", "import/list", "dnc/prevented-today"].forEach((name) => {
    campaignRoute.post("/" + name, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        try {
            const apiResponse = await McmTeamLeadsApi.CampaignApiService.callCampaignApi(name, "POST", request.body, request.auth);
            return response.status(200).json(apiResponse.data);
        }
        catch (error) {
            const isApiError = error instanceof McmTeamLeadsApi.CampaignApiError;
            return response.status(isApiError ? error.statusCode : 500).send(new McmTeamLeadsResponse.ResponseModel({
                success: false,
                error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
            }));
        }
    }));
});
campaignRoute.delete("/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignDelete));
campaignRoute.post("/detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignDetail));
campaignRoute.post("/change-state", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.changeCampaignState));
campaignRoute.post("/random-leads", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignRandomLeads));
campaignRoute.post("/member-based", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.memberBasedCampaign));
campaignRoute.post("/active/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.activeCampaignList));
campaignRoute.post("/member-leads", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.memberCampaignLeadList));
// campaignRoute.post("/contact/activity-note/save", auth, catchErrors(campaign.contactActivityNoteSave));
campaignRoute.post("/retry/call-log", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.retryCallLogList));
campaignRoute.post("/analytics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignAnalytics));
// Regulator figures: abandon rate per campaign per day, calls per number per day (6 Sep 2026).
campaignRoute.post("/compliance/report", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.complianceReport));
// The calling hours and abandon limit for one country, read from the dialer so the
// campaign screen shows the rule it will actually be held to (8 Sep 2026).
campaignRoute.get("/calling-rules", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignCallingRules));
campaignRoute.post("/call-script/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.callScriptUpsert));
campaignRoute.post("/call-script/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.callScriptList));
campaignRoute.post("/call-script/detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.callScriptById));
campaignRoute.delete("/call-script/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.callScriptDelete));
campaignRoute.post("/disposition/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dispositionUpsert));
campaignRoute.post("/disposition/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dispositionList));
campaignRoute.delete("/disposition/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dispositionDelete));
/* Routing skills (catalogue + per-person star ratings) live in campaign-api;
   one passthrough carries every skills/* call so a new endpoint there needs
   no new line here. */
campaignRoute.all("/skills/*", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.skillsPassthrough));
campaignRoute.post("/dnc/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.addNumberToDnc));
campaignRoute.post("/dnc/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.dncList));
campaignRoute.delete("/dnc/remove", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.removeDnc));
campaignRoute.delete("/dnc/upload", AuthMiddleware_1.default, upload_1.upload.single("file"), (0, responseHelper_1.catchErrors)(campaign.dncUpload));
campaignRoute.post("/call/statistics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.callStatisticsList));
campaignRoute.post("/dropdown/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignDropdownList));
campaignRoute.post("/member/calls/report", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.memberCallsReport));
campaignRoute.post("/notes-disposition/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.saveCallNotesDisposition));
/**Campaign Template Routes**/
campaignRoute.post("/template/campaign/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.templateCampaignList));
campaignRoute.post("/template/campaign/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.templateCampaignUpsert));
campaignRoute.delete("/template/campaign/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.templateCampaignDelete));
campaignRoute.post("/template/campaign/detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.templateCampaignDetail));
campaignRoute.post("/lead/validate-assignment", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.validateAssignedLead));
campaignRoute.post("/contact-activity", (0, responseHelper_1.catchErrors)(campaign.contactActivityCallSave));
campaignRoute.post("/wallet-update-webhook", (0, responseHelper_1.catchErrors)(campaign.walletUpdateWebhook));
campaignRoute.post("/did/available-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(campaign.campaignAvailableDidList));
campaignRoute.post("/queue/public-info", (0, responseHelper_1.catchErrors)(campaign.queuePublicInfo));
// campaignRoute.post("/upsert", auth, validate(saveCampaignValidation), catchErrors(campaign.saveCampaign));
// campaignRoute.post("/detail", auth, validate(campaignDetailValidation), catchErrors(campaign.getCampaignDetail));
// campaignRoute.post("/list", validate(campaignListValidation), auth, catchErrors(campaign.getCampaignList));
// campaignRoute.post("/member-based", auth, catchErrors(campaign.memberCampaignList));
// campaignRoute.post("/random-contacts", auth, catchErrors(campaign.campaignRandomContact));
// campaignRoute.post("/disposition-update", auth, catchErrors(campaign.campaignDispositionUpdate));
// campaignRoute.post("/lead-list", validate(campaignLeadListValidation), auth, catchErrors(campaign.getCampaignLeadList));
// campaignRoute.delete("/remove", validate(deleteCampaignValidation), auth, catchErrors(campaign.removeCampaign));
// campaignRoute.post("/change-status", validate(changeCampaignStatusValidation), auth, catchErrors(campaign.changeCampaignStatus));
// campaignRoute.post("/summary", auth, catchErrors(campaign.getCampaignSummary));
// campaignRoute.post("/user-campaigns", auth, catchErrors(campaign.getUserCampaigns));
// campaignRoute.post("/running", auth, catchErrors(campaign.runningCampaignList));
// campaignRoute.post("/agent/save-activity", validate(saveCampaignAgentActivityValidation), auth, catchErrors(campaign.saveCampaignAgentActivity)); //webhook
// campaignRoute.post("/calls/logs", auth, catchErrors(campaign.campaignCallLogs));
// campaignRoute.post("/lead/list", validate(leadListValidation), auth, catchErrors(campaign.getLeadList));
// campaignRoute.post("/lead/add", validate(addContactLeadValidation), auth, catchErrors(campaign.addContactLead));
// campaignRoute.post("/lead/upload", upload.single('file'), auth, catchErrors(campaign.uploadLead));
// campaignRoute.post("/lead/update", validate(updateContactLeadValidation), auth, catchErrors(campaign.updateContactLead));
// campaignRoute.delete("/lead/delete", validate(deleteContactLeadValidation), auth, catchErrors(campaign.deleteContactLead));
// campaignRoute.post("/group/list", validate(groupListValidation), auth, catchErrors(campaign.getGroupList));
// campaignRoute.post("/group/lead-list", validate(groupLeadListValidation), auth, catchErrors(campaign.getGroupLeadList));
// campaignRoute.post("/group/listById", validate(groupListByIdValidation), auth, catchErrors(campaign.getGroupListById));
// campaignRoute.post("/group/add", validate(addGroupValidation), auth, catchErrors(campaign.addGroup));
// campaignRoute.post("/group/update", validate(updateGroupValidation), auth, catchErrors(campaign.updateGroup));
// campaignRoute.post("/groups/update", validate(updateGroupsValidation), auth, catchErrors(campaign.updateGroups));
// campaignRoute.delete("/group/delete", validate(deleteGroupValidation), auth, catchErrors(campaign.deleteGroup));
// campaignRoute.post("/disposition/save", validate(saveDispositionValidation), auth, catchErrors(campaign.saveDisposition));
// campaignRoute.post("/disposition/list", validate(dispositionListValidation), auth, catchErrors(campaign.getDispositionList));
// campaignRoute.delete("/disposition/remove", validate(deleteDispositionValidation), auth, catchErrors(campaign.deleteDisposition));
// campaignRoute.post("/disposition/summary", validate(dispositionSummaryValidation), auth, catchErrors(campaign.dispositionSummary));
// campaignRoute.post("/disposition/general-summary", auth, catchErrors(campaign.dispositionSummaryGeneral));
// campaignRoute.post("/disposition/general-single-summary", validate(dispositionSingleSummaryValidation), auth, catchErrors(campaign.dispositionSingleSummary));
// campaignRoute.post("/call-script/upsert", validate(addCallScriptValidation), auth, catchErrors(campaign.addCallScript));
// campaignRoute.post("/call-script/list", validate(callScriptListValidation), auth, catchErrors(campaign.getCallScriptList));
// campaignRoute.delete("/call-script/remove", validate(deleteCallScriptValidation), auth, catchErrors(campaign.callScriptRemove));
// campaignRoute.post("/campaign-contact/summery", auth, validate(campaignContactSummeryValidation), catchErrors(campaign.campaignContactSummery));
// campaignRoute.post("/get-activity", auth, catchErrors(campaign.getCampaignActivity));
// campaignRoute.post("/get-activity-records", auth, validate(activityRecordValidation), catchErrors(campaign.getCampaignActivityRecords));
// campaignRoute.post("/agent/get-activity", auth, validate(agentCampaignActivityValidation), catchErrors(campaign.getUserCampaignActivity));
// campaignRoute.post("/agent/get-activity-records", auth, validate(agentActivityRecordValidation), catchErrors(campaign.getUserCampaignActivityRecords));
// campaignRoute.post("/dnc/upload", auth, upload.single('file'), catchErrors(campaign.uploadDnc));
// campaignRoute.post("/dnc/add", auth, validate(addNumberToDncValidation), catchErrors(campaign.addNumberToDnc));
// campaignRoute.post("/dnc/list", auth, validate(dncListValidation), catchErrors(campaign.dncNumberList));
// campaignRoute.delete("/dnc/remove", auth, validate(removeDncValidation), catchErrors(campaign.removeDnc));
/* mcm:campaign-live-snapshot:v1 — the live campaign monitor. campaign-api serves
   live/snapshot (Auth, company from the forwarded identity); the gateway only forwards.
   Ported from 104.194.8.181 (added there 2026-09-13), where RequirePermission ran in
   report mode and never blocked, so AuthMiddleware was the effective check. */
const McmLiveSnapshotApi = require("../services/CampaignApiService");
const McmLiveSnapshotResponse = require("../base/ResponseModel");
campaignRoute.post("/live/snapshot", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    try {
        const apiResponse = await McmLiveSnapshotApi.CampaignApiService.callCampaignApi("live/snapshot", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof McmLiveSnapshotApi.CampaignApiError;
        return response.status(isApiError ? error.statusCode : 500).send(new McmLiveSnapshotResponse.ResponseModel({
            success: false,
            error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
        }));
    }
}));
/* MCM_CAMPAIGN_CALLBACKS_V1 - My callbacks: list, move and pass on campaign callbacks.
   campaign-api decides who may (its own Auth, company and role); the gateway only forwards. */
const McmCallbacksApi = require("../services/CampaignApiService");
const McmCallbacksResponse = require("../base/ResponseModel");
["list", "reschedule", "pass"].forEach((name) => {
    campaignRoute.post("/callbacks/" + name, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        try {
            const apiResponse = await McmCallbacksApi.CampaignApiService.callCampaignApi("callbacks/" + name, "POST", request.body, request.auth);
            return response.status(200).json(apiResponse.data);
        }
        catch (error) {
            const isApiError = error instanceof McmCallbacksApi.CampaignApiError;
            return response.status(isApiError ? error.statusCode : 500).send(new McmCallbacksResponse.ResponseModel({
                success: false,
                error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
            }));
        }
    }));
});
/* MCM_SCRIPT_ANSWERS_REPORT_V1 - Call scripts › Answers and the Leads drawer read the saved script answers.
   campaign-api decides who may read what (its own Auth, company and role); the gateway only forwards. */
const McmScriptAnswersApi = require("../services/CampaignApiService");
const McmScriptAnswersResponse = require("../base/ResponseModel");
/*MCM_GATEWAY_ANALYTICS_V4 (20 Oct 2026): the script answers report for Analytics, with the RESOLVED system role
   (campaign-api reads the reach from X-User-role) - controllers/Tenant/AnalyticsGatewayController.js */
campaignRoute.post("/call-script/answers-report", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(new (require("../controllers/Tenant/AnalyticsGatewayController").default)().scriptAnswersReport));
campaignRoute.post("/call-script/answers", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    try {
        const apiResponse = await McmScriptAnswersApi.CampaignApiService.callCampaignApi("call-script/answers", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof McmScriptAnswersApi.CampaignApiError;
        return response.status(isApiError ? error.statusCode : 500).send(new McmScriptAnswersResponse.ResponseModel({
            success: false,
            error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
        }));
    }
}));
/* MCM_CAMPAIGN_RULES_V1 - do-not-call: removal log, figures, and the national-registry sync.
   campaign-api decides who may (its own Auth, company and role); the gateway only forwards. */
const McmRulesApi = require("../services/CampaignApiService");
const McmRulesResponse = require("../base/ResponseModel");
["dnc/removal-log/list", "dnc/stats", "dnc/sync-ftc"].forEach((name) => {
    campaignRoute.post("/" + name, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        try {
            const apiResponse = await McmRulesApi.CampaignApiService.callCampaignApi(name, "POST", request.body, request.auth);
            return response.status(200).json(apiResponse.data);
        }
        catch (error) {
            const isApiError = error instanceof McmRulesApi.CampaignApiError;
            return response.status(isApiError ? error.statusCode : 500).send(new McmRulesResponse.ResponseModel({
                success: false,
                error: { message: error && error.message ? error.message : "Unknown error occurred", service: isApiError ? error.service : undefined },
            }));
        }
    }));
});
exports.default = campaignRoute;
