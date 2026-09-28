import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";

export interface IAiDetails {
    llm_provider?: string;
    embedding_model?: string;
    stt_provider?: string;
    stt_model?: string;
    tts_provider?: string;
    tts_model?: string;
    llm_azure_endpoint?: string;
    llm_azure_api_version?: string;
    llm_azure_key?: string;
    llm_gemini_key?: string;
    stt_azure_region?: string;
    stt_azure_key?: string;
    stt_google_credentials?: string;
    stt_deepgram_key?: string;
    tts_azure_region?: string;
    tts_azure_key?: string;
    tts_google_credentials?: string;
    chat_model?: string;
}

export interface IAzureDetails {
    clientId: string;
    authority: string;
    clientSecret: string;
}

export interface ITelnyxDetails {
    telnyx_api_key: string;
    telnyx_fax_connection_id: string;
}

export interface IHubspotDetails {
    app_id: string;
    client_id: string;
    client_secret: string;
    developer_api_key: string;
}

export interface IZohoDetails {
    client_id: string;
    client_secret: string;
}

export interface IMondayDetails {
    client_id: string;
    client_secret: string;
    signing_secret: string;
    app_id: string;
    app_slug: string;
}

export interface IPipedriveDetails {
    client_id: string;
    client_secret: string;
}

export interface IZenddeskDetails {
    domain: string;
    client_id: string;
    client_secret: string;
}

export interface ISalesforceDetails {
    client_id: string;
    client_secret: string;
}

export interface IOmniDetails {
    meta_app_id: string;
    meta_app_secret: string;
    meta_graph_url: string;
    webhook_verify_token: string;
    system_token: string;
    meta_oauth_version: string;
    meta_business_id: string;
    meta_config_id_whatsapp: string;
    meta_config_id_instagram: string;
    meta_config_id_messenger: string;
}

interface WebsiteSettingsAttributes {
    id?: number;
    uuid?: string;
    source_name: string;
    domain?: string | null;
    sub_domain?: string | null;
    api_url?: string | null;
    email_provider?: "SENDGRID" | "SMTP";
    sendgrid_api_key?: string | null;
    username?: string | null;
    password?: string | null;
    sender_email?: string | null;
    no_reply_email?: string | null;
    invoice_email?: string | null;
    stripe_account_name?: string | null;
    stripe_publish_key?: string | null;
    stripe_secret_key?: string | null;
    stripe_webhook_secret?: string | null;
    ai_details?: IAiDetails | null;
    azure_details?: IAzureDetails | null;
    telnyx_details?: ITelnyxDetails | null;
    hubspot_details?: IHubspotDetails | null;
    zoho_details?: IZohoDetails | null;
    monday_details?: IMondayDetails | null;
    pipedrive_details?: IPipedriveDetails | null;
    zenddesk_details?: IZenddeskDetails | null;
    salesforce_details?: ISalesforceDetails | null;
    google_details?: Record<string, any> | null;
    omni_details?: IOmniDetails | null;
    regards?: string | null;
    login_image?: string | null;
    large_logo?: string | null;
    small_logo?: string | null;
    fav_icon?: string | null;
    fav_title?: string | null;
    active_sidebar_color?: string | null;
    active_sidebar_bg_color?: string | null;
    login_page_bg_color?: string | null;
    primary_color?: string | null;
    secondary_color?: string | null;
    facebook_link?: string | null;
    facebook_logo?: string | null;
    linkedin_link?: string | null;
    linkedin_logo?: string | null;
    twitter_link?: string | null;
    twitter_logo?: string | null;
    youtube_link?: string | null;
    youtube_logo?: string | null;
    app_store_link?: string | null;
    app_store_logo?: string | null;
    google_play_link?: string | null;
    google_play_logo?: string | null;
    address?: string | null;
    copyrights?: string | null;
    status?: number | null;
    created_at?: Date;
    updated_at?: Date;
    deleted_at?: Date;
}

interface WebsiteSettingsCreationAttributes extends Optional<WebsiteSettingsAttributes,
    | "id"
    | "uuid"
    | "domain"
    | "sub_domain"
    | "api_url"
    | "email_provider"
    | "sendgrid_api_key"
    | "username"
    | "password"
    | "sender_email"
    | "no_reply_email"
    | "invoice_email"
    | "stripe_account_name"
    | "stripe_publish_key"
    | "stripe_secret_key"
    | "stripe_webhook_secret"
    | "ai_details"
    | "azure_details"
    | "telnyx_details"
    | "hubspot_details"
    | "zoho_details"
    | "monday_details"
    | "pipedrive_details"
    | "zenddesk_details"
    | "salesforce_details"
    | "google_details"
    | "omni_details"
    | "regards"
    | "login_image"
    | "large_logo"
    | "small_logo"
    | "fav_icon"
    | "fav_title"
    | "active_sidebar_color"
    | "active_sidebar_bg_color"
    | "login_page_bg_color"
    | "primary_color"
    | "secondary_color"
    | "facebook_link"
    | "facebook_logo"
    | "linkedin_link"
    | "linkedin_logo"
    | "twitter_link"
    | "twitter_logo"
    | "youtube_link"
    | "youtube_logo"
    | "app_store_link"
    | "app_store_logo"
    | "google_play_link"
    | "google_play_logo"
    | "address"
    | "copyrights"
    | "status"
    | "created_at"
    | "updated_at"
    | "deleted_at"
