import dotenv from "dotenv";
dotenv.config();

interface Config {
  ENVIRONMENT: string | undefined;
  SERVER: string | undefined;
  PORT: string | undefined;

  DB_CONNECTION_STR: string | undefined;
  DB_NAME: string | undefined;
  // DB_LOGGING: boolean | undefined;

  MAIN_API_URL: string | undefined;
  NOTIFICATION_API_URL: string | undefined;

  PRIVATE_CALL_SECRET: string;
  SOCKET_MAX_CONNECTIONS_PER_TOKEN: number;
}

function parsePositiveIntegerEnvVar(
  value: string | undefined,
  defaultValue: number,
): number {
  const parsedValue = Number(value);
  return Number.isInteger(parsedValue) && parsedValue > 0
    ? parsedValue
    : defaultValue;
}

const config: Config = {
  ENVIRONMENT: process.env.ENVIRONMENT,
  SERVER: process.env.SERVER,
  PORT: process.env.PORT,

  DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
  DB_NAME: process.env.DB_NAME,
  // DB_LOGGING: parseBooleanEnvVar(process.env.DB_LOGGING, false),

  MAIN_API_URL: process.env.MAIN_API_URL,
  NOTIFICATION_API_URL: process.env.NOTIFICATION_API_URL,

  PRIVATE_CALL_SECRET:
    process.env.PRIVATE_CALL_SECRET ||
    "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJPbmxpbmUgSldUIEJ1aWxkZXIiLCJpYXQiOjE3NDUzMTgyMjEsImV4cCI6MTc3Njg1NDIyMSwiYXVkIjoiIiwic3ViIjoiIiwidXNlcm5hbWUiOiJwcml2YXRldXNlciIsInBhc3MiOiJwcml2YXRlQEAjI3VzZXIxMjMifQ.AbeLNM1deMeUm0n89OSgs0Ux2K36WD-aRyO1ic4xvgg",
  SOCKET_MAX_CONNECTIONS_PER_TOKEN: parsePositiveIntegerEnvVar(
    process.env.SOCKET_MAX_CONNECTIONS_PER_TOKEN,
    10,
  ),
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
