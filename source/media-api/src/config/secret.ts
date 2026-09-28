import dotenv from "dotenv";
dotenv.config();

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

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    API_NAME: process.env.API_NAME,
    PORT: process.env.PORT,

    WASABI_BUCKET: process.env.WASABI_BUCKET,
    WASABI_BUCKET_REGION: process.env.WASABI_BUCKET_REGION,
    WASABI_ENDPOINT: process.env.WASABI_ENDPOINT,
    WASABI_KEYS: process.env.WASABI_KEYS,
    WASABI_SECRETS: process.env.WASABI_SECRETS,
};

function parseBooleanEnvVar(value: string | undefined, defaultValue: boolean): boolean {
    if (value === undefined) {
        return defaultValue;
    }
    return value.toLowerCase() === "true";
}

export default config;
