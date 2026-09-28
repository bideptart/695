import { HttpException } from "@/exceptions/HttpException";
import axios from "axios";
import { GoogleCalendarRepository } from "@/repositories/GoogleCalendarRepository";
import { HubspotCalendarRepository } from "@/repositories/HubspotCalendarRepository";
import { OutlookCalendarRepository } from "@/repositories/OutlookCalendarRepository";
import { PipedriveCalendarRepository } from "@/repositories/PipedriveCalendarRepository";
import { ZohoCalendarRepository } from "@/repositories/ZohoCalendarRepository";
// import { findWindows } from "windows-iana";

export class CalendarRepository {
  /** Calendar Auth */
  public static async calendarAuth(requestData: any): Promise<any> {
    try {
      if (requestData.type === "google") {
        if (requestData?.googleAccessToken) {
          const resp =
            await GoogleCalendarRepository.googleCalenderAccessToken(
              requestData,
            );
          return resp;
        } else {
          const resp =
            await GoogleCalendarRepository.googleCalenderAuth(requestData);
          return resp;
        }
      }

      if (requestData.type === "outlook") {
        if (requestData?.outlookAccessToken) {
          const resp =
            await OutlookCalendarRepository.outlookCalenderAccessToken(
              requestData,
            );
          return resp;
        } else {
          const resp =
            await OutlookCalendarRepository.outlookCalenderAuth(requestData);
          return resp;
        }
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async CalenderAccessToken(requestData: any): Promise<any> {
    try {
      console.log(
        "CalendarRepository ~ CalenderAccessToken ~ requestData:",
        requestData,
      );

      if (requestData.type === "google") {
        if (requestData?.googleCode) {
          const resp =
            await GoogleCalendarRepository.googleCalenderAccessTokens(
              requestData,
            );
          return resp;
        }
      }

      if (requestData.type === "outlook") {
        if (requestData?.outlookCode) {
          const resp =
            await OutlookCalendarRepository.outlookCalenderAccessTokens(
              requestData,
            );

          return resp;
        }
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getRedirectURL(
    requestData: { origin: string },
    redirect_uris: string[],
  ): Promise<any> {
    // const redirectURL = {
    //   local: "http://localhost:5173/calendar",
    //   qa: "https://qa.mycountrymobile.com/calendar",
    //   live: "",
    // };

    try {
      const key = requestData.origin || "local";
      const indexMap: Record<string, number> = { local: 0, qa: 1, live: 2 };
      const redirectIndex = indexMap[key] ?? 0;
      if (!key && key === "qa") {
        return redirect_uris[1];
      }
      // return  redirect_uris[1];
      return redirect_uris[redirectIndex];
    } catch (error) {
      console.log("MeetingRepository ~ getRedirectURL ~ error:", error);
      return redirect_uris[0];
    }
  }

  /**Calendar Event List */
  public static async calendarEventList(requestData: any): Promise<any> {
    try {
      if (requestData?.type === "google") {
        if (!requestData?.googleAccessToken) {
          throw new HttpException(422, "Please provide googleAccessToken");
        }
        const resp =
          await GoogleCalendarRepository.googleCalenderEventList(requestData);
        return resp;
      }

      if (requestData?.type === "outlook") {
        if (!requestData?.outlookAccessToken) {
          throw new HttpException(422, "Please provide outlookAccessToken");
        }
        const resp =
          await OutlookCalendarRepository.outlookCalenderEventList(requestData);
        return resp;
      }

      throw new HttpException(422, "Type must be either google or outlook");
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  /**Calendar Event Create */
  public static async calendarEventCreate(requestData: any): Promise<any> {
    try {
      let googleCalendarId = "";
      let googleEventId = "";
      let outlookCalendarId = "";
      let outlookEventId = "";
      let hubspotEventId = "";
      let zohoEventId = "";
      let formattedGoogleMembersFormat: any = [];
      let formattedOutlookMembersFormat: any = [];

      if (requestData?.members) {
        for (let member of requestData?.members) {
          if (requestData?.members.length > 0) {
            if (requestData?.googleAccessToken) {
              formattedGoogleMembersFormat.push({
                email: member?.email,
              });
            }
            if (requestData?.outlookAccessToken) {
              formattedOutlookMembersFormat.push({
                emailAddress: {
                  address: member?.email,
                  name: member?.name,
                },
                type: "required",
              });
            }
          }
        }
      }

      if (requestData?.googleAccessToken) {
        try {
          if (!requestData?.googleCalendarId) {
            const resp =
              await GoogleCalendarRepository.googleCalenderCreate(requestData);
            requestData = { ...requestData, calendarId: resp.id };
          } else {
            requestData = {
              ...requestData,
              calendarId: requestData.googleCalendarId,
            };
          }
          requestData.members = formattedGoogleMembersFormat ?? [];

          const result =
            await GoogleCalendarRepository.googleCalenderEventCreate(
              requestData,
            );

          googleCalendarId = requestData.calendarId;
          googleEventId = result.id;
        } catch (err: any) {
          console.error(
            "CalendarRepository~ calendarEventCreate, Google Calendar Error:",
            err,
          );
        }
      }

      if (requestData?.outlookAccessToken) {
        try {
          if (!requestData.outlookCalendarId) {
            const resp =
              await OutlookCalendarRepository.outlookCalenderCreate(
                requestData,
              );

            requestData = { ...requestData, calendarId: resp.id };
          } else {
            requestData = {
              ...requestData,
              calendarId: requestData.outlookCalendarId,
            };
          }
          requestData.members = formattedOutlookMembersFormat ?? [];

          const result =
            await OutlookCalendarRepository.outlookCalenderEventCreate(
              requestData,
            );
          outlookCalendarId = requestData.calendarId;
          outlookEventId = result.id;
        } catch (err: any) {
          console.error(
            "CalendarRepository ~ calendarEventCreate, Outlook Calendar Error:",
            err,
          );
        }
      }

      if (requestData?.hubspotAccessToken) {
        try {
          const result =
            await HubspotCalendarRepository.hubspotCalenderEventCreate(
              requestData,
              requestData?.hubspotAccessToken,
            );
          hubspotEventId = result.id;
        } catch (error: any) {
          if (axios.isAxiosError(error)) {
            const status = error.response?.status || 500;
            const errorData = error.response?.data || error.message;
            console.error("HubSpot token error:", errorData);

            throw new HttpException(
              status,
              `HubSpot token error: ${JSON.stringify(errorData)}`,
            );
          } else {
            // Non-Axios errors
            console.error("Unexpected error:", error.message || error);
            throw new HttpException(422, `${error?.message}`);
          }
        }
      }

      if (requestData?.zohoAccessToken) {
        zohoEventId =
          await ZohoCalendarRepository.calendarEventCreateZoho(requestData);
      }

      return {
        googleCalendarId,
        googleEventId,
        outlookCalendarId,
        outlookEventId,
        hubspotEventId,
        zohoEventId,
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  /** Calendar Event Update */
  public static async calendarEventUpdate(requestData: any): Promise<any> {
    try {
      let outlookEventId = "";
      let googleEventId = "";
      let hubspotEventId = "";
      let zohoEventId = {};

      if (requestData?.googleAccessToken) {
        if (requestData?.googleEventId) {
          requestData = {
            ...requestData,
            calendarId: requestData.googleCalendarId,
          };
          const resp =
            await GoogleCalendarRepository.googleCalenderEventPatch(
              requestData,
            );
          googleEventId = resp.id;
        } else {
          if (!requestData.googleCalendarId) {
            const resp =
              await GoogleCalendarRepository.googleCalenderCreate(requestData);

            requestData = { ...requestData, calendarId: resp.id };
          } else {
            requestData = {
              ...requestData,
              calendarId: requestData.googleCalendarId,
            };
          }

          const resp =
            await GoogleCalendarRepository.googleCalenderEventCreate(
              requestData,
            );
          googleEventId = resp.id;
        }
      }

      if (requestData?.outlookAccessToken) {
        if (requestData?.outlookEventId) {
          requestData = {
            ...requestData,
            calendarId: requestData.outlookCalendarId,
          };
          const resp =
            await OutlookCalendarRepository.outlookCalenderEventPatch(
              requestData,
            );
          outlookEventId = resp.id;
        } else {
          if (!requestData.outlookCalendarId) {
            const resp =
              await OutlookCalendarRepository.outlookCalenderCreate(
                requestData,
              );

            requestData = { ...requestData, calendarId: resp.id };
          } else {
            requestData = {
              ...requestData,
              calendarId: requestData.outlookCalendarId,
            };
          }

          const resp =
            await OutlookCalendarRepository.outlookCalenderEventCreate(
              requestData,
            );
          outlookEventId = resp.id;
        }
      }
      if (requestData?.hubspotAccessToken) {
        const resp = await this.calendarEventUpdateHubspot(requestData);
        hubspotEventId = resp.id;
      }
      if (requestData?.zohoAccessToken) {
        const resp = await this.calendarEventUpdateZoho(requestData);
        zohoEventId = {
          event_id: resp.events[0].uid,
          etag: resp.events[0].etag,
        };
      }

      return { outlookEventId, googleEventId, hubspotEventId, zohoEventId };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  /** Calendar Event Delete */
  public static async calendarEventDelete(requestData: any): Promise<any> {
    try {
      const errors: string[] = [];
      if (requestData?.googleEventId) {
        try {
          await GoogleCalendarRepository.googleCalenderEventDelete(requestData);
        } catch (err: any) {
          errors.push(`Google: ${err?.message}`);
        }
      }

      if (requestData?.outlookEventId) {
        try {
          await OutlookCalendarRepository.outlookCalenderEventDelete(
            requestData,
          );
        } catch (err: any) {
          errors.push(`Outlook: ${err?.message}`);
        }
      }
      if (requestData?.hubspotEventId) {
        await this.calendarEventDeleteHubspot(requestData);
      }
      if (requestData?.zohoAccessToken) {
        return await this.calendarEventDeleteZoho(requestData);
      }
      if (errors.length > 0) {
        throw new HttpException(
          422,
          `Some events failed to delete: ${errors.join(" | ")}`,
        );
      }
      return true;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  /** Calendar Disconnect */
  public static async calendarDisconnect(requestData: any): Promise<any> {
    try {
      if (requestData.type === "google") {
        if (requestData?.googleAccessToken) {
          const resp =
            await GoogleCalendarRepository.googleCalenderDisconnect(
              requestData,
            );
          return resp;
        }
      }

      if (requestData.type === "outlook") {
        if (requestData?.outlookAccessToken) {
          const resp =
            await OutlookCalendarRepository.outlookCalenderDisconnect();
          return resp;
        }
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  /**
   *
   * @param requestData
   * @returns
   */
  public static async calendarEventCreateHubspot(
    requestData: any,
  ): Promise<any> {
    return HubspotCalendarRepository.calendarEventCreateHubspot(requestData);
  }

  public static async calendarEventCreateZoho(requestData: any): Promise<any> {
    return ZohoCalendarRepository.calendarEventCreateZoho(requestData);
  }

  public static async calendarEventCreatePipedrive(
    requestData: any,
  ): Promise<any> {
    return PipedriveCalendarRepository.calendarEventCreatePipedrive(
      requestData,
    );
  }

  public static async calendarEventGetHubspot(requestData: any): Promise<any> {
    return HubspotCalendarRepository.calendarEventGetHubspot(requestData);
  }

  public static async calendarEventGetZoho(requestData: any): Promise<any> {
    return ZohoCalendarRepository.calendarEventGetZoho(requestData);
  }

  public static async calendarEventGetPipedrive(
    requestData: any,
  ): Promise<any> {
    return PipedriveCalendarRepository.calendarEventGetPipedrive(requestData);
  }

  public static async calendarEventDeleteZoho(requestData: any): Promise<any> {
    return ZohoCalendarRepository.calendarEventDeleteZoho(requestData);
  }

  public static async calendarEventDeletePipedrive(
    requestData: any,
  ): Promise<any> {
    return PipedriveCalendarRepository.calendarEventDeletePipedrive(
      requestData,
    );
  }

  public static async calendarEventDeleteHubspot(
    requestData: any,
  ): Promise<any> {
    return HubspotCalendarRepository.calendarEventDeleteHubspot(requestData);
  }

  public static async calendarEventUpdateHubspot(
    requestData: any,
  ): Promise<any> {
    return HubspotCalendarRepository.calendarEventUpdateHubspot(requestData);
  }

  public static async calendarEventUpdateZoho(requestData: any): Promise<any> {
    return ZohoCalendarRepository.calendarEventUpdateZoho(requestData);
  }

  public static async calendarEventUpdatePipedrive(
    requestData: any,
  ): Promise<any> {
    return PipedriveCalendarRepository.calendarEventUpdatePipedrive(
      requestData,
    );
  }

  public static zohoCalenderCreate = async (
    requestData: any,
    accessToken: string,
  ): Promise<any> => {
    return ZohoCalendarRepository.zohoCalenderCreate(requestData, accessToken);
  };

  public static hubspotCalenderCreate = async (
    requestData: any,
  ): Promise<any> => {
    return HubspotCalendarRepository.hubspotCalenderCreate(requestData);
  };

  public static getHubspotOwerId = async (
    accessToken: string,
  ): Promise<any> => {
    return HubspotCalendarRepository.getHubspotOwerId(accessToken);
  };

  public static hubspotCalenderEventCreate = async (
    requestData: any,
    accessToken: string,
  ): Promise<any> => {
    return HubspotCalendarRepository.hubspotCalenderEventCreate(
      requestData,
      accessToken,
    );
  };

  public static zohoCalenderEventCreate = async (
    requestData: any,
    accessToken: string,
  ): Promise<any> => {
    return ZohoCalendarRepository.zohoCalenderEventCreate(
      requestData,
      accessToken,
    );
  };
}
