interface Config {
    ENVIRONMENT: string | undefined;
    SERVER: string | undefined;
    PORT: string | undefined;
    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    MAIN_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
    PRIVATE_CALL_SECRET: string;
    SOCKET_MAX_CONNECTIONS_PER_TOKEN: number;
}
declare const config: Config;
export default config;
