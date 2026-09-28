import { MetaChannel, MetaRuntimeConfig } from "../config/metaConfig";
import { MetaService } from "./MetaService";

type TokenPermission = {
    scope?: string;
    target_ids?: string[];
};

type TokenInfo = {
    scopes?: string[];
    granular_scopes?: TokenPermission[];
} | null;

type MetaIntegrationStatus =
    | "ACTIVE"
    | "PARTIAL"
    | "NEEDS_PERMISSION"
    | "NEEDS_ATTENTION"
    | "ERROR";

export type MetaIntegrationResource = {
    tenantId: string;
    channel: MetaChannel;
    businessId: string | null;
    wabaId: string | null;
    phoneNumberId: string | null;
    pageId: string | null;
    pageName: string | null;
    pageAccessToken: string | null;
    instagramId: string | null;
    username: string | null;
    phoneNumber: string | null;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    accessToken: string;
    systemUserToken: string | null;
    wabaSubscribed: boolean;
    phoneRegistered: boolean;
    subscribed: boolean;
    permissions: Record<string, boolean>;
    phoneRegisterStatus: MetaIntegrationStatus;
    errorCode: string | null;
    errorMessage: string | null;
};

type MetaOnboardingResult = {
    success: true;
    channel: MetaChannel;
    status: "completed";
    accounts: Record<string, unknown>[];
};

type SaveResource = (resource: MetaIntegrationResource) => Promise<void>;

const IG_PERMISSIONS = ["instagram_basic", "instagram_manage_messages"] as const;
const MESSENGER_PERMISSIONS = [
    "pages_show_list",
    "pages_messaging",
    "pages_manage_metadata",
] as const;
const WHATSAPP_PERMISSIONS = [
    "whatsapp_business_management",
    "whatsapp_business_messaging",
] as const;

export class MetaOnboardingService {
    private static permissionEntries(tokenInfo: TokenInfo) {
        return Array.isArray(tokenInfo?.granular_scopes)
            ? tokenInfo.granular_scopes
            : [];
    }

    private static hasPermission(tokenInfo: TokenInfo, scope: string, targetId?: string) {
        const entries = MetaOnboardingService.permissionEntries(tokenInfo).filter(
            (entry) => entry.scope === scope
        );

        if (entries.length > 0) {
            const targetedEntries = entries.filter(
                (entry) => Array.isArray(entry.target_ids) && entry.target_ids.length > 0
            );
            if (targetedEntries.length === 0) return true;
            return Boolean(
                targetId &&
                targetedEntries.some((entry) => entry.target_ids?.includes(targetId))
            );
        }

        return Boolean(tokenInfo?.scopes?.includes(scope));
    }

    private static targetIds(tokenInfo: TokenInfo, scopes: readonly string[]) {
        const ids = new Set<string>();
        for (const entry of MetaOnboardingService.permissionEntries(tokenInfo)) {
            if (
                entry.scope &&
                scopes.includes(entry.scope) &&
                Array.isArray(entry.target_ids)
            ) {
                for (const id of entry.target_ids) ids.add(id);
            }
        }
        return [...ids];
    }

    private static permissionMap(
        tokenInfo: TokenInfo,
        scopes: readonly string[],
        targetId: string
    ) {
        return Object.fromEntries(
            scopes.map((scope) => [
                scope,
                MetaOnboardingService.hasPermission(tokenInfo, scope, targetId),
            ])
        ) as Record<string, boolean>;
    }

    private static hasAllPermissions(permissions: Record<string, boolean>) {
        return Object.values(permissions).every(Boolean);
    }

    private static async resolvePageBusiness(
        page: any,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig
    ): Promise<string | null> {
        const directBusinessId =
            page?.business?.id ||
            (page?.id
                ? await MetaService.getPageBusiness(page.id, token, runtimeMetaConfig)
                : null);
        if (directBusinessId) return directBusinessId;
        if (!page?.id) return null;

        const businesses = await MetaService.getBusinesses(token, runtimeMetaConfig);
        const seen = new Set<string>();
        for (const business of businesses) {
            if (!business?.id || seen.has(business.id)) continue;
            seen.add(business.id);
            const pages = await MetaService.getBusinessPages(
                business.id,
                token,
                runtimeMetaConfig
            );
            if (pages.some((candidatePage) => candidatePage.id === page.id)) {
                return business.id;
            }
        }
        return null;
    }

