import { sequelize } from "@/config/database";
import ThrowException from "@/errors/ThrowException";
import { IAuth } from "@/interfaces/IRequest";
import Card from "@/models/Card";
import Company from "@/models/Company";
import CustomRole from "@/models/CustomRole";
import DIDNumber from "@/models/DIDNumber";
import Plan from "@/models/Plan";
import QueueAgentModel from "@/models/QueueAgentModel";
import Role from "@/models/Role";
import Site from "@/models/Site";
import User from "@/models/User";
import WebsiteSettings, { IAiDetails, IAzureDetails, IHubspotDetails, IMondayDetails, IOmniDetails, IPipedriveDetails, ISalesforceDetails, ITelnyxDetails, IZenddeskDetails, IZohoDetails } from "@/models/Admin/Organisation";
import { CRMApiService } from "@/services/CRMApiService";
import { CalendarApiService } from "@/services/CalendarApiService";
import { TenantApiService } from "@/services/TenantApiService";
import { VideoApiService } from "@/services/VideoApiService";
import { addDays, formatDate, isValidJson } from "@/utils";
import { getDidTypeRequestData, sleep } from "@/utils/commonUtils";
import { Logger } from "@/utils/logger";
import * as crypto from "crypto";
import * as http from "http";
import * as https from "https";
import { PhoneNumberUtil } from "google-libphonenumber";
import moment from "moment-timezone";
import { literal, Op } from "sequelize";
import { count } from "sms-length";
import Stripe from "stripe";
import axios from "axios";
import { callDidwwRequestWholeSaleApi } from "./DidwwHelper";
import { addTrunkWholesale, callDidwwGetRequest, findDID, placeDidOrder } from "./didHelper";
import { features } from "process";
import { v5 as uuidv5 } from "uuid";
import QueueModel from "@/models/QueueModel";
import { SocketApiService } from "@/services/SocketApiService";
import { hasHtmlMarkup } from "@/utils/inputSecurity";
require("dotenv").config();

const getPlanLabel = (duration: number): string => {
    const durationMap: Record<number, string> = {
        1: "MONTHLY",
        3: "QUARTERLY",
        6: "HALF-YEARLY",
        12: "YEARLY",
    };

    return durationMap[duration] || "UNKNOWN";
};

export interface IMonthlyProratedCost {
    monthlyCost: number;
    endOfMonthDate: string;
    totalDaysInMonth: number;
    perDayCost: number;
    remainingDays: number;
    proratedCost: number;
    proratedCostInCents: number;
}
export default class CommonHelper {
    public static algorithm = "aes-256-cbc";
    public static phoneUtil = PhoneNumberUtil.getInstance();
    private static breachedPasswordCache = new Map<string, boolean>();

    public static calculateSegments(message: string) {
        const segment = count(message || "");

        return {
            encoding: segment?.encoding,
            segmentSize: segment?.characterPerMessage,
            segments: segment?.messages,
        };
    }

    private static sha1(value: string): string {
        return crypto.createHash("sha1").update(value).digest("hex").toUpperCase();
    }

    public static async isBreachedPassword(password: string): Promise<boolean> {
        if (!password) {
            return false;
        }

        const hash = CommonHelper.sha1(password);
        const cachedResult = CommonHelper.breachedPasswordCache.get(hash);
        if (cachedResult !== undefined) {
            return cachedResult;
        }

        const prefix = hash.slice(0, 5);
        const suffix = hash.slice(5);

        try {
            const response = await axios.get<string>(
                `https://api.pwnedpasswords.com/range/${prefix}`,
                {
                    headers: {
                        "Add-Padding": "true",
                        "User-Agent": process.env.APP_NAME || "MCM-Default-API",
                    },
                    responseType: "text",
                    timeout: 5000,
                    transformResponse: [(data) => data],
                },
            );

            const breached = String(response.data ?? "")
                .split("\n")
                .some((line) => {
                    const [hashSuffix] = line.split(":");
                    return hashSuffix?.trim().toUpperCase() === suffix;
                });

            CommonHelper.breachedPasswordCache.set(hash, breached);
            return breached;
        } catch (error: any) {
            console.error("CommonHelper ~ isBreachedPassword ~ HIBP check failed:", error?.message || error);
            return false;
        }
    }

    private static sanitizeWebsiteDomain(domain: string | null | undefined): string {
        const trimmedDomain = String(domain ?? "").trim().replace(/\/+$/, "");
        if (!trimmedDomain) {
            return "";
        }

        if (/^https?:\/\//i.test(trimmedDomain)) {
            return trimmedDomain;
        }

        return trimmedDomain.replace(/^[-./\s]+/, "");
    }

