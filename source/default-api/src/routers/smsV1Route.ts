import { CampaignController } from "@/controllers/Campaign/campaignController";
import ContactController from "@/controllers/Contact/ContactController";
import { SmsController } from "@/controllers/SmsController";
import { VideoController } from "@/controllers/VideoController";
import auth from "@/middlewares/AuthMiddleware";
import { detectRequestSource } from "@/middlewares/DetectRequestSource";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import { validate } from "@/middlewares/validator";
import { saveAccessTokenValidation } from "@/validators/MeetingValidator";
import { integrateSocialMediaChannelValidation, normalPushNotificationValidation, pushNotification, sendSmsOtpValidation } from "@/validators/SmsValidator";
import express from "express";
import { catchErrors } from "../helpers/responseHelper";

const smsV1Route = express.Router();

const campaign = new CampaignController();

const {
    sendSms,
    sendOtp,
    didSmsList,
    didOmniSmsList,
    smsList,
    smsOmniList,
    deleteSMSHistory,
    getInboundSms,
    sendVoicemail,
    missedCallNotification,
    saveWebhookResponse,
    webhookFax,
    webhookFaxFailover,
    saveInstagramWebhookResponse,
    saveFacebookWebhookResponse,
    saveBrandCampaignWebhookResponse,
    facebookRedirectLink,
    deleteUserData,
    sendSmsOmni,
    addOmniChannelSetting,
    getOmniSetting,
    getOmniList,
    smsLogs,
    smsGraph,
    createBrand,
    creatBrandCampaign,
    getBrandList,
    deleteBrand,
    getMnoBrandQulificationUsecase,
    getUsecase,
    deleteCampaignBrand,
    getCampaignBrandList,
    tenDlcBrandVerified,
    addResellerBrand,
    getResellerBrandList,
    deleteResellerBrand,
    getConnectivityPartners,
    integrateSocialMediaChannel,
    omniChannelList,
    smsWebhook,
    notificationPush,
    normalPushNotification,
} = new SmsController();
// const { createMeeting, getMeeting, getMeetingDetail, validateMeeting } = new VideoController();
const {
    saveMeeting,
    getMeeting,
    getMeetingDetail,
    validateMeeting,
    validateMeetingPassword,
    sendMeetingInvites,
    removeMeeting,
    videoRecordingWebhook,
    videoRecordingList,
    getMeetingSummary,
    endOngoingMeeting,
    generatePrivateMeetingLink,
    getPrivateMeetingLink,
    getCalendarMeeting,
    saveAccessToken,
    getAccessToken,
    recordMeeting,
    sendNotificationTest,
    leaveMeeting,
} = new VideoController();

const { searchContact } = new ContactController();

/** SMS Routes **/
smsV1Route.post("/sms/send", auth, catchErrors(sendSms));
smsV1Route.post("/sms/send-otp", validate(sendSmsOtpValidation), catchErrors(sendOtp));
smsV1Route.post("/sms/send-omni", auth, catchErrors(sendSmsOmni));
smsV1Route.post("/sms/did-list", auth, catchErrors(didSmsList));
smsV1Route.post("/sms/omni/did-list", auth, catchErrors(didOmniSmsList));
smsV1Route.post("/sms/list", auth, catchErrors(smsList));
smsV1Route.post("/sms/omni/list", auth, catchErrors(smsOmniList));
smsV1Route.delete("/sms/delete-history", auth, catchErrors(deleteSMSHistory));
smsV1Route.post("/sms/logs", auth, catchErrors(smsLogs));
smsV1Route.post("/sms/graph", auth, catchErrors(smsGraph));
smsV1Route.post(
    "/sms/integrate/social-media-channel",
    validate(integrateSocialMediaChannelValidation),
    auth,
    catchErrors(integrateSocialMediaChannel),
);
smsV1Route.post("/sms/omni-channel-list", auth, catchErrors(omniChannelList));

smsV1Route.post(`/webhook/sms/inbound-sms`, catchErrors(getInboundSms));
smsV1Route.post(`/webhook/send-voicemail`, catchErrors(sendVoicemail));
smsV1Route.post(`/webhook/missed-call`, catchErrors(missedCallNotification));
smsV1Route.get(`/webhook/inbound`, catchErrors(saveWebhookResponse));
smsV1Route.post(`/webhook/inbound`, catchErrors(saveWebhookResponse));
smsV1Route.get(`/webhook/facebook`, catchErrors(saveWebhookResponse));
smsV1Route.post(`/webhook/facebook`, catchErrors(saveWebhookResponse));
smsV1Route.get(`/webhook/fax`, (_req, res) => {
    res.status(200).send("OK");
});
smsV1Route.post(`/webhook/fax`, catchErrors(webhookFax));
smsV1Route.get(`/webhook/fax-failover`, (_req, res) => {
    res.status(200).send("OK");
});
smsV1Route.post(`/webhook/fax-failover`, catchErrors(webhookFaxFailover));
//smsV1Route.post(`/webhook/instagram`, catchErrors(saveInstagramWebhookResponse));
//smsV1Route.post(`/webhook/facebook`, catchErrors(saveFacebookWebhookResponse));
//smsV1Route.get(`/webhook/instagram`, catchErrors(saveInstagramWebhookResponse));
//smsV1Route.get(`/webhook/facebook`, catchErrors(saveFacebookWebhookResponse));
smsV1Route.get(`/facebook/redirect-link`, catchErrors(facebookRedirectLink));
// smsV1Route.get(`/webhook/inbound`, catchErrors(saveWebhookResponse));
smsV1Route.get(
    `/webhook/inbound/delete-user-data`,
    catchErrors(deleteUserData),
);

