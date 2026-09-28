import { Request, Response } from "express";
import { Op, UniqueConstraintError } from "sequelize";
import fs from "fs/promises";
import path from "path";
import BaseController from "../BaseController";
import WebsiteSettings, { IAiDetails, IAzureDetails, IHubspotDetails, IMondayDetails, IOmniDetails, IPipedriveDetails, ISalesforceDetails, ITelnyxDetails, IZenddeskDetails, IZohoDetails } from "@/models/Admin/Organisation";
// import { delCache, getCachedData, setCache, ensureRedisConnection } from "@/helpers/redisHelper";
import CommonHelper from "@/helpers/CommonHelper";
import { parse } from 'tldts';

const ORGANISATION_UPLOAD_FIELDS = [
    "login_image",
    "large_logo",
    "small_logo",
    "facebook_logo",
    "linkedin_logo",
    "twitter_logo",
    "youtube_logo",
    "app_store_logo",
    "google_play_logo",
    "fav_icon",
] as const;

const ORGANISATION_METADATA_ATTRIBUTES = [
    "uuid",
    "secondary_color",
    "primary_color",
    "fav_title",
    "fav_icon",
    "small_logo",
    "large_logo",
    "login_image",
    "domain",
    "sub_domain",
    "api_url",
    "source_name",
    "stripe_publish_key",
    "status",
    "active_sidebar_color",
    "active_sidebar_bg_color",
    "login_page_bg_color",
    "address",
    "invoice_email",
    "facebook_link",
    "facebook_logo",
    "linkedin_link",
    "linkedin_logo",
    "twitter_link",
    "twitter_logo",
    "youtube_link",
    "youtube_logo",
    "app_store_link",
    "app_store_logo",
    "google_play_link",
    "google_play_logo",
] as const;

const ORGANISATION_METADATA_CACHE_TTL_SECONDS = 3600;

type OrganisationUploadField = (typeof ORGANISATION_UPLOAD_FIELDS)[number];
type OrganisationFileMap = Partial<Record<OrganisationUploadField, Express.Multer.File[]>>;

type OrganisationMetaData = {
    uuid: string;
    secondary_color: string | null;
    primary_color: string | null;
    fav_title: string | null;
    fav_icon: string | null;
    small_logo: string | null;
    large_logo: string | null;
    login_image: string | null;
    domain: string | null;
    sub_domain: string | null;
    api_url: string | null;
    source_name: string;
    stripe_publish_key: string | null;
    status: number | null;
    address: string | null;
    invoice_email: string | null;
    facebook_link: string | null;
    facebook_logo: string | null;
    linkedin_link: string | null;
    linkedin_logo: string | null;
    twitter_link: string | null;
    twitter_logo: string | null;
    youtube_link: string | null;
    youtube_logo: string | null;
    app_store_link: string | null;
    app_store_logo: string | null;
    google_play_link: string | null;
    google_play_logo: string | null;
};

const allowedOrganisationFilterFields = new Set([
    "uuid",
    "source_name",
    "domain",
    "sub_domain",
    "username",
    "sender_email",
    "no_reply_email",
    "invoice_email",
    "regards",
    "fav_title",
    "primary_color",
    "secondary_color",
    "address",
    "copyrights",
    "status",
]);

export default class OrganisationController extends BaseController {
    constructor() {
        super();
        this.addDomainAndSourceName = this.addDomainAndSourceName.bind(this);
        this.updateDomainAndSourceName = this.updateDomainAndSourceName.bind(this);
        this.updateOrganisation = this.updateOrganisation.bind(this);
        this.listAllOrganisations = this.listAllOrganisations.bind(this);
        this.toggleOrganisationStatus = this.toggleOrganisationStatus.bind(this);
        this.getOrganisation = this.getOrganisation.bind(this);
        this.addEmailPreferences = this.addEmailPreferences.bind(this);
        this.getMetaData = this.getMetaData.bind(this)
        this.addStripeDetails = this.addStripeDetails.bind(this);
        this.addAIDetails = this.addAIDetails.bind(this);
        this.addOmniDetails = this.addOmniDetails.bind(this);
        this.addGoogleDetails = this.addGoogleDetails.bind(this);
        this.addAzureDetails = this.addAzureDetails.bind(this);
        this.addTelnyxDetails = this.addTelnyxDetails.bind(this);
        this.addHubspotDetails = this.addHubspotDetails.bind(this);
        this.addZohoDetails = this.addZohoDetails.bind(this);
        this.addMondayDetails = this.addMondayDetails.bind(this);
        this.addPipedriveDetails = this.addPipedriveDetails.bind(this);
        this.addZenddeskDetails = this.addZenddeskDetails.bind(this);
        this.addSalesforceDetails = this.addSalesforceDetails.bind(this);
    }

    public async addDomainAndSourceName(req: Request, res: Response): Promise<any> {
        try {
            const value = req.body
            const parsedDomain = parse(value?.domain);
            const normalizedDomain = String(parsedDomain?.domain ?? "").trim();
            if (!parsedDomain?.hostname || !normalizedDomain) {
                return this?.sendError(res, "Invalid domain");
            }

            const existingWebsiteSettings = await WebsiteSettings.findOne({
                where: {
                    domain: normalizedDomain,
                },
            });

            if (existingWebsiteSettings) {
                await existingWebsiteSettings.update({
                    source_name: value.source_name,
                    domain: normalizedDomain,
                    sub_domain: parsedDomain.hostname,
                    api_url: value.api_url,
                });
                return this.sendSuccess(res, "Domain already exists. Website settings updated successfully.", existingWebsiteSettings);
            }

            const websiteSettings = await WebsiteSettings.create({
                source_name: value.source_name,
                domain: normalizedDomain,
                sub_domain: parsedDomain.hostname,
                api_url: value.api_url,
            });
            return this.sendSuccess(res, "Domain and source name added successfully.", websiteSettings);
        } catch (err: any) {
            if (err instanceof UniqueConstraintError) {
                return this.sendDuplicateFieldError(res, this.getDuplicateFieldsFromUniqueError(err));
            }
            throw err;
        }
    }

