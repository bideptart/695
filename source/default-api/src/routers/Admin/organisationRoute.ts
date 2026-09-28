/* prettier-ignore */
import express, { NextFunction, Request, Response } from "express";
import { randomUUID } from "crypto";
import fs from "fs";
import multer from "multer";
import path from "path";
import { catchErrors, sendError } from "@/helpers/responseHelper";
import OrganisationController from "@/controllers/Admin/OrganisationController";
import adminAuth from "@/middlewares/AdminMiddleware";
import { validate } from "@/middlewares/validator";
import { addAIValidator, addAzureValidator, addEmailPreferencesValidator, addGoogleValidator, addHubspotValidator, addMondayValidator, addOmniValidator, addPipedriveValidator, addSalesforceValidator, addStripeValidator, addTelnyxValidator, addZenddeskValidator, addZohoValidator, domainAndSourceNameValidator, getMetaDataValidator, listOrgValidator, toggleStatusValidator, updateOrganisationValidator } from "@/validators/OrganisationValidator";
import { RateLimit } from "@/middlewares/RateLimit";
const organisationRoutes = express.Router();
const organisation = new OrganisationController();

const organisationUploadDir = path.join(
    process.cwd(),
    "public",
    "Organisations",
);
if (!fs.existsSync(organisationUploadDir)) {
    fs.mkdirSync(organisationUploadDir, {
        recursive: true,
    });
}

const organisationUploadFields: Array<{
    name: string;
    maxCount: number;
}> = [{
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

const mimeExtensionMap: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/x-icon": ".ico",
};

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, organisationUploadDir);
    },
    filename: (_req, file, cb) => {
        const extFromName = path.extname(file.originalname || "").toLowerCase();
        const extension = extFromName || mimeExtensionMap[file.mimetype] || "";
        cb(null, `${randomUUID()}${extension}`);
    },
});

const organisationFileUpload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 10,
    },
    fileFilter: (_req, file, cb) => {
        const allowed = organisationUploadFields.some(
            (field) => field.name === file.fieldname,
        );
        if (!allowed) {
            return cb(new Error(`Unexpected file field: ${file.fieldname}`));
        }

        if (!file.mimetype?.startsWith("image/")) {
            return cb(new Error(`${file.fieldname} must be an image file.`));
        }

        cb(null, true);
    },
});

const uploadOrganisationAssets = (
    req: Request,
    res: Response,
    next: NextFunction,
): void => {
    organisationFileUpload.fields(organisationUploadFields)(
        req,
        res,
        (err: any) => {
            if (!err) {
                next();
                return;
            }

            if (err instanceof multer.MulterError) {
                if (err.code === "LIMIT_FILE_SIZE") {
                    sendError(res, "Each file must be 5MB or smaller.", null, 422);
                    return;
                }
                if (
                    err.code === "LIMIT_FILE_COUNT" ||
                    err.code === "LIMIT_UNEXPECTED_FILE"
                ) {
                    sendError(
                        res,
                        "Invalid file payload. Allowed fields: login_image, large_logo, small_logo, facebook_logo, linkedin_logo, twitter_logo, youtube_logo, app_store_logo, google_play_logo, fav_icon.",
                        null,
                        422,
                    );
                    return;
                }
                sendError(res, err.message || "File upload failed.", null, 422);
                return;
            }

            sendError(res, err?.message || "File upload failed.", null, 422);
        },
    );
};

organisationRoutes.post("/list", validate(listOrgValidator), adminAuth, catchErrors(organisation.listAllOrganisations));
/** Organisation (domain) Routes **/
organisationRoutes.post("/add-domain-source", validate(domainAndSourceNameValidator), adminAuth, catchErrors(organisation.addDomainAndSourceName));
organisationRoutes.put("/update-domain-source/:uuid", validate(domainAndSourceNameValidator), adminAuth, catchErrors(organisation.updateDomainAndSourceName));
organisationRoutes.get("/get/:uuid", adminAuth, catchErrors(organisation.getOrganisation));
/** Website Routes **/
organisationRoutes.put("/update/:uuid", adminAuth, uploadOrganisationAssets, validate(updateOrganisationValidator), catchErrors(organisation.updateOrganisation));
/** Email Preferences Routes **/
organisationRoutes.put("/add-email-preferences/:uuid", adminAuth, uploadOrganisationAssets, validate(addEmailPreferencesValidator), catchErrors(organisation.addEmailPreferences));
/** Organisation Status Routes **/
organisationRoutes.post("/toggle-status", validate(toggleStatusValidator), adminAuth, catchErrors(organisation.toggleOrganisationStatus));
/** Get Meta Data Routes **/
organisationRoutes.post("/get-meta-data", RateLimit, validate(getMetaDataValidator), catchErrors(organisation.getMetaData));
/** Stripe Details Routes **/
organisationRoutes.post("/add-stripe-details", validate(addStripeValidator), adminAuth, catchErrors(organisation.addStripeDetails));
/** AI Details Routes **/
organisationRoutes.post("/add-ai-details", validate(addAIValidator), adminAuth, catchErrors(organisation.addAIDetails));
/** Omni Details Routes **/
organisationRoutes.post("/add-omni-details", validate(addOmniValidator), adminAuth, catchErrors(organisation.addOmniDetails));
/** Google Details Routes **/
organisationRoutes.post("/add-google-details", validate(addGoogleValidator), adminAuth, catchErrors(organisation.addGoogleDetails));
/** Azure Details Routes **/
organisationRoutes.post("/add-azure-details", validate(addAzureValidator), adminAuth, catchErrors(organisation.addAzureDetails));
/** Telnyx Details Routes **/
organisationRoutes.post("/add-telnyx-details", validate(addTelnyxValidator), adminAuth, catchErrors(organisation.addTelnyxDetails));
/** HubSpot Details Routes **/
organisationRoutes.post("/add-hubspot-details", validate(addHubspotValidator), adminAuth, catchErrors(organisation.addHubspotDetails));
/** Zoho Details Routes **/
organisationRoutes.post("/add-zoho-details", validate(addZohoValidator), adminAuth, catchErrors(organisation.addZohoDetails));
/** Monday Details Routes **/
organisationRoutes.post("/add-monday-details", validate(addMondayValidator), adminAuth, catchErrors(organisation.addMondayDetails));
/** Pipedrive Details Routes **/
organisationRoutes.post("/add-pipedrive-details", validate(addPipedriveValidator), adminAuth, catchErrors(organisation.addPipedriveDetails));
/** Zenddesk Details Routes **/
organisationRoutes.post("/add-zenddesk-details", validate(addZenddeskValidator), adminAuth, catchErrors(organisation.addZenddeskDetails));
/** Salesforce Details Routes **/
organisationRoutes.post("/add-salesforce-details", validate(addSalesforceValidator), adminAuth, catchErrors(organisation.addSalesforceDetails));

export default organisationRoutes;