/** Video Routes **/
smsV1Route.post("/meeting/detail/:meetingId", catchErrors(getMeetingDetail));
smsV1Route.post("/meeting/save", auth, detectRequestSource, catchErrors(saveMeeting));
smsV1Route.post("/meeting/listing", auth, catchErrors(getMeeting));
smsV1Route.post("/meeting/validate", catchErrors(validateMeeting));
smsV1Route.post("/meeting/validate/password", catchErrors(validateMeetingPassword));
smsV1Route.post("/meeting/leave-meeting", catchErrors(leaveMeeting));
smsV1Route.post("/meeting/send-invite", auth, catchErrors(sendMeetingInvites));
smsV1Route.delete("/meeting/:meetingId", auth, detectRequestSource, catchErrors(removeMeeting));
smsV1Route.post("/webhook/meeting/save-recording", catchErrors(videoRecordingWebhook));
smsV1Route.post(
    "/meeting/recording-list",
    auth,
    catchErrors(videoRecordingList),
);
smsV1Route.post("/meeting/summary", auth, catchErrors(getMeetingSummary));
smsV1Route.post("/meeting/end", auth, catchErrors(endOngoingMeeting));
smsV1Route.post(
    "/meeting/generate-private-link",
    auth,
    catchErrors(generatePrivateMeetingLink),
);
smsV1Route.post(
    "/meeting/permanent-link",
    auth,
    catchErrors(getPrivateMeetingLink),
);
smsV1Route.post("/meeting/calendar", auth, catchErrors(getCalendarMeeting));
smsV1Route.post(
    "/meeting/save-access-token",
    validate(saveAccessTokenValidation),
    auth,
    detectRequestSource,
    catchErrors(saveAccessToken),
);
smsV1Route.post("/meeting/get-access-token", auth, catchErrors(getAccessToken));
smsV1Route.post("/meeting/record", auth, catchErrors(recordMeeting));
smsV1Route.post("/notification-send", auth, catchErrors(sendNotificationTest));

smsV1Route.post("/omni/setting/save", auth, catchErrors(addOmniChannelSetting));
smsV1Route.post("/omni/setting/list", auth, catchErrors(getOmniSetting));
smsV1Route.post("/omni/list", auth, catchErrors(getOmniList));

//Brand Webhook
smsV1Route.post(
    `/webhook/get-brand-campaign-event`,
    catchErrors(saveBrandCampaignWebhookResponse),
);

smsV1Route.post("/brand/create", auth, catchErrors(createBrand));
smsV1Route.post("/brand/list", auth, catchErrors(getBrandList));
smsV1Route.post("/brand/delete", auth, catchErrors(deleteBrand));
smsV1Route.post(
    "/brand/campaign-create",
    auth,
    catchErrors(creatBrandCampaign),
);
smsV1Route.post(
    "/brand/campaign-list",
    auth,
    catchErrors(getCampaignBrandList),
);
smsV1Route.post(
    "/brand/campaign-delete",
    auth,
    catchErrors(deleteCampaignBrand),
);
smsV1Route.post("/brand/reseller-create", auth, catchErrors(addResellerBrand));
smsV1Route.post(
    "/brand/reseller-list",
    auth,
    catchErrors(getResellerBrandList),
);
smsV1Route.post(
    "/brand/reseller-delete",
    auth,
    catchErrors(deleteResellerBrand),
);
smsV1Route.post("/get-all-usecase", auth, catchErrors(getUsecase));
smsV1Route.post(
    "/mno-check-brand-qulification-usecase",
    auth,
    catchErrors(getMnoBrandQulificationUsecase),
);
smsV1Route.post(
    "/ten-dlc/brand-verified",
    auth,
    catchErrors(tenDlcBrandVerified),
);
smsV1Route.post(
    "/get-connectivity-partners",
    auth,
    catchErrors(getConnectivityPartners),
);

smsV1Route.post("/sms/webhook", catchErrors(smsWebhook));

smsV1Route.post("/notification/push", PrivateCallAuth, validate(pushNotification), catchErrors(notificationPush));
smsV1Route.post(`/notification/normal/push`, PrivateCallAuth, validate(normalPushNotificationValidation), catchErrors(normalPushNotification));

smsV1Route.post("/contact/search", PrivateCallAuth, catchErrors(searchContact)); // added duplicate route for v1 case internal
smsV1Route.post("/calls/contact-activity", catchErrors(campaign.contactActivityCallSave)); // added duplicate route for v1 case internal
smsV1Route.post("/calls/wallet-update-webhook", catchErrors(campaign.walletUpdateWebhook));
smsV1Route.post("/calls/callcenter-update-webhook", PrivateCallAuth, catchErrors(campaign.callcenterUpdateWebhook)); // added duplicate route for v1 case internal

export default smsV1Route;
