import dotenv from "dotenv";
dotenv.config();

interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;
    NATS_URL: string | undefined;
    NATS_ENABLED: boolean;

    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    MAIN_DB_URI: string | undefined;

    TENANT_DB_HOST: string | undefined;
    TENANT_DB_USERNAME: string | undefined;
    TENANT_DB_PASSWORD: string | undefined;
    TENANT_DB_CONNECTION_STR: string | undefined;

    REDIS_HOST: string | undefined
    REDIS_PORT: string | undefined
    REDIS_PASSWORD: string | undefined;
    REDIS_ENABLED: boolean;
    CRM_INTEGRATION_PORT: string | undefined;
    // MAIN_API_URL: string | undefined;
    // NOTIFICATION_API_URL: string | undefined;
    // SOCKET_API_URL: string | undefined;
}

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PORT: process.env.PORT,
    NATS_URL: process.env.SERVER,
    NATS_ENABLED: parseBooleanEnvVar(process.env.NATS_ENABLED, true),

    DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
    DB_NAME: process.env.DB_NAME,
    MAIN_DB_URI: process.env.MAIN_DB_URI,

    TENANT_DB_HOST: process.env.TENANT_DB_HOST,
    TENANT_DB_USERNAME: process.env.TENANT_DB_USERNAME,
    TENANT_DB_PASSWORD: process.env.TENANT_DB_PASSWORD,
    TENANT_DB_CONNECTION_STR: process.env.TENANT_DB_CONNECTION_STR,


    REDIS_HOST: process.env.REDIS_HOST,
    REDIS_PORT: process.env.REDIS_PORT,
    REDIS_PASSWORD: process.env.REDIS_PASSWORD,
    REDIS_ENABLED: parseBooleanEnvVar(process.env.REDIS_ENABLED, true),
    CRM_INTEGRATION_PORT: process.env.CRM_INTEGRATION_PORT,
    // MAIN_API_URL: process.env.MAIN_API_URL,
    // NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,
    // SOCKET_API_URL: process.env.SOCKET_API_URL,
};

function parseBooleanEnvVar(value: string | undefined, defaultValue: boolean): boolean {
    if (value === undefined) {
        return defaultValue;
    }
    return value.toLowerCase() === "true";
}

export default config;
