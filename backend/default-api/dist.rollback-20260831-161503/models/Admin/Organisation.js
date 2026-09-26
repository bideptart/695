"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
class WebsiteSettings extends sequelize_1.Model {
    toJSON() {
        const attributes = Object.assign({}, this.get());
        delete attributes.id;
        return attributes;
    }
}
WebsiteSettings.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        unique: true
    },
    source_name: {
        type: sequelize_1.DataTypes.STRING(60),
        allowNull: false,
        unique: true
    },
    domain: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
        unique: true
    },
    sub_domain: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    api_url: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    email_provider: {
        type: sequelize_1.DataTypes.ENUM("SENDGRID", "SMTP"),
        allowNull: false,
        defaultValue: "SENDGRID",
    },
    sendgrid_api_key: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    username: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    password: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: true,
    },
    sender_email: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    no_reply_email: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    invoice_email: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    stripe_account_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    stripe_publish_key: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    stripe_secret_key: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    stripe_webhook_secret: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    ai_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    azure_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    telnyx_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    hubspot_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    zoho_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    monday_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    pipedrive_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    zenddesk_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    salesforce_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    google_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    omni_details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    regards: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: true,
    },
    login_image: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    large_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    small_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    fav_icon: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    fav_title: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    primary_color: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    secondary_color: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    facebook_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    facebook_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    linkedin_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    linkedin_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    twitter_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    twitter_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    youtube_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    youtube_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    app_store_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    app_store_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    google_play_link: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    google_play_logo: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    deleted_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    address: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    copyrights: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    status: {
        type: sequelize_1.DataTypes.SMALLINT,
        allowNull: true,
    },
    active_sidebar_color: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    active_sidebar_bg_color: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    login_page_bg_color: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "website_settings",
    modelName: "website_settings",
    timestamps: false,
});
exports.default = WebsiteSettings;