> { }

class WebsiteSettings extends Model<WebsiteSettingsAttributes, WebsiteSettingsCreationAttributes> implements WebsiteSettingsAttributes {
    public id!: number;
    public uuid!: string;
    public source_name!: string;
    public domain!: string | null;
    public sub_domain!: string | null;
    public api_url!: string | null;
    public email_provider!: "SENDGRID" | "SMTP";
    public sendgrid_api_key!: string | null;
    public username!: string | null;
    public password!: string | null;
    public sender_email!: string | null;
    public no_reply_email!: string | null;
    public invoice_email!: string | null;
    public stripe_account_name!: string | null;
    public stripe_publish_key!: string | null;
    public stripe_secret_key!: string | null;
    public stripe_webhook_secret!: string | null;
    public ai_details!: IAiDetails | null;
    public azure_details!: IAzureDetails | null;
    public telnyx_details!: ITelnyxDetails | null;
    public hubspot_details!: IHubspotDetails | null;
    public zoho_details!: IZohoDetails | null;
    public monday_details!: IMondayDetails | null;
    public pipedrive_details!: IPipedriveDetails | null;
    public zenddesk_details!: IZenddeskDetails | null;
    public salesforce_details!: ISalesforceDetails | null;
    public google_details!: Record<string, any> | null;
    public omni_details!: IOmniDetails | null;
    public regards!: string | null;
    public login_image!: string | null;
    public large_logo!: string | null;
    public small_logo!: string | null;
    public fav_icon!: string | null;
    public fav_title!: string | null;
    public active_sidebar_color!: string | null
    public active_sidebar_bg_color!: string | null
    public login_page_bg_color!: string | null
    public primary_color!: string | null;
    public address!: string | null;
    public facebook_link!: string | null;
    public facebook_logo!: string | null;
    public linkedin_link!: string | null;
    public linkedin_logo!: string | null;
    public twitter_link!: string | null;
    public twitter_logo!: string | null;
    public youtube_link!: string | null;
    public youtube_logo!: string | null;
    public app_store_link!: string | null;
    public app_store_logo!: string | null;
    public google_play_link!: string | null;
    public google_play_logo!: string | null;
    public copyrights!: string | null;
    public status!: number | null;
    public secondary_color!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
    public readonly deleted_at!: Date;

    public toJSON(): WebsiteSettingsAttributes {
        const attributes = { ...this.get() } as WebsiteSettingsAttributes;
        delete attributes.id;
        return attributes;
    }
}

WebsiteSettings.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: DataTypes.UUIDV4,
            unique: true
        },
        source_name: {
            type: DataTypes.STRING(60),
            allowNull: false,
            unique: true
        },
        domain: {
            type: DataTypes.STRING(100),
            allowNull: true,
            unique: true
        },
        sub_domain: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        api_url: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        email_provider: {
            type: DataTypes.ENUM("SENDGRID", "SMTP"),
            allowNull: false,
            defaultValue: "SENDGRID",
        },
        sendgrid_api_key: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        username: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        password: {
            type: DataTypes.STRING(200),
            allowNull: true,
        },
        sender_email: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        no_reply_email: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        invoice_email: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        stripe_account_name: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        stripe_publish_key: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        stripe_secret_key: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        stripe_webhook_secret: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        ai_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        azure_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        telnyx_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        hubspot_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        zoho_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        monday_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        pipedrive_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        zenddesk_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        salesforce_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        google_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        omni_details: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        regards: {
            type: DataTypes.STRING(200),
            allowNull: true,
        },
        login_image: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        large_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        small_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        fav_icon: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        fav_title: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        primary_color: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        secondary_color: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        facebook_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        facebook_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        linkedin_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        linkedin_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        twitter_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        twitter_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        youtube_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        youtube_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        app_store_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        app_store_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        google_play_link: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        google_play_logo: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        deleted_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        address: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        copyrights: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        status: {
            type: DataTypes.SMALLINT,
            allowNull: true,
        },
        active_sidebar_color: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        active_sidebar_bg_color: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        login_page_bg_color: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
    },
    {
        sequelize,
        tableName: "website_settings",
        modelName: "website_settings",
        timestamps: false,
    }
);

export default WebsiteSettings;
