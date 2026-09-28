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

  //hubspot
  CLIENT_ID: string | undefined;
  CLIENT_SECRET: string | undefined;
  REDIRECT_URL: string | undefined;
  SALESFORCE_REDIRECT_URL: string | undefined;

  HUBSPOT_CLIENT_ID: string | undefined;
  HUBSPOT_CLIENT_SECRET: string | undefined;
  HUBSPOT_APP_ID: string | undefined;
  HUBSPOT_REDIRECT_URL: string | undefined;
  HUBSPOT_DEVELOPER_API_KEY: string | undefined;
  HUBSPOT_API_URL: string | undefined;
  HUBSPOT_DEVELOPER_APP_ID: string | undefined;

  //zoho
  ZOHO_CLIENT_ID: string | undefined;
  ZOHO_CLIENT_SECRET: string | undefined;
  ZOHO_REDIRECT_URL: string | undefined;

  //MS
  MSTEAMS_CLIENT_ID: string | undefined;
  MSTEAMS_CLIENT_SECRET: string | undefined;
  MSTEAMS_AUTHORITY: string;
  MS_REDIRECT_URL: string | undefined;
  MS_API_URL: string | undefined;
  MS_TENANT_ID: string | undefined;

  //pipedrive
  PIPEDRIVE_WEBHOOK_URL: string | undefined;
  PIPEDRIVE_CLIENT_ID: string | undefined;
  PIPEDRIVE_CLIENT_SECRET: string | undefined;
  PIPEDRIVE_REDIRECT_URL: string | undefined;

  SALESFORCE_CLIENT_ID: string | undefined;
  SALESFORCE_CLIENT_SECRET: string | undefined;
  SALESFORCE_POLL_INTERVAL_MINUTES: string | undefined;

  //monday
  MONDAY_CLIENT_ID: string | undefined;
  MONDAY_CLIENT_SECRET: string | undefined;
  MONDAY_SIGNING_SECRET: string | undefined;
  MONDAY_APP_ID: string | undefined;
  MONDAY_APP_SLUG: string | undefined;
  MONDAY_REDIRECT_URL: string | undefined;

  //zendesk
  ZENDESK_CLIENT_ID: string | undefined;
  ZENDESK_CLIENT_SECRET: string | undefined;
  ZENDESK_REDIRECT_URL: string | undefined;
  ZENDESK_DOMAIN: string | undefined;
}

const config: Config = {
  NODE_ENV: process.env.NODE_ENV,
  API_NAME: process.env.API_NAME,
  PORT: process.env.PORT,

  DB_CONNECTION_STR: process.env.DB_CONNECTION_STR,
  DB_NAME: process.env.DB_NAME,

  MAIN_API_URL: process.env.MAIN_API_URL,
  SOCKET_API_URL: process.env.SOCKET_API_URL,

  //hubspot
  CLIENT_ID: process.env.CLIENT_ID,
  CLIENT_SECRET: process.env.CLIENT_SECRET,
  REDIRECT_URL: process.env.REDIRECT_URL,
  SALESFORCE_REDIRECT_URL: process.env.SALESFORCE_REDIRECT_URL,

  HUBSPOT_REDIRECT_URL: process.env.HUBSPOT_REDIRECT_URL,
  HUBSPOT_CLIENT_ID: process.env.HUBSPOT_CLIENT_ID,
  HUBSPOT_CLIENT_SECRET: process.env.HUBSPOT_CLIENT_SECRET,
  HUBSPOT_APP_ID: process.env.HUBSPOT_APP_ID,
  HUBSPOT_API_URL: process.env.HUBSPOT_API_URL,

  HUBSPOT_DEVELOPER_API_KEY: process.env.HUBSPOT_DEVELOPER_API_KEY,
  HUBSPOT_DEVELOPER_APP_ID: process.env.HUBSPOT_DEVELOPER_APP_ID,

  //zoho
  ZOHO_CLIENT_ID: process.env.ZOHO_CLIENT_ID,
  ZOHO_CLIENT_SECRET: process.env.ZOHO_CLIENT_SECRET,
  ZOHO_REDIRECT_URL: process.env.ZOHO_REDIRECT_URL,

  //MS
  MSTEAMS_CLIENT_ID: process.env.MSTEAMS_CLIENT_ID,
  MSTEAMS_CLIENT_SECRET: process.env.MSTEAMS_CLIENT_SECRET,
  MSTEAMS_AUTHORITY:
    process.env.MSTEAMS_AUTHORITY || "https://login.microsoftonline.com/common",
  MS_REDIRECT_URL: process.env.MS_REDIRECT_URL,
  MS_API_URL: process.env.MS_API_URL,
  MS_TENANT_ID: process.env.MS_TENANT_ID,

  //PIPEDRIVE
  PIPEDRIVE_WEBHOOK_URL: process.env.PIPEDRIVE_WEBHOOK_URL,
  PIPEDRIVE_CLIENT_ID: process.env.PIPEDRIVE_CLIENT_ID,
  PIPEDRIVE_CLIENT_SECRET: process.env.PIPEDRIVE_CLIENT_SECRET,
  PIPEDRIVE_REDIRECT_URL: process.env.PIPEDRIVE_REDIRECT_URL,

  //SALESFORCE
  SALESFORCE_CLIENT_ID: process.env.SALESFORCE_CLIENT_ID,
  SALESFORCE_CLIENT_SECRET: process.env.SALESFORCE_CLIENT_SECRET,
  SALESFORCE_POLL_INTERVAL_MINUTES: process.env.SALESFORCE_POLL_INTERVAL_MINUTES,

  //MONDAY
  MONDAY_CLIENT_ID: process.env.MONDAY_CLIENT_ID,
  MONDAY_CLIENT_SECRET: process.env.MONDAY_CLIENT_SECRET,
  MONDAY_SIGNING_SECRET: process.env.MONDAY_SIGNING_SECRET,
  MONDAY_APP_ID: process.env.MONDAY_APP_ID,
  MONDAY_APP_SLUG: process.env.MONDAY_APP_SLUG,
  MONDAY_REDIRECT_URL: process.env.MONDAY_REDIRECT_URL,

  //ZENDESK
  ZENDESK_CLIENT_ID: process.env.ZENDESK_CLIENT_ID,
  ZENDESK_CLIENT_SECRET: process.env.ZENDESK_CLIENT_SECRET,
  ZENDESK_REDIRECT_URL: process.env.ZENDESK_REDIRECT_URL,
  ZENDESK_DOMAIN: process.env.ZENDESK_DOMAIN,
};

export default config;
