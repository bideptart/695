"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const c12mount_1 = require("./lib/c12/mount");
const express_1 = __importDefault(require("express"));
const fs_1 = __importDefault(require("fs"));
const morgan_1 = __importDefault(require("morgan"));
const node_cron_1 = __importDefault(require("node-cron"));
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
const database_1 = require("./config/database");
const aiRoute_1 = __importDefault(require("./routers/aiRoute"));
const aiV2Route_1 = __importDefault(require("./routers/aiV2Route"));
const authRoute_1 = __importDefault(require("./routers/authRoute"));
const cardRoute_1 = __importDefault(require("./routers/cardRoute"));
const companySelfRoute_1 = __importDefault(require("./routers/companySelfRoute"));
const didRoute_1 = __importDefault(require("./routers/didRoute"));
const didWRoute_1 = __importDefault(require("./routers/didWRoute"));
const IdentityRoute_1 = __importDefault(require("./routers/IdentityRoute"));
const inviteRoute_1 = __importDefault(require("./routers/inviteRoute"));
const internalRoute_1 = __importDefault(require("./routers/internalRoute"));
const mediaRoute_1 = __importDefault(require("./routers/mediaRoute"));
const numberRoute_1 = __importDefault(require("./routers/numberRoute"));
const paymentRoute_1 = __importDefault(require("./routers/paymentRoute"));
const planRoute_1 = __importDefault(require("./routers/planRoute"));
const profileSelfRoute_1 = __importDefault(require("./routers/profileSelfRoute"));
const siteRoute_1 = __importDefault(require("./routers/siteRoute"));
const tenantRoute_1 = __importDefault(require("./routers/tenantRoute"));
const trustedDeviceRoute_1 = __importDefault(require("./routers/trustedDeviceRoute"));
const sipDeviceRoute_1 = __importDefault(require("./routers/sipDeviceRoute"));
const provisioningRoute_1 = __importDefault(require("./routers/provisioningRoute"));
const userRoute_1 = __importDefault(require("./routers/userRoute"));
const scimRoute_1 = __importDefault(require("./routers/scimRoute"));
const personStateRoute_1 = __importDefault(require("./routers/personStateRoute"));
const adminScopeRoute_1 = __importDefault(require("./routers/adminScopeRoute"));
const validatorRoute_1 = __importDefault(require("./routers/validatorRoute"));
// import v1RouteOld from "./routers/v1RouteOld";
const body_parser_1 = __importDefault(require("body-parser"));
const path_1 = __importDefault(require("path"));
const CronController_1 = __importDefault(require("./controllers/CronController"));
const ScheduledReportService_1 = require("./services/ScheduledReportService");
const RetentionSweepService_1 = require("./services/RetentionSweepService");
const Logger_1 = __importDefault(require("./middlewares/Logger"));
const Admin_1 = __importDefault(require("./routers/Admin"));
const billingRoute_1 = __importDefault(require("./routers/billingRoute"));
const calendarRoute_1 = __importDefault(require("./routers/calendarRoute"));
const callQueueRoute_1 = __importDefault(require("./routers/callQueueRoute"));
const campaignRoute_1 = __importDefault(require("./routers/campaignRoute"));
const companyLicenseRoute_1 = __importDefault(require("./routers/companyLicenseRoute"));
const companyAddonRoute_1 = __importDefault(require("./routers/companyAddonRoute"));
const contactRoute_1 = __importDefault(require("./routers/contactRoute"));
const crmRoute_1 = __importDefault(require("./routers/crmRoute"));
const dncRoute_1 = __importDefault(require("./routers/dncRoute"));
const faxRoute_1 = __importDefault(require("./routers/faxRoute"));
const globalRoute_1 = __importDefault(require("./routers/globalRoute"));
const omniRoute_1 = __importDefault(require("./routers/omniRoute"));
const logRoute_1 = __importDefault(require("./routers/logRoute"));
const livekitRoute_1 = __importDefault(require("./routers/livekitRoute"));
const smsV1Route_1 = __importDefault(require("./routers/smsV1Route"));
const videoRoute_1 = __importDefault(require("./routers/videoRoute"));
const ZapierRoute_1 = __importDefault(require("./routers/ZapierRoute"));
const retentionRoute_1 = __importDefault(require("./routers/retentionRoute"));
const auditRoute_1 = __importDefault(require("./routers/auditRoute"));
const databaseMongodb_1 = require("./config/databaseMongodb");
const helmet_1 = __importDefault(require("helmet"));
const express_mongo_sanitize_1 = __importDefault(require("express-mongo-sanitize"));
const hpp_1 = __importDefault(require("hpp"));
const RateLimit_1 = require("./middlewares/RateLimit");
const webhookEndpoints = new Set(["/api/payment/webhook/payment-status"]);
const rawJsonParser = body_parser_1.default.raw({ type: "application/json" });
const jsonParser = express_1.default.json({ limit: "5mb" });
/*MCM_TELNYX_WEBHOOK_SIGNATURE_V1*/
/* Signed webhooks that still need a PARSED body.

   The Stripe path above is handed the raw Buffer as `req.body` and parses it
   itself inside `constructEvent`. The fax handlers do not work that way - they
   read `request.body.data.payload` - so they need the parsed object AND the
   exact bytes Telnyx signed. `verify` gives both; adding these paths to
   webhookEndpoints instead would hand the handler a Buffer and break it.

   Re-serialising the parsed object is not an option: key order, whitespace and
   unicode escaping all differ from what was signed, so the signature would
   never match. dist-files/verifier-test.cjs tests exactly that case. */
