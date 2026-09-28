import { HttpException } from "@/exceptions/HttpException";
import msal from "@azure/msal-node";
import { Client } from "@microsoft/microsoft-graph-client";
import { CalendarRepository } from "@/repositories/CalendarRepository";

const defaultGoogleCredentials = require("./../helpers/google-oauth-credentials.json");

const msalScope = ["offline_access", "Calendars.ReadWrite", "User.Read"];

type GoogleWebCredentials = {
  client_id?: string;
  client_secret?: string;
  redirect_uris?: string[];
};

type AzureCredentials = {
  clientId?: string;
  authority?: string;
  clientSecret?: string;
};

export class OutlookCalendarRepository {
  private static getGoogleWebCredentials(
    requestData?: any,
  ): Required<GoogleWebCredentials> {
    const requestGoogleDetails = requestData?.google_details;
    const defaultWebCredentials: GoogleWebCredentials =
      defaultGoogleCredentials?.web || {};
    const requestWebCredentials: GoogleWebCredentials =
      requestGoogleDetails?.web || {};

    return {
      client_id:
        requestWebCredentials?.client_id ||
        defaultWebCredentials?.client_id ||
        "",
      client_secret:
        requestWebCredentials?.client_secret ||
        defaultWebCredentials?.client_secret ||
        "",
      redirect_uris:
        Array.isArray(requestWebCredentials?.redirect_uris) &&
        requestWebCredentials.redirect_uris.length > 0
          ? requestWebCredentials.redirect_uris
          : defaultWebCredentials?.redirect_uris || [],
    };
  }

  private static getAzureCredentials(
    requestData?: any,
  ): Required<AzureCredentials> {
    const requestAzureDetails: AzureCredentials =
      requestData?.azure_details || {};
    return {
      clientId: requestAzureDetails?.clientId || process.env.CLIENT_ID || "",
      authority: requestAzureDetails?.authority || process.env.AUTHORITY || "",
      clientSecret:
        requestAzureDetails?.clientSecret || process.env.CLIENT_SECRET || "",
    };
  }

  private static getMsalClient(
    requestData?: any,
  ): msal.ConfidentialClientApplication {
    const azureCredentials = this.getAzureCredentials(requestData);

    return new msal.ConfidentialClientApplication({
      auth: {
        clientId: azureCredentials.clientId,
        authority: azureCredentials.authority,
        clientSecret: azureCredentials.clientSecret,
      },
      system: {
        loggerOptions: {
          loggerCallback(loglevel, message, containsPii) {
            console.log(loglevel, message, containsPii);
          },
          piiLoggingEnabled: false,
          logLevel: 3,
        },
      },
    });
  }

  public static outlookCalenderAuth = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const { redirect_uris } = this.getGoogleWebCredentials(requestData);
      const callbackUrl = `${requestData?.callback_url || ""}`.trim();
      const OutlookRedirectUrl =
        callbackUrl ||
        (await CalendarRepository.getRedirectURL(requestData, redirect_uris));
      const url = await msalClient.getAuthCodeUrl({
        scopes: msalScope,
        redirectUri: OutlookRedirectUrl,
        prompt: "consent",
      });

      return url;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderAccessTokens = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const { redirect_uris } = this.getGoogleWebCredentials(requestData);
      const callbackUrl = `${requestData?.callback_url || ""}`.trim();
      const OutlookRedirectUrl =
        callbackUrl ||
        (await CalendarRepository.getRedirectURL(requestData, redirect_uris));
      await msalClient.acquireTokenByCode({
        code: requestData.outlookCode,
        scopes: msalScope,
        redirectUri: OutlookRedirectUrl,
      });

      const rawCache = msalClient.getTokenCache().serialize();
      const parsedCache = JSON.parse(rawCache);
      const refreshToken = parsedCache?.RefreshToken
        ? parsedCache.RefreshToken[Object.keys(parsedCache.RefreshToken)[0]]
            .secret
        : null;

      return { outlookAccessToken: refreshToken };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderAccessToken = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const refresh_token = requestData.outlookAccessToken;
      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: msalScope,
      });

      return result;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderCreate = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const refresh_token = requestData.outlookAccessToken;
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const calendar = {
        name: `Ucaas`,
      };

      const resp = await client.api("/me/calendars").post(calendar);

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderList = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const resp = await client.api("/me/calendars").get();

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderEventList = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refreshToken =
        requestData?.outlookAccessToken || requestData?.refresh_token;
      if (!refreshToken) {
        throw new HttpException(422, "outlookAccessToken is required");
      }

      const msalClient = this.getMsalClient(requestData);
      const calendarId =
        requestData?.outlookCalendarId || requestData?.calendarId || "";
      const eventListPath = calendarId
        ? `/me/calendars/${calendarId}/events`
        : "/me/events";

      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const resp = await client.api(eventListPath).get();

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderEventCreate = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const calendarId = requestData.calendarId;
      const timezone = requestData.timezone;
      const refresh_token = requestData.outlookAccessToken;
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const event = {
        subject: requestData.name,
        body: {
          contentType: "HTML",
          content: requestData.eventLink,
        },
        start: {
          dateTime: requestData.startTime,
          timeZone: timezone,
        },
        end: {
          dateTime: requestData.endTime,
          timeZone: timezone,
        },
        location: {
          displayName: "Calendar event from Ucaas application",
        },
        attendees: requestData.members,
        allowNewTimeProposals: false,
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
      };

      const resp = await client
        .api(`/me/calendars/${calendarId}/events`)
        .post(event);

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderEventPatch = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const calendarId = requestData.calendarId;
      const eventId = requestData.outlookEventId;
      const refresh_token = requestData.outlookAccessToken;
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const event = {
        subject: requestData.name,
        body: {
          contentType: "HTML",
          content: requestData.eventLink,
        },
        start: {
          dateTime: requestData.startTime,
          timeZone: requestData.timezone,
        },
        end: {
          dateTime: requestData.endTime,
          timeZone: requestData.timezone,
        },
        location: {
          displayName: "Calendar event from Ucaas application",
        },
        attendees: requestData.members,
        allowNewTimeProposals: false,
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
      };

      const resp = await client
        .api(`/me/calendars/${calendarId}/events/${eventId}`)
        .update(event);

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderEventDelete = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const msalClient = this.getMsalClient(requestData);
      const calendarId = requestData.outlookCalendarId;
      const eventId = requestData.outlookEventId;
      const refresh_token = requestData.outlookAccessToken;
      const result: any = await msalClient.acquireTokenByRefreshToken({
        refreshToken: refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const resp = await client
        .api(`/me/calendars/${calendarId}/events/${eventId}`)
        .delete();

      return resp;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static outlookCalenderDisconnect = async (): Promise<any> => {
    try {
      return { message: "Calendar disconnected successfully" };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };
}
