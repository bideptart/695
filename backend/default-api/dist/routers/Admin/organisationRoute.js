"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/* prettier-ignore */
const express_1 = __importDefault(require("express"));
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const responseHelper_1 = require("../../helpers/responseHelper");
const OrganisationController_1 = __importDefault(require("../../controllers/Admin/OrganisationController"));
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const validator_1 = require("../../middlewares/validator");
const OrganisationValidator_1 = require("../../validators/OrganisationValidator");
const RateLimit_1 = require("../../middlewares/RateLimit");
const organisationRoutes = express_1.default.Router();
const organisation = new OrganisationController_1.default();
const organisationUploadDir = path_1.default.join(process.cwd(), "public", "Organisations");
if (!fs_1.default.existsSync(organisationUploadDir)) {
    fs_1.default.mkdirSync(organisationUploadDir, {
        recursive: true,
    });
}
const organisationUploadFields = [{
        name: "login_image",
        maxCount: 1,
    },
    {
        name: "large_logo",
        maxCount: 1,
    },
    {
        name: "small_logo",
        maxCount: 1,
    },
    {
        name: "facebook_logo",
        maxCount: 1,
    },
    {
        name: "linkedin_logo",
        maxCount: 1,
    },
    {
        name: "twitter_logo",
        maxCount: 1,
    },
    {
        name: "youtube_logo",
        maxCount: 1,
    },
    {
        name: "app_store_logo",
        maxCount: 1,
    },
    {
        name: "google_play_logo",
        maxCount: 1,
    },
    {
        name: "fav_icon",
        maxCount: 1,
    }];
const mimeExtensionMap = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/x-icon": ".ico",
};
const storage = multer_1.default.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, organisationUploadDir);
    },
    filename: (_req, file, cb) => {
        const extFromName = path_1.default.extname(file.originalname || "").toLowerCase();
        const extension = extFromName || mimeExtensionMap[file.mimetype] || "";
        cb(null, `${(0, crypto_1.randomUUID)()}${extension}`);
    },
});
const organisationFileUpload = (0, multer_1.default)({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 10,
    },
    fileFilter: (_req, file, cb) => {
        var _a;
        const allowed = organisationUploadFields.some((field) => field.name === file.fieldname);
        if (!allowed) {
            return cb(new Error(`Unexpected file field: ${file.fieldname}`));
        }
        if (!((_a = file.mimetype) === null || _a === void 0 ? void 0 : _a.startsWith("image/"))) {
            return cb(new Error(`${file.fieldname} must be an image file.`));
        }
        cb(null, true);
    },
});
const uploadOrganisationAssets = (req, res, next) => {
    organisationFileUpload.fields(organisationUploadFields)(req, res, (err) => {
        if (!err) {
            next();
            return;
        }
        if (err instanceof multer_1.default.MulterError) {
            if (err.code === "LIMIT_FILE_SIZE") {
                (0, responseHelper_1.sendError)(res, "Each file must be 5MB or smaller.", null, 422);
                return;
            }
            if (err.code === "LIMIT_FILE_COUNT" ||
                err.code === "LIMIT_UNEXPECTED_FILE") {
                (0, responseHelper_1.sendError)(res, "Invalid file payload. Allowed fields: login_image, large_logo, small_logo, facebook_logo, linkedin_logo, twitter_logo, youtube_logo, app_store_logo, google_play_logo, fav_icon.", null, 422);
                return;
            }
            (0, responseHelper_1.sendError)(res, err.message || "File upload failed.", null, 422);
            return;
        }
        (0, responseHelper_1.sendError)(res, (err === null || err === void 0 ? void 0 : err.message) || "File upload failed.", null, 422);
    });
};
organisationRoutes.post("/list", (0, validator_1.validate)(OrganisationValidator_1.listOrgValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.listAllOrganisations));
/** Organisation (domain) Routes **/
organisationRoutes.post("/add-domain-source", (0, validator_1.validate)(OrganisationValidator_1.domainAndSourceNameValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addDomainAndSourceName));
organisationRoutes.put("/update-domain-source/:uuid", (0, validator_1.validate)(OrganisationValidator_1.domainAndSourceNameValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.updateDomainAndSourceName));
organisationRoutes.get("/get/:uuid", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.getOrganisation));
/** Website Routes **/
organisationRoutes.put("/update/:uuid", AdminMiddleware_1.default, uploadOrganisationAssets, (0, validator_1.validate)(OrganisationValidator_1.updateOrganisationValidator), (0, responseHelper_1.catchErrors)(organisation.updateOrganisation));
/** Email Preferences Routes **/
organisationRoutes.put("/add-email-preferences/:uuid", AdminMiddleware_1.default, uploadOrganisationAssets, (0, validator_1.validate)(OrganisationValidator_1.addEmailPreferencesValidator), (0, responseHelper_1.catchErrors)(organisation.addEmailPreferences));
/** Organisation Status Routes **/
organisationRoutes.post("/toggle-status", (0, validator_1.validate)(OrganisationValidator_1.toggleStatusValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.toggleOrganisationStatus));
/** Get Meta Data Routes **/
/* 13 Sep 2026: the strict 10-per-minute PER-ADDRESS limiter was on this route.
   It guards sign-in and brute-force targets; get-meta-data is an ordinary screen
   load (808 calls in 30h) and an office behind one address shares the bucket, so
   testers locked each other out - 27 of the 41 rate-limit refusals on the platform
   were this one route. The global AppRateLimit (900/min per session) still applies
   to every /api route, so this stays protected. */
