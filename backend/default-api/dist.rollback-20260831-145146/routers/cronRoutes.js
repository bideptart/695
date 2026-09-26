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
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const CronController_1 = __importDefault(require("../controllers/CronController"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const RateLimit_1 = require("../middlewares/RateLimit");
const SecurityActionGuard_1 = require("../middlewares/SecurityActionGuard");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const CronRoute = express_1.default.Router();
const Main = new CronController_1.default();
const publicCronGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "public_cron_trigger_velocity",
    message: "Too many cron trigger requests.",
    contextBuilder: (request) => __awaiter(void 0, void 0, void 0, function* () {
        const clientIp = yield CommonHelper_1.default.getClientIp(request);
        const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
        return {
            scopeType: "ip",
            scopeValue: `${clientIp}:${request.path}`,
            scopeCountry,
            payload: {
                path: request.path,
                method: request.method,
                ip_address: clientIp,
            },
        };
    }),
});
CronRoute.post("/send-event-task-reminder", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.sendEventTaskReminder));
CronRoute.post("/did-renewal-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.didPlanRenewalCron));
CronRoute.post("/cleanup-deleted-did-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.cleanupDeletedDIDNumbersCron));
CronRoute.post("/extra-storage-renewal-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.renewExtraStorageCron));
CronRoute.post("/sync-company-used-storage-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.syncCompanyUsedStorageCron));
CronRoute.post("/notify-storage-limit-socket-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.notifyStorageLimitSocketCron));
CronRoute.post("/check-plan-expiry", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.checkPlanExpiry));
CronRoute.post("/plan-inactive", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.planInactive));
CronRoute.post("/azure-tts-voices", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.azureTtsVoices));
CronRoute.post("/zoho-webhook-renewal-cron", RateLimit_1.RateLimit, publicCronGuard, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.renewZohoWebhookSubscriptionsCron));
exports.default = CronRoute;
