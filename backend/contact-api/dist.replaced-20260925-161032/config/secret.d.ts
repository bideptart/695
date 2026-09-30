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
    REDIS_HOST: string | undefined;
    REDIS_PORT: string | undefined;
    REDIS_PASSWORD: string | undefined;
    REDIS_ENABLED: boolean;
    CRM_INTEGRATION_PORT: string | undefined;
}
declare const config: Config;
export default config;
