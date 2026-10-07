import { Router } from "express";
import Validator from "@/middleware/Validator";
import { SmsAuth } from "@/middleware/SmsAuth";
import { SecurityAlertBarrier } from "@/middleware/SecurityAlertBarrier";
import { deleteSmsHistory, integrateSocialMediaChannelValidation, smsNotificationValidation, smsValidation, smsValidationOmni, smsVerify } from "@/schemas/Sms";
import { Routes } from "./interfaces/IRoutesInterface";
import { SmsController } from "@/controllers/SmsController";
import { ApiErrors } from "@/constants/ApiErrors";
import { AddBrandResellerValidation, BrandDeleteValidation, BrandValidation, CampaignBrandDeleteValidation, CreateBrandCampaignValidation, MnoCampaignBrandUsecaseValidation, ResellerBrandDeleteValidation, setIdentifiedStatus } from "@/schemas/TenDlc";
import { TendDlcBrandController } from "@/controllers/TenDlcBrandController";
import { FaxController } from "@/controllers/FaxController";
import { faxListValidation, faxSendValidation, faxToNumberListValidation } from "@/schemas/Fax";
import { faxAllowanceClaimValidation, faxAllowanceReleaseValidation, faxUsageValidation } from "@/schemas/Fax";
import { faxLedgerValidation } from "@/schemas/Fax";

export class ApiRoute implements Routes {
    public path = "/api/v1";
    public router = Router();
    public sms = new SmsController();
    public brand = new TendDlcBrandController();
    public fax = new FaxController();

    constructor() {
        this.initializeRoutes();
    }

