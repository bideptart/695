import { Request, Response } from "express";
import { getMetaConfig, MetaChannel, MetaRuntimeConfig } from "../config/metaConfig";
import { MetaService } from "../services/MetaService";
import {
    MetaIntegrationResource,
    MetaOnboardingService,
} from "../services/MetaOnboardingService";
import OmaniChannel from "../models/OmniChannel";
import { IRequest } from "../interfaces/IRequest";
import BaseController from "./BaseController";
import CommonHelper from "../helpers/CommonHelper";
import User from "../models/User";
import Company from "../models/Company";
import { Op } from "sequelize";

type MetaControllerError = Error & {
    status?: number;
};

type SendInstagramMessageBody = {
    accessToken?: string;
    integrationId?: string;
    instagramId?: string;
    message?: string;
    recipientId?: string;
    systemUserToken?: string;
    tag?: string;
    tenantId?: string;
};

type OmniChannelMember = {
    email: string;
    domain: string;
    fullName: string;
    userUuid: string;
    extension: string;
    companyUuid: string;
};

export default class MetaController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

    private static readonly FACEBOOK_CALLBACK_PATH = "/omni-channel-connect";

    private static createError(
        message: string,
        status: number
    ): MetaControllerError {
        const error = new Error(message) as MetaControllerError;
        error.status = status;
        return error;
    }

    private static sendMetaError(res: Response, error: any, fallbackMessage: string) {
        const metaError = error?.response?.data?.error ?? error?.response?.data ?? error?.data;
        const message = metaError?.message ?? error?.message ?? fallbackMessage;

        console.error(
            "[MetaController] Meta error:",
            MetaController.redactForLog({ message, error: metaError })
        );

        return res.status(error?.response?.status ?? error?.status ?? 500).json({
            success: false,
            message,
            error: metaError ?? { message },
        });
    }

    private static redactForLog(value: unknown, key = ""): unknown {
        if (/(access[_-]?token|token|secret|authorization|password|pin)/i.test(key)) {
            return "[REDACTED]";
        }
        if (Array.isArray(value)) {
            return value.map((item) => MetaController.redactForLog(item));
        }
        if (value && typeof value === "object") {
            return Object.fromEntries(
                Object.entries(value).map(([entryKey, entryValue]) => [
                    entryKey,
                    MetaController.redactForLog(entryValue, entryKey),
                ])
            );
        }
        return value;
    }

    private static normalizeAccessToken(value: unknown) {
        if (typeof value !== "string") return "";
        const normalized = value.trim().replace(/^Bearer\s+/i, "").trim();
        if (
            !normalized ||
            normalized.toLowerCase() === "undefined" ||
            normalized.toLowerCase() === "null"
        ) {
            return "";
        }
        return normalized;
    }

    private static normalizeChannel(value: unknown): MetaChannel {
        const channel =
            typeof value === "string" ? value.trim().toLowerCase() : "whatsapp";
        if (
            channel !== "instagram" &&
            channel !== "messenger" &&
            channel !== "whatsapp"
        ) {
            throw MetaController.createError(
                "channel must be one of instagram, messenger, or whatsapp",
                422
            );
        }
        return channel;
    }

    private static normalizeNonEmptyString(value: unknown, maxLength?: number) {
        if (typeof value !== "string") return null;
        const normalized = value.trim();
        if (!normalized) return null;
        return typeof maxLength === "number"
            ? normalized.slice(0, maxLength)
            : normalized;
    }

    private static buildOmniNumber(
        channel: MetaChannel | undefined,
        tenantId: string,
        phone: any,
        instagram: any,
        page: any
    ) {
        const candidates = [
            MetaController.normalizeNonEmptyString(phone?.display_phone_number, 100),
            MetaController.normalizeNonEmptyString(phone?.verified_name, 100),
            MetaController.normalizeNonEmptyString(phone?.id, 100),
            MetaController.normalizeNonEmptyString(instagram?.id, 100),
            MetaController.normalizeNonEmptyString(page?.id, 100),
            MetaController.normalizeNonEmptyString(`${channel || "whatsapp"}_${tenantId}`, 100),
        ];

        const omniNumber = candidates.find(Boolean) || "meta_channel";
        return omniNumber.replace(/[\s-]+/g, "");
    }

    private static async findInstagramIntegration(
        tenantId?: string,
        integrationId?: string
    ) {
        const where: Record<string | symbol, unknown> = {
            type: "instagram",
        };
        if (tenantId) where.tenant_uuid = tenantId;
        if (integrationId) {
            where.uuid = integrationId;
        } else {
            where[Op.and] = [
                { instagram_id: { [Op.ne]: null } },
                { instagram_id: { [Op.ne]: "" } },
            ];
        }

        return OmaniChannel.findOne({
            where,
            order: [["updated_at", "DESC"]],
        });
    }

    private static async resolveInstagramMessagingCredentials(
        payload: SendInstagramMessageBody
    ) {
        const integrationId =
            MetaController.normalizeNonEmptyString(payload.integrationId, 36) || "";
        const tenantId =
            MetaController.normalizeNonEmptyString(payload.tenantId, 36) || "";
        const instagramId =
            MetaController.normalizeNonEmptyString(payload.instagramId, 255) || "";
        const accessToken = MetaController.normalizeAccessToken(payload.accessToken);
        const systemUserToken = MetaController.normalizeAccessToken(
            payload.systemUserToken
        );

        if (instagramId && (systemUserToken || accessToken)) {
            return { accessToken: systemUserToken || accessToken, instagramId };
        }
        if (accessToken) {
            return { accessToken, instagramId: instagramId || undefined };
        }
        if (systemUserToken) {
            throw MetaController.createError(
                "instagramId is required when using systemUserToken directly.",
                422
            );
        }

        const integration = await MetaController.findInstagramIntegration(
            tenantId || undefined,
            integrationId || undefined
        );
        if (!integration) {
            throw MetaController.createError(
                "No Instagram integration found for the provided tenantId/integrationId.",
                404
            );
        }

        const resolvedInstagramId = instagramId || integration.instagram_id || undefined;
        const resolvedAccessToken =
            integration.system_user_token || integration.access_token || "";
        if (!resolvedAccessToken) {
            throw MetaController.createError(
                "No Instagram access token is stored for this integration.",
                422
            );
        }
        if (!resolvedInstagramId && integration.system_user_token) {
            throw MetaController.createError(
                "No Instagram account ID is stored for this integration.",
                422
            );
        }

        return {
            accessToken: resolvedAccessToken,
            instagramId: resolvedInstagramId,
        };
    }

    private static async resolveRedirectUri(req: Request, tenantId?: string) {
        const normalizedTenantId =
            MetaController.normalizeNonEmptyString(tenantId, 36) ||
            MetaController.normalizeNonEmptyString((req as IRequest)?.auth?.company_uuid, 36);

        if (normalizedTenantId) {
            try {
                const websiteUrl = await CommonHelper.getWebsiteUrl(normalizedTenantId);
                const normalizedWebsiteUrl = MetaController.normalizeNonEmptyString(websiteUrl);

                if (normalizedWebsiteUrl) {
                    return `${normalizedWebsiteUrl.replace(/\/$/, "")}${MetaController.FACEBOOK_CALLBACK_PATH}`;
                }
            } catch (error) {
                console.warn(
                    `[MetaController] Failed to resolve website URL for redirectUri (tenantId=${normalizedTenantId}):`,
                    error
                );
            }
        }

        return `${MetaController.resolveBaseUrl(req)}${MetaController.FACEBOOK_CALLBACK_PATH}`;
    }

    private static resolveBaseUrl(req: Request) {
        const envBaseUrl = (process.env.APP_BASE_URL || "").trim();
        if (envBaseUrl) return envBaseUrl.replace(/\/$/, "");
        const host = req.get("host") || `localhost:${process.env.PORT || 3000}`;
        return `${req.protocol}://${host}`;
    }

    private static decodeState(state: unknown) {
        if (typeof state !== "string") return null;
        try {
            const decoded = Buffer.from(state, "base64url").toString("utf8");
            return JSON.parse(decoded) as {
                tenantId?: string;
                redirectUri?: string;
                channel?: MetaChannel;
                websiteUuid?: string;
            };
        } catch {
            return null;
        }
    }

    private static async buildChannelMembers(
        companyUuidFallback: string,
        authUser?: IRequest["auth"],
        existingMembers?: unknown
    ): Promise<OmniChannelMember[] | null> {
        const memberMap = new Map<string, OmniChannelMember>();

        const normalizedExistingMembers = Array.isArray(existingMembers)
            ? (existingMembers as OmniChannelMember[]).filter(
                (item) => item && typeof item === "object"
            )
            : [];

        normalizedExistingMembers.forEach((member: any) => {
            const memberUserUuid = MetaController.normalizeNonEmptyString(member?.userUuid, 36);
            if (!memberUserUuid) return;

            memberMap.set(memberUserUuid, {
                email: MetaController.normalizeNonEmptyString(member?.email, 255) || "",
                domain: MetaController.normalizeNonEmptyString(member?.domain, 255) || "",
                fullName: MetaController.normalizeNonEmptyString(member?.fullName, 255) || "",
                userUuid: memberUserUuid,
                extension:
                    MetaController.normalizeNonEmptyString(
                        String(member?.extension ?? ""),
                        20
                    ) || "",
                companyUuid:
                    MetaController.normalizeNonEmptyString(member?.companyUuid, 36) || "",
            });
        });

        const userUuid = MetaController.normalizeNonEmptyString(authUser?.uuid, 36);
        const companyUuid =
            MetaController.normalizeNonEmptyString(authUser?.company_uuid, 36) ||
            MetaController.normalizeNonEmptyString(companyUuidFallback, 36);
        let domain = MetaController.normalizeNonEmptyString(authUser?.domain, 255) || "";
        const role = (MetaController.normalizeNonEmptyString(authUser?.role, 30) || "").toUpperCase();

        if (!domain && companyUuid) {
            const company: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["db_name"],
            });
            const databaseName = MetaController.normalizeNonEmptyString(
                company?.db_name,
                255
            );
            if (databaseName) {
                domain = databaseName
                    .replace(/^mcm_/, "")
                    .concat(process.env.DOMAIN_SUFFIX || "")
                    .replace("@", ".");
            }
        }

        if (userUuid && companyUuid) {
            const firstName = MetaController.normalizeNonEmptyString(authUser?.first_name, 100) || "";
            const lastName = MetaController.normalizeNonEmptyString(authUser?.last_name, 100) || "";
            const fullName = `${firstName} ${lastName}`.trim();

            memberMap.set(userUuid, {
                email: MetaController.normalizeNonEmptyString(authUser?.email, 255) || "",
                domain,
                fullName,
                userUuid,
                extension: MetaController.normalizeNonEmptyString(String(authUser?.extension ?? ""), 20) || "",
                companyUuid,
            });
        }

        if (companyUuid && role !== "ADMIN") {
            const adminUsers: any[] = await User.findAll({
                where: {
                    company_uuid: companyUuid,
                    role: "ADMIN",
                },
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "extension",
                ],
            });

            adminUsers.forEach((adminUser: any) => {
                const adminUserUuid = MetaController.normalizeNonEmptyString(adminUser?.uuid, 36);
                const adminCompanyUuid = MetaController.normalizeNonEmptyString(adminUser?.company_uuid, 36);

                if (!adminUserUuid || !adminCompanyUuid) return;

                const firstName = MetaController.normalizeNonEmptyString(adminUser?.first_name, 100) || "";
                const lastName = MetaController.normalizeNonEmptyString(adminUser?.last_name, 100) || "";
                const fullName = `${firstName} ${lastName}`.trim();

                memberMap.set(adminUserUuid, {
                    email: MetaController.normalizeNonEmptyString(adminUser?.email, 255) || "",
                    domain,
                    fullName,
                    userUuid: adminUserUuid,
                    extension: MetaController.normalizeNonEmptyString(String(adminUser?.extension ?? ""), 20) || "",
                    companyUuid: adminCompanyUuid,
                });
            });
        }

        return memberMap.size ? Array.from(memberMap.values()) : null;
    }

    // ─── Core onboarding logic ─────────────────────────────

    private static async saveIntegrationResource(
        resource: MetaIntegrationResource,
        runtimeMetaConfig: MetaRuntimeConfig,
        createdBy?: string,
        authUser?: IRequest["auth"]
    ) {
        const tenantId =
            MetaController.normalizeNonEmptyString(resource.tenantId, 36) ||
            resource.tenantId.trim();
        const resourceWhere: Record<string, unknown> = {
            tenant_uuid: tenantId,
            type: resource.channel,
        };

        if (resource.channel === "instagram") {
            resourceWhere.instagram_id = resource.instagramId;
        } else if (resource.channel === "messenger") {
            resourceWhere.page_id = resource.pageId;
        } else {
            resourceWhere.phone_number_id = resource.phoneNumberId;
        }

        const existingIntegration = await OmaniChannel.findOne({
            where: resourceWhere,
        });
        const channelMembers = await MetaController.buildChannelMembers(
            tenantId,
            authUser,
            existingIntegration?.channel_members
        );
        const resolvedMemberUserUuid = channelMembers?.find((member) => member.companyUuid === tenantId)?.userUuid || channelMembers?.[0]?.userUuid;
        const existingUserUuid = MetaController.normalizeNonEmptyString(existingIntegration?.user_uuid, 36);
        const existingCreatedBy = MetaController.normalizeNonEmptyString(existingIntegration?.created_by, 36);

        const resolvedCreatedBy =
            MetaController.normalizeNonEmptyString(createdBy, 36) ||
            MetaController.normalizeNonEmptyString(authUser?.uuid, 36) ||
            MetaController.normalizeNonEmptyString(resolvedMemberUserUuid, 36) ||
            (existingUserUuid !== tenantId ? existingUserUuid : null) ||
            (existingCreatedBy !== tenantId ? existingCreatedBy : null) ||
            "SYSTEM";
        const omniNumber = MetaController.buildOmniNumber(
            resource.channel,
            tenantId,
            {
                display_phone_number: resource.displayPhoneNumber,
                verified_name: resource.verifiedName,
                id: resource.phoneNumberId,
            },
            { id: resource.instagramId },
            { id: resource.pageId }
        );
        const integrationPayload = {
            tenant_uuid: tenantId,
            company_uuid: tenantId,
            site_uuid: authUser?.site_uuid || null,
            user_uuid: resolvedCreatedBy,
            created_by: resolvedCreatedBy,
            name: MetaController.normalizeNonEmptyString(resource.pageName || `${resource.channel} meta integration`, 100),
            username: MetaController.normalizeNonEmptyString(
                resource.channel === "messenger"
                    ? `https://www.facebook.com/profile.php?id=${omniNumber}`
                    : resource.username || resource.verifiedName,
                100
            ),
            omni_number: omniNumber,
            type: resource.channel,
            channel: resource.channel,
            number_app_id: MetaController.normalizeNonEmptyString(
                runtimeMetaConfig.appId,
                100
            ),
            token: MetaController.normalizeNonEmptyString(
                resource.channel === "whatsapp"
                    ? resource.accessToken
                    : resource.pageAccessToken,
                500
            ),
            business_id: MetaController.normalizeNonEmptyString(
                resource.businessId,
                255
            ),
            waba_id: MetaController.normalizeNonEmptyString(resource.wabaId, 255),
            phone_number_id: MetaController.normalizeNonEmptyString(
                resource.phoneNumberId,
                255
            ),
            page_id: MetaController.normalizeNonEmptyString(resource.pageId, 255),
            page_name: MetaController.normalizeNonEmptyString(resource.pageName, 255),
            page_access_token: MetaController.normalizeNonEmptyString(
                resource.pageAccessToken,
                255
            ),
            instagram_id: MetaController.normalizeNonEmptyString(
                resource.instagramId,
                255
            ),
            phone_number: MetaController.normalizeNonEmptyString(
                resource.phoneNumber,
                100
            ),
            display_phone_number: MetaController.normalizeNonEmptyString(
                resource.displayPhoneNumber,
                100
            ),
            verified_name: MetaController.normalizeNonEmptyString(
                resource.verifiedName,
                255
            ),
            access_token: resource.accessToken,
            system_user_token:
                MetaController.normalizeNonEmptyString(resource.systemUserToken) || null,
            waba_subscribed: resource.wabaSubscribed,
            phone_registered: resource.phoneRegistered,
            subscribed: resource.subscribed,
            permissions: resource.permissions,
            phone_register_status: resource.phoneRegisterStatus,
            status: resource.phoneRegisterStatus === "ACTIVE" ? 1 : 0,
            error_code: MetaController.normalizeNonEmptyString(resource.errorCode, 100),
            error_message: resource.errorMessage,
            channel_members: (channelMembers as unknown as JSON) || null,
        };

        if (existingIntegration) {
            await existingIntegration.update(integrationPayload);
            return existingIntegration;
        }
        return OmaniChannel.create(integrationPayload);
    }

    private static async connectWithCode(
        code: string,
        tenantId: string,
        redirectUri: string,
        channel: MetaChannel = "whatsapp",
        createdBy?: string,
        authUser?: IRequest["auth"],
        requestedWebsiteUuid?: string
    ) {
        const normalizedTenantId =
            MetaController.normalizeNonEmptyString(tenantId, 36) || tenantId.trim();
        if (!normalizedTenantId) {
            throw MetaController.createError("tenantId is required", 422);
        }

        const websiteUuid = MetaController.normalizeNonEmptyString(
            requestedWebsiteUuid || authUser?.website_uuid,
            36
        );
        const runtimeMetaConfig = await getMetaConfig(
            normalizedTenantId,
            websiteUuid
        );

        return MetaOnboardingService.connect(
            code,
            normalizedTenantId,
            redirectUri,
            channel,
            runtimeMetaConfig,
            async (resource) => {
                await MetaController.saveIntegrationResource(
                    resource,
                    runtimeMetaConfig,
                    createdBy,
                    authUser
                );
            }
        );
    }

    // ─── OAuth Start ───────────────────────────────────────

    static async startFacebookAuth(req: Request, res: Response) {
        try {
            const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "TENANT_ID";
            const channel = MetaController.normalizeChannel(req.query.channel);
            const websiteUuid = typeof req.query.website_uuid === "string" ? req.query.website_uuid : null;
            const runtimeMetaConfig = await getMetaConfig(tenantId === "TENANT_ID" ? null : tenantId, websiteUuid);

            const configId = runtimeMetaConfig.configIds[channel];
            if (!configId) {
                throw MetaController.createError(
                    `No config for channel "${channel}".`,
                    422
                );
            }

            const redirectUri = await MetaController.resolveRedirectUri(req, tenantId);
            const state = Buffer.from(
                JSON.stringify({ tenantId, redirectUri, channel, websiteUuid }),
                "utf8"
            ).toString("base64url");

            const authUrl = new URL(
                `https://www.facebook.com/${runtimeMetaConfig.oauthVersion}/dialog/oauth`
            );
            authUrl.searchParams.set("client_id", runtimeMetaConfig.appId);
            authUrl.searchParams.set("redirect_uri", redirectUri);
            authUrl.searchParams.set("response_type", "code");
            authUrl.searchParams.set("state", state);
            authUrl.searchParams.set("config_id", configId);

            return MetaController.sendSuccessStatic(res, "Success", {
                url: authUrl.toString(),
            });
        } catch (error: any) {
            return MetaController.sendMetaError(res, error, "Facebook auth start failed");
        }
    }

    // ─── OAuth Callback ────────────────────────────────────

    static async facebookCallback(req: Request, res: Response) {
        try {
            if (typeof req.query.error === "string") {
                const oauthError =
                    typeof req.query.error_description === "string"
                        ? req.query.error_description
                        : req.query.error;

                return MetaController.sendErrorStatic(res, `${oauthError}".`, null, 422);
            }

            const code = typeof req.query.code === "string" ? req.query.code : "";
            if (!code) return res.status(422).send("Missing OAuth code");

            const statePayload = MetaController.decodeState(req.query.state);
            const tenantId = statePayload?.tenantId || (typeof req.query.tenantId === "string" ? req.query.tenantId : null) || "TENANT_ID";

            const redirectUri = statePayload?.redirectUri || await MetaController.resolveRedirectUri(req, tenantId);
            const channel = MetaController.normalizeChannel(statePayload?.channel);
            const authReq = req as IRequest;

            const result = await MetaController.connectWithCode(
                code,
                tenantId,
                redirectUri,
                channel,
                authReq.auth?.uuid,
                authReq.auth,
                statePayload?.websiteUuid
            );

            return MetaController.sendSuccessStatic(res, "Success", result);

        } catch (error) {
            console.error(
                "[MetaController] Callback error:",
                MetaController.redactForLog({
                    message: error instanceof Error ? error.message : "Meta connection failed",
                })
            );
            const message = error instanceof Error ? error.message : "Meta connection failed";
            return MetaController.sendErrorStatic(res, `${message}".`, null, 422);
        }
    }

    static async updateOmniChannelStatus(req: IRequest, res: Response) {
        try {
            const { uuid, status } = req.body as { uuid?: string; status?: number };
            const normalizedUuid = MetaController.normalizeNonEmptyString(uuid, 36);
            const authCompanyUuid = MetaController.normalizeNonEmptyString(req.auth?.company_uuid, 36);

            if (!normalizedUuid) {
                return res.status(422).json({
                    success: false,
                    message: "uuid is required",
                });
            }

            const whereClause: any = { uuid: normalizedUuid };
            if (authCompanyUuid) {
                whereClause.company_uuid = authCompanyUuid;
            }

            const integration = await OmaniChannel.findOne({
                where: whereClause,
            });

            if (!integration) {
                return res.status(404).json({
                    success: false,
                    message: "Omni channel not found",
                });
            }

            await integration.update({ status });

            return res.json({
                success: true,
                data: {
                    uuid: integration.uuid,
                    status: integration.status,
                },
            });
        } catch (error) {
            console.error("[MetaController] updateOmniChannelStatus error:", error);
            return res.status(500).json({
                success: false,
                message: "Failed to update omni channel status",
            });
        }
    }

    static async getWhatsAppMessageTemplates(req: IRequest, res: Response) {
        try {
            const companyUuid = MetaController.normalizeNonEmptyString(req.auth?.company_uuid, 36);
            const whatsAppTemplateId = MetaController.normalizeNonEmptyString(req.body?.whats_app_template_id, 255);
            const runtimeMetaConfig = await getMetaConfig(companyUuid, req.auth?.website_uuid || null);
            const integration = await OmaniChannel.findOne({
                where: {
                    company_uuid: companyUuid,
                    type: "whatsapp",
                    status: 1,
                },
                attributes: ["access_token"],
                order: [["updated_at", "DESC"]],
            });
            const token = String(runtimeMetaConfig.systemToken || integration?.access_token || "").trim();

            if (!companyUuid || !whatsAppTemplateId || !integration || !token) {
                return res.status(422).json({
                    success: false,
                    message: "whats_app_template_id or active WhatsApp integration access token not found.",
                });
            }

            const templates = await MetaService.getWhatsAppMessageTemplates(whatsAppTemplateId, token, runtimeMetaConfig);

            return res.json({ success: true, data: templates });
        } catch (error: any) {
            const status = Number(error?.response?.status || error?.status || 500);
            return res.status(status).json({
                success: false,
                message: error?.response?.data?.error?.message || error?.message || "Failed to fetch WhatsApp message templates.",
            });
        }
    }

    static async deleteOmniChannel(req: IRequest, res: Response) {
        try {
            const normalizedUuid = MetaController.normalizeNonEmptyString(req.body?.uuid, 36);
            const authCompanyUuid = MetaController.normalizeNonEmptyString(req.auth?.company_uuid, 36);

            const whereClause: any = { uuid: normalizedUuid };
            if (authCompanyUuid) {
                whereClause.company_uuid = authCompanyUuid;
            }

            const deletedCount = await OmaniChannel.destroy({
                where: whereClause,
            });

            if (!deletedCount) {
                return res.status(422).json({
                    success: false,
                    message: "Omni channel not found",
                });
            }

            return res.json({
                success: true,
                message: "Omni channel deleted successfully",
                data: {
                    uuid: normalizedUuid,
                },
            });
        } catch (error: any) {
            console.error("🚀 ~ MetaController ~ deleteOmniChannel ~ error:", error)
            return res.status(500).json({
                success: false,
                message: "Failed to delete omni channel",
            });
        }
    }

    // ─── API Connect (POST) ────────────────────────────────

    static async connect(req: IRequest, res: Response) {
        try {
            const { code, tenantId, redirectUri, channel } = req.body;
            const normalizedCode = typeof code === "string" ? code.trim() : "";
            const authTenantId = typeof req.auth?.company_uuid === "string" ? req.auth.company_uuid.trim() : "";
            const resolvedTenantId = (typeof tenantId === "string" ? tenantId.trim() : "") || authTenantId;
            const resolvedChannel = MetaController.normalizeChannel(channel);

            if (!normalizedCode || !resolvedTenantId) {
                return res.status(422).json({
                    success: false,
                    message: "code and tenantId are required",
                });
            }

            const resolvedRedirectUri =
                (typeof redirectUri === "string" ? redirectUri.trim() : "") ||
                await MetaController.resolveRedirectUri(req, resolvedTenantId);
            const result = await MetaController.connectWithCode(
                normalizedCode,
                resolvedTenantId,
                resolvedRedirectUri,
                resolvedChannel,
                req.auth?.uuid,
                req.auth
            );

            return res.json({
                success: true,
                data: result,
            });
        } catch (error: any) {
            return MetaController.sendMetaError(res, error, "Meta connection failed");
        }
    }

    static async sendInstagramMessage(req: IRequest, res: Response) {
        try {
            const body = { ...(req.body as SendInstagramMessageBody) };
            const authTenantId = MetaController.normalizeNonEmptyString(
                req.auth?.company_uuid,
                36
            );
            if (authTenantId) body.tenantId = authTenantId;

            const recipientId =
                MetaController.normalizeNonEmptyString(body.recipientId, 255) || "";
            const message = MetaController.normalizeNonEmptyString(body.message) || "";
            const tag = MetaController.normalizeNonEmptyString(body.tag, 100) || undefined;
            if (!recipientId || !message) {
                return res.status(422).json({
                    success: false,
                    message: "recipientId and message are required",
                });
            }

            const credentials =
                await MetaController.resolveInstagramMessagingCredentials(body);
            const runtimeMetaConfig = await getMetaConfig(
                authTenantId,
                req.auth?.website_uuid || null
            );
            const response = await MetaService.sendInstagramTextMessage(
                {
                    accessToken: credentials.accessToken,
                    instagramId: credentials.instagramId,
                    recipientId,
                    text: message,
                    tag,
                },
                runtimeMetaConfig
            );
            return res.json({ success: true, data: response });
        } catch (error: any) {
            console.error(
                "[MetaController] sendInstagramMessage error:",
                MetaController.redactForLog({
                    message: error?.response?.data?.error?.message || error?.message,
                })
            );
            const responseStatus = error?.status || error?.response?.status || 500;
            return res.status(responseStatus).json({
                success: false,
                message:
                    error?.response?.data?.error?.message ||
                    error?.message ||
                    "Instagram message send failed",
            });
        }
    }

    // ─── System User Token (standalone endpoint) ───────────

    static async generateSystemToken(req: Request, res: Response) {
        try {
            const { adminToken, scopes, expiring } = req.body;
            const authRequest = req as IRequest;
            const runtimeMetaConfig = await getMetaConfig(authRequest.auth?.company_uuid || null, authRequest.auth?.website_uuid || null);

            if (!adminToken) {
                return res.status(422).json({
                    success: false,
                    message: "adminToken is required (admin user or admin system user token)",
                });
            }

            if (!runtimeMetaConfig.systemUserId) {
                return res.status(422).json({
                    success: false,
                    message: "system_user_id is not configured.",
                });
            }

            // Install app first
            await MetaService.installAppOnSystemUser(adminToken, runtimeMetaConfig);

            // Generate token
            const defaultScopes = [
                "business_management",
                "instagram_basic",
                "instagram_manage_comments",
                "instagram_manage_insights",
                "instagram_manage_messages",
                "instagram_content_publish",
                "pages_show_list",
                "pages_read_engagement",
                "pages_messaging",
                "whatsapp_business_management",
                "whatsapp_business_messaging",
            ];

            const token = await MetaService.generateSystemUserToken(
                adminToken,
                scopes || defaultScopes,
                expiring === true,
                runtimeMetaConfig
            );

            return res.json({
                success: true,
                access_token: token,
                type: expiring ? "expiring_60_days" : "non_expiring",
                system_user_id: runtimeMetaConfig.systemUserId,
            });
        } catch (error: any) {
            console.error("[MetaController] generateSystemToken error:", error);
            return res.status(500).json({
                success: false,
                message: error.response?.data?.error?.message || error.message,
            });
        }
    }

    // ─── Refresh System User Token ─────────────────────────

    static async refreshSystemToken(req: Request, res: Response) {
        try {
            const { systemUserToken } = req.body;
            const authRequest = req as IRequest;
            if (!systemUserToken) {
                return res.status(422).json({
                    success: false,
                    message: "systemUserToken is required",
                });
            }

            const runtimeMetaConfig = await getMetaConfig(authRequest.auth?.company_uuid || null, authRequest.auth?.website_uuid || null);
            const newToken = await MetaService.refreshSystemUserToken(systemUserToken, runtimeMetaConfig);
            return res.json({ success: true, access_token: newToken });
        } catch (error: any) {
            return res.status(500).json({
                success: false,
                message: error.response?.data?.error?.message || error.message,
            });
        }
    }
}
