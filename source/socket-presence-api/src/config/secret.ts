import dotenv from "dotenv";
dotenv.config();

interface Config {
    NODE_ENV: string | undefined;
    NATS_URL: string | undefined;
    PORT: string | undefined;

    DB_CONNECTION_STR: string | undefined;
    DB_NAME: string | undefined;
    // DB_LOGGING: boolean | undefined;

    MAIN_API_URL: string | undefined;
    NOTIFICATION_API_URL: string | undefined;
}

const config: Config = {
    NODE_ENV: process.env.NODE_ENV,
    NATS_URL: process.env.NATS_URL,
    PORT: process.env.PORT,

    DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
    DB_NAME: process.env.DB_NAME,
    // DB_LOGGING: parseBooleanEnvVar(process.env.DB_LOGGING, false),

    MAIN_API_URL: process.env.MAIN_API_URL,
    NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,
};

// function parseBooleanEnvVar(
//   value: string | undefined,
//   defaultValue: boolean,
// ): boolean {
//   if (value === undefined) {
//     return defaultValue;
//   }
//   return value.toLowerCase() === "true";
// }

export default config;
