interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;
    NATS_URL: string | undefined;
    MEET_API_URL: string | undefined;
    AUTHENTICATION_API_URL: string | undefined;
    PHONE_API_URL: string | undefined;
    MEDIA_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
    DB_HOST: string | undefined;
    DB_NAME: string | undefined;
    DB_USER: string | undefined;
    DB_PASSWORD: string | undefined;
    DB_PORT: string | undefined;
    DB_LOGGING: boolean | undefined;
    DB_STRICT_MODE: boolean | undefined;
    DB_CONNECTION_STR: string | undefined;
    DB_NAME_MONGODB: string | undefined;
    SITE_URL: string | undefined;
    PBX_DOMAIN: string | undefined;
    CRYPTO_SECRET: string | undefined;
    LOG_SECURE_CODE: string | undefined;
    PRIVATE_CALL_SECRET: string | undefined;
    EXTERNAL_API_URL: string | undefined;
}
declare const config: Config;
export default config;
