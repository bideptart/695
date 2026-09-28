import dotenv from "dotenv";
dotenv.config();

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

const config: Config = {
  NODE_ENV: process.env.NODE_ENV,
  API_NAME: process.env.API_NAME,
  PORT: process.env.PORT,

  DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
  DB_NAME: process.env.DB_NAME,

  MAIN_API_URL: process.env.MAIN_API_URL,
  SOCKET_API_URL: process.env.SOCKET_API_URL,

  MEETING_SLUG: process.env.MEETING_SLUG,

  NATS_URL: process.env.NATS_URL,
};

function parseBooleanEnvVar(
  value: string | undefined,
  defaultValue: boolean,
): boolean {
  if (value === undefined) {
    return defaultValue;
  }
  return value.toLowerCase() === "true";
}

export default config;
