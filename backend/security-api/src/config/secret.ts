import dotenv from "dotenv";
dotenv.config();

interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;
    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    PRIVATE_CALL_SECRET: string | undefined;
    TELNYX_API_KEY: string | undefined;
    CORS_ALLOWED_ORIGINS: string[];
    NOTIFICATION_API_URL: string;
    MAIN_API_URL: string | undefined;
    SECURITY_ALERT_EMAIL_DRIVER: string;
    SECURITY_ALERT_DASHBOARD_URL: string;
    SECURITY_ALERT_RECIPIENTS_JSON: string | undefined;
    SECURITY_ALERT_SMS_PROVIDER: string;
    REDIS_ENABLED: boolean;
    REDIS_REQUIRED: boolean;
    REDIS_URL: string | undefined;
    REDIS_HOST: string | undefined;
    REDIS_PORT: number;
    REDIS_USERNAME: string | undefined;
    REDIS_PASSWORD: string | undefined;
    REDIS_DB: number;
    REDIS_TLS: boolean;
    REDIS_KEY_PREFIX: string;
}

const parseBoolean = (value: string | undefined, defaultValue: boolean) => {
    if (typeof value !== "string" || value.trim() === "") {
        return defaultValue;
    }

    return value.trim().toLowerCase() !== "false";
};

const parseNumber = (value: string | undefined, defaultValue: number) => {
    const normalizedValue = Number(value);
    return Number.isFinite(normalizedValue) ? normalizedValue : defaultValue;
};

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PORT: process.env.PORT,
    DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
    DB_NAME: process.env.DB_NAME,
    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET,
    TELNYX_API_KEY: process.env.TELNYX_API_KEY,
    CORS_ALLOWED_ORIGINS: String(process.env.CORS_ALLOWED_ORIGINS || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL || "http://127.0.0.1:3002/api/v1",
    MAIN_API_URL: process.env.MAIN_API_URL,
    SECURITY_ALERT_EMAIL_DRIVER: process.env.SECURITY_ALERT_EMAIL_DRIVER || "DIRECT",
    SECURITY_ALERT_DASHBOARD_URL: process.env.SECURITY_ALERT_DASHBOARD_URL || "https://admin-dev.callmama.com/alerts",
    SECURITY_ALERT_RECIPIENTS_JSON: process.env.SECURITY_ALERT_RECIPIENTS_JSON,
    SECURITY_ALERT_SMS_PROVIDER: process.env.SECURITY_ALERT_SMS_PROVIDER || "DIDWW",
    REDIS_ENABLED: parseBoolean(process.env.REDIS_ENABLED, true),
    REDIS_REQUIRED: parseBoolean(process.env.REDIS_REQUIRED, true),
    REDIS_URL: process.env.REDIS_URL,
    REDIS_HOST: process.env.REDIS_HOST,
    REDIS_PORT: parseNumber(process.env.REDIS_PORT, 6379),
    REDIS_USERNAME: process.env.REDIS_USERNAME,
    REDIS_PASSWORD: process.env.REDIS_PASSWORD,
    REDIS_DB: parseNumber(process.env.REDIS_DB, 0),
    REDIS_TLS: parseBoolean(process.env.REDIS_TLS, false),
    REDIS_KEY_PREFIX: process.env.REDIS_KEY_PREFIX || "security_alerts:",
};

export default config;
