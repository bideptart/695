import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import { upload } from "@/middlewares/upload";
import { CampaignController } from "@/controllers/Campaign/campaignController";

const campaignRoute = express.Router();

const campaign = new CampaignController();

/**Campaign Routes**/
campaignRoute.post("/user/context", catchErrors(campaign.campaignUserContextByUuid));
campaignRoute.post("/list", auth, catchErrors(campaign.campaignList));
campaignRoute.post("/upsert", auth, catchErrors(campaign.campaignUpsert));
campaignRoute.post("/join/upsert", auth, catchErrors(campaign.campaignJoinUpsert));
campaignRoute.delete("/delete", auth, catchErrors(campaign.campaignDelete));
campaignRoute.post("/detail", auth, catchErrors(campaign.campaignDetail));
campaignRoute.post("/change-state", auth, catchErrors(campaign.changeCampaignState));
campaignRoute.post("/random-leads", auth, catchErrors(campaign.campaignRandomLeads));
campaignRoute.post("/member-based", auth, catchErrors(campaign.memberBasedCampaign));
campaignRoute.post("/active/list", auth, catchErrors(campaign.activeCampaignList));
campaignRoute.post("/member-leads", auth, catchErrors(campaign.memberCampaignLeadList));
// campaignRoute.post("/contact/activity-note/save", auth, catchErrors(campaign.contactActivityNoteSave));
campaignRoute.post("/retry/call-log", auth, catchErrors(campaign.retryCallLogList));
campaignRoute.post("/analytics", auth, catchErrors(campaign.campaignAnalytics));
// Regulator figures: abandon rate per campaign per day, calls per number per day (6 Sep 2026).
campaignRoute.post("/compliance/report", auth, catchErrors(campaign.complianceReport));
// The calling hours and abandon limit for one country, read from the dialer so the
// campaign screen shows the rule it will actually be held to (8 Sep 2026).
campaignRoute.get("/calling-rules", auth, catchErrors(campaign.campaignCallingRules));

campaignRoute.post("/call-script/upsert", auth, catchErrors(campaign.callScriptUpsert));
campaignRoute.post("/call-script/list", auth, catchErrors(campaign.callScriptList));
campaignRoute.post("/call-script/detail", auth, catchErrors(campaign.callScriptById));
campaignRoute.delete("/call-script/delete", auth, catchErrors(campaign.callScriptDelete));

campaignRoute.post("/disposition/upsert", auth, catchErrors(campaign.dispositionUpsert));
campaignRoute.post("/disposition/list", auth, catchErrors(campaign.dispositionList));
campaignRoute.delete("/disposition/delete", auth, catchErrors(campaign.dispositionDelete));
/* Routing skills (catalogue + per-person star ratings) live in campaign-api;
   one passthrough carries every skills/* call so a new endpoint there needs
   no new line here. */
campaignRoute.all("/skills/*", auth, catchErrors(campaign.skillsPassthrough));

campaignRoute.post("/dnc/add", auth, catchErrors(campaign.addNumberToDnc));
campaignRoute.post("/dnc/list", auth, catchErrors(campaign.dncList));
campaignRoute.delete("/dnc/remove", auth, catchErrors(campaign.removeDnc));
campaignRoute.delete("/dnc/upload", auth, upload.single("file"), catchErrors(campaign.dncUpload));
campaignRoute.post("/call/statistics", auth, catchErrors(campaign.callStatisticsList));
campaignRoute.post("/dropdown/list", auth, catchErrors(campaign.campaignDropdownList));
campaignRoute.post("/member/calls/report", auth, catchErrors(campaign.memberCallsReport));
campaignRoute.post("/notes-disposition/save", auth, catchErrors(campaign.saveCallNotesDisposition));

/**Campaign Template Routes**/
campaignRoute.post("/template/campaign/list", auth, catchErrors(campaign.templateCampaignList));
campaignRoute.post("/template/campaign/upsert", auth, catchErrors(campaign.templateCampaignUpsert));
campaignRoute.delete("/template/campaign/delete", auth, catchErrors(campaign.templateCampaignDelete));
campaignRoute.post("/template/campaign/detail", auth, catchErrors(campaign.templateCampaignDetail));

campaignRoute.post("/lead/validate-assignment", auth, catchErrors(campaign.validateAssignedLead));

campaignRoute.post("/contact-activity", catchErrors(campaign.contactActivityCallSave));
campaignRoute.post("/wallet-update-webhook", catchErrors(campaign.walletUpdateWebhook));
campaignRoute.post("/did/available-list", auth, catchErrors(campaign.campaignAvailableDidList));

campaignRoute.post("/queue/public-info", catchErrors(campaign.queuePublicInfo));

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

export default campaignRoute;