/* 28 Sep 2026: re-applied on 104.131.68.96, which came up without it (33 of 819
   real page loads refused on 28 Sep). Wording above is 104.194.8.181's. */
organisationRoutes.post("/get-meta-data", (0, validator_1.validate)(OrganisationValidator_1.getMetaDataValidator), (0, responseHelper_1.catchErrors)(organisation.getMetaData));
/** Stripe Details Routes **/
/*MCM_STRIPE_MODES_V2*/
/* Signed-in check first; then the same checks as /api/admin/stripe-modes/keys:
   the mode comes from the keys' own prefixes, and a mixed or foreign pair is refused. */
const stripeModesLegacy = new (require("../../controllers/Admin/StripeModesController").StripeModesController)();
organisationRoutes.post("/add-stripe-details", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.addStripeValidator), (0, responseHelper_1.catchErrors)(stripeModesLegacy.legacyStripeDetails));
/** AI Details Routes **/
organisationRoutes.post("/add-ai-details", (0, validator_1.validate)(OrganisationValidator_1.addAIValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addAIDetails));
/** Omni Details Routes **/
organisationRoutes.post("/add-omni-details", (0, validator_1.validate)(OrganisationValidator_1.addOmniValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addOmniDetails));
/** Google Details Routes **/
organisationRoutes.post("/add-google-details", (0, validator_1.validate)(OrganisationValidator_1.addGoogleValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addGoogleDetails));
/** Azure Details Routes **/
organisationRoutes.post("/add-azure-details", (0, validator_1.validate)(OrganisationValidator_1.addAzureValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addAzureDetails));
/** Telnyx Details Routes **/
/*MCM_ORG_TELNYX_V1*/
/* Fax settings: signed-in check first, then the form. A save keeps what is not
   sent; status and check never answer with a secret. */
const orgTelnyxController = new (require("../../controllers/Admin/OrgTelnyxController").OrgTelnyxController)();
organisationRoutes.post("/add-telnyx-details", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.addTelnyxValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.save));
organisationRoutes.post("/telnyx-status", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.telnyxOrganisationValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.status));
organisationRoutes.post("/telnyx-check", AdminMiddleware_1.default, (0, validator_1.validate)(OrganisationValidator_1.telnyxOrganisationValidator), (0, responseHelper_1.catchErrors)(orgTelnyxController.check));
/** HubSpot Details Routes **/
organisationRoutes.post("/add-hubspot-details", (0, validator_1.validate)(OrganisationValidator_1.addHubspotValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addHubspotDetails));
/** Zoho Details Routes **/
organisationRoutes.post("/add-zoho-details", (0, validator_1.validate)(OrganisationValidator_1.addZohoValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addZohoDetails));
/** Monday Details Routes **/
organisationRoutes.post("/add-monday-details", (0, validator_1.validate)(OrganisationValidator_1.addMondayValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addMondayDetails));
/** Pipedrive Details Routes **/
organisationRoutes.post("/add-pipedrive-details", (0, validator_1.validate)(OrganisationValidator_1.addPipedriveValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addPipedriveDetails));
/** Zenddesk Details Routes **/
organisationRoutes.post("/add-zenddesk-details", (0, validator_1.validate)(OrganisationValidator_1.addZenddeskValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addZenddeskDetails));
/** Salesforce Details Routes **/
organisationRoutes.post("/add-salesforce-details", (0, validator_1.validate)(OrganisationValidator_1.addSalesforceValidator), AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(organisation.addSalesforceDetails));
exports.default = organisationRoutes;
/*MCM_ORG_TELNYX_CUT 023153d0f5a7*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
