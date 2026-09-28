import { HttpException } from "@/exceptions/HttpException";
import { CalendarRepository } from "@/repositories/CalendarRepository";
import { google } from "googleapis";

const defaultGoogleCredentials = require("./../helpers/google-oauth-credentials.json");

type GoogleWebCredentials = {
  client_id?: string;
  client_secret?: string;
  redirect_uris?: string[];
};

export class GoogleCalendarRepository {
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

  public static async googleRedirectURL(requestData: any): Promise<any> {
    try {
      const { client_id, client_secret, redirect_uris } =
        this.getGoogleWebCredentials(requestData);
      const callbackUrl = `${requestData?.callback_url || ""}`.trim();
      const resolvedRedirectUri =
        callbackUrl ||
        (await CalendarRepository.getRedirectURL(requestData, redirect_uris));
      const oauth2Client = new google.auth.OAuth2(
        client_id,
        client_secret,
        resolvedRedirectUri || redirect_uris[0],
      );
      return oauth2Client;
    } catch (error) {
      const { redirect_uris } = this.getGoogleWebCredentials(requestData);
      console.log("GoogleCalendarRepository ~ getRedirectURL ~ error:", error);
      return redirect_uris[0];
    }
  }

  public static googleCalenderAuth = async (requestData: any): Promise<any> => {
    try {
      const scopes = ["https://www.googleapis.com/auth/calendar"];
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      const url = oauth2Client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: scopes,
      });
      return url;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderAccessTokens = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      console.log("GoogleCalendarRepository ~ oauth2Client:", oauth2Client);
      const { tokens } = await oauth2Client.getToken(requestData.googleCode);
      console.log("GoogleCalendarRepository ~ tokens:", tokens);

      return { googleAccessToken: tokens.refresh_token };
    } catch (error: any) {
      console.log(
        "GoogleCalendarRepository ~ googleCalenderAccessTokens ~ error:",
        error,
      );
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderAccessToken = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refresh_token });
      const { token } = await oauth2Client.getAccessToken();

      return token;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderCreate = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      const res = await calendar.calendars.insert({
        requestBody: {
          summary: "Ucaas",
          description: "Calendar for UcaaS application events",
          timeZone: requestData.timezone,
        },
      });

      return res.data;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderEventList = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refreshToken =
        requestData?.googleAccessToken || requestData?.refresh_token;
      if (!refreshToken) {
        throw new HttpException(422, "googleAccessToken is required");
      }

      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refreshToken });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      const listQuery: any = {
        calendarId:
          requestData?.googleCalendarId || requestData?.calendarId || "primary",
      };
      if (requestData?.timeMin) {
        listQuery.timeMin = requestData.timeMin;
      }
      if (requestData?.timeMax) {
        listQuery.timeMax = requestData.timeMax;
      }
      if (requestData?.maxResults) {
        listQuery.maxResults = Number(requestData.maxResults);
      }
      if (requestData?.pageToken) {
        listQuery.pageToken = requestData.pageToken;
      }
      if (typeof requestData?.singleEvents === "boolean") {
        listQuery.singleEvents = requestData.singleEvents;
      }
      if (requestData?.orderBy) {
        listQuery.orderBy = requestData.orderBy;
      }

      const res = await calendar.events.list(listQuery);

      return res.data;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderEventCreate = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      const res = await calendar.events.insert({
        calendarId: requestData.calendarId,
        conferenceDataVersion: 0,
        sendNotifications: true,
        sendUpdates: "all",
        supportsAttachments: false,
        requestBody: {
          end: {
            dateTime: requestData.endTime,
            timeZone: requestData.timezone,
          },
          start: {
            dateTime: requestData.startTime,
            timeZone: requestData.timezone,
          },
          attendees: requestData.members,
          description: requestData.eventLink,
          reminders: {
            useDefault: false,
            overrides: [
              { method: "popup", minutes: 10 },
              { method: "email", minutes: 30 },
            ],
          },
          guestsCanInviteOthers: false,
          guestsCanSeeOtherGuests: false,
          summary: requestData.name,
        },
      });

      return res.data;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderEventPatch = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      const res = await calendar.events.patch({
        calendarId: requestData.calendarId,
        conferenceDataVersion: 0,
        eventId: requestData.googleEventId,
        sendNotifications: true,
        sendUpdates: "all",
        supportsAttachments: false,
        requestBody: {
          end: {
            dateTime: requestData.endTime,
            timeZone: requestData.timeZone,
          },
          start: {
            dateTime: requestData.startTime,
            timeZone: requestData.timeZone,
          },
          attendees: requestData.members,
          description: requestData.eventLink,
          reminders: {
            useDefault: false,
            overrides: [
              { method: "popup", minutes: 10 },
              { method: "email", minutes: 30 },
            ],
          },
          guestsCanInviteOthers: false,
          guestsCanSeeOtherGuests: false,
          summary: requestData.name,
        },
      });

      return res.data;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderEventDelete = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      oauth2Client.setCredentials({ refresh_token: refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      const res = await calendar.events.delete({
        calendarId: requestData.googleCalendarId,
        eventId: requestData.googleEventId,
        sendNotifications: true,
        sendUpdates: "all",
      });

      return res.data;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static googleCalenderDisconnect = async (
    requestData: any,
  ): Promise<any> => {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);
      const res = await oauth2Client.revokeToken(refresh_token);
      if (res.status === 200) {
        return { message: "Calendar disconnected successfully" };
      } else {
        return {
          message: "Unable to disconnect from Google. Please try again",
        };
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  public static async googleCalendarExists(requestData: any): Promise<boolean> {
    try {
      const refresh_token = requestData.googleAccessToken;
      const oauth2Client =
        await GoogleCalendarRepository.googleRedirectURL(requestData);

      oauth2Client.setCredentials({ refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });

      await calendar.calendars.get({
        calendarId: requestData.googleCalendarId,
      });

      return true;
    } catch (err: any) {
      if (err?.code === 404) {
        return false;
      }
      throw new HttpException(422, `${err?.message}`);
    }
  }
}
