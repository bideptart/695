import Joi from "joi";

export const listOrgValidator = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(25),
    filters: Joi.array()
        .items(
            Joi.object({
                key: Joi.string().required(),
                value: Joi.any().required(),
            })
        )
        .default([]),
});


export const domainAndSourceNameValidator = Joi.object({
    source_name: Joi.string().trim().required().max(60),
    domain: Joi.string().trim().required().max(2048).custom((v, helpers) => {
        try {
            return canonicalDomain(v); // payload https://www.example.com/path -> https://www.example.com
        } catch (e: any) {
            return helpers.message(e.message);
        }
    }),
    api_url: Joi.string().trim().required().max(255).custom((v, helpers) => {
        try {
            const parsedUrl = new URL(v);
            if (!["http:", "https:"].includes(parsedUrl.protocol)) {
                throw new Error("api_url must start with http:// or https://");
            }
            return v.trim();
        } catch (e: any) {
            return helpers.message(e?.message ?? "Invalid api_url");
        }
    }),
});


export const canonicalDomain = (raw: string): string => {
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

export const canonicalZenddeskDomain = (raw: string): string => {
    const input = raw.trim();
    if (!input) throw new Error("domain is required");

    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");

    if (url.protocol !== "https:" || !/^[a-z0-9-]+\.zendesk\.com$/i.test(host)) {
        throw new Error("domain must be in format https://subdomain.zendesk.com");
    }

    if (url.username || url.password || url.port) {
        throw new Error("domain must be in format https://subdomain.zendesk.com");
    }

    if (url.pathname && !/^\/*$/.test(url.pathname)) {
        throw new Error("domain must not contain path");
    }

    if (url.search || url.hash) {
        throw new Error("domain must not contain query or hash");
    }

    return `https://${host}`;
};

export const updateOrganisationValidator = Joi.object({
    domain: Joi.forbidden(),
    source_name: Joi.forbidden(),
    country: Joi.forbidden(),
    address: Joi.forbidden(),
    regards: Joi.forbidden(),
    username: Joi.forbidden(),
    password: Joi.forbidden(),
    sender_email: Joi.forbidden(),
    no_reply_email: Joi.forbidden(),
    copyrights: Joi.forbidden(),
    login_image: Joi.string().trim().allow(null, "").max(100),
    large_logo: Joi.string().trim().allow(null, "").max(100),
    small_logo: Joi.string().trim().allow(null, "").max(100),
    fav_icon: Joi.string().trim().allow(null, "").max(100),
    fav_title: Joi.string().trim().allow(null, "").max(100),
    primary_color: Joi.string().trim().allow(null, "").max(100),
    secondary_color: Joi.string().trim().allow(null, "").max(100),
    active_sidebar_color: Joi.string().trim().allow(null, "").max(100),
    active_sidebar_bg_color: Joi.string().trim().allow(null, "").max(100),
    login_page_bg_color: Joi.string().trim().allow(null, "").max(100),
});


export const addEmailPreferencesValidator = Joi.object({
    email_provider: Joi.string().trim().uppercase().valid("SENDGRID", "SMTP"),
    sendgrid_api_key: Joi.string().trim().allow(null, "").max(255),
    username: Joi.string().trim().allow(null, "").max(100),
    password: Joi.string().trim().allow(null, "").max(200),
    sender_email: Joi.string().trim().email().allow(null, ""),
    no_reply_email: Joi.string().trim().email().allow(null, ""),
    invoice_email: Joi.string().trim().email().allow(null, ""),
    regards: Joi.string().trim().allow(null, "").max(200),
    address: Joi.string().trim().allow(null, "").max(500),
    copyrights: Joi.string().trim().allow(null, "").max(500),
    facebook_link: Joi.string().trim().allow(null, "").max(500),
    facebook_logo: Joi.string().trim().allow(null, "").max(100),
    linkedin_link: Joi.string().trim().allow(null, "").max(500),
    linkedin_logo: Joi.string().trim().allow(null, "").max(100),
    twitter_link: Joi.string().trim().allow(null, "").max(500),
    twitter_logo: Joi.string().trim().allow(null, "").max(100),
    youtube_link: Joi.string().trim().allow(null, "").max(500),
    youtube_logo: Joi.string().trim().allow(null, "").max(100),
    app_store_link: Joi.string().trim().allow(null, "").max(500),
    app_store_logo: Joi.string().trim().allow(null, "").max(100),
    google_play_link: Joi.string().trim().allow(null, "").max(500),
    google_play_logo: Joi.string().trim().allow(null, "").max(100),
});

export const toggleStatusValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36),
    status: Joi.number().valid(0, 1).required(),
});


export const getMetaDataValidator = Joi.object({
    domain: Joi.string().trim().required().max(100).custom((v, helpers) => {
        try {
            return canonicalDomain(v);
        } catch (e: any) {
            return helpers.message(e.message);
        }
    }),
});

export const addStripeValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    stripe_account_name: Joi.string().trim().allow(null, "").max(255).optional().messages({
        "string.base": "stripe_account_name should be of type string",
        "string.max": "stripe_account_name must be less than or equal to 255 characters long",
    }),
    stripe_publish_key: Joi.string().trim().required().max(255).messages({
        "string.base": "stripe_publish_key should be of type string",
        "string.empty": "stripe_publish_key can not be empty",
        "string.max": "stripe_publish_key must be less than or equal to 255 characters long",
        "any.required": "stripe_publish_key is required",
    }),
    stripe_secret_key: Joi.string().trim().required().max(255).messages({
        "string.base": "stripe_secret_key should be of type string",
        "string.empty": "stripe_secret_key can not be empty",
        "string.max": "stripe_secret_key must be less than or equal to 255 characters long",
        "any.required": "stripe_secret_key is required",
    }),
    stripe_webhook_secret: Joi.string().trim().required().max(255).messages({
        "string.base": "stripe_webhook_secret should be of type string",
        "string.empty": "stripe_webhook_secret can not be empty",
        "string.max": "stripe_webhook_secret must be less than or equal to 255 characters long",
        "any.required": "stripe_webhook_secret is required",
    }),
});

export const addAIValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    ai_details: Joi.object({
        llm_provider: Joi.string().trim().valid("azure", "google").required().messages({
            "any.only": "llm_provider must be azure or google",
            "any.required": "llm_provider is required",
        }),
        chat_model: Joi.string().trim().required().max(255).messages({
            "string.empty": "chat_model can not be empty",
            "any.required": "chat_model is required",
        }),
        embedding_model: Joi.string().trim().required().max(255).messages({
            "string.empty": "embedding_model can not be empty",
            "any.required": "embedding_model is required",
        }),
        stt_provider: Joi.string().trim().valid("azure", "google", "deepgram").required().messages({
            "any.only": "stt_provider must be azure, google, or deepgram",
            "any.required": "stt_provider is required",
        }),
        stt_model: Joi.string().trim().required().max(255).messages({
            "string.empty": "stt_model can not be empty",
            "any.required": "stt_model is required",
        }),
        tts_provider: Joi.string().trim().valid("azure", "google").required().messages({
            "any.only": "tts_provider must be azure or google",
            "any.required": "tts_provider is required",
        }),
        tts_model: Joi.string().trim().required().max(255).messages({
            "string.empty": "tts_model can not be empty",
            "any.required": "tts_model is required",
        }),
        llm_azure_endpoint: Joi.string().trim().allow("").max(5000),
        llm_azure_api_version: Joi.string().trim().allow("").max(255),
        llm_azure_key: Joi.string().trim().allow("").max(5000),
        llm_gemini_key: Joi.string().trim().allow("").max(5000),
        stt_azure_region: Joi.string().trim().allow("").max(255),
        stt_azure_key: Joi.string().trim().allow("").max(5000),
        stt_google_credentials: Joi.string().trim().allow("").max(10000),
        stt_deepgram_key: Joi.string().trim().allow("").max(5000),
        tts_azure_region: Joi.string().trim().allow("").max(255),
        tts_azure_key: Joi.string().trim().allow("").max(5000),
        tts_google_credentials: Joi.string().trim().allow("").max(10000),
    }).required().messages({
        "object.base": "ai_details should be of type object",
        "any.required": "ai_details is required",
    }),
});

export const addOmniValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    omni_details: Joi.object({
        meta_app_id: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_app_id should be of type string",
            "string.empty": "meta_app_id can not be empty",
            "string.max": "meta_app_id must be less than or equal to 255 characters long",
            "any.required": "meta_app_id is required",
        }),
        meta_app_secret: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_app_secret should be of type string",
            "string.empty": "meta_app_secret can not be empty",
            "string.max": "meta_app_secret must be less than or equal to 255 characters long",
            "any.required": "meta_app_secret is required",
        }),
        meta_graph_url: Joi.string().trim().uri({
            scheme: ["http", "https"],
        }).required().max(255).messages({
            "string.base": "meta_graph_url should be of type string",
            "string.empty": "meta_graph_url can not be empty",
            "string.uri": "meta_graph_url must be a valid URL",
            "string.max": "meta_graph_url must be less than or equal to 255 characters long",
            "any.required": "meta_graph_url is required",
        }),
        webhook_verify_token: Joi.string().trim().required().max(255).messages({
            "string.base": "webhook_verify_token should be of type string",
            "string.empty": "webhook_verify_token can not be empty",
            "string.max": "webhook_verify_token must be less than or equal to 255 characters long",
            "any.required": "webhook_verify_token is required",
        }),
        system_token: Joi.string().trim().required().max(5000).messages({
            "string.base": "system_token should be of type string",
            "string.empty": "system_token can not be empty",
            "string.max": "system_token must be less than or equal to 5000 characters long",
            "any.required": "system_token is required",
        }),
        meta_oauth_version: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_oauth_version should be of type string",
            "string.empty": "meta_oauth_version can not be empty",
            "string.max": "meta_oauth_version must be less than or equal to 255 characters long",
            "any.required": "meta_oauth_version is required",
        }),
        meta_business_id: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_business_id should be of type string",
            "string.empty": "meta_business_id can not be empty",
            "string.max": "meta_business_id must be less than or equal to 255 characters long",
            "any.required": "meta_business_id is required",
        }),
        meta_config_id_whatsapp: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_config_id_whatsapp should be of type string",
            "string.empty": "meta_config_id_whatsapp can not be empty",
            "string.max": "meta_config_id_whatsapp must be less than or equal to 255 characters long",
            "any.required": "meta_config_id_whatsapp is required",
        }),
        meta_config_id_instagram: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_config_id_instagram should be of type string",
            "string.empty": "meta_config_id_instagram can not be empty",
            "string.max": "meta_config_id_instagram must be less than or equal to 255 characters long",
            "any.required": "meta_config_id_instagram is required",
        }),
        meta_config_id_messenger: Joi.string().trim().required().max(255).messages({
            "string.base": "meta_config_id_messenger should be of type string",
            "string.empty": "meta_config_id_messenger can not be empty",
            "string.max": "meta_config_id_messenger must be less than or equal to 255 characters long",
            "any.required": "meta_config_id_messenger is required",
        }),
    }).required().messages({
        "object.base": "omni_details should be of type object",
        "any.required": "omni_details is required",
    }),
});

export const addGoogleValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    google_details: Joi.object().unknown(true).required().messages({
        "object.base": "google_details should be of type object",
        "any.required": "google_details is required",
    }),
});

export const addAzureValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    azure_details: Joi.object({
        clientId: Joi.string().trim().required().max(255).messages({
            "string.base": "clientId should be of type string",
            "string.empty": "clientId can not be empty",
            "string.max": "clientId must be less than or equal to 255 characters long",
            "any.required": "clientId is required",
        }),
        authority: Joi.string().trim().required().max(255).messages({
            "string.base": "authority should be of type string",
            "string.empty": "authority can not be empty",
            "string.max": "authority must be less than or equal to 255 characters long",
            "any.required": "authority is required",
        }),
        clientSecret: Joi.string().trim().required().max(255).messages({
            "string.base": "clientSecret should be of type string",
            "string.empty": "clientSecret can not be empty",
            "string.max": "clientSecret must be less than or equal to 255 characters long",
            "any.required": "clientSecret is required",
        }),
    }).required().messages({
        "object.base": "azure_details should be of type object",
        "any.required": "azure_details is required",
    }),
});

export const addTelnyxValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    telnyx_details: Joi.object({
        telnyx_api_key: Joi.string().trim().required().max(255).messages({
            "string.base": "telnyx_api_key should be of type string",
            "string.empty": "telnyx_api_key can not be empty",
            "string.max": "telnyx_api_key must be less than or equal to 255 characters long",
            "any.required": "telnyx_api_key is required",
        }),
        telnyx_fax_connection_id: Joi.string().trim().required().max(255).messages({
            "string.base": "telnyx_fax_connection_id should be of type string",
            "string.empty": "telnyx_fax_connection_id can not be empty",
            "string.max": "telnyx_fax_connection_id must be less than or equal to 255 characters long",
            "any.required": "telnyx_fax_connection_id is required",
        }),
    }).required().messages({
        "object.base": "telnyx_details should be of type object",
        "any.required": "telnyx_details is required",
    }),
});

export const addHubspotValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    hubspot_details: Joi.object({
        app_id: Joi.string().trim().required().max(255).messages({
            "string.base": "app_id should be of type string",
            "string.empty": "app_id can not be empty",
            "string.max": "app_id must be less than or equal to 255 characters long",
            "any.required": "app_id is required",
        }),
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
        developer_api_key: Joi.string().trim().required().max(5000).messages({
            "string.base": "developer_api_key should be of type string",
            "string.empty": "developer_api_key can not be empty",
            "string.max": "developer_api_key must be less than or equal to 5000 characters long",
            "any.required": "developer_api_key is required",
        }),
    }).required().messages({
        "object.base": "hubspot_details should be of type object",
        "any.required": "hubspot_details is required",
    }),
});

export const addZohoValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    zoho_details: Joi.object({
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
    }).required().messages({
        "object.base": "zoho_details should be of type object",
        "any.required": "zoho_details is required",
    }),
});

export const addMondayValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    monday_details: Joi.object({
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
        signing_secret: Joi.string().trim().required().max(255).messages({
            "string.base": "signing_secret should be of type string",
            "string.empty": "signing_secret can not be empty",
            "string.max": "signing_secret must be less than or equal to 255 characters long",
            "any.required": "signing_secret is required",
        }),
        app_id: Joi.string().trim().required().max(255).messages({
            "string.base": "app_id should be of type string",
            "string.empty": "app_id can not be empty",
            "string.max": "app_id must be less than or equal to 255 characters long",
            "any.required": "app_id is required",
        }),
        app_slug: Joi.string().trim().required().max(255).messages({
            "string.base": "app_slug should be of type string",
            "string.empty": "app_slug can not be empty",
            "string.max": "app_slug must be less than or equal to 255 characters long",
            "any.required": "app_slug is required",
        }),
    }).required().messages({
        "object.base": "monday_details should be of type object",
        "any.required": "monday_details is required",
    }),
});

export const addPipedriveValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    pipedrive_details: Joi.object({
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
    }).required().messages({
        "object.base": "pipedrive_details should be of type object",
        "any.required": "pipedrive_details is required",
    }),
});

export const addZenddeskValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    zenddesk_details: Joi.object({
        domain: Joi.string().trim().required().custom((value, helpers) => {
            try {
                return canonicalZenddeskDomain(value);
            } catch (error: any) {
                return helpers.message(error?.message ?? "Invalid domain");
            }
        }).messages({
            "string.base": "domain should be of type string",
            "string.empty": "domain can not be empty",
            "any.required": "domain is required",
        }),
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
    }).required().messages({
        "object.base": "zenddesk_details should be of type object",
        "any.required": "zenddesk_details is required",
    }),
});

export const addSalesforceValidator = Joi.object({
    uuid: Joi.string().trim().required().max(36).messages({
        "string.base": "uuid should be of type string",
        "string.empty": "uuid can not be empty",
        "string.max": "uuid must be less than or equal to 36 characters long",
        "any.required": "uuid is required",
    }),
    salesforce_details: Joi.object({
        client_id: Joi.string().trim().required().max(255).messages({
            "string.base": "client_id should be of type string",
            "string.empty": "client_id can not be empty",
            "string.max": "client_id must be less than or equal to 255 characters long",
            "any.required": "client_id is required",
        }),
        client_secret: Joi.string().trim().required().max(5000).messages({
            "string.base": "client_secret should be of type string",
            "string.empty": "client_secret can not be empty",
            "string.max": "client_secret must be less than or equal to 5000 characters long",
            "any.required": "client_secret is required",
        }),
    }).required().messages({
        "object.base": "salesforce_details should be of type object",
        "any.required": "salesforce_details is required",
    }),
});
