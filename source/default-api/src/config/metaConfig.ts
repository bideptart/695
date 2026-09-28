import CommonHelper from "@/helpers/CommonHelper";

type MetaConfigValues = {
    appId: string;
    appSecret: string;
    graphUrl: string;
    webhookVerifyToken: string;
    oauthVersion: string;
    graphVersion: string;
    instagramGraphUrl: string;
    businessId: string;
    systemUserId: string;
    systemToken: string;
    configIds: {
        whatsapp: string;
        instagram: string;
        messenger: string;
    };
};

const trimValue = (value: unknown): string => String(value ?? "").trim();

const resolveGraphVersion = (graphUrl: string, oauthVersion: string) => {
    const configuredVersion = trimValue(oauthVersion);

    if (configuredVersion) return configuredVersion;

    const versionMatch = trimValue(graphUrl).match(/\/(v\d+\.\d+)(?:\/|$)/);

    return versionMatch?.[1] || "v22.0";
};

const buildMetaConfig = (source?: Partial<{
    appId: string;
    appSecret: string;
    graphUrl: string;
    webhookVerifyToken: string;
    oauthVersion: string;
    instagramGraphUrl: string;
    businessId: string;
    systemUserId: string;
    systemToken: string;
    configIds: {
        whatsapp: string;
        instagram: string;
        messenger: string;
    };
}>): MetaConfigValues => {
    const appId = trimValue(source?.appId);
    const appSecret = trimValue(source?.appSecret);
    const graphUrl = trimValue(source?.graphUrl);
    const webhookVerifyToken = trimValue(source?.webhookVerifyToken);
    const oauthVersionInput = trimValue(source?.oauthVersion);
    const graphVersion = resolveGraphVersion(graphUrl, oauthVersionInput);
    const oauthVersion = oauthVersionInput || graphVersion;
    const businessId = trimValue(source?.businessId);
    const configIds = {
        whatsapp: trimValue(source?.configIds?.whatsapp),
        instagram: trimValue(source?.configIds?.instagram),
        messenger: trimValue(source?.configIds?.messenger),
    };

    return {
        appId,
        appSecret,
        graphUrl,
        webhookVerifyToken,
        oauthVersion,
        graphVersion,
        instagramGraphUrl: trimValue(source?.instagramGraphUrl) || `https://graph.instagram.com/${graphVersion}`,
        businessId,
        systemUserId: trimValue(source?.systemUserId),
        systemToken: trimValue(source?.systemToken),
        configIds,
    };
};

export const metaConfig = buildMetaConfig();

export const getMetaConfig = async (company_uuid: string | null = null, website_uuid: string | null = null): Promise<MetaConfigValues> => {
    const normalizedCompanyUuid = trimValue(company_uuid);
    const normalizedWebsiteUuid = trimValue(website_uuid);

    if (!normalizedCompanyUuid && !normalizedWebsiteUuid) {
        return metaConfig;
    }

    const omniDetails = await CommonHelper.getOmniDetails(normalizedCompanyUuid || null, normalizedWebsiteUuid || null);
    if (!omniDetails) {
        return metaConfig;
    }

    return buildMetaConfig({
        appId: omniDetails.meta_app_id,
        appSecret: omniDetails.meta_app_secret,
        graphUrl: omniDetails.meta_graph_url,
        webhookVerifyToken: omniDetails.webhook_verify_token,
        oauthVersion: omniDetails.meta_oauth_version,
        businessId: omniDetails.meta_business_id,
        systemToken: omniDetails.system_token,
        configIds: {
            whatsapp: omniDetails.meta_config_id_whatsapp,
            instagram: omniDetails.meta_config_id_instagram,
            messenger: omniDetails.meta_config_id_messenger,
        },
    });
};

export type MetaChannel = keyof typeof metaConfig.configIds;
export type MetaRuntimeConfig = MetaConfigValues;
