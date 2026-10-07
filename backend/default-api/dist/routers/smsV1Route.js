"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const campaignController_1 = require("../controllers/Campaign/campaignController");
const ContactController_1 = __importDefault(require("../controllers/Contact/ContactController"));
const SmsController_1 = require("../controllers/SmsController");
const VideoController_1 = require("../controllers/VideoController");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const DetectRequestSource_1 = require("../middlewares/DetectRequestSource");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const validator_1 = require("../middlewares/validator");
const MeetingValidator_1 = require("../validators/MeetingValidator");
const SmsValidator_1 = require("../validators/SmsValidator");
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const smsV1Route = express_1.default.Router();
const campaign = new campaignController_1.CampaignController();
const { sendSms, sendOtp, didSmsList, didOmniSmsList, smsList, smsOmniList, deleteSMSHistory, getInboundSms, sendVoicemail, missedCallNotification, saveWebhookResponse, webhookFax, webhookFaxFailover, saveInstagramWebhookResponse, saveFacebookWebhookResponse, saveBrandCampaignWebhookResponse, facebookRedirectLink, deleteUserData, sendSmsOmni, addOmniChannelSetting, getOmniSetting, getOmniList, smsLogs, smsGraph, createBrand, creatBrandCampaign, getBrandList, deleteBrand, getMnoBrandQulificationUsecase, getUsecase, deleteCampaignBrand, getCampaignBrandList, tenDlcBrandVerified, addResellerBrand, getResellerBrandList, deleteResellerBrand, getConnectivityPartners, integrateSocialMediaChannel, omniChannelList, smsWebhook, notificationPush, normalPushNotification, } = new SmsController_1.SmsController();
// const { createMeeting, getMeeting, getMeetingDetail, validateMeeting } = new VideoController();
const { saveMeeting, getMeeting, getMeetingDetail, validateMeeting, validateMeetingPassword, sendMeetingInvites, removeMeeting, videoRecordingWebhook, videoRecordingList, getMeetingSummary, endOngoingMeeting, generatePrivateMeetingLink, getPrivateMeetingLink, getCalendarMeeting, saveAccessToken, getAccessToken, recordMeeting, sendNotificationTest, leaveMeeting, } = new VideoController_1.VideoController();
const { searchContact } = new ContactController_1.default();
/** SMS Routes **/
smsV1Route.post("/sms/send", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sendSms));
smsV1Route.post("/sms/send-otp", (0, validator_1.validate)(SmsValidator_1.sendSmsOtpValidation), (0, responseHelper_1.catchErrors)(sendOtp));
smsV1Route.post("/sms/send-omni", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sendSmsOmni));
smsV1Route.post("/sms/did-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(didSmsList));
smsV1Route.post("/sms/omni/did-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(didOmniSmsList));
smsV1Route.post("/sms/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsList));
smsV1Route.post("/sms/omni/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsOmniList));
smsV1Route.delete("/sms/delete-history", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteSMSHistory));
smsV1Route.post("/sms/logs", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsLogs));
smsV1Route.post("/sms/graph", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsGraph));
smsV1Route.post("/sms/integrate/social-media-channel", (0, validator_1.validate)(SmsValidator_1.integrateSocialMediaChannelValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(integrateSocialMediaChannel));
smsV1Route.post("/sms/omni-channel-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(omniChannelList));
smsV1Route.post(`/webhook/sms/inbound-sms`, (0, responseHelper_1.catchErrors)(getInboundSms));
smsV1Route.post(`/webhook/send-voicemail`, (0, responseHelper_1.catchErrors)(sendVoicemail));
smsV1Route.post(`/webhook/missed-call`, (0, responseHelper_1.catchErrors)(missedCallNotification));
smsV1Route.get(`/webhook/inbound`, (0, responseHelper_1.catchErrors)(saveWebhookResponse));
smsV1Route.post(`/webhook/inbound`, (0, responseHelper_1.catchErrors)(saveWebhookResponse));
smsV1Route.get(`/webhook/facebook`, (0, responseHelper_1.catchErrors)(saveWebhookResponse));
smsV1Route.post(`/webhook/facebook`, (0, responseHelper_1.catchErrors)(saveWebhookResponse));
/*MCM_FAX_PURCHASE_RULES_V1*/
/* The two older fax webhook addresses store whatever is posted to them. Nothing
   is configured to call them any more, but they answered anybody. They now sit
   behind the same signature check as /api/fax/webhook/*: logged while that is
   in observe mode, refused once it is set to enforce. */
const legacyFaxWebhookAuth = require("../middlewares/TelnyxWebhookAuth").default;
smsV1Route.get(`/webhook/fax`, (_req, res) => {
    res.status(200).send("OK");
});
/*MCM_NUMBERS_ROUND3_V1*/
/* These two kept a copy of anything posted and sent it straight back. They
   keep a copy by the fax webhooks' rule now (helpers/numbersRound3Store:
   keepLegacyFaxEvent) and answer what those answer: `{ success: true }`. */
smsV1Route.post(`/webhook/fax`, legacyFaxWebhookAuth, require("../helpers/numbersRound3").carrierWebhook(require("../helpers/numbersRound3Store").keepLegacyFaxEvent, "legacy-fax"));
smsV1Route.get(`/webhook/fax-failover`, (_req, res) => {
    res.status(200).send("OK");
});
smsV1Route.post(`/webhook/fax-failover`, legacyFaxWebhookAuth, require("../helpers/numbersRound3").carrierWebhook(require("../helpers/numbersRound3Store").keepLegacyFaxEvent, "legacy-fax-failover"));
//smsV1Route.post(`/webhook/instagram`, catchErrors(saveInstagramWebhookResponse));
//smsV1Route.post(`/webhook/facebook`, catchErrors(saveFacebookWebhookResponse));
//smsV1Route.get(`/webhook/instagram`, catchErrors(saveInstagramWebhookResponse));
//smsV1Route.get(`/webhook/facebook`, catchErrors(saveFacebookWebhookResponse));
smsV1Route.get(`/facebook/redirect-link`, (0, responseHelper_1.catchErrors)(facebookRedirectLink));
// smsV1Route.get(`/webhook/inbound`, catchErrors(saveWebhookResponse));
smsV1Route.get(`/webhook/inbound/delete-user-data`, (0, responseHelper_1.catchErrors)(deleteUserData));
/** Video Routes **/
smsV1Route.post("/meeting/detail/:meetingId", (0, responseHelper_1.catchErrors)(getMeetingDetail));
smsV1Route.post("/meeting/save", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(saveMeeting));
smsV1Route.post("/meeting/listing", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getMeeting));
smsV1Route.post("/meeting/validate", (0, responseHelper_1.catchErrors)(validateMeeting));
smsV1Route.post("/meeting/validate/password", (0, responseHelper_1.catchErrors)(validateMeetingPassword));
smsV1Route.post("/meeting/leave-meeting", (0, responseHelper_1.catchErrors)(leaveMeeting));
smsV1Route.post("/meeting/send-invite", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sendMeetingInvites));
smsV1Route.delete("/meeting/:meetingId", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(removeMeeting));
smsV1Route.post("/webhook/meeting/save-recording", (0, responseHelper_1.catchErrors)(videoRecordingWebhook));
smsV1Route.post("/meeting/recording-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(videoRecordingList));
smsV1Route.post("/meeting/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getMeetingSummary));
smsV1Route.post("/meeting/end", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(endOngoingMeeting));
smsV1Route.post("/meeting/generate-private-link", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(generatePrivateMeetingLink));
smsV1Route.post("/meeting/permanent-link", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getPrivateMeetingLink));
smsV1Route.post("/meeting/calendar", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCalendarMeeting));
smsV1Route.post("/meeting/save-access-token", (0, validator_1.validate)(MeetingValidator_1.saveAccessTokenValidation), AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(saveAccessToken));
smsV1Route.post("/meeting/get-access-token", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getAccessToken));
smsV1Route.post("/meeting/record", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(recordMeeting));
smsV1Route.post("/notification-send", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sendNotificationTest));
smsV1Route.post("/omni/setting/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(addOmniChannelSetting));
smsV1Route.post("/omni/setting/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getOmniSetting));
smsV1Route.post("/omni/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getOmniList));
//Brand Webhook
smsV1Route.post(`/webhook/get-brand-campaign-event`, (0, responseHelper_1.catchErrors)(saveBrandCampaignWebhookResponse));
smsV1Route.post("/brand/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createBrand));
smsV1Route.post("/brand/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getBrandList));
smsV1Route.post("/brand/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteBrand));
smsV1Route.post("/brand/campaign-create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(creatBrandCampaign));
smsV1Route.post("/brand/campaign-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCampaignBrandList));
smsV1Route.post("/brand/campaign-delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteCampaignBrand));
smsV1Route.post("/brand/reseller-create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(addResellerBrand));
smsV1Route.post("/brand/reseller-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getResellerBrandList));
smsV1Route.post("/brand/reseller-delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteResellerBrand));
smsV1Route.post("/get-all-usecase", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getUsecase));
smsV1Route.post("/mno-check-brand-qulification-usecase", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getMnoBrandQulificationUsecase));
smsV1Route.post("/ten-dlc/brand-verified", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(tenDlcBrandVerified));
smsV1Route.post("/get-connectivity-partners", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getConnectivityPartners));
smsV1Route.post("/sms/webhook", (0, responseHelper_1.catchErrors)(smsWebhook));
smsV1Route.post("/notification/push", PrivateCallAuth_1.PrivateCallAuth, (0, validator_1.validate)(SmsValidator_1.pushNotification), (0, responseHelper_1.catchErrors)(notificationPush));
smsV1Route.post(`/notification/normal/push`, PrivateCallAuth_1.PrivateCallAuth, (0, validator_1.validate)(SmsValidator_1.normalPushNotificationValidation), (0, responseHelper_1.catchErrors)(normalPushNotification));
smsV1Route.post("/contact/search", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(searchContact)); // added duplicate route for v1 case internal
smsV1Route.post("/calls/contact-activity", (0, responseHelper_1.catchErrors)(campaign.contactActivityCallSave)); // added duplicate route for v1 case internal
smsV1Route.post("/calls/wallet-update-webhook", (0, responseHelper_1.catchErrors)(campaign.walletUpdateWebhook));
smsV1Route.post("/calls/callcenter-update-webhook", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(campaign.callcenterUpdateWebhook)); // added duplicate route for v1 case internal
exports.default = smsV1Route;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