    private initializeRoutes() {
        this.router.get(`/`, this.sms.serverVersion);
        this.router.post(`${this.path}/sms/send-otp`, Validator(smsValidation, 'body'), SmsAuth, this.sms.sendOTP);
        this.router.post(`${this.path}/sms/verify-otp`, Validator(smsVerify, 'body'), SmsAuth, this.sms.verifyOTP);
        this.router.post(`${this.path}/sms/report-summary`, this.sms.reportSummarySMS);

        //for send sms
        this.router.post(`${this.path}/sms/send-didww`, Validator(smsValidation, 'body'), SmsAuth, this.sms.sendSmsByDidww);
        this.router.post(`${this.path}/sms/company-list`, this.sms.smsCompanyList);
        this.router.post(`${this.path}/sms/check-msg`, this.sms.checkGoodAndBadWord);

        this.router.post(`${this.path}/sms/send-telnyx`, Validator(smsValidation, 'body'), SmsAuth, this.sms.sendSmsByTelnyx);
        this.router.post(`${this.path}/sms/send-omni`, Validator(smsValidationOmni, 'body'), SmsAuth, this.sms.sendSmsByOmni);
        this.router.post(`${this.path}/sms/send-notification-didww`, Validator(smsNotificationValidation, 'body'), SecurityAlertBarrier, this.sms.sendSmsNotificationDidww);
        this.router.post(`${this.path}/sms/send-notification-telnyx`, Validator(smsNotificationValidation, 'body'), SecurityAlertBarrier, this.sms.sendSmsNotificationTelnyx);
        this.router.post(`${this.path}/sms/did-list`, SmsAuth, this.sms.didSmsList);
        this.router.post(`${this.path}/sms/omni/did-list`, SmsAuth, this.sms.didOmniSmsList);
        this.router.post(`${this.path}/sms/list`, SmsAuth, this.sms.smsList);
        this.router.post(`${this.path}/sms/template/list`, SmsAuth, this.sms.smsTemplateList);
        this.router.post(`${this.path}/sms/template/get`, SmsAuth, this.sms.smsTemplateGet);
        this.router.post(`${this.path}/sms/template/create`, SmsAuth, this.sms.smsTemplateCreate);
        this.router.post(`${this.path}/sms/template/update`, SmsAuth, this.sms.smsTemplateUpdate);
        this.router.post(`${this.path}/sms/template/delete`, SmsAuth, this.sms.smsTemplateDelete);

        this.router.post(`${this.path}/sms/list/admin`, SmsAuth, this.sms.smsListForAdmin);
        this.router.post(`${this.path}/sms/list/admin/latest`, this.sms.smsListForAdminLatest);

        this.router.post(`${this.path}/sms/omni/list`, SmsAuth, this.sms.smsOmniList);
        this.router.delete(`${this.path}/sms/delete-history`, Validator(deleteSmsHistory, 'body'), SmsAuth, this.sms.deleteSmsHistory);
        this.router.post(`${this.path}/sms/overview-stats`, SmsAuth, this.sms.overviewStats);
        this.router.post(`${this.path}/sms/logs`, SmsAuth, this.sms.smsLogs);
        this.router.post(`${this.path}/sms/graph`, SmsAuth, this.sms.smsGraph);
        this.router.post(`${this.path}/sms/integrate/social-media-channel`, Validator(integrateSocialMediaChannelValidation, 'body'), SmsAuth, this.sms.integrateSocialMediaChannel);
        this.router.post(`${this.path}/sms/omni-channel-list`, SmsAuth, this.sms.omniChannelList);

        this.router.post(`${this.path}/webhook/sms/inbound-sms-didww`, SmsAuth, this.sms.getInboundSmsByDidww);
        this.router.post(`${this.path}/webhook/sms/inbound-sms-telnyx`, SmsAuth, this.sms.getInboundSmsByTelnyx);
        this.router.post(`${this.path}/webhook/omni-channel/inbound`, SmsAuth, this.sms.getOmniInboundSms);



        // Fax. SmsAuth comes FIRST here: these are only ever called by
        // default-api, and a caller without the internal secret should learn
        // nothing - not even what a valid request looks like.
        this.router.post(`${this.path}/fax/send`, SmsAuth, Validator(faxSendValidation, 'body'), this.fax.sendFax);
        this.router.post(`${this.path}/fax/to-number-list`, SmsAuth, Validator(faxToNumberListValidation, 'body'), this.fax.toNumberList);
        this.router.post(`${this.path}/fax/list`, SmsAuth, Validator(faxListValidation, 'body'), this.fax.faxList);
        this.router.post(`${this.path}/fax/webhook/inbound`, SmsAuth, this.fax.webhook);
        // The page allowance of a fax line, and what each line used in a month.
        this.router.post(`${this.path}/fax/allowance/claim`, SmsAuth, Validator(faxAllowanceClaimValidation, 'body'), this.fax.allowanceClaim);
        this.router.post(`${this.path}/fax/allowance/release`, SmsAuth, Validator(faxAllowanceReleaseValidation, 'body'), this.fax.allowanceRelease);
        this.router.post(`${this.path}/fax/usage`, SmsAuth, Validator(faxUsageValidation, 'body'), this.fax.usage);
        // A company's fax history: a row per fax, and nothing of the documents.
        this.router.post(`${this.path}/fax/ledger`, SmsAuth, Validator(faxLedgerValidation, 'body'), this.fax.ledger);

        //Brand Creation
        this.router.post(`${this.path}/brand/create`, Validator(BrandValidation, 'body'), SmsAuth, this.brand.creatBrand);
        this.router.post(`${this.path}/brand/delete`, Validator(BrandDeleteValidation, 'body'), SmsAuth, this.brand.deleteBrand);
        this.router.post(`${this.path}/brand/list`, SmsAuth, this.brand.getBrandList);
        this.router.post(`${this.path}/brand/campaign-list`, SmsAuth, this.brand.getCampaignBrandList);
        this.router.post(`${this.path}/brand/campaign-create`, Validator(CreateBrandCampaignValidation, 'body'), SmsAuth, this.brand.creatBrandCampaign);
        this.router.post(`${this.path}/brand/campaign-delete`, Validator(CampaignBrandDeleteValidation, 'body'), SmsAuth, this.brand.deleteCampaignBrand);
        this.router.post(`${this.path}/brand/reseller-create`, Validator(AddBrandResellerValidation, 'body'), SmsAuth, this.brand.addResellerBrand);
        this.router.post(`${this.path}/brand/reseller-list`, SmsAuth, this.brand.getResellerBrandList);
        this.router.post(`${this.path}/brand/reseller-delete`, Validator(ResellerBrandDeleteValidation, 'body'), SmsAuth, this.brand.deleteResellerBrand);
        this.router.post(`${this.path}/brand/webhook/set-identity-status`, this.brand.setIdentityStatus);
        // this.router.post(`${this.path}/brand/webhook/set-identity-status`, Validator(setIdentifiedStatus, 'body'), this.brand.setIdentityStatus); //with validation
        this.router.get(`${this.path}/get-all-entity-type`, this.brand.getAllEntityType);
        this.router.post(`${this.path}/get-all-usecase`, this.brand.getUsecase);
        this.router.get(`${this.path}/get-all-vertical`, this.brand.getAllVertical);
        this.router.get(`${this.path}/get-country`, this.brand.getCountry);
        this.router.get(`${this.path}/get-stock-exchange`, this.brand.getstockExchange);
        this.router.get(`${this.path}/put-webhook`, this.brand.putWebhook);
        this.router.post(`${this.path}/mno-check-brand-qulification-usecase`, Validator(MnoCampaignBrandUsecaseValidation, 'body'), this.brand.getMnoBrandQulificationUsecase);
        this.router.post(`${this.path}/ten-dlc/brand-verified`, SmsAuth, this.brand.tenDlcBrandVerified);
        this.router.post(`${this.path}/get-connectivity-partners`, this.brand.getConnectivityPartners);


        this.router.post(`${this.path}/webhook/sms`, this.sms.smsWebhook);

        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
        });
    }
}
