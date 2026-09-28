import dotenv from "dotenv";
dotenv.config();

interface Config {
    [x: string]: any;
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;

    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;

    MAIN_API_URL: string | undefined;
    SECURITY_ALERT_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
    SOCKET_API_URL: string | undefined;

    TELNYX_SEND_SMS_URL: string | undefined;
    TELNYX_SEND_SMS_API_KEY: string | undefined;
    TELNYX_SMS_PROFILE_ID: string | undefined;

    DIDWW_SMS_API_URL: string | undefined;
    DIDWW_SMS_USER_NAME: string | undefined;
    DIDWW_SMS_PASSWORD: string | undefined;
    SMS_NOTIFICATION_FROM: string | undefined;
    SMS_SERVICE_API_URL: string | undefined;
    SMS_SERVICE_API_SECRET: string | undefined;
    SMS_SERVICE_SENDER_ID: string | undefined;

    GRAPH_API_URL: string | undefined;
    INSTAGRAM_API_URL: string | undefined;
    TELEGRAM_API_URL: string | undefined;
    GRAPH_SECRET: string | undefined;
    FACEBOOK_PAGE_SECRET: string | undefined;
    INSTAGRAM_PAGE_SECRET: string | undefined;
    AI_API_URL: string | undefined;

    TEN_DLC_API_PATH: string | undefined;
    CSP_API_KEY: string | undefined;
    CSP_SECRET_KEY: string | undefined;
    PRIVATE_CALL_SECRET: string | undefined;
}

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PORT: process.env.PORT,

    DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
    DB_NAME: process.env.DB_NAME,

    MAIN_API_URL: process.env.MAIN_API_URL,
    SECURITY_ALERT_API_URL: process.env.SECURITY_ALERT_API_URL,
    NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,
    SOCKET_API_URL: process.env.SOCKET_API_URL,

    TELNYX_SEND_SMS_URL: process.env.TELNYX_SEND_SMS_URL,
    TELNYX_SEND_SMS_API_KEY: process.env.TELNYX_SEND_SMS_API_KEY,
    TELNYX_SMS_PROFILE_ID: process.env.TELNYX_SMS_PROFILE_ID,

    DIDWW_SMS_API_URL: process.env.DIDWW_SMS_API_URL,
    DIDWW_SMS_USER_NAME: process.env.DIDWW_SMS_USER_NAME,
    DIDWW_SMS_PASSWORD: process.env.DIDWW_SMS_PASSWORD,
    SMS_NOTIFICATION_FROM: process.env.SMS_NOTIFICATION_FROM,
    SMS_SERVICE_API_URL: process.env.SMS_SERVICE_API_URL,
    SMS_SERVICE_API_SECRET: process.env.SMS_SERVICE_API_SECRET,
    SMS_SERVICE_SENDER_ID: process.env.SMS_SERVICE_SENDER_ID,
    AI_API_URL: process.env.AI_API_URL,

    GRAPH_API_URL: process.env.GRAPH_API_URL,
    GRAPH_SECRET: process.env.GRAPH_SECRET,
    FACEBOOK_PAGE_SECRET: process.env.FACEBOOK_PAGE_SECRET,
    INSTAGRAM_PAGE_SECRET: process.env.INSTAGRAM_PAGE_SECRET,
    INSTAGRAM_API_URL: process.env.INSTAGRAM_API_URL,
    TELEGRAM_API_URL: process.env.TELEGRAM_API_URL,

    TEN_DLC_API_PATH: process.env.TEN_DLC_API_PATH,
    CSP_API_KEY: process.env.CSP_API_KEY,
    CSP_SECRET_KEY: process.env.CSP_SECRET_KEY,
    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET,
};

function parseBooleanEnvVar(value: string | undefined, defaultValue: boolean): boolean {
    if (value === undefined) {
        return defaultValue;
    }
    return value.toLowerCase() === "true";
}

export default config;
