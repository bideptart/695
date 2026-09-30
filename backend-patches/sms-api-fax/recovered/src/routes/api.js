{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.ApiRoute = void 0;
const express_1 = __webpack_require__(/*! express */ "express");
const Validator_1 = __importDefault(__webpack_require__(/*! @/middleware/Validator */ "./src/middleware/Validator.ts"));
const SmsAuth_1 = __webpack_require__(/*! @/middleware/SmsAuth */ "./src/middleware/SmsAuth.ts");
const Sms_1 = __webpack_require__(/*! @/schemas/Sms */ "./src/schemas/Sms.ts");
const SmsController_1 = __webpack_require__(/*! @/controllers/SmsController */ "./src/controllers/SmsController.ts");
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");
const TenDlc_1 = __webpack_require__(/*! @/schemas/TenDlc */ "./src/schemas/TenDlc.ts");
const TenDlcBrandController_1 = __webpack_require__(/*! @/controllers/TenDlcBrandController */ "./src/controllers/TenDlcBrandController.ts");
const FaxController_1 = __webpack_require__(/*! @/controllers/FaxController */ "./src/controllers/FaxController.ts");
const Fax_1 = __webpack_require__(/*! @/schemas/Fax */ "./src/schemas/Fax.ts");
class ApiRoute {
    constructor() {
        this.path = "/api/v1";
        this.router = (0, express_1.Router)();
        this.sms = new SmsController_1.SmsController();
        this.fax = new FaxController_1.FaxController();
        this.brand = new TenDlcBrandController_1.TendDlcBrandController();
        this.initializeRoutes();
    }
    initializeRoutes() {
        this.router.get(`/`, this.sms.serverVersion);
        this.router.post(`${this.path}/sms/send-otp`, (0, Validator_1.default)(Sms_1.smsValidation, "body"), this.sms.sendOTP);
        this.router.post(`${this.path}/sms/verify-otp`, (0, Validator_1.default)(Sms_1.smsVerify, "body"), SmsAuth_1.SmsAuth, this.sms.verifyOTP);
        this.router.post(`${this.path}/sms/report-summary`, this.sms.reportSummarySMS);
        //for send sms
        this.router.post(`${this.path}/sms/send-didww`, (0, Validator_1.default)(Sms_1.smsValidation, "body"), SmsAuth_1.SmsAuth, this.sms.sendSmsByDidww);
        this.router.post(`${this.path}/sms/company-list`, this.sms.smsCompanyList);
        this.router.post(`${this.path}/sms/check-msg`, this.sms.checkGoodAndBadWord);
        this.router.post(`${this.path}/sms/update-contact-data`, SmsAuth_1.SmsAuth, this.sms.deleteContactName);
        this.router.post(`${this.path}/sms/send-telnyx`, (0, Validator_1.default)(Sms_1.smsValidation, "body"), SmsAuth_1.SmsAuth, this.sms.sendSmsByTelnyx);
        this.router.post(`${this.path}/sms/send-omni`, (0, Validator_1.default)(Sms_1.smsValidationOmni, "body"), SmsAuth_1.SmsAuth, this.sms.sendSmsByOmni);
        this.router.post(`${this.path}/sms/send-notification-didww`, (0, Validator_1.default)(Sms_1.smsNotificationValidation, "body"), this.sms.sendSmsNotificationDidww);
        this.router.post(`${this.path}/sms/send-notification-telnyx`, (0, Validator_1.default)(Sms_1.smsNotificationValidation, "body"), this.sms.sendSmsNotificationTelnyx);
        this.router.post(`${this.path}/sms/did-list`, SmsAuth_1.SmsAuth, this.sms.didSmsList);
        this.router.post(`${this.path}/sms/omni/did-list`, SmsAuth_1.SmsAuth, this.sms.didOmniSmsList);
        this.router.post(`${this.path}/sms/list`, SmsAuth_1.SmsAuth, this.sms.smsList);
        this.router.post(`${this.path}/sms/list/admin`, SmsAuth_1.SmsAuth, this.sms.smsListForAdmin);
        this.router.post(`${this.path}/sms/list/admin/latest`, this.sms.smsListForAdminLatest);
        this.router.post(`${this.path}/sms/omni/list`, SmsAuth_1.SmsAuth, this.sms.smsOmniList);
        this.router.delete(`${this.path}/sms/delete-history`, (0, Validator_1.default)(Sms_1.deleteSmsHistory, "body"), SmsAuth_1.SmsAuth, this.sms.deleteSmsHistory);
        this.router.post(`${this.path}/sms/overview-stats`, SmsAuth_1.SmsAuth, this.sms.overviewStats);
        this.router.post(`${this.path}/sms/logs`, SmsAuth_1.SmsAuth, this.sms.smsLogs);
        this.router.post(`${this.path}/sms/graph`, SmsAuth_1.SmsAuth, this.sms.smsGraph);
        this.router.post(`${this.path}/sms/integrate/social-media-channel`, (0, Validator_1.default)(Sms_1.integrateSocialMediaChannelValidation, "body"), SmsAuth_1.SmsAuth, this.sms.integrateSocialMediaChannel);
        this.router.post(`${this.path}/sms/omni-channel-list`, SmsAuth_1.SmsAuth, this.sms.omniChannelList);
        this.router.post(`${this.path}/webhook/sms/inbound-sms-didww`, SmsAuth_1.SmsAuth, this.sms.getInboundSmsByDidww);
        this.router.post(`${this.path}/webhook/sms/inbound-sms-telnyx`, SmsAuth_1.SmsAuth, this.sms.getInboundSmsByTelnyx);
        this.router.post(`${this.path}/webhook/omni-channel/inbound`, SmsAuth_1.SmsAuth, this.sms.getOmniInboundSms);
        this.router.post(`${this.path}/fax/send`, (0, Validator_1.default)(Fax_1.faxValidation, "body"), SmsAuth_1.SmsAuth, this.fax.sendFaxByTelnyx);
        this.router.post(`${this.path}/fax/list`, (0, Validator_1.default)(Fax_1.faxListSchema, "body"), SmsAuth_1.SmsAuth, this.fax.faxList);
        this.router.post(`${this.path}/fax/to-number-list`, (0, Validator_1.default)(Sms_1.smsContactRequestSchema, "body"), SmsAuth_1.SmsAuth, this.fax.faxToNumberList);
        this.router.post(`${this.path}/fax/webhook/inbound`, SmsAuth_1.SmsAuth, this.fax.handleFaxWebhook);
        //Brand Creation
        this.router.post(`${this.path}/brand/create`, (0, Validator_1.default)(TenDlc_1.BrandValidation, "body"), SmsAuth_1.SmsAuth, this.brand.creatBrand);
        this.router.post(`${this.path}/brand/delete`, (0, Validator_1.default)(TenDlc_1.BrandDeleteValidation, "body"), SmsAuth_1.SmsAuth, this.brand.deleteBrand);
        this.router.post(`${this.path}/brand/list`, SmsAuth_1.SmsAuth, this.brand.getBrandList);
        this.router.post(`${this.path}/brand/campaign-list`, SmsAuth_1.SmsAuth, this.brand.getCampaignBrandList);
        this.router.post(`${this.path}/brand/campaign-create`, (0, Validator_1.default)(TenDlc_1.CreateBrandCampaignValidation, "body"), SmsAuth_1.SmsAuth, this.brand.creatBrandCampaign);
        this.router.post(`${this.path}/brand/campaign-delete`, (0, Validator_1.default)(TenDlc_1.CampaignBrandDeleteValidation, "body"), SmsAuth_1.SmsAuth, this.brand.deleteCampaignBrand);
        this.router.post(`${this.path}/brand/reseller-create`, (0, Validator_1.default)(TenDlc_1.AddBrandResellerValidation, "body"), SmsAuth_1.SmsAuth, this.brand.addResellerBrand);
        this.router.post(`${this.path}/brand/reseller-list`, SmsAuth_1.SmsAuth, this.brand.getResellerBrandList);
        this.router.post(`${this.path}/brand/reseller-delete`, (0, Validator_1.default)(TenDlc_1.ResellerBrandDeleteValidation, "body"), SmsAuth_1.SmsAuth, this.brand.deleteResellerBrand);
        this.router.post(`${this.path}/brand/webhook/set-identity-status`, this.brand.setIdentityStatus);
        // this.router.post(`${this.path}/brand/webhook/set-identity-status`, Validator(setIdentifiedStatus, 'body'), this.brand.setIdentityStatus); //with validation
        this.router.get(`${this.path}/get-all-entity-type`, this.brand.getAllEntityType);
        this.router.post(`${this.path}/get-all-usecase`, this.brand.getUsecase);
        this.router.get(`${this.path}/get-all-vertical`, this.brand.getAllVertical);
        this.router.get(`${this.path}/get-country`, this.brand.getCountry);
        this.router.get(`${this.path}/get-stock-exchange`, this.brand.getstockExchange);
        this.router.get(`${this.path}/put-webhook`, this.brand.putWebhook);
        this.router.post(`${this.path}/mno-check-brand-qulification-usecase`, (0, Validator_1.default)(TenDlc_1.MnoCampaignBrandUsecaseValidation, "body"), this.brand.getMnoBrandQulificationUsecase);
        this.router.post(`${this.path}/ten-dlc/brand-verified`, SmsAuth_1.SmsAuth, this.brand.tenDlcBrandVerified);
        this.router.post(`${this.path}/get-connectivity-partners`, this.brand.getConnectivityPartners);
        this.router.post(`${this.path}/webhook/sms`, this.sms.smsWebhook);
        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors_1.ApiErrors.NotFound.status).send(ApiErrors_1.ApiErrors.NotFound);
        });
    }
}
exports.ApiRoute = ApiRoute;


//# sourceURL=webpack://callmama-sms-api/./src/routes/api.ts?
}