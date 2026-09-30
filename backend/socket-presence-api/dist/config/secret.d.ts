interface Config {
    NODE_ENV: string | undefined;
    NATS_URL: string | undefined;
    PORT: string | undefined;
    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    MAIN_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
}
declare const config: Config;
export default config;