    public async updateDomainAndSourceName(req: Request, res: Response): Promise<any> {
        const paramsValue = req.params;
        const value = req.body;

        const organisation = await WebsiteSettings.findOne({
            where: {
                uuid: paramsValue.uuid
            },
        });

        if (!organisation) {
            return this?.sendError(res, "Website settings not found.");
        }

        const parsedDomain = parse(value?.domain);
        const normalizedDomain = String(parsedDomain?.domain ?? "").trim();       
        if (!parsedDomain?.hostname || !normalizedDomain) {
            return this?.sendError(res, "Invalid domain");
        }

        try {
            await organisation.update({
                ...value,
                domain: normalizedDomain,
                sub_domain: parsedDomain.hostname,
                api_url: value.api_url,
            });
        } catch (err: any) {
            if (err instanceof UniqueConstraintError) {
                return this.sendDuplicateFieldError(res, this.getDuplicateFieldsFromUniqueError(err));
            }
            throw err;
        }

        // await this.invalidateOrganisationMetaDataCache([previousDomain, value.domain]);

        return this.sendSuccess(res, "Domain and source name updated successfully.", organisation);
    }

    public async updateOrganisation(req: Request, res: Response): Promise<any> {
        const requestWithFiles = req as Request & {
            files?: OrganisationFileMap
        };
        const uploadedFiles = this.getUploadedOrganisationFiles(requestWithFiles.files);
        const uploadedAbsolutePaths = uploadedFiles.map((file) => file.path);

        const cleanupNewUploads = async () => {
            await this.deleteFilesSafely(uploadedAbsolutePaths);
        };

        const value = req.body;
        const paramsValue = req.params;
        const fileUpdates = this.buildOrganisationFileUpdates(requestWithFiles.files);
        const updatePayload: Partial<{
            login_image: string | null;
            large_logo: string | null;
            small_logo: string | null;
            facebook_logo: string | null;
            linkedin_logo: string | null;
            twitter_logo: string | null;
            youtube_logo: string | null;
            app_store_logo: string | null;
            google_play_logo: string | null;
            fav_icon: string | null;
            fav_title: string | null;
            primary_color: string | null;
            secondary_color: string | null;
            active_sidebar_color: string | null;
            active_sidebar_bg_color: string | null;
            login_page_bg_color: string | null;
        }> = {
            ...value,
            ...fileUpdates,
        };

        if (Object.keys(updatePayload).length === 0) {
            await cleanupNewUploads();
            return this?.sendError(
                res,
                "At least one updatable field is required."
            );
        }

        const organisation = await WebsiteSettings.findOne({
            where: {
                uuid: paramsValue.uuid
            },
        });

        if (!organisation) {
            await cleanupNewUploads();
            return this?.sendError(res, "Website settings not found.");
        }

        const previousFileValues = this.getCurrentOrganisationFileValues(organisation);

        try {
            await organisation.update(updatePayload);
        } catch (err) {
            await cleanupNewUploads();
            throw err;
        }

        const staleStoredPaths = this.getReplacedOrganisationFiles(
            previousFileValues,
            updatePayload
        );
        try {
            await this.deleteStoredOrganisationFiles(staleStoredPaths);
        } catch (cleanupErr) {
            console.error("Failed to delete stale organisation files:", cleanupErr);
        }

        // await this.invalidateOrganisationMetaDataCache([organisation.domain]);

        return this.sendSuccess(res, "Website settings updated successfully.");
    }

    public async getOrganisation(req: Request, res: Response): Promise<any> {
        const value = req.params;
        try {

            const organisation = await WebsiteSettings.findOne({
                where: {
                    uuid: value.uuid
                },
            });

            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            if (organisation.password) {
                organisation.password = await CommonHelper.decrypt(organisation.password);
            }
            if (organisation.sendgrid_api_key) {
                const decryptedSendgridApiKey = await CommonHelper.decrypt(organisation.sendgrid_api_key);
                organisation.sendgrid_api_key = String(decryptedSendgridApiKey).slice(-8);
            }
            if (organisation.stripe_secret_key) {
                const decryptedStripeSecretKey = await CommonHelper.decrypt(organisation.stripe_secret_key);
                organisation.stripe_secret_key = String(decryptedStripeSecretKey).slice(-8);
            }
            if (organisation.stripe_webhook_secret) {
                const decryptedStripeWebhookSecret = await CommonHelper.decrypt(organisation.stripe_webhook_secret);
                organisation.stripe_webhook_secret = String(decryptedStripeWebhookSecret).slice(-8);
            }
            if (organisation.stripe_publish_key) {
                organisation.stripe_publish_key = String(organisation.stripe_publish_key).slice(-8);
            }
            if (organisation.ai_details) {
                organisation.setDataValue(
                    "ai_details",
                    await this.getMaskedAiDetails(organisation.ai_details)
                );
            }
            if (organisation.azure_details) {
                organisation.setDataValue(
                    "azure_details",
                    await this.getMaskedAzureDetails(organisation.azure_details)
                );
            }
            if (organisation.telnyx_details) {
                organisation.setDataValue(
                    "telnyx_details",
                    await this.getMaskedTelnyxDetails(organisation.telnyx_details)
                );
            }
            if (organisation.hubspot_details) {
                organisation.setDataValue(
                    "hubspot_details",
                    await this.getMaskedHubspotDetails(organisation.hubspot_details)
                );
            }
            if (organisation.zoho_details) {
                organisation.setDataValue(
                    "zoho_details",
                    await this.getMaskedZohoDetails(organisation.zoho_details)
                );
            }
            if (organisation.monday_details) {
                organisation.setDataValue(
                    "monday_details",
                    await this.getMaskedMondayDetails(organisation.monday_details)
                );
            }
            if (organisation.pipedrive_details) {
                organisation.setDataValue(
                    "pipedrive_details",
                    await this.getMaskedPipedriveDetails(organisation.pipedrive_details)
                );
            }
            if (organisation.zenddesk_details) {
                organisation.setDataValue(
                    "zenddesk_details",
                    await this.getMaskedZenddeskDetails(organisation.zenddesk_details)
                );
            }
            if (organisation.salesforce_details) {
                organisation.setDataValue(
                    "salesforce_details",
                    await this.getMaskedSalesforceDetails(organisation.salesforce_details)
                );
            }
            if (organisation.omni_details) {
                organisation.setDataValue(
                    "omni_details",
                    await this.getMaskedOmniDetails(organisation.omni_details)
                );
            }

            return this.sendSuccess(
                res,
                "Website settings fetched successfully.",
                organisation
            );
        } catch (error) {
            console.error("Error fetching website settings:", error);
            return this?.sendError(res, "Something went wrong while fetching website settings.");
        }
    }

