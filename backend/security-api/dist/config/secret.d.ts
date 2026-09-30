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
declare const config: Config;
export default config;