    private static isLocalWebsiteDomain(domain: string): boolean {
        return /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0)(:\d+)?(?:\/|$)/i.test(domain);
    }

    private static probeWebsiteProtocol(domain: string, protocol: "https" | "http"): Promise<boolean> {
        return new Promise((resolve) => {
            const client = protocol === "https" ? https : http;
            let settled = false;

            const finish = (result: boolean) => {
                if (!settled) {
                    settled = true;
                    resolve(result);
                }
            };

            const request = client.get(`${protocol}://${domain}`, (response) => {
                response.resume();
                finish(true);
            });

            request.setTimeout(3000, () => {
                request.destroy();
                finish(false);
            });

            request.on("error", () => {
                finish(false);
            });
        });
    }

    private static async normalizeWebsiteUrl(domain: string | null | undefined): Promise<string> {
        const normalizedDomain = CommonHelper.sanitizeWebsiteDomain(domain);
        if (!normalizedDomain) {
            return "";
        }

        if (/^https?:\/\//i.test(normalizedDomain)) {
            return normalizedDomain;
        }

        if (CommonHelper.isLocalWebsiteDomain(normalizedDomain)) {
            return `http://${normalizedDomain}`;
        }

        const hasHttps = await CommonHelper.probeWebsiteProtocol(normalizedDomain, "https");
        if (hasHttps) {
            return `https://${normalizedDomain}`;
        }

        const hasHttp = await CommonHelper.probeWebsiteProtocol(normalizedDomain, "http");
        if (hasHttp) {
            return `http://${normalizedDomain}`;
        }

        return `https://${normalizedDomain}`;
    }

    public static async getWebsiteUrl(company_uuid: string) {
        if (!company_uuid) {
            throw new Error("company_uuid is required.");
        }

        const company: any = await Company.findOne({
            where: {
                uuid: company_uuid,
            },
            attributes: ["uuid", "website_uuid"],
            include: [
                {
                    association: "websiteSettings",
                    attributes: ["uuid", "domain", "sub_domain"],
                    required: false,
                },
            ],
        });

        const companyWebsiteDomain = company?.websiteSettings?.sub_domain || company?.websiteSettings?.domain;
        if (companyWebsiteDomain) {
            return await CommonHelper.normalizeWebsiteUrl(companyWebsiteDomain);
        }

        const websiteSettings: any = await WebsiteSettings.findOne({
            where: {
                uuid: company?.website_uuid || company_uuid,
            },
            attributes: ["uuid", "domain", "sub_domain"],
        });

        return await CommonHelper.normalizeWebsiteUrl(websiteSettings?.sub_domain || websiteSettings?.domain);
    }

    public static async getStripeDetails(company_uuid: string | null = null, website_uuid: string | null = null) {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: [
                    "uuid",
                    "stripe_account_name",
                    "stripe_publish_key",
                    "stripe_secret_key",
                    "stripe_webhook_secret",
                ],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: [
                            "uuid",
                            "stripe_account_name",
                            "stripe_publish_key",
                            "stripe_secret_key",
                            "stripe_webhook_secret",
                        ],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        const stripeAccountName = String(websiteSettings?.stripe_account_name ?? "").trim();
        const stripePublishKey = String(websiteSettings?.stripe_publish_key ?? "").trim();
        const encryptedStripeSecretKey = String(websiteSettings?.stripe_secret_key ?? "").trim();
        const encryptedStripeWebhookSecret = String(websiteSettings?.stripe_webhook_secret ?? "").trim();

        let stripeSecretKey = encryptedStripeSecretKey;
        let stripeWebhookSecret = encryptedStripeWebhookSecret;

        if (stripeSecretKey) {
            try {
                stripeSecretKey = await CommonHelper.decrypt(stripeSecretKey);
            } catch (error: any) {
                console.error(`Failed to decrypt stripe_secret_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        if (stripeWebhookSecret) {
            try {
                stripeWebhookSecret = await CommonHelper.decrypt(stripeWebhookSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt stripe_webhook_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            stripe_account_name: stripeAccountName,
            stripe_publish_key: stripePublishKey,
            stripe_secret_key: stripeSecretKey,
            stripe_webhook_secret: stripeWebhookSecret,
        };
    }

    public static async getTelnyxDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<ITelnyxDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "telnyx_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "telnyx_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.telnyx_details) {
            return null;
        }

        const telnyxDetails = websiteSettings.telnyx_details as ITelnyxDetails;
        const encryptedTelnyxApiKey = String(telnyxDetails.telnyx_api_key ?? "").trim();
        let telnyxApiKey = encryptedTelnyxApiKey;

        if (telnyxApiKey) {
            try {
                telnyxApiKey = await CommonHelper.decrypt(telnyxApiKey);
            } catch (error: any) {
                console.error(`Failed to decrypt telnyx_details.telnyx_api_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            telnyx_api_key: String(telnyxApiKey ?? "").trim(),
            telnyx_fax_connection_id: String(telnyxDetails.telnyx_fax_connection_id ?? "").trim(),
        };
    }

    public static async getHubspotDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IHubspotDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "hubspot_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "hubspot_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.hubspot_details) {
            return null;
        }

        const hubspotDetails = websiteSettings.hubspot_details as IHubspotDetails;
        const encryptedClientSecret = String(hubspotDetails.client_secret ?? "").trim();
        const encryptedDeveloperApiKey = String(hubspotDetails.developer_api_key ?? "").trim();
        let clientSecret = encryptedClientSecret;
        let developerApiKey = encryptedDeveloperApiKey;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt hubspot_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        if (developerApiKey) {
            try {
                developerApiKey = await CommonHelper.decrypt(developerApiKey);
            } catch (error: any) {
                console.error(`Failed to decrypt hubspot_details.developer_api_key for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            app_id: String(hubspotDetails.app_id ?? "").trim(),
            client_id: String(hubspotDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
            developer_api_key: String(developerApiKey ?? "").trim(),
        };
    }

    public static async getZohoDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IZohoDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "zoho_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "zoho_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.zoho_details) {
            return null;
        }

        const zohoDetails = websiteSettings.zoho_details as IZohoDetails;
        const encryptedClientSecret = String(zohoDetails.client_secret ?? "").trim();
        let clientSecret = encryptedClientSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt zoho_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            client_id: String(zohoDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
        };
    }

    public static async getMondayDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IMondayDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "monday_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "monday_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.monday_details) {
            return null;
        }

        const mondayDetails = websiteSettings.monday_details as IMondayDetails;
        const encryptedClientSecret = String(mondayDetails.client_secret ?? "").trim();
        const encryptedSigningSecret = String(mondayDetails.signing_secret ?? "").trim();
        let clientSecret = encryptedClientSecret;
        let signingSecret = encryptedSigningSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt monday_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        if (signingSecret) {
            try {
                signingSecret = await CommonHelper.decrypt(signingSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt monday_details.signing_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            client_id: String(mondayDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
            signing_secret: String(signingSecret ?? "").trim(),
            app_id: String(mondayDetails.app_id ?? "").trim(),
            app_slug: String(mondayDetails.app_slug ?? "").trim(),
        };
    }

    public static async getPipedriveDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IPipedriveDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "pipedrive_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "pipedrive_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.pipedrive_details) {
            return null;
        }

        const pipedriveDetails = websiteSettings.pipedrive_details as IPipedriveDetails;
        const encryptedClientSecret = String(pipedriveDetails.client_secret ?? "").trim();
        let clientSecret = encryptedClientSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt pipedrive_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            client_id: String(pipedriveDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
        };
    }

    public static async getZenddeskDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IZenddeskDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "zenddesk_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "zenddesk_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.zenddesk_details) {
            return null;
        }

        const zenddeskDetails = websiteSettings.zenddesk_details as IZenddeskDetails;
        const encryptedClientSecret = String(zenddeskDetails.client_secret ?? "").trim();
        let clientSecret = encryptedClientSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt zenddesk_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            domain: String(zenddeskDetails.domain ?? "").trim().replace(/\/+$/, ""),
            client_id: String(zenddeskDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
        };
    }

    public static async getSalesforceDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<ISalesforceDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "salesforce_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "salesforce_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings?.salesforce_details) {
            return null;
        }

        const salesforceDetails = websiteSettings.salesforce_details as ISalesforceDetails;
        const encryptedClientSecret = String(salesforceDetails.client_secret ?? "").trim();
        let clientSecret = encryptedClientSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt salesforce_details.client_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            client_id: String(salesforceDetails.client_id ?? "").trim(),
            client_secret: String(clientSecret ?? "").trim(),
        };
    }

    public static async getCrmDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<Record<string, any>> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        const crmAttributes = [
            "uuid",
            "salesforce_details",
            "zenddesk_details",
            "pipedrive_details",
            "monday_details",
            "zoho_details",
            "hubspot_details",
            "azure_details",
        ];

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: crmAttributes,
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: crmAttributes,
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        const decryptCrmSecret = async (encryptedValue: any, secretPath: string): Promise<string> => {
            const secretValue = String(encryptedValue ?? "").trim();

            if (!secretValue) {
                return "";
            }

            try {
                return await CommonHelper.decrypt(secretValue);
            } catch (error: any) {
                console.error(`Failed to decrypt ${secretPath} for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
                return secretValue;
            }
        };

        const buildClientSecretDetails = async (details: any, detailsKey: string) => {
            if (!details) {
                return null;
            }

            return {
                client_id: String(details.client_id ?? "").trim(),
                client_secret: await decryptCrmSecret(details.client_secret, `${detailsKey}.client_secret`),
            };
        };

        const hubspotDetails = websiteSettings?.hubspot_details as IHubspotDetails | null;
        const mondayDetails = websiteSettings?.monday_details as IMondayDetails | null;
        const zenddeskDetails = websiteSettings?.zenddesk_details as IZenddeskDetails | null;
        const azureDetails = websiteSettings?.azure_details as IAzureDetails | null;

        return {
            salesforce_details: await buildClientSecretDetails(websiteSettings?.salesforce_details, "salesforce_details"),
            zenddesk_details: zenddeskDetails
                ? {
                    domain: String(zenddeskDetails.domain ?? "").trim().replace(/\/+$/, ""),
                    client_id: String(zenddeskDetails.client_id ?? "").trim(),
                    client_secret: await decryptCrmSecret(zenddeskDetails.client_secret, "zenddesk_details.client_secret"),
                }
                : null,
            pipedrive_details: await buildClientSecretDetails(websiteSettings?.pipedrive_details, "pipedrive_details"),
            monday_details: mondayDetails
                ? {
                    client_id: String(mondayDetails.client_id ?? "").trim(),
                    client_secret: await decryptCrmSecret(mondayDetails.client_secret, "monday_details.client_secret"),
                    signing_secret: await decryptCrmSecret(mondayDetails.signing_secret, "monday_details.signing_secret"),
                    app_id: String(mondayDetails.app_id ?? "").trim(),
                    app_slug: String(mondayDetails.app_slug ?? "").trim(),
                }
                : null,
            zoho_details: await buildClientSecretDetails(websiteSettings?.zoho_details, "zoho_details"),
            hubspot_details: hubspotDetails
                ? {
                    app_id: String(hubspotDetails.app_id ?? "").trim(),
                    client_id: String(hubspotDetails.client_id ?? "").trim(),
                    client_secret: await decryptCrmSecret(hubspotDetails.client_secret, "hubspot_details.client_secret"),
                    developer_api_key: await decryptCrmSecret(hubspotDetails.developer_api_key, "hubspot_details.developer_api_key"),
                }
                : null,
            azure_details: azureDetails
                ? {
                    clientId: String(azureDetails.clientId ?? "").trim(),
                    authority: String(azureDetails.authority ?? "").trim(),
                    clientSecret: await decryptCrmSecret(azureDetails.clientSecret, "azure_details.clientSecret"),
                }
                : null,
        };
    }

    public static async getAiDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IAiDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "ai_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "ai_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "ai_details"],
            });
        }

        if (!websiteSettings?.ai_details) {
            return null;
        }

        const aiDetails = websiteSettings.ai_details as IAiDetails;
        const decryptSecret = async (fieldName: keyof IAiDetails): Promise<string> => {
            const encryptedValue = String(aiDetails[fieldName] ?? "").trim();

            if (!encryptedValue) {
                return "";
            }

            try {
                return await CommonHelper.decrypt(encryptedValue);
            } catch (error: any) {
                console.error(`Failed to decrypt ai_details.${String(fieldName)} for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
                return encryptedValue;
            }
        };

        return {
            llm_provider: String(aiDetails.llm_provider ?? "").trim(),
            chat_model: String(aiDetails.chat_model ?? "").trim(),
            embedding_model: String(aiDetails.embedding_model ?? "").trim(),
            stt_provider: String(aiDetails.stt_provider ?? "").trim(),
            stt_model: String(aiDetails.stt_model ?? "").trim(),
            tts_provider: String(aiDetails.tts_provider ?? "").trim(),
            tts_model: String(aiDetails.tts_model ?? "").trim(),
            llm_azure_endpoint: String(aiDetails.llm_azure_endpoint ?? "").trim(),
            llm_azure_api_version: String(aiDetails.llm_azure_api_version ?? "").trim(),
            llm_azure_key: await decryptSecret("llm_azure_key"),
            llm_gemini_key: await decryptSecret("llm_gemini_key"),
            stt_azure_region: String(aiDetails.stt_azure_region ?? "").trim(),
            stt_azure_key: await decryptSecret("stt_azure_key"),
            stt_google_credentials: await decryptSecret("stt_google_credentials"),
            stt_deepgram_key: await decryptSecret("stt_deepgram_key"),
            tts_azure_region: String(aiDetails.tts_azure_region ?? "").trim(),
            tts_azure_key: await decryptSecret("tts_azure_key"),
            tts_google_credentials: await decryptSecret("tts_google_credentials"),
        };
    }

    public static async getGoogleDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<Record<string, any> | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "google_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "google_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "google_details"],
            });
        }

        if (!websiteSettings?.google_details) {
            return null;
        }

        return websiteSettings.google_details as Record<string, any>;
    }

    public static async getAzureDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IAzureDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "azure_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "azure_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "azure_details"],
            });
        }

        if (!websiteSettings?.azure_details) {
            return null;
        }

        const azureDetails = websiteSettings.azure_details as IAzureDetails;
        const encryptedClientSecret = String(azureDetails.clientSecret ?? "").trim();
        let clientSecret = encryptedClientSecret;

        if (clientSecret) {
            try {
                clientSecret = await CommonHelper.decrypt(clientSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt azure_details.clientSecret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            clientId: String(azureDetails.clientId ?? "").trim(),
            authority: String(azureDetails.authority ?? "").trim(),
            clientSecret: String(clientSecret ?? "").trim(),
        };
    }

    public static async getOmniDetails(company_uuid: string | null = null, website_uuid: string | null = null): Promise<IOmniDetails | null> {
        const normalizedCompanyUuid = String(company_uuid ?? "").trim();
        const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

        if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
            throw new Error("Either company_uuid or website_uuid is required.");
        }

        let websiteSettings: any = null;

        if (normalizedWebsiteUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid", "omni_details"],
            });
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            const company: any = await Company.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "website_uuid"],
                include: [
                    {
                        association: "websiteSettings",
                        attributes: ["uuid", "omni_details"],
                        required: false,
                    },
                ],
            });

            websiteSettings = company?.websiteSettings ?? null;
        }

        if (!websiteSettings && normalizedCompanyUuid) {
            websiteSettings = await WebsiteSettings.findOne({
                where: {
                    uuid: normalizedCompanyUuid,
                },
                attributes: ["uuid", "omni_details"],
            });
        }

        if (!websiteSettings?.omni_details) {
            return null;
        }

        const omniDetails = websiteSettings.omni_details as IOmniDetails;
        const encryptedMetaAppSecret = String(omniDetails.meta_app_secret ?? "").trim();
        const encryptedWebhookVerifyToken = String(omniDetails.webhook_verify_token ?? "").trim();
        const encryptedSystemToken = String(omniDetails.system_token ?? "").trim();
        let metaAppSecret = encryptedMetaAppSecret;
        let webhookVerifyToken = encryptedWebhookVerifyToken;
        let systemToken = encryptedSystemToken;

        if (metaAppSecret) {
            try {
                metaAppSecret = await CommonHelper.decrypt(metaAppSecret);
            } catch (error: any) {
                console.error(`Failed to decrypt omni_details.meta_app_secret for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        if (webhookVerifyToken) {
            try {
                webhookVerifyToken = await CommonHelper.decrypt(webhookVerifyToken);
            } catch (error: any) {
                console.error(`Failed to decrypt omni_details.webhook_verify_token for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        if (systemToken) {
            try {
                systemToken = await CommonHelper.decrypt(systemToken);
            } catch (error: any) {
                console.error(`Failed to decrypt omni_details.system_token for company_uuid ${normalizedCompanyUuid || "N/A"} and website_uuid ${normalizedWebsiteUuid || "N/A"}: ${error?.message}`);
            }
        }

        return {
            meta_app_id: String(omniDetails.meta_app_id ?? "").trim(),
            meta_app_secret: String(metaAppSecret ?? "").trim(),
            meta_graph_url: String(omniDetails.meta_graph_url ?? "").trim(),
            webhook_verify_token: String(webhookVerifyToken ?? "").trim(),
            system_token: String(systemToken ?? "").trim(),
            meta_oauth_version: String(omniDetails.meta_oauth_version ?? "").trim(),
            meta_business_id: String(omniDetails.meta_business_id ?? "").trim(),
            meta_config_id_whatsapp: String(omniDetails.meta_config_id_whatsapp ?? "").trim(),
            meta_config_id_instagram: String(omniDetails.meta_config_id_instagram ?? "").trim(),
            meta_config_id_messenger: String(omniDetails.meta_config_id_messenger ?? "").trim(),
        };
    }

    static convertToLocal(utcTime: Date, timezone: string = "America/Adak") {
        const localTime = moment.utc(utcTime).tz(timezone);
        return localTime.format("YYYY-MM-DD hh:mm:ss A");
    }

    static async generateUniqueTimeString() {
        const currentTime = moment().unix();
        const randomPart = Math.floor(Math.random() * 90) + 10;
        return `${randomPart.toString()}${currentTime.toString()}`;
    }

    public static async toUtcConversion(dateValue: any, timezoneName: string = "America/Adak") {
        return moment.tz(dateValue, "YYYY-MM-DD HH:mm:ss", timezoneName).utc().toDate();
    }

    public static sanitizePhoneNumber(number: string, googleVerify = true) {
        try {
            if (number && number !== "") {
                let phoneNumber: any = String(number).replace(/[^0-9]/g, "").trim();
                phoneNumber = (phoneNumber * 1).toString();

                // const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;
                const regexCode = /^\d{10,14}$/;

                if (phoneNumber.match(regexCode) !== null) {
                    phoneNumber = `+${phoneNumber}`;
                    if (googleVerify) {
                        const parsedNumber = CommonHelper.phoneUtil.parse(phoneNumber);
                        const isValid = CommonHelper.phoneUtil.isValidNumber(parsedNumber);
                        if (!isValid) { throw new Error("Please enter a valid phone number"); }
                    }

                    return phoneNumber;
                } else {
                    throw new Error("Please enter a valid phone number");
                }
            } else {
                return null;
            }
        } catch (error: any) {
            throw new Error(error?.message);
        }
    }

    public static addPlusIfNotExist(number: string) {
        if (typeof number !== "string") { return "" };

        let cleaned = number.trim().replace(/[^\d+]/g, "");
        cleaned = cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
        return cleaned;
    }

    public static normalizePurchasedDidNumber(number: string | null | undefined) {
        const rawNumber = String(number ?? "").trim();
        if (!rawNumber) {
            return "";
        }

        const plusParts = rawNumber
            .split("+")
            .map((part) => part.replace(/\D/g, ""))
            .filter(Boolean);

        let normalized = "";
        if (plusParts.length >= 2) {
            const prefix = plusParts[0];
            const remainder = plusParts.slice(1).join("");

            if (prefix && remainder.startsWith(prefix)) {
                normalized = `+${remainder}`;
            } else if (remainder.length >= 10) {
                normalized = `+${remainder}`;
            } else {
                normalized = `+${plusParts.join("")}`;
            }
        } else {
            const digitsOnly = rawNumber.replace(/\D/g, "");
            normalized = digitsOnly ? `+${digitsOnly}` : "";
        }

        if (!normalized) {
            return "";
        }

        try {
            return CommonHelper.sanitizePhoneNumber(normalized, false) ?? normalized;
        } catch {
            return normalized;
        }
    }

    public static removeSpaces(value: any) {
        if (value === null || value === undefined) { return value; }
        if (typeof value !== "string") { return value; }
        return value.replace(/\s+/g, "");
    }

    public static async calculateDeductCost(totalCost: number, day: number, remainingDays: number, type: string | null = null) {
        const perDayCost = totalCost / day;
        let proratedCost = 0;
        if (type == "DID") {
            const amount = perDayCost * remainingDays;
            proratedCost = Number(Math.round(amount * 100) / 100);
        } else {
            proratedCost = Number((perDayCost * remainingDays).toFixed(2));
        }

        return proratedCost > 0 && proratedCost < 0.51 ? 0.51 : proratedCost;
    }

    public static async getKeyAndIV(secret: any) {
        const key = crypto.createHash("sha256").update(secret).digest(); // 32 bytes
        const iv = key.subarray(0, 16); // First 16 bytes of the key as IV
        return { key, iv };
    }

    public static async encrypt(text: any) {
        const { key, iv } = await this.getKeyAndIV(process.env.CRYPTO_SECRET);
        const cipher = crypto.createCipheriv(this.algorithm, key, iv);
        let encrypted = cipher.update(String(text), "utf8", "base64");
        encrypted += cipher.final("base64");
        return encrypted.replace(/\//g, "_").replace(/\+/g, "-").replace(/=+$/, "");
    }

    public static async decrypt(encryptedText: any) {
        const { key, iv } = await this.getKeyAndIV(process.env.CRYPTO_SECRET);
        const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
        let encryptedTextBase64 = String(encryptedText).replace(/_/g, "/").replace(/-/g, "+");
        const padLength = 4 - (encryptedTextBase64.length % 4);
        if (padLength < 4) {
            encryptedTextBase64 += "=".repeat(padLength);
        }
        let decrypted = decipher.update(String(encryptedTextBase64), "base64", "utf8");
        decrypted += decipher.final("utf8");
        return decrypted;
    }

    public static generateUUIDv5(value: string) {
        const namespace = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
        const uniqueString = `${value.trim()}`;
        return uuidv5(uniqueString.toLowerCase(), namespace);
    }

    public static async defaultGeneralSettings(data: object) { }

    static async generateCallForwarding({
        first_name,
        last_name,
        extension,
        phone,
    }: {
        first_name: string;
        last_name: string;
        extension: string;
        phone: string;
    }) {
        const fullName = `${first_name} ${last_name}`;
        return {
            forward_calls: {
                enabled: false,
                type: "VOICEMAIL",
                label: fullName,
                value: String(extension),
                name: fullName,
                personal: true,
                type_label: "Send to Voicemail",
                value_label: "Select",
            },
            dnd: false,
            incoming_calls: {
                type: "simultaneously",
                enabled: true,
                device_options: [
                    {
                        type: "web",
                        status: true,
                        label: "3 times / 15 secs",
                        value: String(extension),
                        name: fullName,
                        timeout: "15",
                        isDefault: false,
                    },
                    {
                        type: "mobile",
                        status: true,
                        label: "3 times / 15 secs",
                        value: String(extension),
                        name: fullName,
                        timeout: "15",
                        isDefault: false,
                    },
                    {
                        type: "pstn",
                        status: true,
                        label: "3 times / 15 secs",
                        value: String(extension),
                        name: fullName,
                        timeout: "15",
                        isDefault: false,
                    },
                ],
                failure_action: {
                    type: "HANGUP",
                    label: fullName,
                    value: "HANGUP",
                    enabled: true,
                    personal: true,
                    type_label: "Hangup",
                    value_label: "Select",
                },
            },
            outgoing_calls: {
                region: "",
                enabled: false,
                ring_out: true,
                default_fax_id: "",
                default_text_id: "",
                default_caller_id: null,
            },
        };
    }
    static async generateDefaultGeneralSetting(
        getCountryInfo: any,
        fullName: string,
        user_uuid: string,
        extension: string | null = null,
        user: any = null,
    ) {
        const fallbackTimezone = "America/Adak";
        let timezoneValue = fallbackTimezone;
        const countryCode = String(getCountryInfo?.alpha2code ?? "").trim().toUpperCase();

        if (countryCode) {
            const countryTimezone = String(moment.tz.zonesForCountry(countryCode)?.[0] ?? "").trim();
            if (countryTimezone) {
                timezoneValue = countryTimezone;
            }
        }

        return {
            role: {
                label: user?.role,
                value: user?.role_uuid,
            },
            group: {
                label: "",
                value: "",
            },
            recording: {
                on_demand: {
                    enabled: false,
                    recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                    recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                },
                automatic: {
                    enabled: false,
                    label: "All",
                    value: "all",
                    recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                },
            },
            operational_hours: {
                regional: {
                    country: {
                        name: getCountryInfo?.countryname,
                        label: getCountryInfo?.countryname,
                        value: getCountryInfo?.countryname,
                    },
                    timezone: {
                        label: timezoneValue,
                        value: timezoneValue,
                    },
                    country_code: {
                        name: getCountryInfo?.countryname,
                        label: `${getCountryInfo?.countryname} (+${getCountryInfo?.countryprefix})`,
                        value: getCountryInfo?.alpha2code,
                    },
                    time_format: 12,
                },
                type: "24_hours",
                value: {
                    monday: {
                        open: true,
                        start: "10:00",
                        end: "23:00",
                        is_checked: false,
                    },
                    tuesday: {
                        open: true,
                        start: "10:00",
                        end: "23:00",
                        is_checked: false,
                    },
                    wednesday: {
                        open: true,
                        start: "10:00",
                        end: "23:00",
                        is_checked: false,
                    },
                    thursday: {
                        open: true,
                        start: "10:00",
                        end: "23:00",
                        is_checked: false,
                    },
                    friday: {
                        open: true,
                        start: "10:00",
                        end: "23:00",
                        is_checked: false,
                    },
                    saturday: {
                        open: false,
                        start: "",
                        end: "",
                        is_checked: false,
                    },
                    sunday: {
                        open: false,
                        start: "",
                        end: "",
                        is_checked: false,
                    },
                },
                holidays: [],
                closed_hour_action: {
                    type: "VOICEMAIL",
                    label: fullName,
                    value: extension ?? null,
                    enabled: true,
                    personal: true,
                    type_label: "Send to Voicemail",
                    value_label: "Select",
                },
            },
            voicemail_pin: {
                users: [],
                value: "",
                voicemail_to_text: "NO",
            },
            display_number: {
                incoming: {
                    label: "Yes",
                    value: true,
                },
                masking: {
                    type: "N",
                    label: "None",
                    value: "",
                },
                show_number_if_blocked: "NO",
            },
        };
    }
    public static getPlanLabel(duration: number): string {
        const durationMap: Record<number, string> = {
            1: "MONTHLY",
            3: "QUARTERLY",
            6: "HALF-YEARLY",
            12: "YEARLY",
        };
        return durationMap[duration] || "UNKNOWN";
    }

    public static getPlanAiFreeMinutes(plan: any, planDuration: number): {
        ai_message_free_reply: number;
        ai_call_free_minutes: number;
        free_sms: number;
        free_mms: number;
    } {
        const multiplier = Number(planDuration) === 12 ? 12 : 1;
        const getAllowance = (value: unknown): number => {
            const allowance = Number(value ?? 0);
            return Number.isFinite(allowance) && allowance > 0 ? allowance * multiplier : 0;
        };

        return {
            ai_message_free_reply: getAllowance(plan?.ai_message_free_reply),
            ai_call_free_minutes: getAllowance(plan?.ai_call_free_minutes),
            free_sms: getAllowance(plan?.free_sms), // plan-sms-allowance
            free_mms: getAllowance(plan?.free_outbound_mms),
        };
    }

    public static async buyDidProcess(didIds: any, data: any) {
        let responseObj: any = {
            created_dids: [],
        };
        try {
            if (hasHtmlMarkup(data?.requestedData?.name)) {
                responseObj.success = false;
                responseObj.message = "DID name cannot contain HTML markup.";
                return responseObj;
            }

            for (const currentDidId of didIds) {
                // Check availability
                const findValue = await findDID(currentDidId);
                // Place order
                const orderValue = await placeDidOrder(findValue.id, findValue.sku);
                await sleep(1000);

                if (orderValue?.data?.id) {
                    const responseDidFilter = await callDidwwGetRequest(
                        `?filter[order.id]=${orderValue?.data?.id}`,
                    );

                    const didUniqueId = responseDidFilter?.data?.[0]?.id;
                    const didNumber = responseDidFilter?.data?.[0]?.attributes.number;

                    if (!didNumber) {
                        responseObj.success = false;
                        responseObj.message =
                            "We're unable to process the purchase for this DID number";
                        return responseObj;
                    }

                    // const addTrunkValue = await addTrunk(didUniqueId); //commented APR-P
                }

                // Create DIDNumber
                const didNumber = {
                    company_uuid: data?.company_uuid,
                    created_by: data?.user_uuid,
                    //did_number: `${CommonHelper.addPlusIfNotExist(findValue?.number)}`,
                    did_number: CommonHelper.sanitizePhoneNumber(
                        findValue?.number,
                        false,
                    ),
                    did_country: data?.requestedData.country,
                    did_city:
                        data?.requestedData?.did_city ??
                        data?.requestedData?.city ??
                        "",
                    did_state:
                        data?.requestedData?.did_state ??
                        data?.requestedData?.state ??
                        "",
                    did_name: data?.requestedData?.name ?? findValue?.number,
                    site_uuid: data?.requestedData?.site ?? "",
                    buy_date: formatDate(),
                    renewal_date: addDays(formatDate(), 30),
                    monthly_cost: 0.0,
                    setup_cost: 0.0,
                    did_type: getDidTypeRequestData(data?.requestedData?.did_type) ?? "L",
                    type: "P",
                    //  status: "N",
                };

                const createdDid: any = await DIDNumber.create(didNumber);
                responseObj.created_dids.push({
                    uuid: createdDid?.uuid ?? null,
                    did_number: createdDid?.did_number ?? null,
                });
                // successCount++;
            }
            responseObj.success = true;
            responseObj.message = "DID Number bought successfully!";
            return responseObj;
        } catch (error: any) {
            console.error("ERROR===========>", error);
            responseObj.success = false;
            responseObj.message = error?.message;
            return responseObj;
        }
    }

    // reservation quantity
    // data: [
    //   {
    //     reservation_id: null,
    //     available_did_id: '49483dbb-c61e-4293-a7db-c0c4eeb6f9cd',
    //     sku_id: '2fa25d53-a6f0-4d81-b1fc-5872a6384016',
    //     quantity: 1,
    //     provider: 'didww',
    //     did_number: null,
    //     setup_price: '0.00',
    //     monthly_price: '12.00',
    //     order_id: 255
    //   }
    // ]

    //into table
    public static async addDidNumber(
        datas: any,
        requestedData: any,
        userData: any,
    ) {
        let responseObj: any = {
            created_dids: [],
        };
        try {
            if (hasHtmlMarkup(requestedData?.name)) {
                responseObj.success = false;
                responseObj.message = "DID name cannot contain HTML markup.";
                return responseObj;
            }

            //Logger.info("DidwwControllerOwn", `addDidNumber: Starting to process ${datas} DID numbers for user ${userData?.uuid}`);
            for (const data of datas) {
                const rawDidNumber =
                    data?.provider != "didw" ? data?.didNumber : data?.did_number;
                const normalizedDidNumber =
                    CommonHelper.normalizePurchasedDidNumber(
                        rawDidNumber ?? data?.did_number,
                    ) ||
                    CommonHelper.addPlusIfNotExist(
                        String(rawDidNumber ?? data?.did_number ?? ""),
                    );
                const didUniqueId = data?.id;
                const orderId = data?.order_id; //temporary
                const country = data?.country; //temporary
                const countryISOCode = data?.countryISOCode; //temporary
                const state = data?.state; //temporary
                ///Logger.info("DidwwControllerOwn", `addDidNumber: Processing DID Number ${rawDidNumber} with Order ID ${orderId}`);


                responseObj.did_number = normalizedDidNumber;
                // Create DIDNumber
                const didNumber = {
                    company_uuid: userData?.company_uuid,
                    created_by: userData?.uuid,
                    //did_number: formatToE164(rawDidNumber, requestedData?.country_iso),
                    did_number: normalizedDidNumber,
                    did_country: country ?? requestedData?.country,
                    did_city: requestedData?.did_city ?? requestedData?.city ?? "",
                    did_state: state,
                    did_name: requestedData?.name ?? rawDidNumber,
                    site_uuid: requestedData?.site ?? "",
                    buy_date: formatDate(),
                    renewal_date: addDays(formatDate(), 30),
                    monthly_cost: requestedData?.amount,
                    setup_cost: 0.0,
                    did_type: getDidTypeRequestData(requestedData?.did_type) ?? "L",
                    type: "P",
                    // status: "N",
                    did_order_id: orderId,
                    package_uuid: requestedData?.package_uuid || null,
                    features: requestedData?.features,
                };

                const createdDid: any = await DIDNumber.create(didNumber);
                responseObj.created_dids.push({
                    uuid: createdDid?.uuid ?? null,
                    did_number: createdDid?.did_number ?? null,
                    did_order_id: createdDid?.did_order_id ?? null,
                });

                //add trunk
                const orderstatus = await callDidwwRequestWholeSaleApi(
                    `did/order/status`,
                    {
                        order_id: orderId,
                    },
                );
                if (orderstatus.status == 200) {
                    //add trunk
                    const didUniqueId = orderstatus?.data?.uuid; //uuid of did number table
                    if (didUniqueId) {
                        await addTrunkWholesale(didUniqueId);
                    }
                }
                // successCount++;
                Logger.info(
                    "DidwwControllerOwn",
                    `addDidNumber: Successfully bought DID Number ${rawDidNumber} with Order ID ${orderId}`,
                );
            }
            responseObj.success = true;
            responseObj.message = "DID Number bought successfully!";

            return responseObj;
        } catch (error: any) {
            //Logger.error("DidwwControllerOwn", `addDidNumber: Error occurred - ${error?.message}`);
            responseObj.success = false;
            responseObj.message = error?.message;
            return responseObj;
        }
    }

    public static async addCallBackDidNumber(
        data: any,
        requestedData: any,
        userData: any,
    ) {
        let responseObj: any = {};
        try {
            if (hasHtmlMarkup(requestedData?.name)) {
                responseObj.success = false;
                responseObj.message = "DID name cannot contain HTML markup.";
                return responseObj;
            }

            const rawDidNumber = data.did_number;
            const normalizedDidNumber =
                CommonHelper.normalizePurchasedDidNumber(rawDidNumber) ||
                CommonHelper.addPlusIfNotExist(String(rawDidNumber ?? ""));

            // Create DIDNumber
            const didNumber = {
                company_uuid: userData?.company_uuid,
                created_by: userData?.uuid,
                user_uuid: userData?.uuid,
                did_number: normalizedDidNumber,
                did_country: requestedData?.country,
                did_city: requestedData?.did_city ?? requestedData?.city ?? "",
                did_state: requestedData?.did_state ?? requestedData?.state ?? "",
                did_name: requestedData?.name ?? rawDidNumber,
                site_uuid: requestedData?.site ?? "",
                buy_date: formatDate(),
                renewal_date: addDays(formatDate(), 30),
                monthly_cost: 0.0,
                setup_cost: 0.0,
                did_type: getDidTypeRequestData(requestedData?.did_type) ?? "L",
                type: "P",
                // status: "N",
            };

            await DIDNumber.create(didNumber);
            // successCount++;

            responseObj.success = true;
            responseObj.message = "DID Number bought successfully!";
            return responseObj;
        } catch (error: any) {
            console.error("ERROR===========>", error);
            responseObj.success = false;
            responseObj.message = error?.message;
            return responseObj;
        }
    }

    public static async saveCard(
        userData: any,
        paymentMethodId: string,
        save: boolean = true,
        setAsDefault: boolean = false,
    ) {
        let responseObj: any = {
            success: false,
            message: "Something went wrong",
            customerId: null,
        };
        let customerIsNew = false;
        let customerId: any;

        const stripeDetails = await CommonHelper.getStripeDetails(
            userData?.company_uuid,
        );
        const stripe = new Stripe(stripeDetails.stripe_secret_key);

        if (!paymentMethodId) {
            responseObj.success = false;
            responseObj.message = "Please provide payment method ID";
            return responseObj;
        }

        // Get the payment method details
        let cardDetail = await stripe.paymentMethods.retrieve(paymentMethodId);

        const paymentCustomerToken = await Company.findOne({
            where: {
                uuid: userData?.company_uuid,
            },
        });
        if (!paymentCustomerToken?.stripe_token) {
            customerIsNew = true;

            // Create customer without source
            const customer = await stripe.customers.create({
                description: "Create customer for mcm",
                email: userData?.email,
                name: `${userData?.first_name} ${userData?.last_name}`,
            });

            customerId = customer.id;

            // Save customer ID to company
            await Company.update(
                {
                    stripe_token: customerId,
                },
                {
                    where: {
                        uuid: userData?.company_uuid,
                    },
                },
            );
        } else {
            customerId = paymentCustomerToken.stripe_token;
        }
        const attachedCustomerId = String(
            typeof cardDetail?.customer === "string"
                ? cardDetail.customer
                : cardDetail?.customer?.id ?? "",
        ).trim();

        if (attachedCustomerId) {
            if (attachedCustomerId !== String(customerId ?? "").trim()) {
                responseObj.success = false;
                responseObj.message = "This payment method is already attached to a different customer.";
                return responseObj;
            }
        } else {
            await stripe.paymentMethods.attach(paymentMethodId, {
                customer: customerId,
            });
            cardDetail = await stripe.paymentMethods.retrieve(paymentMethodId);
        }

        if (save === true) {
            // Encrypt card details
            const cardId = await CommonHelper.encrypt(cardDetail.id);
            const expMonth = await CommonHelper.encrypt(cardDetail.card?.exp_month);
            const expYear = await CommonHelper.encrypt(cardDetail.card?.exp_year);

            let card = await Card.findOne({
                where: {
                    card_id: cardId,
                },
            });

            if (!card) {
                card = await Card.create({
                    card_id: cardId,
                    user_uuid: userData.uuid,
                    company_uuid: userData?.company_uuid,
                    last4: cardDetail.card?.last4,
                    exp_month: expMonth,
                    exp_year: expYear,
                    brand: cardDetail.card?.brand,
                    is_primary: customerIsNew ? 1 : 0,
                    payment_method_id: paymentMethodId,
                });
            }

            if (customerIsNew === true || setAsDefault === true) {
                // Set as default payment method for future off-session payments.
                await stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethodId,
                    },
                });

                await Card.update(
                    {
                        is_primary: 0,
                    },
                    {
                        where: {
                            company_uuid: userData?.company_uuid,
                        },
                    },
                );

                await Card.update(
                    {
                        is_primary: 1,
                    },
                    {
                        where: {
                            card_id: cardId,
                            company_uuid: userData?.company_uuid,
                        },
                    },
                );
            }
        }
        responseObj.customer_id = customerId ?? null;
        responseObj.success = true;
        responseObj.message = "Card saved successfully.";
        return responseObj;
    }

    public static async advanceNumberFilter(num: string): Promise<string[]> {
        let formattedNum = num.replace("+", "");
        const userPrefix = "";

        if (userPrefix !== "") {
            if (formattedNum.charAt(0) === "0") {
                formattedNum = userPrefix + formattedNum;
            } else if (formattedNum.length <= 10) {
                formattedNum = userPrefix + formattedNum;
            }
        }

        const number = [];
        for (let i = formattedNum.length; i > 0; i--) {
            number.push(formattedNum.substring(0, i));
        }

        return number;
    }

    public static getDisabledModulesFromUpcoming(
        currentPlan: any,
        upcoming: any,
    ): Record<string, boolean> {
        const result: Record<string, boolean> = {};
        const upcomingModules = upcoming?.plan_features || {};

        const hasISShowFalse = (obj: any): boolean => {
            if (!obj || typeof obj !== "object") return false;

            if (obj.IS_SHOW === false) return true;

            for (const key in obj) {
                if (typeof obj[key] === "object" && hasISShowFalse(obj[key])) {
                    return true;
                }
            }

            return false;
        };

        for (const moduleKey in upcomingModules) {
            const upcomingModule = upcomingModules[moduleKey];
            if (hasISShowFalse(upcomingModule)) {
                result[moduleKey] = false;
            }
        }

        return result;
    }

    public static setIsShow(obj: any, value: boolean) {
        if (obj && typeof obj === "object") {
            for (const key in obj) {
                if (key === "IS_SHOW") {
                    obj[key] = value;
                } else if (typeof obj[key] === "object") {
                    this.setIsShow(obj[key], value);
                }
            }
        }
    }

    public static async profileAndRoleUpdates(req: any, user_uuid: string) {
        try {
            const requestUser = req.auth as IAuth;
            const requestBody = req?.body;

            const userDetail: any = await User.findOne({
                where: {
                    uuid: user_uuid,
                },
                attributes: ["first_name", "last_name", "email", "extension", "role_uuid"],
                include: [
                    {
                        model: Role,
                        as: "role_data",
                        required: false,
                        attributes: ["name"],
                    },
                    {
                        model: CustomRole,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name"],
                    },
                ],
                raw: true,
            });

            if (!userDetail) {
                return false;
            }

            const role_name = userDetail?.["custom_role_data.name"] || userDetail?.["role_data.name"] || null;
            const fullName = `${userDetail.first_name || ""} ${userDetail.last_name || ""}`.trim();
            const tenantProfilePayload = {
                user_uuid,
                first_name: userDetail.first_name,
                last_name: userDetail.last_name,
                role: role_name,
            };

            void TenantApiService.callTenantApi(
                requestUser?.db_name,
                "department/profile-update-call",
                "POST",
                tenantProfilePayload,
                req?.auth,
            ).catch((error: any) => {
                console.error("TenantApiService error occurred while updating profile:", error?.message || error);
            });

            const profileSyncPayload = {
                domain: requestUser?.domain,
                userID: user_uuid,
                name: fullName,
                email: userDetail?.email,
                extension: userDetail?.extension,
            };

            void Promise.allSettled([
                SocketApiService.callSocketApi("chat-update-user-data", "POST", profileSyncPayload),
                (async () => {
                    try {
                        await CalendarApiService.callCalendarApi(
                            "calendar/update-user-data",
                            "POST",
                            profileSyncPayload,
                            req?.auth,
                        );
                    } catch (error: any) {
                        console.error("CalendarApiService error occurred while updating profile:", error?.message || error);
                    }

                    return VideoApiService.callVideoApi(
                        "meeting/update-user-data",
                        "POST",
                        profileSyncPayload,
                        req?.auth,
                    );
                })(),
            ]).then((serviceSyncResults) => {
                const serviceNames = ["SocketApiService", "VideoApiService"];

                serviceSyncResults.forEach((result, index) => {
                    if (result.status === "rejected") {
                        console.error(`${serviceNames[index]} error occurred while updating profile:`, result.reason?.message || result.reason);
                    }
                });
            });

            if (requestBody?.settings?.role?.label || (requestBody?.role_uuid && Array.isArray(requestBody?.users))) {
                try {
                    const payload = {
                        socketId: [user_uuid],
                        emitter: "role-update",
                        data: {
                            user_uuid: user_uuid,
                            role: role_name,
                            message: `${fullName} your role has been updated to ${role_name}`,
                        },
                    };

                    await SocketApiService.callSocketApi("user/role-update", "POST", payload);
                } catch (error: any) {
                    console.error(`SocketApiService error occurred while updating role: ${error.message}`);
                }
            }

            // const queueDetail: any = await Queue.findAll({
            //     where: literal(
            //         `JSON_CONTAINS(members, '{"user_uuid": "${user_uuid}"}')`,
            //     ),
            //     attributes: ["uuid", "members", "manager"],
            // });

            // for (const queue of queueDetail) {
            //     // ---------- Update Manager ----------
            //     const managerObj: any = await this.safeParseJSON(queue.manager);

            //     if (managerObj?.user_uuid === user_uuid) {
            //         managerObj.label = fullName;
            //         managerObj.role = role_name;

            //         await Queue.update({
            //             manager: managerObj
            //         }, {
            //             where: {
            //                 uuid: queue.uuid
            //             }
            //         },);
            //     }

            //     // ---------- Update Members ----------
            //     let queueMembers: any[] = await this.safeParseJSON(queue.members);
            //     if (!Array.isArray(queueMembers)) continue;

            //     let updated = false;

            //     // Update matching user
            //     queueMembers = queueMembers.map((member) => {
            //         if (member?.user_uuid === user_uuid) {
            //             updated = true;
            //             return {
            //                 ...member,
            //                 label: fullName,
            //                 role: role_name,
            //             };
            //         }
            //         return member;
            //     });

            //     queueMembers = queueMembers.filter(
            //         (member, index, self) =>
            //             index === self.findIndex((m) => m.user_uuid === member.user_uuid),
            //     );

            //     if (updated) {
            //         await Queue.update({
            //             members: queueMembers
            //         }, {
            //             where: {
            //                 uuid: queue.uuid
            //             }
            //         },);
            //     }
            // }

            return true;
        } catch (error: any) {
            throw new Error(error?.message);
        }
    }

    public static async cleanupDeletedUserReferences(
        user_uuid: string | string[],
        transaction: any = null,
    ) {
        try {
            const normalizedUserUuid = Array.isArray(user_uuid)
                ? user_uuid[0]
                : user_uuid;
            if (!normalizedUserUuid) return false;

            const txOptions = transaction
                ? {
                    transaction,
                }
                : {};

            const agents: any[] = await QueueAgentModel.find({
                $or: [
                    {
                        "user_detail.user_uuid": normalizedUserUuid,
                    },
                    {
                        user_detail: {
                            $type: "string",
                            $regex: normalizedUserUuid,
                        },
                    },
                ],
            })
                .select("_id")
                .lean();

            for (const agent of agents) {
                if (!agent?._id) continue;

                await QueueAgentModel.updateOne(
                    {
                        _id: agent._id,
                    },
                    {
                        $set: {
                            user_detail: null,
                            status: "Logged Out",
                            state: "Idle",
                        },
                    },
                );
            }

            const queues: any[] = await QueueModel.find({
                $or: [
                    { "members.user_uuid": normalizedUserUuid },
                    { "manager.user_uuid": normalizedUserUuid },
                    {
                        members: {
                            $type: "string",
                            $regex: normalizedUserUuid,
                        },
                    },
                    {
                        manager: {
                            $type: "string",
                            $regex: normalizedUserUuid,
                        },
                    },
                ],
            })
                .select("_id members manager")
                .lean();

            for (const queue of queues) {
                const updatePayload: any = {};

                const managerObj: any = await this.safeParseJSON(queue?.manager);
                if (managerObj?.user_uuid === normalizedUserUuid) {
                    updatePayload.manager = null;
                }

                let members: any[] = await this.safeParseJSON(queue?.members);
                if (!Array.isArray(members)) members = [];
                const filteredMembers = members.filter(
                    (member: any) => member?.user_uuid !== normalizedUserUuid,
                );

                if (filteredMembers.length !== members.length) {
                    updatePayload.members = filteredMembers;
                }

                if (Object.keys(updatePayload).length) {
                    await QueueModel.updateOne(
                        {
                            _id: queue._id,
                        },
                        {
                            $set: updatePayload,
                        },
                    );
                }
            }

            return true;
        } catch (error: any) {
            throw new Error(error?.message);
        }
    }

    public static async getClientIp(req: any): Promise<string> {
        const cloudflareConnectingIp = req?.headers?.["cf-connecting-ip"];
        const xForwardedFor = req?.headers?.["x-forwarded-for"];
        let ip = "";

        if (typeof cloudflareConnectingIp === "string") {
            ip = cloudflareConnectingIp;
        } else if (Array.isArray(cloudflareConnectingIp)) {
            ip = cloudflareConnectingIp[0];
        } else if (typeof xForwardedFor === "string") {
            ip = xForwardedFor.split(",")[0];
        } else if (Array.isArray(xForwardedFor)) {
            ip = xForwardedFor[0];
        } else {
            ip = req?.socket?.remoteAddress ?? "";
        }

        /* Remove IPv6 prefix if present */
        ip = ip.trim().replace(/^::ffff:/, "");
        if (ip === "::1") {
            ip = "127.0.0.1";
        }
        return ip;
    }

    public static async getClientIpGeolocation(req: any, clientIp?: string | null): Promise<string | null> {
        const resolvedClientIp = String(clientIp ?? await this.getClientIp(req)).trim();
        if (!resolvedClientIp) {
            return null;
        }

        const getHeader = (name: string): string => {
            const value = req?.headers?.[name];
            return String(Array.isArray(value) ? value[0] : value ?? "").trim();
        };

        const countryCode = getHeader("cf-ipcountry").toUpperCase();
        if (countryCode === "T1") {
            return "Tor network";
        }

        if (/^[A-Z]{2}$/.test(countryCode) && countryCode !== "XX") {
            try {
                const displayNames = new (Intl as any).DisplayNames(["en"], { type: "region" });
                return displayNames.of(countryCode) || countryCode;
            } catch (_error) {
                return countryCode;
            }
        }

        let ipGeolocation: any = null;
        try {
            const geoip = require("geoip-lite");
            ipGeolocation = geoip.lookup(resolvedClientIp);
        } catch (_error) {
            ipGeolocation = null;
        }

        const lookupCountryCode = String(ipGeolocation?.country || "").trim().toUpperCase();

        if (/^[A-Z]{2}$/.test(lookupCountryCode) && lookupCountryCode !== "XX") {
            try {
                const displayNames = new (Intl as any).DisplayNames(["en"], { type: "region" });
                return displayNames.of(lookupCountryCode) || lookupCountryCode;
            } catch (_error) {
                return lookupCountryCode;
            }
        }

        return null;
    }

    public static async saveMeetingDetail(requestedData: any, req: any) {
        let returnResponse: object;
        try {
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/save",
                "POST",
                requestedData,
                req,
            );

            returnResponse = videoApiResponse?.data;

            // let videoPayloadResponse = videoApiResponse?.data?.data?.result ?? null;

            // const CrmApiResponse = await CRMApiService.callCRMApi(
            //     "get-all-tokens",
            //     "POST",
            //     {},
            //     req,
            // );

            // let CrmApiResponseData = Array.isArray(CrmApiResponse?.data?.data?.result)
            //     ? CrmApiResponse?.data?.data?.result
            //     : [];

            // const tokenMap = CrmApiResponseData.reduce((acc: any, item: any) => {
            //     acc[item.type] = item.accessToken;
            //     return acc;
            // }, {});

            // if (videoPayloadResponse) {
            //     let calendarEventPayload = {
            //         // hubspotAccessToken: (tokenMap?.HUBSPOT) ? tokenMap?.HUBSPOT : null,
            //         // zohoAccessToken: (tokenMap?.ZOHO) ? tokenMap?.ZOHO : null,
            //         // pipedriveAccessToken: (tokenMap?.pipedriveAccessToken) ? tokenMap?.ZOHO : null,
            //         googleAccessToken: videoPayloadResponse?.googleAccessToken,
            //         googleCalendarId: videoPayloadResponse?.googleCalendarId,
            //         outlookCalendarId: videoPayloadResponse?.outlookCalendarId,
            //         googleEventId: videoPayloadResponse?.googleEventId,
            //         outlookEventId: videoPayloadResponse?.outlookEventId,
            //         name: videoPayloadResponse?.name,
            //         startTime: videoPayloadResponse?.startUtc,
            //         endTime: videoPayloadResponse?.endUtc,
            //         timezone: videoPayloadResponse?.timezone,
            //         hostName: videoPayloadResponse?.hostName,
            //         members: requestedData?.members,
            //         origin: requestedData?.origin,
            //     };

            //     let calendarEventUrl = requestedData?.meetingId
            //         ? "calendar/event/update"
            //         : "calendar/event/create";

            //     let calendarApiResponse: any;
            //     try {
            //         calendarApiResponse = await CalendarApiService.callCalendarApi(
            //             calendarEventUrl,
            //             "POST",
            //             calendarEventPayload,
            //             req,
            //         );
            //     } catch (calendarError: any) {
            //         const calendarErrorMessage = String(
            //             calendarError?.message ?? "",
            //         ).toLowerCase();
            //         const isInvalidGrantError =
            //             calendarErrorMessage.includes("invalid_grant") ||
            //             calendarErrorMessage.includes("invalid grant");

            //         // Token revocation/expiry should not block meeting save.
            //         if (isInvalidGrantError) {
            //             console.warn(
            //                 `saveMeetingDetail: skipping calendar sync due to OAuth grant error for company ${req?.company_uuid ?? "N/A"} - ${calendarError?.message}`,
            //             );
            //             return returnResponse;
            //         }

            //         throw calendarError;
            //     }

            //     let calendarPayloadResponse =
            //         calendarApiResponse?.data?.data?.result ?? null;

            //     if (calendarPayloadResponse) {
            //         requestedData.meetingId = requestedData?.meetingId
            //             ? requestedData?.meetingId
            //             : videoPayloadResponse?.meetingId;
            //         requestedData.googleCalendarId =
            //             calendarPayloadResponse?.googleCalendarId ??
            //             calendarEventPayload?.googleCalendarId;
            //         requestedData.googleEventId = calendarPayloadResponse?.googleEventId;
            //         requestedData.outlookCalendarId =
            //             calendarPayloadResponse?.outlookCalendarId ??
            //             calendarEventPayload?.outlookCalendarId;
            //         requestedData.outlookEventId =
            //             calendarPayloadResponse?.outlookEventId;
            //         requestedData.hubspotEventId =
            //             calendarPayloadResponse?.hubspotEventId;
            //         requestedData.zohoEventId = String(
            //             calendarPayloadResponse?.zohoEventId,
            //         );

            //         await VideoApiService.callVideoApi(
            //             "meeting/save",
            //             "POST",
            //             requestedData,
            //             req,
            //         );
            //     }
            // }

            return returnResponse;
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public static safeParseJSON<T = any>(data: any, fallback: T = {} as T): T {
        if (typeof data === "string") {
            try {
                return JSON.parse(data);
            } catch (err) {
                console.error("Invalid JSON string:", err);
                return fallback;
            }
        }
        return data;
    }

    public static async costCalculator(
        uuid: string,
        lines: number,
        plan_duration: number = 1,
    ) {
        const plan: any = await Plan.findOne({
            where: {
                uuid,
            },
        });
        if (plan) {
            const plan_label = getPlanLabel(Number(plan_duration));
            let costAmount: any;
            for (let cost of plan?.cost) {
                if (plan_label == cost?.type) {
                    costAmount = await CommonHelper.getPlanCost(cost);
                }
            }
            return costAmount;
        }
        throw new ThrowException(
            `Error in creating user (DB).`,
            "FileNotFoundError",
        );
    }

    public static async planPricing(
        uuid: string,
        lines: number,
        plan_duration: number = 1,
        actionType: string = "",
    ) {
        const plan: any = await Plan.findOne({
            where: {
                uuid,
            },
        });
        if (plan) {
            const plan_label = getPlanLabel(Number(plan_duration));
            let planPricing: any;
            for (let cost of plan?.cost) {
                if (plan_label == cost?.type) {
                    planPricing = {
                        plan_uuid: plan?.uuid,
                        plan_name: plan?.plan_name,
                        type: cost?.type,
                        discount: cost?.discount as Number,
                        discount_price: cost?.discount_price as Number,
                        original_price: cost?.original_price as Number,
                        discount_enabled:
                            cost?.discount_enabled === true &&
                                (actionType === "SIGNUP" ||
                                    actionType === "PLAN_UPGRADE" ||
                                    actionType === "TRIAL_PLAN_UPGRADE")
                                ? cost?.discount_enabled
                                : false,
                    };
                }
            }
            return planPricing;
        }
        throw new ThrowException(
            `Error in creating user (DB).`,
            "FileNotFoundError",
        );
    }

    public static async releaseDidForwarding(db_name: string, did_number: string): Promise<boolean> {
        const transaction = await sequelize.transaction();

        try {
            const ivrs: string[] = [];

            const model: any = await DIDNumber.findOne({
                where: {
                    did_number,
                },
                transaction,
            });

            if (!model) {
                throw new Error("DID number not found");
            }

            /* --------- Parse forwarding & collect IVRs --------- */
            if (model.forward_call_actions && isValidJson(model.forward_call_actions)) {
                const { call_handling } = JSON.parse(model.forward_call_actions);

                if (call_handling?.business_hours?.type === "IVR" && call_handling.business_hours.value) {
                    ivrs.push(call_handling.business_hours.value);
                }

                if (call_handling?.closed_hours?.type === "IVR" && call_handling.closed_hours.value) {
                    ivrs.push(call_handling.closed_hours.value);
                }
            }

            /* --------- Soft delete DID & clear forwarding --------- */
            model.forward_call_actions = null;
            model.site_uuid = null;
            model.user_uuid = null;
            model.deleted_at = new Date();

            await model.save({
                transaction,
            });

            /* --------- Release IVRs --------- */
            if (ivrs.length) {
                await sequelize.query(
                    `UPDATE ${db_name}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`,
                    {
                        replacements: {
                            ivrs,
                        },
                        transaction,
                    },
                );
            }

            /* --------- Update User --------- */
            const user: any = await User.findOne({
                where: {
                    uuid: model.user_uuid,
                },
                transaction,
            });

            if (user) {
                const callForwarding: any = user.call_forwarding ?? {};
                callForwarding.outgoing_calls = { ...(callForwarding.outgoing_calls ?? {}), default_caller_id: "" };

                await User.update(
                    {
                        caller_id: null,
                        call_forwarding: callForwarding,
                    },
                    {
                        where: {
                            uuid: user.uuid,
                        },
                        transaction
                    },
                );
            }

            await transaction.commit();
            return true;
        } catch (error) {
            await transaction.rollback();
            console.error("releaseDidForwarding error:", error);
            throw error;
        }
    }

    public static async generateRandomExtension(
        company_uuid: string,
        campaignId: any = null,
    ): Promise<string> {
        if (campaignId) {
            const existing = await QueueModel.findOne({
                where: {
                    company_uuid,
                    campaign_uuid: campaignId,
                },
            });

            if (existing) {
                return existing.extension;
            }
        }

        const min = 1000;
        const max = 9999;

        const allExtensions = Array.from(
            {
                length: max - min + 1,
            },
            (_, i) => (min + i).toString(),
        );

        this.shuffle(allExtensions);

        for (let extension of allExtensions) {
            const existsAnywhere = await QueueModel.findOne({
                where: {
                    company_uuid,
                    extension,
                },
            });

            if (!existsAnywhere) {
                return extension;
            }
        }

        throw new Error("No available extension numbers.");
    }

    public static async calculateRemainingAndPlanDays(
        plan_expiration_date: any,
        plan_duration: number,
    ): Promise<{
        remainingDays: number;
        planDays: number;
    }> {

        const start = moment().startOf("day");
        const end = moment(plan_expiration_date, "YYYY-MM-DD").startOf("day");

        if (end.isSameOrBefore(start)) {
            return {
                remainingDays: 0,
                planDays: plan_duration * 30,
            };
        }

        // Full calendar months difference
        const fullMonths = end.diff(start, "months");

        // Move start forward by full months
        const monthAdjustedStart = start.clone().add(fullMonths, "months");

        // Remaining days after full months
        const remainingCalendarDays = end.diff(monthAdjustedStart, "days");

        // Business rule: every month = 30 days

        // const remainingDaysTest = ((fullMonths * 30) + remainingCalendarDays) > 0 ? (fullMonths * 30) + remainingCalendarDays : 29;
        // const remainingDays = (fullMonths * 30) + remainingCalendarDays;
        const remainingDays =
            fullMonths * 30 + remainingCalendarDays > 0
                ? fullMonths * 30 + remainingCalendarDays
                : 1;

        const planDays = plan_duration * 30;

        return {
            remainingDays,
            planDays,
        };
    }

    public static async getCalculatedTaxDetail(
        tax_calculation_id: string,
        actual_cost: number,
        licenses: number,
        company_uuid: string | null = null,
        ignore_error: boolean = false,
        website_uuid: string | null = null,
    ): Promise<any> {
        try {
            const stripeDetails = await CommonHelper.getStripeDetails(
                company_uuid,
                website_uuid,
            );
            const stripeSecretKey = String(
                stripeDetails?.stripe_secret_key ?? "",
            ).trim();
            if (!stripeSecretKey) {
                throw new Error(
                    "Stripe secret key not configured for provided company_uuid/website_uuid.",
                );
            }
            const stripe = new Stripe(stripeSecretKey);
            const toMoney = (value: number) => Number(value.toFixed(2));

            if (!tax_calculation_id) return {};

            const taxCalculation =
                await stripe.tax.calculations.retrieve(tax_calculation_id);
            const tax_address = taxCalculation.customer_details?.address;

            let total_cost_without_tax = Number(actual_cost * licenses);

            let total_cost: number = Number(
                (
                    total_cost_without_tax +
                    taxCalculation.tax_amount_exclusive / 100
                ).toFixed(2),
            );

            let tax_per_license = Number(
                (taxCalculation.tax_amount_exclusive / 100 / licenses).toFixed(2),
            );

            const taxResponse: any = {
                plan_cost: toMoney(actual_cost),
                sub_total: toMoney(
                    (taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                    100,
                ),
                tax_amount: toMoney(taxCalculation.tax_amount_exclusive / 100),
                total_amount: toMoney(taxCalculation.amount_total / 100),
                licenses: licenses,
                tax_percentage: toMoney(
                    (taxCalculation.tax_amount_exclusive /
                        (taxCalculation.amount_total -
                            taxCalculation.tax_amount_exclusive)) *
                    100,
                ),
                tax_per_license: toMoney(tax_per_license),
                currency: taxCalculation.currency,
                tax_calculation_id: taxCalculation.id,
                tax_location: {
                    country: tax_address?.country || "",
                    state: tax_address?.state || "",
                    postal_code: tax_address?.postal_code || "",
                    city: tax_address?.city || "",
                    line1: tax_address?.line1 || "",
                },
            };

            if (total_cost !== taxResponse.total_amount && ignore_error === false) {
                throw new Error("Amount does not match!");
            }

            return {
                total_cost,
                taxResponse,
            };
        } catch (error: any) {
            throw new Error(error?.message);
        }
    }

    public static async calculatePlanTax(
        plan_uuid: string,
        company_uuid: string | null = null,
        licenses: number,
        plan_duration: number,
        line1: string,
        country: string,
        city: string,
        state: string,
        postal_code: string,
        cost: any = null,
        type: any = null,
        website_uuid: string | null = null,
    ): Promise<any> {
        try {
            const normalizedCompanyUuid = String(company_uuid ?? "").trim();
            const normalizedWebsiteUuid = String(website_uuid ?? "").trim();

            let plan_cost_obj: any = null;
            let plan_cost: number | null = null;
            let full_plan_cost_before_proration: any = null;
            let getCompanyDetail: any = null;

            if (cost) {
                plan_cost_obj = cost;
            } // Prioritizing coming cost obj from function call

            if (normalizedCompanyUuid) {
                getCompanyDetail = await Company.findOne({
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                });

                if (!getCompanyDetail) {
                    throw new Error("Company not found");
                }

                if (!plan_uuid) plan_uuid = getCompanyDetail.plan_uuid;
                plan_duration = Number(getCompanyDetail.plan_duration);

                if (!Number.isFinite(plan_duration) || plan_duration <= 0) {
                    throw new Error("Invalid plan_duration");
                }

                line1 = getCompanyDetail.address;
                country = getCompanyDetail.country;
                city = getCompanyDetail.city;
                state = getCompanyDetail.state;
                postal_code = getCompanyDetail.postal_code;
            }

            if (type === null || type === undefined || type === "") {
                // Handling PRORATED cost (No type function calling)

                if (!normalizedCompanyUuid) {
                    throw new Error("company_uuid is required for prorated calculation");
                }

                if (!getCompanyDetail.purchase_plan_detail) {
                    throw new Error("Missing purchase_plan_detail");
                }

                plan_cost_obj =
                    typeof getCompanyDetail.purchase_plan_detail === "string"
                        ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                        : getCompanyDetail.purchase_plan_detail;
                full_plan_cost_before_proration =
                    await CommonHelper.getPlanCost(plan_cost_obj);

                const { remainingDays, planDays } =
                    await CommonHelper.calculateRemainingAndPlanDays(
                        getCompanyDetail.plan_expiration_date,
                        plan_duration,
                    ); // Calculating remaining days
                plan_cost = await CommonHelper.calculateDeductCost(
                    full_plan_cost_before_proration,
                    planDays,
                    remainingDays,
                ); // calculating Prorated cost
            } else if (type) {
                // PLAN_UPGRADE | TRIAL_PLAN_UPGRADE | SIGNUP | RENEWAL
                const allowedTypes = [
                    "SIGNUP",
                    "PLAN_UPGRADE",
                    "TRIAL_PLAN_UPGRADE",
                    "RENEWAL",
                ];

                if (!allowedTypes.includes(type)) {
                    throw new Error(`Invalid plan type: ${type}`);
                }

                plan_cost_obj = await CommonHelper.planPricing(
                    plan_uuid,
                    licenses,
                    plan_duration,
                    type,
                );
                plan_cost = await CommonHelper.getPlanCost(plan_cost_obj);
            }

            if (plan_cost === null || !Number.isFinite(plan_cost)) {
                throw new Error("Invalid plan_cost calculated");
            }

            if (!Number.isInteger(licenses) || licenses <= 0) {
                throw new Error("Invalid licenses count");
            }

            const total_cost = plan_cost * licenses;

            // Error handling
            if (!Number.isFinite(total_cost)) {
                throw new Error("Invalid total_cost");
            }
            if (!plan_cost_obj) {
                throw new Error("plan_cost_obj not resolved");
            }

            const stripeDetails = await CommonHelper.getStripeDetails(
                normalizedCompanyUuid || null,
                normalizedWebsiteUuid || null,
            );
            const stripeSecretKey = String(
                stripeDetails?.stripe_secret_key ?? "",
            ).trim();
            if (!stripeSecretKey) {
                throw new Error(
                    "Stripe secret key not configured for provided company_uuid/website_uuid.",
                );
            }
            const stripe = new Stripe(stripeSecretKey);

            const taxCalculation = await stripe.tax.calculations.create({
                currency: "usd",
                customer_details: {
                    address: {
                        line1,
                        city,
                        state,
                        postal_code,
                        country,
                    },
                    address_source: "billing",
                },
                line_items: [
                    {
                        amount: Math.round(total_cost * 100), // Stripe-safe
                        reference: "plan_purchase",
                    },
                ],
            });

            return {
                plan_cost: full_plan_cost_before_proration ?? plan_cost,
                per_license_cost: Number(
                    (taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                    100 /
                    licenses,
                ).toFixed(2),
                licenses,
                sub_total: Number(
                    (taxCalculation.amount_total - taxCalculation.tax_amount_exclusive) /
                    100,
                ).toFixed(2),
                tax_amount: Number(taxCalculation.tax_amount_exclusive / 100).toFixed(
                    2,
                ),
                tax_percentage: (
                    (taxCalculation.tax_amount_exclusive /
                        (taxCalculation.amount_total -
                            taxCalculation.tax_amount_exclusive)) *
                    100
                ).toFixed(2),
                total_amount: Number(taxCalculation.amount_total / 100).toFixed(2),
                currency: taxCalculation.currency,
                tax_calculation_id: taxCalculation.id,
                tax_location: {
                    country,
                    state,
                    postal_code,
                    city,
                    line1,
                },
                discount_applied: Boolean(plan_cost_obj?.discount_enabled),
                discount_amount: plan_cost_obj?.discount_enabled
                    ? Math.max(
                        0,
                        plan_cost_obj.original_price * licenses - total_cost,
                    ).toFixed(2)
                    : "0.00",
                total_cost: Number(Number(total_cost || 0).toFixed(2)),
            };
        } catch (error: any) {
            const errorMessage = String(error?.message ?? "");
            console.error(
                "CommonHelper.ts ~ calculatePlanTax ~ Tax error =====> ",
                errorMessage,
            );

            const passthroughErrors = [
                "Either company_uuid or website_uuid is required.",
                "company_uuid is required for prorated calculation",
                "Company not found",
                "Invalid plan_duration",
                "Missing purchase_plan_detail",
                "Invalid plan_cost calculated",
                "Invalid licenses count",
                "Invalid total_cost",
                "plan_cost_obj not resolved",
                "Stripe secret key not configured for provided company_uuid/website_uuid.",
            ];

            /* Until 11 Sep 2026 this block was empty and every failure below -
               a bad Stripe key, a broken plan row, a provider outage - was
               reported as an address problem, which a corrected address can
               never fix. Configuration errors are passed through as they are;
               an address complaint from the tax provider keeps the address
               wording; anything else says what it was. */
            if (
                passthroughErrors.includes(errorMessage) ||
                errorMessage.startsWith("Invalid plan type:")
            ) {
                throw error;
            }
            if (/address|postal|zip|state|city|country|line1/i.test(errorMessage)) {
                throw new Error(
                    "Invalid address details. Please check your state, city, and ZIP code.",
                );
            }
            throw new Error(
                `We could not work out the tax for this order (${errorMessage || "tax provider error"}). Nothing was charged; please try again.`,
            );
        }
    }

    public static async getPlanCost(plan_cost_obj: any): Promise<any> {
        try {
            plan_cost_obj =
                plan_cost_obj?.discount_enabled === true
                    ? plan_cost_obj?.discount_price
                    : plan_cost_obj?.original_price;
            return plan_cost_obj;
        } catch (error: any) {
            throw new Error(error?.message);
        }
    }

    private static shuffle(array: string[]) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
    }

    static ucwords(str: string) {
        return str.replace(/\b\w/g, (char) => char.toUpperCase());
    }

    static async generateUUID() {
        const randomBytes = crypto.randomBytes(16);
        randomBytes[6] = (randomBytes[6] & 0x0f) | 0x40;
        randomBytes[8] = (randomBytes[8] & 0x3f) | 0x80;

        return randomBytes.toString("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
    }

    static async buildSearch(search: string, fields: string[]) {
        return {
            [Op.or]: fields.map((field) => ({
                [field]: {
                    [Op.like]: `%${search}%`,
                },
            })),
        };
    }

    static async sendAddFundNotification(userData: any, request: any, totalAmount: number, previousAmount: number) {
        const { dateTime, timezone, year } = await CommonHelper.getNotificationDateContext(userData);

        let notificationPayloadData: any = {
            type: "add_fund",
            email_notification: {
                subject: `You've Successfully Added Funds to Your Wallet`,
                body: "ADD_FUND_NOTIFICATION",
                template: true,
                data: {
                    name: `${userData.first_name} ${userData.last_name}`,
                    chargeAmount: request.charge_amount,
                    totalAmount: totalAmount,
                    previousAmount: previousAmount,
                    mode: request?.mode ?? null,
                    reference_id: request?.reference_id ?? null,
                    dateTime,
                    timezone,
                    year,
                },
            },
            // socket_notification: {
            //   data: {
            //     name: `${userData.first_name} ${userData.last_name}`,
            //     current_date: moment().format("YYYY-MM-DD"),
            //   }
            // },
            sms_notification: null,
        };

        //await SmsController.sendNotification(notificationPayloadData, userData?.email, response);

        try {
            const { SmsController } = await import("../controllers/SmsController");
            SmsController.sendNotification(
                notificationPayloadData,
                userData?.email,
                null,
                null,
                userData?.company_uuid ?? null,
            ).catch((err) => {
                console.error("Background notification failed #addFundV2:", err);
            });
        } catch (error: any) {
            console.error("🚀 ~ CommonHelper ~ sendAddFundNotification ~ error:", error);
        }
    }

    public static async sendSecurityAlertNotification(
        alert: any,
        userUuid: string,
        options: {
            actionPath?: string;
            description?: string;
            isSendEmail?: boolean;
        } = {},
    ) {
        const normalizedUserUuid = String(userUuid ?? "").trim();
        if (!normalizedUserUuid) {
            throw new Error("userUuid is required to send security alert notification.");
        }

        const user: any = await User.findOne({
            attributes: [
                "uuid",
                "first_name",
                "last_name",
                "email",
                "company_uuid",
                "extension",
                "caller_id",
            ],
            where: {
                uuid: normalizedUserUuid,
            },
        });

        if (!user?.email) {
            throw new Error(`User email not found for user_uuid ${normalizedUserUuid}.`);
        }

        const title = alert?.title || "Security alert";
        const description =
            options.description ||
            alert?.summary ||
            "We detected unusual activity and want you to review your account.";
        const actionPath = options.actionPath || "/notifications";
        const baseUrl = user?.company_uuid
            ? String(await CommonHelper.getWebsiteUrl(user.company_uuid) || "").replace(/\/$/, "")
            : "";
        const actionUrl = `${baseUrl}${actionPath}`;
        const userName = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim() || "there";
        let socketDomain: string | null = null;
        if (baseUrl) {
            try {
                socketDomain = new URL(baseUrl).hostname;
            } catch {
                socketDomain = baseUrl;
            }
        }

        const notificationPayloadData: any = {
            type: "security_alert",
            isSendEmail: options.isSendEmail ?? true,
            email_notification: {
                subject: title,
                body: "SECURITY_ALERT_NOTIFICATION",
                template: true,
                data: {
                    subject: title,
                    body: description,
                    title,
                    description,
                    name: userName,
                    severity: alert?.severity || "SEV-3",
                    action_url: actionUrl,
                },
            },
            socket_notification: {
                data: {
                    domain: socketDomain,
                    extension: user?.extension,
                    type: "security_alert",
                    from: "INTERNAL",
                    didNumber: user?.caller_id,
                    severity: alert?.severity || "SEV-3",
                    title,
                    description,
                    time: new Date(),
                    actionPath,
                    alertUuid: alert?.uuid || null,
                    payload: alert,
                },
            },
            sms_notification: null,
        };

        const { SmsController } = await import("../controllers/SmsController");
        return SmsController.sendNotification(
            notificationPayloadData,
            user.email,
            null,
            null,
            user.company_uuid ?? null,
        );
    }

    private static async getNotificationDateContext(userData: any): Promise<{ dateTime: string; timezone: string; year: number; }> {
        const timezone = await CommonHelper.resolveNotificationTimezone(userData);
        const localizedNow = moment().tz(timezone);

        return {
            dateTime: localizedNow.format("YYYY-MM-DD hh:mm A"),
            timezone,
            year: localizedNow.year(),
        };
    }

    private static async resolveNotificationTimezone(userData: any): Promise<string> {
        const normalizedUserUuid = String(userData?.uuid ?? "").trim();
        if (normalizedUserUuid) {
            const user: any = await User.findOne({
                attributes: ["uuid", "site_uuid", "settings"],
                include: [
                    {
                        model: Site,
                        as: "site_detail",
                        required: false,
                        attributes: ["uuid", "timezone"],
                    },
                ],
                where: {
                    uuid: normalizedUserUuid,
                },
            });

            const siteTimezone = String(user?.site_detail?.timezone ?? "").trim();
            if (siteTimezone && moment.tz.zone(siteTimezone)) {
                return siteTimezone;
            }

            const settingsTimezone = CommonHelper.extractRegionalTimezoneFromSettings(user?.settings);
            if (settingsTimezone) {
                return settingsTimezone;
            }
        }

        const normalizedSiteUuid = String(userData?.site_uuid ?? "").trim();
        if (normalizedSiteUuid) {
            const site = await Site.findOne({
                attributes: ["uuid", "timezone"],
                where: {
                    uuid: normalizedSiteUuid,
                },
            });

            const siteTimezone = String(site?.timezone ?? "").trim();
            if (siteTimezone && moment.tz.zone(siteTimezone)) {
                return siteTimezone;
            }
        }

        const requestSettingsTimezone = CommonHelper.extractRegionalTimezoneFromSettings(userData?.settings);
        if (requestSettingsTimezone) {
            return requestSettingsTimezone;
        }

        return "UTC";
    }

    private static extractRegionalTimezoneFromSettings(settings: any): string | null {
        const timezoneValue = String(settings?.operational_hours?.regional?.timezone?.value ?? "").trim();

        if (timezoneValue && moment.tz.zone(timezoneValue)) {
            return timezoneValue;
        }

        return null;
    }

    static async createStripePaymentLink({ amount, email, metaData }: { amount: number; email: string; metaData: any; }): Promise<string | undefined | null> {
        const getWebsiteUrl = await CommonHelper.getWebsiteUrl(metaData?.company_uuid);
        const stripeDetails = await CommonHelper.getStripeDetails(metaData?.company_uuid);
        const normalizedAmount = Number(amount);
        if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
            throw new Error("Invalid plan amount. Please verify plan pricing configuration.");
        }
        const stripeSecretKey = String(stripeDetails?.stripe_secret_key ?? "").trim();
        if (!stripeSecretKey) {
            throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
        }
        const stripe = new Stripe(stripeSecretKey);

        const company = await Company.findOne({
            where: { uuid: metaData?.company_uuid },
            attributes: ["uuid", "stripe_token"],
        });

        let customerId = String(company?.stripe_token ?? "").trim();
        if (customerId) {
            try {
                const existingCustomer = await stripe.customers.retrieve(customerId);
                if ((existingCustomer as any)?.deleted) {
                    customerId = "";
                }
            } catch {
                customerId = "";
            }
        }

        if (!customerId) {
            const customer = await stripe.customers.create({
                email,
                metadata: {
                    company_uuid: String(metaData?.company_uuid ?? "").trim(),
                    user_uuid: String(metaData?.user_id ?? metaData?.user_uuid ?? "").trim(),
                },
            });
            customerId = String(customer?.id ?? "").trim();

            if (customerId && company?.uuid) {
                await Company.update(
                    { stripe_token: customerId },
                    { where: { uuid: company.uuid } },
                );
            }
        }

        const sessionPayload: Stripe.Checkout.SessionCreateParams = {
            mode: "payment",
            payment_method_types: ["card"],
            line_items: [
                {
                    price_data: {
                        currency: "USD",
                        product_data: {
                            name: "Company Subscription Activation",
                            description: "Complete your payment to activate your company account and start your subscription plan."
                        },
                        unit_amount: Math.round(normalizedAmount * 100),
                    },
                    quantity: 1,
                },
            ],
            success_url: `${getWebsiteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${getWebsiteUrl}/payment-cancel`,
            payment_intent_data: {
                metadata: {
                    ...metaData,
                },
            },
            saved_payment_method_options: {
                payment_method_save: "enabled",
            },
            metadata: {
                ...metaData
            },
        };

        if (customerId) {
            sessionPayload.customer = customerId;
        } else {
            sessionPayload.customer_email = email;
        }

        const session = await stripe.checkout.sessions.create(sessionPayload);

        return session.url;
    }

    static async createStripePaymentLinkOld({
        amount,
        userId,
        companyUuid,
        email,
    }: {
        amount: number;
        userId: string;
        companyUuid: string;
        email: string;
    }): Promise<string | undefined | null> {
        const getWebsiteUrl = await CommonHelper.getWebsiteUrl(companyUuid);
        const stripeDetails = await CommonHelper.getStripeDetails(companyUuid);
        const normalizedAmount = Number(amount);
        if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
            throw new Error("Invalid plan amount. Please verify plan pricing configuration.");
        }
        const stripeSecretKey = String(stripeDetails?.stripe_secret_key ?? "").trim();
        if (!stripeSecretKey) {
            throw new Error("Stripe secret key not configured for provided company_uuid/website_uuid.");
        }
        const stripe = new Stripe(stripeSecretKey);
        const session = await stripe.checkout.sessions.create({
            mode: "payment",
            payment_method_types: ["card"],
            customer_email: email,

            line_items: [
                {
                    price_data: {
                        currency: "USD",
                        product_data: {
                            name: "Company Activation Fee",
                        },
                        unit_amount: Math.round(normalizedAmount * 100),
                    },
                    quantity: 1,
                },
            ],

            success_url: `${getWebsiteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${getWebsiteUrl}/payment-cancel`,

            metadata: {
                user_id: userId,
                purpose: "company_activation",
            },
        });

        return session.url;
    }

    public static async getMonthlyProratedCost(monthlyCost: number): Promise<IMonthlyProratedCost> {
        const currentDate = moment();
        const endOfMonth = currentDate.clone().endOf('month');
        const endOfMonthDate = endOfMonth.format('YYYY-MM-DD');
        const totalDaysInMonth = endOfMonth.date();
        const remainingDays = endOfMonth.diff(currentDate, 'days') + 1;
        const perDayCost = monthlyCost / totalDaysInMonth;
        let proratedCost = parseFloat((perDayCost * remainingDays).toFixed(2));
        if (proratedCost < 0.50) { proratedCost = 0.51; }
        const proratedCostInCents = Math.round(proratedCost * 100);

        return { monthlyCost, endOfMonthDate, totalDaysInMonth, perDayCost, remainingDays, proratedCost, proratedCostInCents };
    }
}