    public async listAllOrganisations(req: Request, res: Response): Promise<any> {
        try {
            const value = req.body;
            const where: any = {};

            if (Array.isArray(value.filters) && value.filters.length > 0) {
                where[Op.and] = [];

                for (const { key, value: rawFilterValue } of value.filters) {
                    if (!allowedOrganisationFilterFields.has(key)) {
                        return this?.sendError(res, `Invalid filter key: ${key}`);
                    }

                    let filterValue = rawFilterValue;

                    if (
                        filterValue &&
                        typeof filterValue === "object" &&
                        !Array.isArray(filterValue) &&
                        Object.prototype.hasOwnProperty.call(filterValue, "value")
                    ) {
                        filterValue = filterValue.value;
                    }

                    if (Array.isArray(filterValue)) {
                        where[Op.and].push({
                            [key]: {
                                [Op.in]: filterValue
                            }
                        });
                    } else if (filterValue === null) {
                        where[Op.and].push({
                            [key]: null
                        });
                    } else if (typeof filterValue === "string") {
                        where[Op.and].push({
                            [key]: {
                                [Op.like]: `%${filterValue.trim()}%`
                            }
                        });
                    } else {
                        where[Op.and].push({
                            [key]: filterValue
                        });
                    }
                }
            }

            const page = Number(value.page) || 1;
            const limit = Number(value.limit) || 10;
            const offset = (page - 1) * limit;

            const organisations = await WebsiteSettings.findAndCountAll({
                where,
                order: [
                    ["id", "DESC"]
                ],
                limit,
                offset,
            });

            const total = organisations.count;
            const totalPages = Math.ceil(total / limit);

            await Promise.all(
                organisations.rows.map(async (element) => {
                    if (element.password) {
                        element.password = await CommonHelper.decrypt(element.password);
                    }
                    if (element.sendgrid_api_key) {
                        const decryptedSendgridApiKey = await CommonHelper.decrypt(element.sendgrid_api_key);
                        element.sendgrid_api_key = String(decryptedSendgridApiKey).slice(-8);
                    }
                    if (element.stripe_secret_key) {
                        const decryptedStripeSecretKey = await CommonHelper.decrypt(element.stripe_secret_key);
                        element.stripe_secret_key = String(decryptedStripeSecretKey).slice(-8);
                    }
                    if (element.stripe_webhook_secret) {
                        const decryptedStripeWebhookSecret = await CommonHelper.decrypt(element.stripe_webhook_secret);
                        element.stripe_webhook_secret = String(decryptedStripeWebhookSecret).slice(-8);
                    }
                    if (element.stripe_publish_key) {
                        element.stripe_publish_key = String(element.stripe_publish_key).slice(-8);
                    }
                    if (element.ai_details) {
                        element.setDataValue(
                            "ai_details",
                            await this.getMaskedAiDetails(element.ai_details)
                        );
                    }
                    if (element.azure_details) {
                        element.setDataValue(
                            "azure_details",
                            await this.getMaskedAzureDetails(element.azure_details)
                        );
                    }
                    if (element.telnyx_details) {
                        element.setDataValue(
                            "telnyx_details",
                            await this.getMaskedTelnyxDetails(element.telnyx_details)
                        );
                    }
                    if (element.hubspot_details) {
                        element.setDataValue(
                            "hubspot_details",
                            await this.getMaskedHubspotDetails(element.hubspot_details)
                        );
                    }
                    if (element.zoho_details) {
                        element.setDataValue(
                            "zoho_details",
                            await this.getMaskedZohoDetails(element.zoho_details)
                        );
                    }
                    if (element.monday_details) {
                        element.setDataValue(
                            "monday_details",
                            await this.getMaskedMondayDetails(element.monday_details)
                        );
                    }
                    if (element.pipedrive_details) {
                        element.setDataValue(
                            "pipedrive_details",
                            await this.getMaskedPipedriveDetails(element.pipedrive_details)
                        );
                    }
                    if (element.zenddesk_details) {
                        element.setDataValue(
                            "zenddesk_details",
                            await this.getMaskedZenddeskDetails(element.zenddesk_details)
                        );
                    }
                    if (element.salesforce_details) {
                        element.setDataValue(
                            "salesforce_details",
                            await this.getMaskedSalesforceDetails(element.salesforce_details)
                        );
                    }
                    if (element.omni_details) {
                        element.setDataValue(
                            "omni_details",
                            await this.getMaskedOmniDetails(element.omni_details)
                        );
                    }
                })
            );

            return this.sendSuccess(res, "success", {
                page,
                limit,
                total,
                totalPages,
                rows: organisations.rows,
            });

        } catch (error: any) {
            console.error("Error listing organisations:", error);
            return this?.sendError(res, `Something went wrong while fetching organisations: ${error?.message}`);
        }
    }

    public async toggleOrganisationStatus(req: Request, res: Response): Promise<any> {
        const value = req.body;

        try {
            const organisation = await WebsiteSettings.findOne({
                where: {
                    uuid: value.uuid
                },
            });

            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            await organisation.update({
                status: value.status
            });

            // await this.invalidateOrganisationMetaDataCache([organisation.domain]);

            return this.sendSuccess(res, "success", {
                uuid: value.uuid,
                status: value.status,
                status_label: value.status === 1 ? "active" : "inactive",
            });

        } catch (error) {
            console.error("Error toggling organisation status:", error);
            return this?.sendError(res, "Something went wrong while updating organisation status.");
        }
    }