    private static async ensurePageSubscription(
        pageId: string,
        pageAccessToken: string | null,
        runtimeMetaConfig: MetaRuntimeConfig
    ) {
        if (!pageAccessToken) return false;

        let subscribed = await MetaService.getPageSubscriptionStatus(
            pageId,
            pageAccessToken,
            runtimeMetaConfig
        );
        if (!subscribed) {
            subscribed = Boolean(
                await MetaService.subscribePageToWebhook(
                    pageId,
                    pageAccessToken,
                    runtimeMetaConfig
                )
            );
        }
        return subscribed;
    }

    private static async ensureWabaSubscription(
        wabaId: string,
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig
    ) {
        let subscribed = await MetaService.getWABASubscriptionStatus(
            wabaId,
            token,
            runtimeMetaConfig
        );
        if (!subscribed) {
            subscribed = Boolean(
                await MetaService.subscribeAppToWABA(wabaId, token, runtimeMetaConfig)
            );
        }
        return subscribed;
    }

    private static isPhoneRegistered(phone: any) {
        if (phone?.is_registered === true) return true;
        const status = String(phone?.status || "").toUpperCase();
        return ["CONNECTED", "ACTIVE", "REGISTERED"].includes(status);
    }

    private static async generateInstagramSystemToken(
        token: string,
        runtimeMetaConfig: MetaRuntimeConfig
    ) {
        if (!runtimeMetaConfig.systemUserId) return null;

        try {
            await MetaService.installAppOnSystemUser(token, runtimeMetaConfig);
            return await MetaService.generateSystemUserToken(
                token,
                [
                    "business_management",
                    "instagram_basic",
                    "instagram_manage_comments",
                    "instagram_manage_insights",
                    "instagram_manage_messages",
                    "instagram_content_publish",
                    "pages_show_list",
                    "pages_read_engagement",
                    "pages_messaging",
                ],
                false,
                runtimeMetaConfig
            );
        } catch {
            console.warn(
                "[MetaOnboarding] System user token unavailable; using user token"
            );
            return null;
        }
    }

