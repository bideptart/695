import { HttpException } from "@/exceptions/HttpException";
import axios from "axios";
import QueryString from "qs";

export class ZohoCalendarRepository {
  public static async calendarEventCreateZoho(requestData: any): Promise<any> {
    try {
      if (!requestData.zohoCalendarId) {
        const calendarId = await this.zohoCalenderCreate(
          requestData,
          requestData?.zohoAccessToken
        );

        requestData = { ...requestData, calendarId };
      } else {
        requestData = {
          ...requestData,
          calendarId: requestData.zohoCalendarId,
        };
      }

      const result = await this.zohoCalenderEventCreate(
        requestData,
        requestData?.zohoAccessToken
      );
      return { eventId: result?.events[0]?.uid, etag: result?.events[0]?.etag };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Zoho token error:", errorData);

        throw new HttpException(
          status,
          `Zoho token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventGetZoho(requestData: any): Promise<any> {
    try {
      const { calendar_uid, event_uid, zohoAccessToken } = requestData;
      if (!calendar_uid) {
        throw new HttpException(422, "Please provide calendar uid");
      }
      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!zohoAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.zohoAccessToken;

      const response = await axios.get(
        `https://calendar.zoho.com/api/v1/calendars/${calendar_uid}/events/${event_uid}`,
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Zoho error:", errorData);

        throw new HttpException(status, `Zoho error: ${JSON.stringify(errorData)}`);
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventDeleteZoho(requestData: any): Promise<any> {
    try {
      const { calendar_uid, event_uid, eventdata, zohoAccessToken } = requestData;
      if (!calendar_uid) {
        throw new HttpException(422, "Please provide calendar uid");
      }
      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!zohoAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.zohoAccessToken;

      const response = await axios.delete(
        `https://calendar.zoho.com/api/v1/calendars/${calendar_uid}/events/${event_uid}`,
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          data: QueryString.stringify({ eventdata: JSON.stringify(eventdata) }),
        }
      );
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Zoho token error:", errorData);

        throw new HttpException(
          status,
          `Zoho token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static async calendarEventUpdateZoho(requestData: any): Promise<any> {
    try {
      const { calendar_uid, event_uid, eventdata, zohoAccessToken } = requestData;
      if (!calendar_uid) {
        throw new HttpException(422, "Please provide calendar uid");
      }
      if (!event_uid) {
        throw new HttpException(422, "Please provide event uid");
      }
      if (!zohoAccessToken) {
        throw new HttpException(422, "Please provide access token");
      }

      const accessToken = requestData?.zohoAccessToken;

      const response = await axios.put(
        `https://calendar.zoho.com/api/v1/calendars/${calendar_uid}/events/${event_uid}`,
        QueryString.stringify({ eventdata: JSON.stringify(eventdata) }),
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Zoho token error:", errorData);

        throw new HttpException(
          status,
          `Zoho token error: ${JSON.stringify(errorData)}`
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  }

  public static zohoCalenderCreate = async (
    requestData: any,
    accessToken: string
  ): Promise<any> => {
    const { calendarData } = requestData;
    const response = await axios.post(
      "https://calendar.zoho.com/api/v1/calendars",
      QueryString.stringify({ calendarData: JSON.stringify(calendarData) }),
      {
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );
    return response.data?.calendars[0]?.uid;
  };

  public static zohoCalenderEventCreate = async (
    requestData: any,
    accessToken: string
  ): Promise<any> => {
    try {
      const { calendarId, eventdata } = requestData;

      const response = await axios.post(
        `https://calendar.zoho.com/api/v1/calendars/${calendarId}/events`,
        QueryString.stringify({ eventdata: JSON.stringify(eventdata) }),
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Zoho error:", errorData);

        throw new HttpException(status, `Zoho error: ${JSON.stringify(errorData)}`);
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(422, `${error?.message}`);
      }
    }
  };
}