const signedJsonEndpoints = new Set([
    "/api/fax/webhook/inbound",
    "/api/fax/webhook/failover",
]);
const signedJsonParser = express_1.default.json({
    limit: "5mb",
    verify: (req, _res, buf) => {
        req.rawBody = Buffer.from(buf);
    },
});
const swaggerDocument = require("../swagger-output.json");
const app = (0, express_1.default)();
const allowedOrigins = [
    "http://localhost:5173",
    "https://qa.mycountrymobile.com",
    "https://qa.acepeak.com",
    "https://callvisit-qa.mycountrymobile.com",
    "https://ai-dev.mycountrymobile.com",
    "https://ucaas.mycountrymobile.com",
    "https://portal.acepeak.com",
    "https://ai.mycountrymobile.com",
    "https://admin-ucaas.mycountrymobile.com",
];
const corsOptions = {
    origin: (origin, callback) => {
        // Mobile and other non-browser clients generally do not send an Origin header.
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
        "Content-Type",
        "Authorization",
        "org_id",
        "X-Requested-With",
        "X-CSRF-Token",
    ],
};
// app.use(cors(corsOptions));
const accessLogStream = fs_1.default.createWriteStream("logs/api.log", { flags: "a" });
const customFormat = ":method :url :status :response-time ms :res[content-length]";
/*MCM_NUMBERS_ROUND3_V1*/
/* logs/api.log carries every address as it arrived, query string and all. Each
   line goes through the same redaction as logs/requests-<date>.log first
   (helpers/requestLogRedaction, by way of helpers/numbersRound3). The file and
   its open stream are the same ones; only the text written changes. */