    private static async onboardInstagram(
        tenantId: string,
        token: string,
        tokenInfo: TokenInfo,
        runtimeMetaConfig: MetaRuntimeConfig,
        saveResource: SaveResource
    ): Promise<MetaOnboardingResult> {
        let pages: any[] = [];
        try {
            pages = await MetaService.getPages(token, runtimeMetaConfig);
        } catch {
            console.warn(
                "[MetaOnboarding] Instagram Page discovery unavailable; continuing per account"
            );
        }

        const pageMappings: Array<{ page: any; instagram: any }> = [];
        for (const page of pages) {
            pageMappings.push({
                page,
                instagram: await MetaService.getInstagram(
                    page.id,
                    token,
                    runtimeMetaConfig
                ),
            });
        }

        const discoveredIds = new Set(
            MetaOnboardingService.targetIds(tokenInfo, IG_PERMISSIONS)
        );
        if (discoveredIds.size === 0) {
            for (const mapping of pageMappings) {
                if (mapping.instagram?.id) discoveredIds.add(mapping.instagram.id);
            }
        }

        const systemUserToken = await MetaOnboardingService.generateInstagramSystemToken(
            token,
            runtimeMetaConfig
        );
        const pageSubscriptionCache = new Map<string, boolean>();
        const accounts: Record<string, unknown>[] = [];

        for (const instagramId of discoveredIds) {
            const mapping = pageMappings.find(
                (item) => item.instagram?.id === instagramId
            );
            const page = mapping?.page;
            const details =
                mapping?.instagram ||
                (await MetaService.getInstagramDetails(
                    instagramId,
                    token,
                    runtimeMetaConfig
                ));
            const permissions = MetaOnboardingService.permissionMap(
                tokenInfo,
                IG_PERMISSIONS,
                instagramId
            );
            const pageId = page?.id || null;
            const businessId = page
                ? await MetaOnboardingService.resolvePageBusiness(
                    page,
                    token,
                    runtimeMetaConfig
                )
                : null;
            const pageAccessToken = page?.access_token || null;
            let subscribed = false;
            let errorCode: string | null = null;
            let errorMessage: string | null = null;

            if (!pageId) {
                errorCode = "INSTAGRAM_PAGE_NOT_FOUND";
                errorMessage =
                    "Unable to find the Facebook Page connected to this Instagram account.";
            } else {
                if (!pageSubscriptionCache.has(pageId)) {
                    pageSubscriptionCache.set(
                        pageId,
                        await MetaOnboardingService.ensurePageSubscription(
                            pageId,
                            pageAccessToken,
                            runtimeMetaConfig
                        )
                    );
                }
                subscribed = pageSubscriptionCache.get(pageId) || false;
            }

            const status: MetaIntegrationStatus = !pageId
                ? "NEEDS_ATTENTION"
                : !MetaOnboardingService.hasAllPermissions(permissions)
                    ? "NEEDS_PERMISSION"
                    : !subscribed
                        ? "PARTIAL"
                        : "ACTIVE";
            const account: Record<string, unknown> = {
                instagramId,
                pageId,
                businessId,
                username: details?.username || null,
                permissions: {
                    instagramBasic: permissions.instagram_basic,
                    instagramManageMessages: permissions.instagram_manage_messages,
                },
                subscribed,
                status,
                ...(errorCode ? { errorCode, message: errorMessage } : {}),
            };

            try {
                await saveResource({
                    tenantId,
                    channel: "instagram",
                    businessId,
                    wabaId: null,
                    phoneNumberId: null,
                    pageId,
                    pageName: page?.name || null,
                    pageAccessToken,
                    instagramId,
                    username: details?.username || null,
                    phoneNumber: null,
                    displayPhoneNumber: null,
                    verifiedName: null,
                    accessToken: token,
                    systemUserToken,
                    wabaSubscribed: false,
                    phoneRegistered: false,
                    subscribed,
                    permissions: account.permissions as Record<string, boolean>,
                    phoneRegisterStatus: status,
                    errorCode,
                    errorMessage,
                });
            } catch {
                account.status = "ERROR";
                account.errorCode = "STORAGE_ERROR";
                account.message = "Unable to store the Instagram configuration.";
            }
            accounts.push(account);
        }

        return { success: true, channel: "instagram", status: "completed", accounts };
    }

    private static async onboardMessenger(
        tenantId: string,
        token: string,
        tokenInfo: TokenInfo,
        runtimeMetaConfig: MetaRuntimeConfig,
        saveResource: SaveResource
    ): Promise<MetaOnboardingResult> {
        let pages: any[] = [];
        try {
            pages = await MetaService.getPages(token, runtimeMetaConfig);
        } catch {
            console.warn(
                "[MetaOnboarding] Messenger Page discovery unavailable; continuing per Page target"
            );
        }

        const discoveredPageIds = MetaOnboardingService.targetIds(
            tokenInfo,
            MESSENGER_PERMISSIONS
        );
        const pagesById = new Map(pages.map((page) => [page.id, page]));
        const pageIds = discoveredPageIds.length
            ? discoveredPageIds
            : pages.map((page) => page.id);
        const accounts: Record<string, unknown>[] = [];

        for (const pageId of pageIds) {
            const page =
                pagesById.get(pageId) ||
                (await MetaService.getPage(pageId, token, runtimeMetaConfig));
            const permissions = MetaOnboardingService.permissionMap(
                tokenInfo,
                MESSENGER_PERMISSIONS,
                pageId
            );
            const pageAccessToken = page?.access_token || null;
            const businessId = page
                ? await MetaOnboardingService.resolvePageBusiness(
                    page,
                    token,
                    runtimeMetaConfig
                )
                : null;
            const subscribed = page
                ? await MetaOnboardingService.ensurePageSubscription(
                    pageId,
                    pageAccessToken,
                    runtimeMetaConfig
                )
                : false;
            const status: MetaIntegrationStatus = !page
                ? "NEEDS_ATTENTION"
                : !MetaOnboardingService.hasAllPermissions(permissions)
                    ? "NEEDS_PERMISSION"
                    : !subscribed
                        ? "PARTIAL"
                        : "ACTIVE";
            const errorCode = page ? null : "PAGE_NOT_FOUND";
            const errorMessage = page
                ? null
                : "The Facebook Page was not returned by Meta for this authorization.";
            const account: Record<string, unknown> = {
                pageId,
                pageName: page?.name || null,
                businessId,
                permissions: {
                    pagesShowList: permissions.pages_show_list,
                    pagesMessaging: permissions.pages_messaging,
                    pagesManageMetadata: permissions.pages_manage_metadata,
                },
                subscribed,
                status,
                ...(errorCode ? { errorCode, message: errorMessage } : {}),
            };

            try {
                await saveResource({
                    tenantId,
                    channel: "messenger",
                    businessId,
                    wabaId: null,
                    phoneNumberId: null,
                    pageId,
                    pageName: page?.name || null,
                    pageAccessToken,
                    instagramId: null,
                    username: null,
                    phoneNumber: null,
                    displayPhoneNumber: null,
                    verifiedName: null,
                    accessToken: token,
                    systemUserToken: null,
                    wabaSubscribed: false,
                    phoneRegistered: false,
                    subscribed,
                    permissions: account.permissions as Record<string, boolean>,
                    phoneRegisterStatus: status,
                    errorCode,
                    errorMessage,
                });
            } catch (error: any) {
                console.error("[MetaOnboarding] Messenger storage failed", {
                    name: error?.name,
                    message: error?.message,
                    code: error?.parent?.code || error?.original?.code,
                    sqlMessage:
                        error?.parent?.sqlMessage || error?.original?.sqlMessage,
                });

                account.status = "ERROR";
                account.errorCode = "STORAGE_ERROR";
                account.message = "Unable to store the Facebook Page configuration.";
            }
            accounts.push(account);
        }

        return { success: true, channel: "messenger", status: "completed", accounts };
    }

