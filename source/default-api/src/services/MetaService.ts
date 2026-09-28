import axios, { AxiosResponse } from "axios";
import crypto from "crypto";
import { metaConfig, MetaRuntimeConfig } from "../config/metaConfig";

type GraphListResponse<T> = {
    data?: T[];
    paging?: { next?: string };
};

type SendInstagramTextMessageInput = {
    accessToken: string;
    recipientId: string;
    text: string;
    tag?: string;
    instagramId?: string;
};

export class MetaService {
    private static redact(value: unknown): unknown {
        if (Array.isArray(value)) return value.map((item) => MetaService.redact(item));
        if (!value || typeof value !== "object") return value;

        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
                key,
                /(access[_-]?token|token|secret|authorization|password|pin)/i.test(key)
                    ? "[REDACTED]"
                    : MetaService.redact(item),
            ])
        );
    }

    private static logError(label: string, error: any) {
        console.error(
            `[MetaService] ${label}:`,
            MetaService.redact(error?.response?.data || error?.message || error)
        );
    }

    private static async getCollection<T>(
        path: string,
        params: Record<string, string>,
        runtimeMetaConfig: MetaRuntimeConfig
    ): Promise<T[]> {
        const items: T[] = [];
        let nextUrl: string | undefined = `${runtimeMetaConfig.graphUrl}/${path.replace(/^\//, "")}`;
        let nextParams: Record<string, string> | undefined = params;
        const visited = new Set<string>();

        while (nextUrl && !visited.has(nextUrl) && visited.size < 100) {
            visited.add(nextUrl);
            const response: AxiosResponse<GraphListResponse<T>> =
                await axios.get<GraphListResponse<T>>(nextUrl, {
                    params: nextParams,
                });
            const page: GraphListResponse<T> = response.data || {};
            if (Array.isArray(page.data)) items.push(...page.data);
            nextUrl = page.paging?.next;
            nextParams = undefined;
        }

        return items;
    }

    private static isCurrentAppSubscribed(payload: any, runtimeMetaConfig: MetaRuntimeConfig) {
        const data = payload?.data;
        if (Array.isArray(data)) {
            const appIds = data
                .map((item) => item?.id || item?.app_id || item?.application?.id)
                .filter((id): id is string => typeof id === "string");
            return appIds.length > 0
                ? appIds.includes(runtimeMetaConfig.appId)
                : data.length > 0;
        }
        return payload?.subscribed === true || payload?.success === true;
    }

    static async exchangeCode(
        code: string,
        redirectUri: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const params: Record<string, string> = {
            client_id: runtimeMetaConfig.appId,
            client_secret: runtimeMetaConfig.appSecret,
            code,
            redirect_uri: redirectUri,
        };

        try {
            const response = await axios.get(
                `${runtimeMetaConfig.graphUrl}/oauth/access_token`,
                { params }
            );
            return response.data.access_token as string;
        } catch (error: any) {
            MetaService.logError("Token exchange failed", error);
            throw error;
        }
    }

    static async debugToken(
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/debug_token`, {
                params: {
                    input_token: token,
                    access_token: `${runtimeMetaConfig.appId}|${runtimeMetaConfig.appSecret}`,
                },
            });
            return response.data.data;
        } catch (error: any) {
            MetaService.logError("debug_token failed", error);
            return null;
        }
    }

    private static computeAppSecretProof(accessToken: string, appSecret: string): string {
        return crypto
            .createHmac("sha256", appSecret)
            .update(accessToken)
            .digest("hex");
    }

    static async installAppOnSystemUser(
        adminToken: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const systemUserId = runtimeMetaConfig.systemUserId;
        if (!systemUserId) throw new Error("META_SYSTEM_USER_ID is not configured");

        try {
            const response = await axios.post(
                `${runtimeMetaConfig.graphUrl}/${systemUserId}/applications`,
                new URLSearchParams({
                    business_app: runtimeMetaConfig.appId,
                    access_token: adminToken,
                })
            );
            return response.data;
        } catch (error: any) {
            MetaService.logError("installAppOnSystemUser failed", error);
            throw error;
        }
    }

    static async generateSystemUserToken(
        adminToken: string,
        scopes: string[],
        expiring = false,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const systemUserId = runtimeMetaConfig.systemUserId;
        if (!systemUserId) throw new Error("META_SYSTEM_USER_ID is not configured");

        const params: Record<string, string> = {
            business_app: runtimeMetaConfig.appId,
            scope: scopes.join(","),
            appsecret_proof: MetaService.computeAppSecretProof(
                adminToken,
                runtimeMetaConfig.appSecret
            ),
            access_token: adminToken,
        };
        if (expiring) params.set_token_expires_in_60_days = "true";

        try {
            const response = await axios.post(
                `${runtimeMetaConfig.graphUrl}/${systemUserId}/access_tokens`,
                new URLSearchParams(params)
            );
            return response.data.access_token as string;
        } catch (error: any) {
            MetaService.logError("generateSystemUserToken failed", error);
            throw error;
        }
    }

    static async refreshSystemUserToken(
        systemUserToken: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(
                `${runtimeMetaConfig.graphUrl}/oauth/access_token`,
                {
                    params: {
                        grant_type: "fb_exchange_token",
                        client_id: runtimeMetaConfig.appId,
                        client_secret: runtimeMetaConfig.appSecret,
                        set_token_expires_in_60_days: "true",
                        fb_exchange_token: systemUserToken,
                    },
                }
            );
            return response.data.access_token as string;
        } catch (error: any) {
            MetaService.logError("refreshSystemUserToken failed", error);
            throw error;
        }
    }

    static async getBusinesses(
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const businesses = await MetaService.getCollection<{ id: string; name?: string }>(
                "/me/businesses",
                { fields: "id,name", access_token: token },
                runtimeMetaConfig
            );
            if (businesses.length > 0) return businesses;
        } catch (error: any) {
            MetaService.logError("/me/businesses failed", error);
        }

        if (runtimeMetaConfig.businessId) {
            return [{ id: runtimeMetaConfig.businessId, name: "Configured business" }];
        }
        return [];
    }

    static async getPages(
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            return await MetaService.getCollection<{
                id: string;
                name?: string;
                access_token?: string;
                business?: { id?: string; name?: string };
            }>(
                "/me/accounts",
                { fields: "id,name,access_token", access_token: token },
                runtimeMetaConfig
            );
        } catch (error: any) {
            MetaService.logError("getPages failed", error);
            throw error;
        }
    }

    static async getPage(
        pageId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                params: { fields: "id,name,access_token", access_token: token },
            });
            return response.data || null;
        } catch (error: any) {
            MetaService.logError(`getPage failed for page ${pageId}`, error);
            return null;
        }
    }

    static async getPageBusiness(
        pageId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                params: { fields: "id,business{id,name}", access_token: token },
            });
            return (response.data?.business?.id || null) as string | null;
        } catch (error: any) {
            MetaService.logError(`getPageBusiness failed for page ${pageId}`, error);
            return null;
        }
    }

    static async getBusinessPages(
        businessId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const pagesById = new Map<string, { id: string; name?: string }>();
        for (const edge of ["owned_pages", "client_pages"]) {
            try {
                const pages = await MetaService.getCollection<{ id: string; name?: string }>(
                    `/${businessId}/${edge}`,
                    { fields: "id,name", access_token: token },
                    runtimeMetaConfig
                );
                for (const page of pages) {
                    if (page.id) pagesById.set(page.id, page);
                }
            } catch (error: any) {
                MetaService.logError(
                    `getBusinessPages failed for business ${businessId} edge ${edge}`,
                    error
                );
            }
        }
        return [...pagesById.values()];
    }

    static async getInstagram(
        pageId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/${pageId}`, {
                params: {
                    fields: "id,instagram_business_account{id,username,name}",
                    access_token: token,
                },
            });
            return response.data?.instagram_business_account || null;
        } catch (error: any) {
            MetaService.logError(`getInstagram failed for page ${pageId}`, error);
            return null;
        }
    }

    static async getInstagramDetails(
        instagramId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/${instagramId}`, {
                params: {
                    fields: "id,username,name,profile_picture_url",
                    access_token: token,
                },
            });
            return response.data;
        } catch (error: any) {
            MetaService.logError(
                `getInstagramDetails failed for Instagram ${instagramId}`,
                error
            );
            return { id: instagramId };
        }
    }

    static async getWhatsAppMessageTemplates(
        whatsAppTemplateId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const version = runtimeMetaConfig.oauthVersion.trim();
        const graphUrl = runtimeMetaConfig.graphUrl
            .replace(/\/$/, "")
            .replace(/\/v\d+\.\d+$/, "");

        if (!graphUrl || !version || !whatsAppTemplateId) {
            throw new Error("WhatsApp message template configuration is incomplete.");
        }

        const response = await axios.get(
            `${graphUrl}/${version}/${whatsAppTemplateId}/message_templates`,
            { params: { access_token: token } }
        );
        return response.data;
    }

    static async getWABA(
        businessId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            return await MetaService.getCollection<{ id: string; name?: string }>(
                `/${businessId}/owned_whatsapp_business_accounts`,
                { fields: "id,name", access_token: token },
                runtimeMetaConfig
            );
        } catch (error: any) {
            MetaService.logError(`getWABA failed for business ${businessId}`, error);
            throw error;
        }
    }

    static async getWABAById(
        wabaId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(`${runtimeMetaConfig.graphUrl}/${wabaId}`, {
                params: {
                    fields: "id,name,owner_business,owner_business_info,business{id,name}",
                    access_token: token,
                },
            });
            const waba = response.data || { id: wabaId };
            const ownerBusinessId =
                typeof waba.owner_business === "string"
                    ? waba.owner_business
                    : waba.owner_business?.id;
            const ownerBusinessInfoId =
                typeof waba.owner_business_info === "string"
                    ? waba.owner_business_info
                    : waba.owner_business_info?.id;
            return {
                ...waba,
                businessId:
                    ownerBusinessId || ownerBusinessInfoId || waba.business?.id || null,
            };
        } catch (error: any) {
            MetaService.logError(`getWABAById failed for WABA ${wabaId}`, error);
            return { id: wabaId, businessId: null };
        }
    }

    static async getPhoneNumbers(
        wabaId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            return await MetaService.getCollection<{
                id: string;
                display_phone_number?: string;
                phone_number?: string;
                verified_name?: string;
                status?: string;
                code_verification_status?: string;
                is_registered?: boolean;
            }>(
                `/${wabaId}/phone_numbers`,
                {
                    fields: "id,display_phone_number,phone_number,verified_name,status,code_verification_status",
                    access_token: token,
                },
                runtimeMetaConfig
            );
        } catch (error: any) {
            MetaService.logError(`getPhoneNumbers failed for WABA ${wabaId}`, error);
            throw error;
        }
    }

    static async getWABASubscriptionStatus(
        wabaId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(
                `${runtimeMetaConfig.graphUrl}/${wabaId}/subscribed_apps`,
                { params: { access_token: token } }
            );
            return MetaService.isCurrentAppSubscribed(response.data, runtimeMetaConfig);
        } catch (error: any) {
            MetaService.logError(
                `getWABASubscriptionStatus failed for WABA ${wabaId}`,
                error
            );
            return false;
        }
    }

    static async subscribeAppToWABA(
        wabaId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.post(
                `${runtimeMetaConfig.graphUrl}/${wabaId}/subscribed_apps`,
                { access_token: token }
            );
            return response.data;
        } catch (error: any) {
            MetaService.logError(`subscribeAppToWABA failed for WABA ${wabaId}`, error);
            return null;
        }
    }

    static async registerPhoneNumber(
        phoneNumberId: string,
        pin: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.post(
                `${runtimeMetaConfig.graphUrl}/${phoneNumberId}/register`,
                { messaging_product: "whatsapp", pin },
                { headers: { Authorization: `Bearer ${token}` } }
            );
            return response.data;
        } catch (error: any) {
            MetaService.logError(
                `registerPhoneNumber failed for phone ${phoneNumberId}`,
                error
            );
            return null;
        }
    }

    static async getPageSubscriptionStatus(
        pageId: string,
        pageAccessToken: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.get(
                `${runtimeMetaConfig.graphUrl}/${pageId}/subscribed_apps`,
                { params: { access_token: pageAccessToken } }
            );
            return MetaService.isCurrentAppSubscribed(response.data, runtimeMetaConfig);
        } catch (error: any) {
            MetaService.logError(
                `getPageSubscriptionStatus failed for page ${pageId}`,
                error
            );
            return false;
        }
    }

    static async subscribePageToWebhook(
        pageId: string,
        pageAccessToken: string,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        try {
            const response = await axios.post(
                `${runtimeMetaConfig.graphUrl}/${pageId}/subscribed_apps`,
                {
                    subscribed_fields:
                        "messages,messaging_postbacks,message_deliveries,message_reads",
                },
                { params: { access_token: pageAccessToken } }
            );
            return response.data;
        } catch (error: any) {
            MetaService.logError(
                `subscribePageToWebhook failed for page ${pageId}`,
                error
            );
            return null;
        }
    }

    static async sendInstagramTextMessage(
        {
            accessToken,
            recipientId,
            text,
            tag,
            instagramId,
        }: SendInstagramTextMessageInput,
        runtimeMetaConfig: MetaRuntimeConfig = metaConfig
    ) {
        const endpointTarget = instagramId?.trim() || "me";
        const payload: Record<string, unknown> = {
            recipient: { id: recipientId },
            message: { text },
        };
        if (tag) payload.tag = tag;

        try {
            const response = await axios.post(
                `${runtimeMetaConfig.instagramGraphUrl}/${endpointTarget}/messages`,
                payload,
                { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            return response.data;
        } catch (error: any) {
            MetaService.logError("sendInstagramTextMessage failed", error);
            throw error;
        }
    }
}