    public async addEmailPreferences(req: Request, res: Response): Promise<any> {
        try {
            const requestWithFiles = req as Request & {
                files?: OrganisationFileMap
            };
            const uploadedFiles = this.getUploadedOrganisationFiles(requestWithFiles.files);
            const uploadedAbsolutePaths = uploadedFiles.map((file) => file.path);

            const cleanupNewUploads = async () => {
                await this.deleteFilesSafely(uploadedAbsolutePaths);
            };

            const value = req.body;
            const paramsValue = req.params;
            const fileUpdates = this.buildOrganisationFileUpdates(requestWithFiles.files);
            const updatePayload: Partial<{
                email_provider: "SENDGRID" | "SMTP";
                sendgrid_api_key: string | null;
                username: string | null;
                password: string | null;
                sender_email: string | null;
                no_reply_email: string | null;
                invoice_email: string | null;
                regards: string | null;
                address: string | null;
                copyrights: string | null;
                facebook_link: string | null;
                facebook_logo: string | null;
                linkedin_link: string | null;
                linkedin_logo: string | null;
                twitter_link: string | null;
                twitter_logo: string | null;
                youtube_link: string | null;
                youtube_logo: string | null;
                app_store_link: string | null;
                app_store_logo: string | null;
                google_play_link: string | null;
                google_play_logo: string | null;
            }> = {
                ...value,
                ...fileUpdates,
            };

            if (value?.sendgrid_api_key?.trim()) {
                updatePayload.sendgrid_api_key = await CommonHelper.encrypt(value.sendgrid_api_key.trim());
            } else {
                delete updatePayload.sendgrid_api_key;
            }

            if (value?.password?.trim()) {
                updatePayload.password = await CommonHelper.encrypt(value.password.trim());
            } else {
                delete updatePayload.password;
            }

            if (Object.keys(updatePayload).length === 0) {
                await cleanupNewUploads();
                return this?.sendError(
                    res,
                    "At least one updatable field is required."
                );
            }

            const organisation = await WebsiteSettings.findOne({
                where: {
                    uuid: paramsValue.uuid
                },
            });

            if (!organisation) {
                await cleanupNewUploads();
                return this?.sendError(res, "Website settings not found.");
            }

            const previousFileValues = this.getCurrentOrganisationFileValues(organisation);

            try {
                await organisation.update(updatePayload);
            } catch (err) {
                await cleanupNewUploads();
                throw err;
            }

            const staleStoredPaths = this.getReplacedOrganisationFiles(
                previousFileValues,
                updatePayload
            );
            try {
                await this.deleteStoredOrganisationFiles(staleStoredPaths);
            } catch (cleanupErr) {
                console.error("Failed to delete stale organisation files:", cleanupErr);
            }

            return this.sendSuccess(res, "Email preferences added successfully.");

        } catch (error) {
            console.error("Error adding email preferences:", error);
            return this?.sendError(
                res,
                "Something went wrong while adding email preferences."
            );
        }
    }

    public async addStripeDetails(req: Request, res: Response): Promise<any> {
        try {
            const {
                uuid,
                stripe_account_name,
                stripe_publish_key,
                stripe_secret_key,
                stripe_webhook_secret,
            } = req.body;

            const organisation = await WebsiteSettings.findOne({
                where: {
                    uuid
                }
            });

            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const encryptedStripeSecretKey = stripe_secret_key?.trim() ? await CommonHelper.encrypt(stripe_secret_key.trim()) : stripe_secret_key;
            const encryptedStripeWebhookSecret = stripe_webhook_secret?.trim() ? await CommonHelper.encrypt(stripe_webhook_secret.trim()) : stripe_webhook_secret;

            await organisation.update({
                stripe_account_name: stripe_account_name?.trim() || null,
                stripe_publish_key,
                stripe_secret_key: encryptedStripeSecretKey,
                stripe_webhook_secret: encryptedStripeWebhookSecret
            });

            return this.sendSuccess(res, "Stripe details added successfully.");
        } catch (error: any) {
            console.error("Error adding stripe details:", error);
            return this?.sendError(res, `Something went wrong while adding stripe details. ${error?.message}`);
        }
    }

    public async addAIDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, ai_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const aiDetails = await this.buildAiDetailsPayload(
                ai_details,
                organisation.ai_details,
            );

            await organisation.update({
                ai_details: aiDetails,
            });
            organisation.setDataValue(
                "ai_details",
                await this.getMaskedAiDetails(aiDetails)
            );