    private static async onboardWhatsApp(
        tenantId: string,
        token: string,
        tokenInfo: TokenInfo,
        runtimeMetaConfig: MetaRuntimeConfig,
        saveResource: SaveResource
    ): Promise<MetaOnboardingResult> {
        const businesses = await MetaService.getBusinesses(token, runtimeMetaConfig);
        const wabasById = new Map<string, { waba: any; businessId: string | null }>();
        const businessCandidates = [...businesses];

        if (
            runtimeMetaConfig.businessId &&
            !businessCandidates.some(
                (business) => business.id === runtimeMetaConfig.businessId
            )
        ) {
            businessCandidates.push({
                id: runtimeMetaConfig.businessId,
                name: "Configured business",
            });
        }

        for (const business of businessCandidates) {
            try {
                const wabas = await MetaService.getWABA(
                    business.id,
                    token,
                    runtimeMetaConfig
                );
                for (const waba of wabas) {
                    if (waba?.id && !wabasById.has(waba.id)) {
                        wabasById.set(waba.id, {
                            waba,
                            businessId: business.id || null,
                        });
                    }
                }
            } catch {
                console.error("[MetaOnboarding] WABA discovery failed", {
                    businessId: business.id,
                });
            }
        }

        for (const wabaId of MetaOnboardingService.targetIds(
            tokenInfo,
            WHATSAPP_PERMISSIONS
        )) {
            if (!wabasById.has(wabaId)) {
                const waba = await MetaService.getWABAById(
                    wabaId,
                    token,
                    runtimeMetaConfig
                );
                wabasById.set(wabaId, {
                    waba,
                    businessId: waba.businessId || null,
                });
            }
        }

        const registrationPin = String(
            process.env.META_WHATSAPP_REGISTRATION_PIN || ""
        ).trim();
        const accounts: Record<string, unknown>[] = [];

        for (const { waba, businessId } of wabasById.values()) {
            const wabaId = waba.id;
            const permissions = MetaOnboardingService.permissionMap(
                tokenInfo,
                WHATSAPP_PERMISSIONS,
                wabaId
            );
            let subscribed = false;
            let phones: any[] = [];

            try {
                subscribed = await MetaOnboardingService.ensureWabaSubscription(
                    wabaId,
                    token,
                    runtimeMetaConfig
                );
                phones = await MetaService.getPhoneNumbers(
                    wabaId,
                    token,
                    runtimeMetaConfig
                );
            } catch {
                console.error("[MetaOnboarding] WABA setup failed", { wabaId });
            }

            const responseWaba: Record<string, unknown> = {
                businessId,
                wabaId,
                subscribed,
                permissions: {
                    whatsappBusinessManagement:
                        permissions.whatsapp_business_management,
                    whatsappBusinessMessaging:
                        permissions.whatsapp_business_messaging,
                },
                phones: [],
            };

            for (const phone of phones) {
                const phoneNumberId = phone?.id;
                if (!phoneNumberId) continue;

                let registered = MetaOnboardingService.isPhoneRegistered(phone);
                if (!registered && registrationPin) {
                    registered = Boolean(
                        await MetaService.registerPhoneNumber(
                            phoneNumberId,
                            registrationPin,
                            token,
                            runtimeMetaConfig
                        )
                    );
                }

                const status: MetaIntegrationStatus =
                    !MetaOnboardingService.hasAllPermissions(permissions)
                        ? "NEEDS_PERMISSION"
                        : !registered || !subscribed
                            ? "PARTIAL"
                            : "ACTIVE";
                const phoneResponse: Record<string, unknown> = {
                    phoneNumberId,
                    phoneNumber:
                        phone.phone_number || phone.display_phone_number || null,
                    displayPhoneNumber: phone.display_phone_number || null,
                    verifiedName: phone.verified_name || null,
                    registered,
                    subscribed,
                    status,
                };

                try {
                    await saveResource({
                        tenantId,
                        channel: "whatsapp",
                        businessId,
                        wabaId,
                        phoneNumberId,
                        pageId: null,
                        pageName: null,
                        pageAccessToken: null,
                        instagramId: null,
                        username: null,
                        phoneNumber: phoneResponse.phoneNumber as string | null,
                        displayPhoneNumber:
                            phoneResponse.displayPhoneNumber as string | null,
                        verifiedName: phoneResponse.verifiedName as string | null,
                        accessToken: token,
                        systemUserToken: null,
                        wabaSubscribed: subscribed,
                        phoneRegistered: registered,
                        subscribed,
                        permissions: responseWaba.permissions as Record<string, boolean>,
                        phoneRegisterStatus: status,
                        errorCode: null,
                        errorMessage: null,
                    });
                } catch {
                    phoneResponse.status = "ERROR";
                    phoneResponse.errorCode = "STORAGE_ERROR";
                    phoneResponse.message =
                        "Unable to store the WhatsApp phone configuration.";
                }
                (responseWaba.phones as Record<string, unknown>[]).push(phoneResponse);
            }

            if ((responseWaba.phones as unknown[]).length === 0) {
                responseWaba.status = "PARTIAL";
                responseWaba.errorCode = "PHONE_NUMBERS_NOT_FOUND";
            } else {
                const statuses = (responseWaba.phones as Record<string, unknown>[]).map(
                    (phone) => phone.status
                );
                responseWaba.status = statuses.every((status) => status === "ACTIVE")
                    ? "ACTIVE"
                    : "PARTIAL";
            }
            accounts.push(responseWaba);
        }

        return { success: true, channel: "whatsapp", status: "completed", accounts };
    }

    static async connect(
        code: string,
        tenantId: string,
        redirectUri: string,
        channel: MetaChannel,
        runtimeMetaConfig: MetaRuntimeConfig,
        saveResource: SaveResource
    ): Promise<MetaOnboardingResult> {
        const token = await MetaService.exchangeCode(
            code,
            redirectUri,
            runtimeMetaConfig
        );
        const tokenInfo = (await MetaService.debugToken(
            token,
            runtimeMetaConfig
        )) as TokenInfo;

        if (channel === "instagram") {
            return MetaOnboardingService.onboardInstagram(
                tenantId,
                token,
                tokenInfo,
                runtimeMetaConfig,
                saveResource
            );
        }
        if (channel === "messenger") {
            return MetaOnboardingService.onboardMessenger(
                tenantId,
                token,
                tokenInfo,
                runtimeMetaConfig,
                saveResource
            );
        }
        return MetaOnboardingService.onboardWhatsApp(
            tenantId,
            token,
            tokenInfo,
            runtimeMetaConfig,
            saveResource
        );
    }
}
