import dotenv from "dotenv";
dotenv.config();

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
  // STUN_URL: string | undefined;
  // TURN_URL: string | undefined;
  // WSS_URL: string | undefined;
  // STUN_PASSWORD: string | undefined;
  PBX_DOMAIN: string | undefined;

  CRYPTO_SECRET: string | undefined;

  LOG_SECURE_CODE: string | undefined;

  PRIVATE_CALL_SECRET: string | undefined;

  EXTERNAL_API_URL: string | undefined;
}

const config: Config = {
  NODE_ENV: process.env.NODE_ENV,
  API_NAME: process.env.API_NAME,
  PORT: process.env.PORT,
  NATS_URL: process.env.NATS_URL,

  MEET_API_URL: process.env.MEET_API_URL,
  AUTHENTICATION_API_URL: process.env.AUTHENTICATION_API_URL,
  PHONE_API_URL: process.env.PHONE_API_URL,
  MEDIA_API_URL: process.env.MEDIA_API_URL,
  NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,

  DB_HOST: process.env.DB_HOST,
  DB_NAME: process.env.DB_NAME,
  DB_USER: process.env.DB_USER,
  DB_PASSWORD: process.env.DB_PASSWORD,
  DB_PORT: process.env.DB_PORT,
  DB_LOGGING: parseBooleanEnvVar(process.env.DB_LOGGING, false),
  DB_STRICT_MODE: parseBooleanEnvVar(process.env.DB_STRICT_MODE, false),

  DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
  DB_NAME_MONGODB: process.env.DB_NAME_MONGODB,

  SITE_URL: process.env.SITE_URL,
  // STUN_URL: process.env.STUN_URL,
  // TURN_URL: process.env.TURN_URL,
  // WSS_URL: process.env.WSS_URL,
  // STUN_PASSWORD: process.env.STUN_PASSWORD,
  PBX_DOMAIN: process.env.PBX_DOMAIN,

  CRYPTO_SECRET: process.env.CRYPTO_SECRET,

  LOG_SECURE_CODE: process.env.LOG_SECURE_CODE,

  PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET,

  EXTERNAL_API_URL: process.env.EXTERNAL_API_URL,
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