            return this.sendSuccess(res, "AI details added successfully.");
        } catch (error: any) {
            console.error("Error adding AI details:", error);
            return this?.sendError(res, `Something went wrong while adding AI details. ${error?.message}`);
        }
    }

    public async addOmniDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, omni_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const omniDetails = await this.buildOmniDetailsPayload(omni_details);

            await organisation.update({
                omni_details: omniDetails,
            });

            organisation.setDataValue(
                "omni_details",
                await this.getMaskedOmniDetails(omniDetails)
            );

            return this.sendSuccess(res, "Omni details added successfully.");
        } catch (error: any) {
            console.error("Error adding omni details:", error);
            return this?.sendError(res, `Something went wrong while adding omni details. ${error?.message}`);
        }
    }

    public async addGoogleDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, google_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            await organisation.update({
                google_details,
            });

            return this.sendSuccess(res, "Google details added successfully.");
        } catch (error: any) {
            console.error("Error adding Google details:", error);
            return this?.sendError(res, `Something went wrong while adding Google details. ${error?.message}`);
        }
    }

    public async addAzureDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, azure_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const azureDetails = await this.buildAzureDetailsPayload(azure_details);

            await organisation.update({
                azure_details: azureDetails,
            });

            return this.sendSuccess(res, "Azure details added successfully.");
        } catch (error: any) {
            console.error("Error adding Azure details:", error);
            return this?.sendError(res, `Something went wrong while adding Azure details. ${error?.message}`);
        }
    }

    public async addTelnyxDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, telnyx_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const telnyxDetails = await this.buildTelnyxDetailsPayload(telnyx_details);

            await organisation.update({
                telnyx_details: telnyxDetails,
            });

            return this.sendSuccess(res, "Telnyx details added successfully.");
        } catch (error: any) {
            console.error("Error adding Telnyx details:", error);
            return this?.sendError(res, `Something went wrong while adding Telnyx details. ${error?.message}`);
        }
    }

    public async addHubspotDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, hubspot_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const hubspotDetails = await this.buildHubspotDetailsPayload(hubspot_details);

            await organisation.update({
                hubspot_details: hubspotDetails,
            });

            return this.sendSuccess(res, "HubSpot details added successfully.");
        } catch (error: any) {
            console.error("Error adding HubSpot details:", error);
            return this?.sendError(res, `Something went wrong while adding HubSpot details. ${error?.message}`);
        }
    }

    public async addZohoDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, zoho_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const zohoDetails = await this.buildZohoDetailsPayload(zoho_details);

            await organisation.update({
                zoho_details: zohoDetails,
            });

            return this.sendSuccess(res, "Zoho details added successfully.");
        } catch (error: any) {
            console.error("Error adding Zoho details:", error);
            return this?.sendError(res, `Something went wrong while adding Zoho details. ${error?.message}`);
        }
    }

    public async addMondayDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, monday_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const mondayDetails = await this.buildMondayDetailsPayload(monday_details);

            await organisation.update({
                monday_details: mondayDetails,
            });

            return this.sendSuccess(res, "Monday details added successfully.");
        } catch (error: any) {
            console.error("Error adding Monday details:", error);
            return this?.sendError(res, `Something went wrong while adding Monday details. ${error?.message}`);
        }
    }

    public async addPipedriveDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, pipedrive_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const pipedriveDetails = await this.buildPipedriveDetailsPayload(pipedrive_details);

            await organisation.update({
                pipedrive_details: pipedriveDetails,
            });

            return this.sendSuccess(res, "Pipedrive details added successfully.");
        } catch (error: any) {
            console.error("Error adding Pipedrive details:", error);
            return this?.sendError(res, `Something went wrong while adding Pipedrive details. ${error?.message}`);
        }
    }

    public async addZenddeskDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, zenddesk_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const zenddeskDetails = await this.buildZenddeskDetailsPayload(zenddesk_details);

            await organisation.update({
                zenddesk_details: zenddeskDetails,
            });

            return this.sendSuccess(res, "Zenddesk details added successfully.");
        } catch (error: any) {
            console.error("Error adding Zenddesk details:", error);
            return this?.sendError(res, `Something went wrong while adding Zenddesk details. ${error?.message}`);
        }
    }

    public async addSalesforceDetails(req: Request, res: Response): Promise<any> {
        try {
            const { uuid, salesforce_details } = req.body;

            const organisation = await WebsiteSettings.findOne({ where: { uuid } });
            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            const salesforceDetails = await this.buildSalesforceDetailsPayload(salesforce_details);

            await organisation.update({
                salesforce_details: salesforceDetails,
            });

            return this.sendSuccess(res, "Salesforce details added successfully.");
        } catch (error: any) {
            console.error("Error adding Salesforce details:", error);
            return this?.sendError(res, `Something went wrong while adding Salesforce details. ${error?.message}`);
        }
    }

    private async encryptOrKeepSecret(
        incomingValue: string | undefined,
        existingValue: string | undefined,
    ): Promise<string> {
        const incoming = this.trimValue(incomingValue);

        if (incoming) {
            return CommonHelper.encrypt(incoming);
        }

        return this.trimValue(existingValue);
    }

    private async buildAiDetailsPayload(
        aiDetails: IAiDetails,
        existingAiDetails: IAiDetails | null = null,
    ): Promise<IAiDetails> {
        return {
            llm_provider: this.trimValue(aiDetails.llm_provider),
            chat_model: this.trimValue(aiDetails.chat_model),
            embedding_model: this.trimValue(aiDetails.embedding_model),
            stt_provider: this.trimValue(aiDetails.stt_provider),
            stt_model: this.trimValue(aiDetails.stt_model),
            tts_provider: this.trimValue(aiDetails.tts_provider),
            tts_model: this.trimValue(aiDetails.tts_model),
            llm_azure_endpoint: this.trimValue(aiDetails.llm_azure_endpoint),
            llm_azure_api_version: this.trimValue(aiDetails.llm_azure_api_version),
            llm_azure_key: await this.encryptOrKeepSecret(
                aiDetails.llm_azure_key,
                existingAiDetails?.llm_azure_key,
            ),
            llm_gemini_key: await this.encryptOrKeepSecret(
                aiDetails.llm_gemini_key,
                existingAiDetails?.llm_gemini_key,
            ),
            stt_azure_region: this.trimValue(aiDetails.stt_azure_region),
            stt_azure_key: await this.encryptOrKeepSecret(
                aiDetails.stt_azure_key,
                existingAiDetails?.stt_azure_key,
            ),
            stt_google_credentials: await this.encryptOrKeepSecret(
                aiDetails.stt_google_credentials,
                existingAiDetails?.stt_google_credentials,
            ),
            stt_deepgram_key: await this.encryptOrKeepSecret(
                aiDetails.stt_deepgram_key,
                existingAiDetails?.stt_deepgram_key,
            ),
            tts_azure_region: this.trimValue(aiDetails.tts_azure_region),
            tts_azure_key: await this.encryptOrKeepSecret(
                aiDetails.tts_azure_key,
                existingAiDetails?.tts_azure_key,
            ),
            tts_google_credentials: await this.encryptOrKeepSecret(
                aiDetails.tts_google_credentials,
                existingAiDetails?.tts_google_credentials,
            ),
        };
    };

    private async getMaskedAiDetails(aiDetails: IAiDetails | null): Promise<IAiDetails | null> {
        if (!aiDetails) {
            return null;
        }

        const llmAzureKey = this.trimValue(aiDetails.llm_azure_key);
        const llmGeminiKey = this.trimValue(aiDetails.llm_gemini_key);
        const sttAzureKey = this.trimValue(aiDetails.stt_azure_key);
        const sttGoogleCredentials = this.trimValue(aiDetails.stt_google_credentials);
        const sttDeepgramKey = this.trimValue(aiDetails.stt_deepgram_key);
        const ttsAzureKey = this.trimValue(aiDetails.tts_azure_key);
        const ttsGoogleCredentials = this.trimValue(aiDetails.tts_google_credentials);

        return {
            ...aiDetails,
            llm_azure_key: llmAzureKey ? await this.getMaskedEncryptedValue(llmAzureKey) : "",
            llm_gemini_key: llmGeminiKey ? await this.getMaskedEncryptedValue(llmGeminiKey) : "",
            stt_azure_key: sttAzureKey ? await this.getMaskedEncryptedValue(sttAzureKey) : "",
            stt_google_credentials: sttGoogleCredentials ? await this.getMaskedEncryptedValue(sttGoogleCredentials) : "",
            stt_deepgram_key: sttDeepgramKey ? await this.getMaskedEncryptedValue(sttDeepgramKey) : "",
            tts_azure_key: ttsAzureKey ? await this.getMaskedEncryptedValue(ttsAzureKey) : "",
            tts_google_credentials: ttsGoogleCredentials ? await this.getMaskedEncryptedValue(ttsGoogleCredentials) : "",
        };
    };

    private async getMaskedEncryptedValue(encryptedValue: string): Promise<string> {
        try {
            const decryptedValue = await CommonHelper.decrypt(encryptedValue);
            return String(decryptedValue).slice(-8);
        } catch {
            return encryptedValue.slice(-8);
        }
    };

    private trimValue(value: string | null | undefined): string {
        return String(value ?? "").trim();
    };

    private async buildOmniDetailsPayload(omniDetails: IOmniDetails): Promise<IOmniDetails> {
        const metaAppSecret = this.trimValue(omniDetails.meta_app_secret);
        const webhookVerifyToken = this.trimValue(omniDetails.webhook_verify_token);
        const systemToken = this.trimValue(omniDetails.system_token);

        return {
            meta_app_id: this.trimValue(omniDetails.meta_app_id),
            meta_app_secret: metaAppSecret ? await CommonHelper.encrypt(metaAppSecret) : "",
            meta_graph_url: this.trimValue(omniDetails.meta_graph_url),
            webhook_verify_token: webhookVerifyToken ? await CommonHelper.encrypt(webhookVerifyToken) : "",
            system_token: systemToken ? await CommonHelper.encrypt(systemToken) : "",
            meta_oauth_version: this.trimValue(omniDetails.meta_oauth_version),
            meta_business_id: this.trimValue(omniDetails.meta_business_id),
            meta_config_id_whatsapp: this.trimValue(omniDetails.meta_config_id_whatsapp),
            meta_config_id_instagram: this.trimValue(omniDetails.meta_config_id_instagram),
            meta_config_id_messenger: this.trimValue(omniDetails.meta_config_id_messenger),
        };
    };

    private async getMaskedOmniDetails(omniDetails: IOmniDetails | null): Promise<IOmniDetails | null> {
        if (!omniDetails) {
            return null;
        }

        const metaAppSecret = this.trimValue(omniDetails.meta_app_secret);
        const webhookVerifyToken = this.trimValue(omniDetails.webhook_verify_token);
        const systemToken = this.trimValue(omniDetails.system_token);

        return {
            meta_app_id: this.trimValue(omniDetails.meta_app_id),
            meta_app_secret: metaAppSecret ? await this.getMaskedEncryptedValue(metaAppSecret) : "",
            meta_graph_url: this.trimValue(omniDetails.meta_graph_url),
            webhook_verify_token: webhookVerifyToken ? await this.getMaskedEncryptedValue(webhookVerifyToken) : "",
            system_token: systemToken ? await this.getMaskedEncryptedValue(systemToken) : "",
            meta_oauth_version: this.trimValue(omniDetails.meta_oauth_version),
            meta_business_id: this.trimValue(omniDetails.meta_business_id),
            meta_config_id_whatsapp: this.trimValue(omniDetails.meta_config_id_whatsapp),
            meta_config_id_instagram: this.trimValue(omniDetails.meta_config_id_instagram),
            meta_config_id_messenger: this.trimValue(omniDetails.meta_config_id_messenger),
        };
    };

    private async buildAzureDetailsPayload(azureDetails: IAzureDetails): Promise<IAzureDetails> {
        const clientSecret = this.trimValue(azureDetails.clientSecret);

        return {
            clientId: this.trimValue(azureDetails.clientId),
            authority: this.trimValue(azureDetails.authority),
            clientSecret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
        };
    };

    private async getMaskedAzureDetails(azureDetails: IAzureDetails | null): Promise<IAzureDetails | null> {
        if (!azureDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(azureDetails.clientSecret);

        return {
            clientId: this.trimValue(azureDetails.clientId),
            authority: this.trimValue(azureDetails.authority),
            clientSecret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
        };
    };

    private async buildTelnyxDetailsPayload(telnyxDetails: ITelnyxDetails): Promise<ITelnyxDetails> {
        const telnyxApiKey = this.trimValue(telnyxDetails.telnyx_api_key);

        return {
            telnyx_api_key: telnyxApiKey ? await CommonHelper.encrypt(telnyxApiKey) : "",
            telnyx_fax_connection_id: this.trimValue(telnyxDetails.telnyx_fax_connection_id),
        };
    };

    private async getMaskedTelnyxDetails(telnyxDetails: ITelnyxDetails | null): Promise<ITelnyxDetails | null> {
        if (!telnyxDetails) {
            return null;
        }

        const encryptedTelnyxApiKey = this.trimValue(telnyxDetails.telnyx_api_key);

        return {
            telnyx_api_key: encryptedTelnyxApiKey ? await this.getMaskedEncryptedValue(encryptedTelnyxApiKey) : "",
            telnyx_fax_connection_id: this.trimValue(telnyxDetails.telnyx_fax_connection_id),
        };
    };

    private async buildHubspotDetailsPayload(hubspotDetails: IHubspotDetails): Promise<IHubspotDetails> {
        const clientSecret = this.trimValue(hubspotDetails.client_secret);
        const developerApiKey = this.trimValue(hubspotDetails.developer_api_key);

        return {
            app_id: this.trimValue(hubspotDetails.app_id),
            client_id: this.trimValue(hubspotDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
            developer_api_key: developerApiKey ? await CommonHelper.encrypt(developerApiKey) : "",
        };
    };

    private async getMaskedHubspotDetails(hubspotDetails: IHubspotDetails | null): Promise<IHubspotDetails | null> {
        if (!hubspotDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(hubspotDetails.client_secret);
        const encryptedDeveloperApiKey = this.trimValue(hubspotDetails.developer_api_key);

        return {
            app_id: this.trimValue(hubspotDetails.app_id),
            client_id: this.trimValue(hubspotDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            developer_api_key: encryptedDeveloperApiKey ? await this.getMaskedEncryptedValue(encryptedDeveloperApiKey) : "",
        };
    };

    private async buildZohoDetailsPayload(zohoDetails: IZohoDetails): Promise<IZohoDetails> {
        const clientSecret = this.trimValue(zohoDetails.client_secret);

        return {
            client_id: this.trimValue(zohoDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
        };
    };

    private async buildMondayDetailsPayload(mondayDetails: IMondayDetails): Promise<IMondayDetails> {
        const clientSecret = this.trimValue(mondayDetails.client_secret);
        const signingSecret = this.trimValue(mondayDetails.signing_secret);

        return {
            client_id: this.trimValue(mondayDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
            signing_secret: signingSecret ? await CommonHelper.encrypt(signingSecret) : "",
            app_id: this.trimValue(mondayDetails.app_id),
            app_slug: this.trimValue(mondayDetails.app_slug),
        };
    };

    private async buildPipedriveDetailsPayload(pipedriveDetails: IPipedriveDetails): Promise<IPipedriveDetails> {
        const clientSecret = this.trimValue(pipedriveDetails.client_secret);

        return {
            client_id: this.trimValue(pipedriveDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
        };
    };

    private async buildZenddeskDetailsPayload(zenddeskDetails: IZenddeskDetails): Promise<IZenddeskDetails> {
        const clientSecret = this.trimValue(zenddeskDetails.client_secret);

        return {
            domain: this.trimValue(zenddeskDetails.domain).replace(/\/+$/, ""),
            client_id: this.trimValue(zenddeskDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
        };
    };

    private async buildSalesforceDetailsPayload(salesforceDetails: ISalesforceDetails): Promise<ISalesforceDetails> {
        const clientSecret = this.trimValue(salesforceDetails.client_secret);

        return {
            client_id: this.trimValue(salesforceDetails.client_id),
            client_secret: clientSecret ? await CommonHelper.encrypt(clientSecret) : "",
        };
    };

    private async getMaskedZohoDetails(zohoDetails: IZohoDetails | null): Promise<IZohoDetails | null> {
        if (!zohoDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(zohoDetails.client_secret);

        return {
            client_id: this.trimValue(zohoDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
        };
    };

    private async getMaskedMondayDetails(mondayDetails: IMondayDetails | null): Promise<IMondayDetails | null> {
        if (!mondayDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(mondayDetails.client_secret);
        const encryptedSigningSecret = this.trimValue(mondayDetails.signing_secret);

        return {
            client_id: this.trimValue(mondayDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            signing_secret: encryptedSigningSecret ? await this.getMaskedEncryptedValue(encryptedSigningSecret) : "",
            app_id: this.trimValue(mondayDetails.app_id),
            app_slug: this.trimValue(mondayDetails.app_slug),
        };
    };

    private async getMaskedPipedriveDetails(pipedriveDetails: IPipedriveDetails | null): Promise<IPipedriveDetails | null> {
        if (!pipedriveDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(pipedriveDetails.client_secret);

        return {
            client_id: this.trimValue(pipedriveDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
        };
    };

    private async getMaskedZenddeskDetails(zenddeskDetails: IZenddeskDetails | null): Promise<IZenddeskDetails | null> {
        if (!zenddeskDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(zenddeskDetails.client_secret);

        return {
            domain: this.trimValue(zenddeskDetails.domain).replace(/\/+$/, ""),
            client_id: this.trimValue(zenddeskDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
        };
    };

    private async getMaskedSalesforceDetails(salesforceDetails: ISalesforceDetails | null): Promise<ISalesforceDetails | null> {
        if (!salesforceDetails) {
            return null;
        }

        const encryptedClientSecret = this.trimValue(salesforceDetails.client_secret);

        return {
            client_id: this.trimValue(salesforceDetails.client_id),
            client_secret: encryptedClientSecret ? await this.getMaskedEncryptedValue(encryptedClientSecret) : "",
        };
    };

    private getUploadedOrganisationFiles = (files?: OrganisationFileMap): Express.Multer.File[] => {
        if (!files) return [];

        const uploaded: Express.Multer.File[] = [];
        for (const field of ORGANISATION_UPLOAD_FIELDS) {
            const fieldFiles = files[field];
            if (fieldFiles && fieldFiles.length > 0) {
                uploaded.push(...fieldFiles);
            }
        }
        return uploaded;
    };

    private buildOrganisationFileUpdates = (
        files?: OrganisationFileMap
    ): Partial<Record<OrganisationUploadField, string>> => {
        if (!files) return {};

        const updates: Partial<Record<OrganisationUploadField, string>> = {};
        for (const field of ORGANISATION_UPLOAD_FIELDS) {
            const file = files[field]?.[0];
            if (file?.filename) {
                updates[field] = path.posix.join("Organisations", file.filename);
            }
        }
        return updates;
    };

    private getCurrentOrganisationFileValues = (
        organisation: WebsiteSettings
    ): Partial<Record<OrganisationUploadField, string | null>> => {
        const currentValues: Partial<Record<OrganisationUploadField, string | null>> = {};
        for (const field of ORGANISATION_UPLOAD_FIELDS) {
            const value = organisation.getDataValue(field);
            currentValues[field] = typeof value === "string" ? value : null;
        }
        return currentValues;
    };

    private getReplacedOrganisationFiles = (
        previous: Partial<Record<OrganisationUploadField, string | null>>,
        updatePayload: Partial<Record<OrganisationUploadField, string | null>>
    ): string[] => {
        const stalePaths: string[] = [];
        for (const field of ORGANISATION_UPLOAD_FIELDS) {
            if (!Object.prototype.hasOwnProperty.call(updatePayload, field)) {
                continue;
            }

            const previousValue = previous[field];
            const newValue = updatePayload[field];
            if (
                typeof previousValue === "string" &&
                previousValue.trim() !== "" &&
                previousValue !== newValue
            ) {
                stalePaths.push(previousValue);
            }
        }
        return stalePaths;
    };

    private resolveStoredOrganisationFilePath = (storedPath: string): string | null => {
        const normalizedRelative = storedPath.replace(/\\/g, "/").replace(/^\/+/, "");
        if (!normalizedRelative.startsWith("Organisations/")) {
            return null;
        }

        const baseDir = path.resolve(process.cwd(), "public", "Organisations");
        const absolutePath = path.resolve(process.cwd(), "public", normalizedRelative);
        const protectedPrefix = `${baseDir}${path.sep}`;

        if (absolutePath !== baseDir && !absolutePath.startsWith(protectedPrefix)) {
            return null;
        }

        return absolutePath;
    };

    private deleteStoredOrganisationFiles = async (storedPaths: string[]): Promise<void> => {
        const absolutePaths = storedPaths
            .map((storedPath) => this.resolveStoredOrganisationFilePath(storedPath))
            .filter((filePath): filePath is string => Boolean(filePath));

        await this.deleteFilesSafely(absolutePaths);
    };

    private deleteFilesSafely = async (filePaths: string[]): Promise<void> => {
        if (filePaths.length === 0) return;

        await Promise.all(
            filePaths.map(async (filePath) => {
                try {
                    await fs.unlink(filePath);
                } catch (err: any) {
                    if (err?.code !== "ENOENT") {
                        console.error(`Failed to delete file ${filePath}:`, err);
                    }
                }
            })
        );
    };

    private canonicalDomain = (raw: string): string => {
        const input = raw.trim();
        if (!input) throw new Error("Domain is required");

        const u = new URL(input);
        if (u.protocol !== "https:") throw new Error("Domain must start with https://");
        if (!u.hostname) throw new Error("Invalid domain");
        if (u.username || u.password) throw new Error("Domain must not contain credentials");

        const host = u.hostname.toLowerCase().replace(/\.$/, "");
        if (!host.includes(".") || host.length > 253) throw new Error("Invalid hostname");

        const labels = host.split(".");
        const invalidLabel = labels.some(
            (label) =>
                !label ||
                label.length > 63 ||
                !/^[a-z0-9-]+$/i.test(label) ||
                label.startsWith("-") ||
                label.endsWith("-")
        );
        if (invalidLabel) throw new Error("Invalid hostname");

        const canonical = `https://${host}`;
        if (canonical.length > 100) {
            throw new Error("Domain is too long.");
        }

        return canonical; // ignores path/query/hash/port
    };

    private canonicalDomainFromAnyInput = (raw: string | null | undefined): string | null => {
        if (!raw) return null;
        const input = raw.trim();
        if (!input) return null;

        try {
            return this.canonicalDomain(input);
        } catch {
            try {
                return this.canonicalDomain(`https://${input.replace(/^\/+/, "")}`);
            } catch {
                return null;
            }
        }
    };

    private extractHostnameFromDomainInput = (raw: string | null | undefined): string | null => {
        if (!raw) return null;
        try {
            const parsed = new URL(raw.trim());
            return parsed.hostname.toLowerCase().replace(/\.$/, "");
        } catch {
            return null;
        }
    };

    private getUniqueColumns = (): string[] => {
        const modelAttributes = WebsiteSettings.getAttributes();
        return Object.entries(modelAttributes)
            .filter(([, attribute]) => Boolean(attribute.unique))
            .map(([column]) => column);
    };

    private getDuplicateFieldsFromUniqueError = (err: UniqueConstraintError): string[] => {
        const uniqueColumns = this.getUniqueColumns();
        const uniqueColumnSet = new Set(uniqueColumns);
        const duplicateFields = new Set<string>();

        const errFields = err.fields ?
            Array.isArray(err.fields) ?
                err.fields :
                Object.keys(err.fields) : [];

        for (const field of errFields) {
            if (typeof field === "string" && uniqueColumnSet.has(field)) {
                duplicateFields.add(field);
            }
        }

        for (const item of err.errors) {
            if (item.path && uniqueColumnSet.has(item.path)) {
                duplicateFields.add(item.path);
            }
        }

        if (duplicateFields.size === 0) {
            const messageBlob = err.errors
                .map((item) => `${item.path ?? ""} ${item.message ?? ""}`.toLowerCase())
                .join(" ");

            for (const column of uniqueColumns) {
                if (messageBlob.includes(column.toLowerCase())) {
                    duplicateFields.add(column);
                }
            }
        }

        return [...duplicateFields];
    };

    private getOrganisationMetaDataCacheKey = (domain: string): string => {
        return `organisation:metadata:${domain}`;
    };

    private getCachedOrganisationMetaData = async (
        domain: string
    ): Promise<OrganisationMetaData | null> => {
        try {
            // await ensureRedisConnection();
            const cachedValue = null //await getCachedData(this.getOrganisationMetaDataCacheKey(domain))
            if (!cachedValue) {
                return null;
            }
            return JSON.parse(cachedValue) as OrganisationMetaData;
        } catch (error) {
            console.error(`Failed to read organisation metadata cache for ${domain}:`, error);
            return null;
        }
    };

    private setCachedOrganisationMetaData = async (
        domain: string,
        metadata: OrganisationMetaData
    ): Promise<void> => {
        try {
            // await ensureRedisConnection();
            // await setCache(this.getOrganisationMetaDataCacheKey(domain), JSON.stringify(metadata), ORGANISATION_METADATA_CACHE_TTL_SECONDS)
        } catch (error) {
            console.error(`Failed to write organisation metadata cache for ${domain}:`, error);
        }
    };

    // private invalidateOrganisationMetaDataCache = async (
    //   domains: Array<string | null | undefined>
    // ): Promise<void> => {
    //   const cacheKeys = [...new Set(
    //     domains
    //       .map((domain) => this.canonicalDomainFromAnyInput(domain))
    //       .filter((domain): domain is string => Boolean(domain))
    //       .map((domain) => this.getOrganisationMetaDataCacheKey(domain))
    //   )];

    //   if (cacheKeys.length === 0) {
    //     return;
    //   }

    //   try {
    //     // await ensureRedisConnection();
    //     // await delCache(cacheKeys)
    //   } catch (error) {
    //
    //   }
    // };

    private getOrganisationMetaDataFromDb = async (domain: string): Promise<OrganisationMetaData | null> => {
        try {
            const parsedDomain = parse(domain);
            const registrableDomain = String(parsedDomain?.domain ?? "").trim().toLowerCase();
            const parsedHostname = String(parsedDomain?.hostname ?? "").trim().toLowerCase();
            const hostname = parsedHostname || this.extractHostnameFromDomainInput(domain);

            const whereCandidates = new Map<string, { [key: string]: string }>();
            if (registrableDomain) {
                whereCandidates.set(`domain:${registrableDomain}`, { domain: registrableDomain });
            }
            if (hostname) {
                whereCandidates.set(`sub_domain:${hostname}`, { sub_domain: hostname });
                // Backward compatibility in case some rows have domain saved as full hostname.
                whereCandidates.set(`domain:${hostname}`, { domain: hostname });
            }

            const whereConditions = Array.from(whereCandidates.values());
            const where: any = whereConditions.length > 1
                ? { [Op.or]: whereConditions }
                : whereConditions[0] ?? { domain };

            const organisation = await WebsiteSettings.findOne({
                where,
                attributes: [...ORGANISATION_METADATA_ATTRIBUTES],
                raw: true,
            });

            if (!organisation) {
                return null;
            }

            return organisation as OrganisationMetaData;

        } catch (error) {
            console.error("Error fetching organisation metadata:", error);
            return null;
        }
    };

    private sendDuplicateFieldError = (res: Response, fields: string[]) => {
        if (fields.length === 1) {
            return this?.sendError(res, `${fields[0]} already exists.`, null, 409);
        }
        if (fields.length > 1) {
            return this?.sendError(
                res,
                `Duplicate value already exists for unique field(s): ${fields.join(", ")}.`,
                null,
                409
            );
        }
        return this?.sendError(res, "Duplicate value already exists.", null, 409);
    };

    public async getMetaData(req: Request, res: Response): Promise<any> {
        const value = req.body;
        try {
            // const cachedOrganisation = await this.getCachedOrganisationMetaData(value.domain);

            // if (cachedOrganisation) {
            //   return this.sendSuccess(
            //     res,
            //     "Website settings fetched successfully.",
            //     cachedOrganisation
            //   );
            // }
            const organisation = await this.getOrganisationMetaDataFromDb(value?.domain);

            if (!organisation) {
                return this?.sendError(res, "Website settings not found.");
            }

            // await this.setCachedOrganisationMetaData(value.domain, organisation);

            return this.sendSuccess(
                res,
                "Website settings fetched successfully.",
                organisation
            );

        } catch (error: any) {
            console.error("Error fetching organisation metadata:", error);
            return this?.sendError(
                res,
                `Something went wrong while fetching website settings: ${error?.message}`
            );
        }
    }

}
