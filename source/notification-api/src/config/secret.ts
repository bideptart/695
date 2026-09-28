import dotenv from "dotenv";
dotenv.config();

interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;

    MAIN_API_URL: string | undefined;
    TENANT_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
    SMS_API_URL: string | undefined;
    SOCKET_API_URL: string | undefined;
    PRIVATE_CALL_SECRET: string | undefined;

    SMTP_FROM: string | undefined;
    SMTP_HOST: string | undefined;
    SMTP_PORT: string | undefined;
    SMTP_USERNAME: string | undefined;
    SMTP_PASSWORD: string | undefined;

    SMTP_FROM_UCASS: string | undefined;
    SMTP_USERNAME_UCASS: string | undefined;
    SMTP_PASSWORD_UCASS: string | undefined;

    VOIP_URL: string | undefined;
    VOIP_APNS_TOPIC: string | undefined;
    VOIP_PUSH_API_URL: string | undefined;
    VOIP_PEM_FILE_NAME: string | undefined;

    FCM_PROJECT_ID: string | undefined;
    FCM_SERVICE_ACCOUNT_FILE_NAME: string | undefined;

    SENDGRID_FROM: string | undefined;
    SENDGRID_SECRET: string | undefined;

    SUPPORT_EMAIL_UCASS?: string | undefined;
}

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PORT: process.env.PORT,

    MAIN_API_URL: process.env.MAIN_API_URL,
    TENANT_API_URL: process.env.TENANT_API_URL,
    NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,
    SMS_API_URL: process.env.SMS_API_URL,
    SOCKET_API_URL: process.env.SOCKET_API_URL,
    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET,

    SMTP_FROM: process.env.SMTP_FROM,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USERNAME: process.env.SMTP_USERNAME,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,

    SMTP_FROM_UCASS: process.env.SMTP_FROM_UCASS,
    SMTP_USERNAME_UCASS: process.env.SMTP_USERNAME_UCASS,
    SMTP_PASSWORD_UCASS: process.env.SMTP_PASSWORD_UCASS,

    VOIP_URL: process.env.VOIP_URL,
    VOIP_APNS_TOPIC: process.env.VOIP_APNS_TOPIC,
    VOIP_PUSH_API_URL: process.env.VOIP_PUSH_API_URL,
    VOIP_PEM_FILE_NAME: process.env.VOIP_PEM_FILE_NAME,

    FCM_PROJECT_ID: process.env.FCM_PROJECT_ID,
    FCM_SERVICE_ACCOUNT_FILE_NAME: process.env.FCM_SERVICE_ACCOUNT_FILE_NAME,

    SENDGRID_FROM: process.env.SENDGRID_FROM,
    SENDGRID_SECRET: process.env.SENDGRID_SECRET,

    SUPPORT_EMAIL_UCASS: process.env.SUPPORT_EMAIL_UCASS,
};

function parseBooleanEnvVar(value: string | undefined, defaultValue: boolean): boolean {
    if (value === undefined) {
        return defaultValue;
    }
    return value.toLowerCase() === "true";
}

export default config;
