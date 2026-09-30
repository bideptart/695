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
declare const config: Config;
export default config;