app.use((0, morgan_1.default)(customFormat, { stream: require("./helpers/numbersRound3").redactedStream(accessLogStream) }));
app.use(express_1.default.static("public"));
app.use(express_1.default.static(path_1.default.join(__dirname, "./", "resources")));
app.use(express_1.default.urlencoded({ limit: "5mb", extended: true }));
// app.use(express.json());
app.use((req, res, next) => {
    var _a, _b;
    const normalizedPath = String((_b = (_a = req.path) !== null && _a !== void 0 ? _a : req.originalUrl) !== null && _b !== void 0 ? _b : "")
        .split("?")[0]
        .replace(/\/+$/, "");
    if (webhookEndpoints.has(normalizedPath)) {
        rawJsonParser(req, res, (err) => {
            if (err)
                return next(err);
            req.rawBody = req.body; // Important: keep it as Buffer
            next();
        });
    }
    else if (signedJsonEndpoints.has(normalizedPath)) {
        signedJsonParser(req, res, next);
    }
    else {
        jsonParser(req, res, next);
    }
});
app.use((0, helmet_1.default)()); /** Security headers **/
app.use((0, express_mongo_sanitize_1.default)()); /** MongoDB injection protection **/
app.use((0, hpp_1.default)()); /** HTTP Parameter Pollution protection **/
app.use(Logger_1.default);
// app.use(express.static("public"));
// Test connection to database
database_1.sequelize
    .authenticate()
    .then(() => {
    console.log("Database connected to MySQL successfully!");
})
    .catch((err) => {
    console.error("Unable to connect to the MySQL database:", err);
});
const startServer = () => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield (0, databaseMongodb_1.initializeDB)();
    }
    catch (error) {
        console.error("Unable to initialize MongoDB:", error);
        process.exit(1);
    }
    // Routes
    app.use("/email", express_1.default.static(path_1.default.join(__dirname, "public/email")));
    app.set("trust proxy", 1);
    app.use((req, res, next) => {
        var _a, _b;
        const normalizedPath = String((_b = (_a = req.path) !== null && _a !== void 0 ? _a : req.originalUrl) !== null && _b !== void 0 ? _b : "").split("?")[0].replace(/\/+$/, "");
        const isApiRoute = normalizedPath === "/api" || normalizedPath.startsWith("/api/");
        const isPaymentRoute = normalizedPath === "/api/payment" || normalizedPath.startsWith("/api/payment/");
        /* Exactly the endpoints in the allow-list, not anything with the word
           in its path. `includes("webhook")` exempted /api/<anything>/webhook/x
           from rate limiting, so any route could opt itself out just by being
           named that way. The Set is already declared above and used correctly
           for raw-body parsing; this call site was the one that drifted.

           This was patched directly in the running dist and never made it back
           to source - the third such fix found. Building from source without
           it would have quietly reopened the hole. */
        const isWebhookRoute = webhookEndpoints.has(normalizedPath);
        /* socket-api verifies every socket handshake by calling this endpoint
           from the same host. All of those calls share one IP, so the 140/min
           AppRateLimit turned portal socket connects into 429s once more than
           a handful of users were online. Only the direct loopback call is
           exempt: traffic through nginx also arrives from 127.0.0.1 but always
           carries X-Forwarded-For, so it stays limited. The route itself still
           requires a valid token (AuthMiddleware). */
        const remoteAddress = req.socket && req.socket.remoteAddress;
        const isInternalSocketVerify = normalizedPath === "/api/socket-verify"
            && !req.headers["x-forwarded-for"]
            && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress);
        if (!isApiRoute || isPaymentRoute || isWebhookRoute || isInternalSocketVerify) {
            return next();
        }
        return (0, RateLimit_1.AppRateLimit)(req, res, next);
    });
    app.use("/api", authRoute_1.default);
    app.use("/api/admin", Admin_1.default);
    app.use("/api/internal", internalRoute_1.default);
    app.use("/api/did", didRoute_1.default);
    app.use("/api/identity", IdentityRoute_1.default);
    app.use("/api/didw", didWRoute_1.default);
    app.use("/api/user", userRoute_1.default);
    /* Invite links for new people (own controller: AuthController stays untouched). */
    /* People module stage 2 (11 Sep 2026): SCIM 2.0 provisioning, bearer-token authenticated. */
    app.use("/scim/v2", scimRoute_1.default);
    app.use("/api/scim/v2", scimRoute_1.default);
    app.use("/api/invite", inviteRoute_1.default);
    app.use("/api/person", personStateRoute_1.default);
    /* Who each administrator may act on (helpers/adminScope.ts). */
    app.use("/api/person", adminScopeRoute_1.default);
    app.use("/api/site", siteRoute_1.default);
    (0, c12mount_1.mountC12)(app);
    /* Own trusted devices + two-step status, and own five-field profile.
       Both read the caller from the session only. */
    app.use("/api/security/devices", trustedDeviceRoute_1.default);
    /* Desk phones (Yealink, Poly): the company's handsets, keyed by MAC. */
    app.use("/api/desk-phones", sipDeviceRoute_1.default);
    /* Desk phones fetching their settings files: HTTP Basic per phone, no session. */
    app.use("/prov", provisioningRoute_1.default);
    app.use("/api/profile", profileSelfRoute_1.default);
    /* Own company record (name and address), company taken from the session. */
    app.use("/api/company", companySelfRoute_1.default);
    app.use("/api/plan", planRoute_1.default);
    app.use("/api/payment", paymentRoute_1.default);
    app.use("/api/validator", validatorRoute_1.default);
    app.use("/api/tenant", tenantRoute_1.default);
    /*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026): which optional Analytics reports exist. */
    app.use("/api/analytics", require("./routers/analyticsRoute").default);
    app.use("/api/contact", contactRoute_1.default);
    app.use("/api/crm", crmRoute_1.default);
    app.use("/api/media", mediaRoute_1.default);
    app.use("/api/numbers", numberRoute_1.default);
    app.use("/api/v1", smsV1Route_1.default);
    app.use("/api/fax", faxRoute_1.default);
    app.use("/api/company-license", companyLicenseRoute_1.default);
    app.use("/api/company-addon", companyAddonRoute_1.default);
    /*MCM_LICENSING_V1 per-seat licensing (helpers/licensing, docs/LICENSING-CONTRACT.md).
      Company and role come from the session only; Super Admin is read only. */
    app.use("/api/licensing", require("./middlewares/AuthMiddleware").default, require("./helpers/licensing/licensingRoutes").licensingRouter);
    app.use("/api/admin/licensing", require("./middlewares/AdminMiddleware").default, require("./helpers/licensing/licensingRoutes").adminLicensingRouter);
    app.use("/api/card", cardRoute_1.default);
    app.use("/api/zapier/v1", ZapierRoute_1.default);
    app.use("/api/billing", billingRoute_1.default);
    app.use("/api", require("./routers/analyticsGapsBRoute").default); /*MCM_GATEWAY_GAPS_B_V1 (20 Oct 2026): meetings, AI topics, monitoring log - routers/analyticsGapsBRoute.js */
    app.use("/api/call-queue", callQueueRoute_1.default);
    app.use("/api/logs", logRoute_1.default);
    app.use("/api/campaign", campaignRoute_1.default);
    app.use("/api/calls", campaignRoute_1.default);
    app.use("/api/calendar", calendarRoute_1.default);
    app.use("/api/video", videoRoute_1.default);
    app.use("/api/video-meeting", videoRoute_1.default);
    app.use("/api/ai", aiRoute_1.default);
    app.use("/api/v2/ai", aiV2Route_1.default);
    app.use("/api/livekit", livekitRoute_1.default);
    app.use("/api/dnc", dncRoute_1.default);
    app.use("/api/global", globalRoute_1.default);
    app.use("/api/omni", omniRoute_1.default);
    app.use("/api/retention", retentionRoute_1.default);
    app.use("/api/audit", auditRoute_1.default);
    // Interactive API docs are for developers, not the public internet. Serve
    // them outside production, or in production only when SWAGGER_PUBLIC=true
    // is set deliberately. Otherwise the path does not exist (404).
    /*MCM_NUMBERS_ROUND3_V1*/
    /* Served ONLY when SWAGGER_PUBLIC=true is set, on purpose. They were also
       served whenever ENVIRONMENT was anything but "production" - an empty or
       mistyped ENVIRONMENT put every route, with its parameters, on the
       public internet. Without the setting the path does not exist (404). */
    if (String(process.env.SWAGGER_PUBLIC || "").trim().toLowerCase() === "true") {
        app.use("/api-docs", swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(swaggerDocument));
    }
    const cronOptions = {
        timezone: "UTC",
        noOverlap: true,
    };
    const registerCronJobs = () => {
        /* Runs every 2 minutes, starting at minute 1 */
        node_cron_1.default.schedule("1-59/2 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.checkPlanExpiry();
            yield cronHandle.autoRechargeLowBalanceHandler();
            yield cronHandle.publishAdminNotificationsCron();
        }), cronOptions);
        /* Runs every 5 minutes, starting at minute 2 */
        node_cron_1.default.schedule("2-59/5 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.sendEventTaskReminder();
            yield cronHandle.queueMetricAlertsCron();
            // await cronHandle.sendMeetingReminderLegacy();
        }), cronOptions);
        /* Runs every 10 minutes, starting at minute 4 */
        node_cron_1.default.schedule("4-59/10 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.notifyStorageLimitSocketCron();
        }), cronOptions);
        /* Runs every 15 minutes, starting at minute 6 */
        node_cron_1.default.schedule("6-59/15 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.syncCompanyUsedStorageCron();
            yield cronHandle.sendLowBalanceEmailAlertCron();
        }), cronOptions);
        /* Runs hourly at minute 8 */
        node_cron_1.default.schedule("8 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.planInactive();
            yield cronHandle.releaseInactiveDID();
        }), cronOptions);
        /* Runs once per day at 00:10 UTC */
        node_cron_1.default.schedule("10 0 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            /* AUTOPAYMENT DISABLED 2026-10-06 on owner instruction - do not re-enable without asking */
            /* yield cronHandle.didPlanRenewalCron(); */
            /* yield cronHandle.renewPlanCron(); */
            yield cronHandle.azureTtsVoices();
            yield cronHandle.renewZohoWebhookSubscriptionsCron();
        }), cronOptions);
        /*MCM_LICENSING_V1 licensing renewal at 00:15 UTC - registered ONLY when
          LICENSING_RENEWAL_CRON=on. Automatic renewal was switched off on the
          owner's instruction (6 Oct 2026); turning this on needs the owner's yes. */
        if (require("./helpers/licensing/renewalJob").cronEnabled()) {
            node_cron_1.default.schedule("15 0 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
                try {
                    yield require("./helpers/licensing/renewalJob").runLicensingRenewals();
                }
                catch (licensingRenewalError) {
                    console.error("licensing renewal failed:", (licensingRenewalError === null || licensingRenewalError === void 0 ? void 0 : licensingRenewalError.message) || licensingRenewalError);
                }
            }), cronOptions);
        }
        /*MCM_LICENSING_V1 plan-expiry lifecycle at 00:20 UTC - ONLY when LICENSING_LIFECYCLE_CRON=on. */
        if (require("./helpers/licensing/renewalJob").lifecycleCronEnabled()) {
            node_cron_1.default.schedule("20 0 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
                try {
                    yield require("./helpers/licensing/renewalJob").runLicensingLifecycle();
                }
                catch (licensingLifecycleError) {
                    console.error("licensing lifecycle failed:", (licensingLifecycleError === null || licensingLifecycleError === void 0 ? void 0 : licensingLifecycleError.message) || licensingLifecycleError);
                }
            }), cronOptions);
        }
        /* Runs once per day at 01:20 UTC */
        node_cron_1.default.schedule("20 1 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.renewExtraStorageCron();
        }), cronOptions);
        /* Runs once per day at 02:30 UTC */
        node_cron_1.default.schedule("30 2 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.cleanupDeletedDIDNumbersCron();
            /* People module (10 Sep 2026): anonymise removed people past the 72-hour window, every company. */
            try {
                yield (yield Promise.resolve().then(() => __importStar(require("./services/DeletedUserService")))).default.purgeEverywhere();
            }
            catch (purgeError) {
                console.error("nightly people purge failed:", (purgeError === null || purgeError === void 0 ? void 0 : purgeError.message) || purgeError);
            }
        }), cronOptions);
        /* Runs once per day at 03:40 UTC. Company > Policies > Data retention:
           removes recordings and voicemails past the company's limit. Dry run
           unless RETENTION_SWEEP_MODE=apply - see services/RetentionSweepService.ts. */
        node_cron_1.default.schedule("40 3 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            yield (0, RetentionSweepService_1.runRetentionSweep)();
        }), cronOptions);
        /* Scheduled reports, every quarter hour.
           Schedules are set to the hour, so this only has to be finer than that;
           the frequent pass means a report set for 07:00 goes out by 07:15 rather
           than waiting for a nightly sweep. Each run only picks up rows whose
           next_run_at has passed, so an idle quarter hour costs one indexed query
           per tenant. */
        node_cron_1.default.schedule("*/15 * * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            yield (0, ScheduledReportService_1.runDueScheduledReports)();
        }), cronOptions);
    };
    const pm2Instance = process.env.NODE_APP_INSTANCE;
    const shouldRunCronJobs = pm2Instance === undefined || pm2Instance === "0";
    if (shouldRunCronJobs) {
        console.log(`Cron jobs registered on PM2 instance ${pm2Instance !== null && pm2Instance !== void 0 ? pm2Instance : "local"}.`);
        registerCronJobs();
    }
    else {
        console.log(`Cron jobs skipped on PM2 instance ${pm2Instance}.`);
    }
    const PORT = process.env.APP_PORT || 3000;
    const server = app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
    server.setTimeout(3 * 60 * 1000);
    server.on("timeout", (socket) => {
        console.warn("Request timed out!");
        socket.end();
    });
});
startServer();
// async function initializeNats() {
//   if (process.env.ENVIRONMENT === "development" || process.env.ENVIRONMENT === "production") {
//     console.log("===>NatsController (Start)<===");
//     await NatsController.init();
//     console.log("===>NatsController (End)<===");
//   }
// }
// initializeNats();
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
