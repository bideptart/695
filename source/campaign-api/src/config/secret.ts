import dotenv from "dotenv";
dotenv.config();

interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PROJECT: string | undefined;
    PORT: string | undefined;
    REDIS_ENABLED: boolean;

    DB_CONNECTION_STR: string | undefined;
    TENANT_DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;

    TENANT_DB_HOST: string | undefined;
    TENANT_DB_USERNAME: string | undefined;
    TENANT_DB_PASSWORD: string | undefined;
    TENANT_DB_AUTH_SOURCE: string | undefined;

    MAIN_API_URL: string | undefined;
    TENANT_PORT: string | undefined;
    TENANT_API_TIMEOUT_MS: string | undefined;
    PRIVATE_CALL_SECRET: string | undefined;
    AI_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
    SOCKET_API_URL: string | undefined;
    NATS_SERVER: string | undefined;
    DOMAIN_PREFIX: string | undefined;
    DOMAIN_SUFFIX: string | undefined;
}

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PROJECT: process.env.PROJECT,
    PORT: process.env.PORT,
    REDIS_ENABLED: parseBooleanEnvVar(process.env.REDIS_ENABLED, true),

    DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
    TENANT_DB_CONNECTION_STR: process.env.TENANT_DB_CONNECTION_STR,
    DB_NAME: process.env.DB_NAME,

    TENANT_DB_HOST: process.env.TENANT_DB_HOST,
    TENANT_DB_USERNAME: process.env.TENANT_DB_USERNAME,
    TENANT_DB_PASSWORD: process.env.TENANT_DB_PASSWORD,
    TENANT_DB_AUTH_SOURCE: process.env.TENANT_DB_AUTH_SOURCE,

    MAIN_API_URL: process.env.MAIN_API_URL,
    TENANT_PORT: process.env.TENANT_PORT,
    TENANT_API_TIMEOUT_MS: process.env.TENANT_API_TIMEOUT_MS,
    PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET,
    AI_API_URL: process.env.AI_API_URL,
    NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,
    SOCKET_API_URL: process.env.SOCKET_API_URL,
    NATS_SERVER: process.env.NATS_SERVER,
    DOMAIN_PREFIX: process.env.DOMAIN_PREFIX,
    DOMAIN_SUFFIX: process.env.DOMAIN_SUFFIX,
};

function parseBooleanEnvVar(
    value: string | undefined,
    defaultValue: boolean,
): boolean {
    if (value === undefined) {
        return defaultValue;
    }
    return value.toLowerCase() === "true";
}

export default config;
