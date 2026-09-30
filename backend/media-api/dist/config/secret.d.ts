interface Config {
    NODE_ENV: string | undefined;
    API_NAME: string | undefined;
    PORT: string | undefined;
    WASABI_BUCKET: string | undefined;
    WASABI_BUCKET_REGION: string | undefined;
    WASABI_ENDPOINT: string | undefined;
    WASABI_KEYS: string | undefined;
    WASABI_SECRETS: string | undefined;
}
declare const config: Config;
export default config;
