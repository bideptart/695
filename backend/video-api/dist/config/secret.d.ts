interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;
    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    MAIN_API_URL: string | undefined;
    SOCKET_API_URL: string | undefined;
    MEETING_SLUG: string | undefined;
    NATS_URL: string | undefined;
}
declare const config: Config;
export default config;
