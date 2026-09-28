import { Request, Response } from "express";
import { google } from "googleapis";
import msal from "@azure/msal-node";
import { Client } from "@microsoft/microsoft-graph-client";
import { findWindows } from "windows-iana";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { RequestWithUser } from "@/RequestWithUser";
import { MeetingRepository } from "@/repositories/MeetingRepository";
const credentials = require("./../helpers/google-oauth-credentials.json");
const { client_secret, client_id, redirect_uris } = credentials.web;

const oauth2Client = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

const msalConfig = {
  auth: {
    clientId: "c7957439-0681-4711-847a-82d415b315dd", // 'Application (client) ID' of app registration in Azure portal - this value is a GUID
    authority: "https://login.microsoftonline.com/common", // Full directory URL, in the form of https://login.microsoftonline.com/<tenant>
    clientSecret: "BZI8Q~.adfia4F3tLVbLsBq-sEkAu-9OCjE7OcJR", // Client secret generated from the app registration in Azure portal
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
};

const msalScope = ["offline_access", "Calendars.ReadWrite", "User.Read"];
const msalClient = new msal.ConfidentialClientApplication(msalConfig);

export class MeetingController extends BaseController {
  public serverVersion = async (request: Request, response: Response): Promise<any> => {
    try {
      return response.status(200).send(`App version: ${process.version}`);
    } catch (error: any) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  updateUserDataMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.updateUserDataMeeting(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public saveMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.saveMeetingV2(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public listingMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.listingMeeting(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public listingMeetingAdmin = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const queryParams = request.query;
      const result = await MeetingRepository.listingMeetingAdmin(requestData, queryParams, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public invitationMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const queryParams = request.query;
      const result = await MeetingRepository.invitationMeeting(requestData, queryParams, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getMeetingDetail = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const queryParams = request.params;

      const result = await MeetingRepository.getMeetingDetail(requestData, queryParams);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public joinMeetingValidation = async (request: any, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.joinMeetingValidation(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingPasswordValidation = async (request: any, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.meetingPasswordValidation(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendMeetingInvites = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;

      const result = await MeetingRepository.sendMeetingInvites(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public deleteMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      // const requestData = request.body;
      const queryParams = request.params;

      const result = await MeetingRepository.deleteMeeting(queryParams, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public saveRecording = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      const result = await MeetingRepository.saveRecording(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public videoRecordingList = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;

      const result = await MeetingRepository.videoRecordingList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getMeetingSummary = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;

      const result = await MeetingRepository.getMeetingSummary(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public dashboard = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const uuid = req?.headers["x-tenant-company_uuid"];
      const requestData = { ...request.body, company_uuid: uuid };
      const queryParams = request.query;
      const result = await MeetingRepository.dashboard(requestData, queryParams, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public saveAccessToken = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.saveAccessToken(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getCalendarAccess = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.getCalendarAccess(req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public recordMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.recordMeeting(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public hashDecodeUserInfo = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await MeetingRepository.hashDecodeUserInfo(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getMeetingAccess = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.getMeetingAccess(req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendMeetingReminder = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.sendMeetingReminder(req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public endOngoingMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.endOngoingMeeting(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public webhookEndOngoingMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.endOngoingMeeting(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public generatePrivateMeetingLink = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.generatePrivateMeetingLink(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getPermanentMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;

      const result = await MeetingRepository.getPermanentMeeting(requestData, req?.user);
      const hasPendingMessage = result?.success === false && result?.message;
      const message = hasPendingMessage ? result.message : "Success";
      const responseResult = hasPendingMessage ? {} : result;
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message,
            result: responseResult,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public calendarMeetings = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const queryParams = request.query;
      const result = await MeetingRepository.calendarMeetings(requestData, queryParams, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderAuth = async (request: Request, response: Response): Promise<any> => {
    try {
      const scopes = ["https://www.googleapis.com/auth/calendar"];

      const url = oauth2Client.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: scopes,
      });

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [{ url }],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderRedirectURL = async (request: Request, response: Response): Promise<any> => {
    try {
      console.log("🚀 ~ MeetingController ~ googleCalenderRedirectURL ~ request.query:", request.query);
      console.log("🚀 ~ MeetingController ~ googleCalenderRedirectURL ~ request.params:", request.params);
      console.log("🚀 ~ MeetingController ~ googleCalenderRedirectURL ~ request.body:", request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderAccessTokens = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      const { tokens } = await oauth2Client.getToken(requestData.code);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [tokens],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderAccessToken = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const { token } = await oauth2Client.getAccessToken();
      console.log("🚀 ~ MeetingController ~ googleCalenderAccessToken ~ token:", token);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [{ token }],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderCreate = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ calendar:", calendar);

      const res = await calendar.calendars.insert({
        requestBody: {
          summary: "Ucaas",
          description: "Calendar for UcaaS application events",
          timeZone: "Asia/Kolkata",
        },
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ res.data:", res.data);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [res.data],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderEventList = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventList ~ calendar:", calendar);

      const res = await calendar.events.list({
        // Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.
        calendarId: "0bbdf7b046fca075ddaa25ee5e00e587c2122d258f5c2ed0b8e9a073d57def84@group.calendar.google.com",
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventList ~ res.data:", res.data);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [res.data],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ googleCalenderEventList ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderEventCreate = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const calendar: any = google.calendar({
        version: "v3",
        auth: oauth2Client,
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventCreate ~ calendar:", calendar);

      const res: any = await calendar.events.insert({
        // Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.
        calendarId: "0bbdf7b046fca075ddaa25ee5e00e587c2122d258f5c2ed0b8e9a073d57def84@group.calendar.google.com",
        // Version number of conference data supported by the API client. Version 0 assumes no conference data support and ignores conference data in the event's body. Version 1 enables support for copying of ConferenceData as well as for creating new conferences using the createRequest field of conferenceData. The default is 0.
        conferenceDataVersion: "0",
        // The maximum number of attendees to include in the response. If there are more than the specified number of attendees, only the participant is returned. Optional.
        // maxAttendees: "placeholder-value",
        // Deprecated. Please use sendUpdates instead.
        //
        // Whether to send notifications about the creation of the new event. Note that some emails might still be sent even if you set the value to false. The default is false.
        sendNotifications: true,
        // Whether to send notifications about the creation of the new event. Note that some emails might still be sent. The default is false.
        sendUpdates: "all",
        // Whether API client performing operation supports event attachments. Optional. The default is False.
        supportsAttachments: false,

        // Request body metadata
        requestBody: {
          end: {
            dateTime: "2025-07-16T11:00:00+05:30",
            timeZone: "Asia/Kolkata",
          },
          start: {
            dateTime: "2025-07-16T10:00:00+05:30",
            timeZone: "Asia/Kolkata",
          },
          //Optional Properties
          attendees: [{ email: "lovnish.dhiman@capanicus.com" }, { email: "pankaj.singh@capanicus.com" }],
          description: "Calendar event from Ucaas application",
          reminders: {
            useDefault: false,
            overrides: [
              { method: "popup", minutes: 10 },
              { method: "email", minutes: 30 },
            ],
          },
          guestsCanInviteOthers: false,
          guestsCanSeeOtherGuests: false,
          summary: "Meeting with Pankaj Singh",
        },
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventCreate ~ res.data:", res.data);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [res.data],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ googleCalenderEventCreate ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderEventPatch = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const calendar: any = google.calendar({
        version: "v3",
        auth: oauth2Client,
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventPatch ~ calendar:", calendar);

      const res: any = await calendar.events.patch({
        // Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.
        calendarId: "0bbdf7b046fca075ddaa25ee5e00e587c2122d258f5c2ed0b8e9a073d57def84@group.calendar.google.com",
        // Version number of conference data supported by the API client. Version 0 assumes no conference data support and ignores conference data in the event's body. Version 1 enables support for copying of ConferenceData as well as for creating new conferences using the createRequest field of conferenceData. The default is 0.
        conferenceDataVersion: "0",
        // Event identifier.
        eventId: "9b5fsta84j09dutp2ks020up38",
        // The maximum number of attendees to include in the response. If there are more than the specified number of attendees, only the participant is returned. Optional.
        // maxAttendees: "placeholder-value",
        // Deprecated. Please use sendUpdates instead.
        //
        // Whether to send notifications about the creation of the new event. Note that some emails might still be sent even if you set the value to false. The default is false.
        sendNotifications: true,
        // Whether to send notifications about the creation of the new event. Note that some emails might still be sent. The default is false.
        sendUpdates: "all",
        // Whether API client performing operation supports event attachments. Optional. The default is False.
        supportsAttachments: false,

        // Request body metadata
        requestBody: {
          end: {
            dateTime: "2025-07-16T16:00:00+05:30",
            timeZone: "Asia/Kolkata",
          },
          start: {
            dateTime: "2025-07-16T15:00:00+05:30",
            timeZone: "Asia/Kolkata",
          },
          //Optional Properties
          attendees: [
            { email: "lovnish.dhiman@capanicus.com" },
            { email: "pankaj.singh@capanicus.com" },
            { email: "meena.rawat@capanicus.com" },
          ],
          description: "Calendar event from Ucaas application",
          reminders: {
            useDefault: false,
            overrides: [
              { method: "popup", minutes: 10 },
              { method: "email", minutes: 30 },
            ],
          },
          guestsCanInviteOthers: false,
          guestsCanSeeOtherGuests: false,
          summary: "Meeting with Pankaj Singh",
        },
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderEventPatch ~ res.data:", res.data);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [res.data],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ googleCalenderEventPatch ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public googleCalenderEventDelete = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      oauth2Client.setCredentials({ refresh_token: requestData.refresh_token });
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ calendar:", calendar);

      const res = await calendar.events.delete({
        // Calendar identifier. To retrieve calendar IDs call the calendarList.list method. If you want to access the primary calendar of the currently logged in user, use the "primary" keyword.
        calendarId: "0bbdf7b046fca075ddaa25ee5e00e587c2122d258f5c2ed0b8e9a073d57def84@group.calendar.google.com",
        // Event identifier.
        eventId: "9b5fsta84j09dutp2ks020up38",
        // Deprecated. Please use sendUpdates instead.
        //
        // Whether to send notifications about the deletion of the event. Note that some emails might still be sent even if you set the value to false. The default is false.
        sendNotifications: true,
        // Guests who should receive notifications about the deletion of the event.
        sendUpdates: "all",
      });
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ res.data:", res.data);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [res.data],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ googleCalenderCreate ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderAuth = async (request: Request, response: Response): Promise<any> => {
    try {
      const url = await msalClient.getAuthCodeUrl({
        scopes: msalScope,
        redirectUri: "http://localhost:3007/api/v1/outlook/calender/redirect/url",
        prompt: "consent",
      });
      console.log("🚀 ~ MeetingController ~ outlookCalenderAuth ~ url:", url);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [{ url }],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderRedirectURL = async (request: Request, response: Response): Promise<any> => {
    try {
      console.log("🚀 ~ MeetingController ~ azureCalenderRedirectURL ~ request.query:", request.query);
      console.log("🚀 ~ MeetingController ~ azureCalenderRedirectURL ~ request.params:", request.params);
      console.log("🚀 ~ MeetingController ~ azureCalenderRedirectURL ~ request.body:", request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderAccessTokens = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      await msalClient.acquireTokenByCode({
        code: requestData.code,
        scopes: msalScope,
        redirectUri: "http://localhost:3007/api/v1/outlook/calender/redirect/url",
      });

      const rawCache = msalClient.getTokenCache().serialize();
      const parsedCache = JSON.parse(rawCache);
      const refreshToken = parsedCache?.RefreshToken
        ? parsedCache.RefreshToken[Object.keys(parsedCache.RefreshToken)[0]].secret
        : null;
      console.log("🚀 ~ MeetingController ~ outlookCalenderAccessTokens ~ refreshToken:", refreshToken);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [{ refresh_token: refreshToken }],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderAccessToken = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: msalScope,
      });

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [result],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderCreate = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;
      console.log("🚀 ~ MeetingController ~ outlookCalenderCreate ~ accessToken:", accessToken);

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const calendar = {
        name: "Ucaas",
      };

      const resp = await client.api("/me/calendars").post(calendar);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ outlookCalenderCreate ~ error:", error);

      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderList = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;

      const result = await msalClient.acquireTokenByRefreshToken({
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

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ outlookCalenderList ~ error:", error);

      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderEventList = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;
      const calendarId = requestData.calendarId;

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;
      console.log("🚀 ~ MeetingController ~ outlookCalenderEventList ~ accessToken:", accessToken);

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const resp = await client.api(`/me/calendars/${calendarId}/events`).get();

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ outlookCalenderEventList ~ error:", error);

      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderEventCreate = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;
      const calendarId = requestData.calendarId;
      const timezone = findWindows("Asia/Kolkata")[0]; //findWindows(requestData.timezone)[0];

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const event = {
        subject: "Calendar event from Ucaas application",
        body: {
          contentType: "HTML",
          content: "Calendar event from Ucaas application",
        },
        start: {
          dateTime: "2025-07-19T13:00:00",
          timeZone: timezone,
        },
        end: {
          dateTime: "2025-07-19T14:00:00",
          timeZone: timezone,
        },
        location: {
          displayName: "Calendar event from Ucaas application",
        },
        attendees: [
          {
            emailAddress: {
              address: "lovnish.dhiman@capanicus.com",
              name: "Lovnish Dhiman",
            },
            type: "required",
          },
          {
            emailAddress: {
              address: "pankaj.singh@capanicus.com",
              name: "Pankaj Singh",
            },
            type: "required",
          },
        ],
        allowNewTimeProposals: false,
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
      };

      const resp = await client.api(`/me/calendars/${calendarId}/events`).post(event);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ outlookCalenderEventCreate ~ error:", error);

      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderEventPatch = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;
      const calendarId = requestData.calendarId;
      const eventId = requestData.eventId;

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const event = {
        subject: "Calendar event from Ucaas application",
        body: {
          contentType: "HTML",
          content: "Calendar event from Ucaas application",
        },
        start: {
          dateTime: "2025-07-19T15:00:00",
          timeZone: "Asia/Kolkata",
        },
        end: {
          dateTime: "2025-07-19T16:00:00",
          timeZone: "Asia/Kolkata",
        },
        location: {
          displayName: "Calendar event from Ucaas application",
        },
        attendees: [
          {
            emailAddress: {
              address: "lovnish.dhiman@capanicus.com",
              name: "Lovnish Dhiman",
            },
            type: "required",
          },
          {
            emailAddress: {
              address: "pankaj.singh@capanicus.com",
              name: "Pankaj Singh",
            },
            type: "required",
          },
          {
            emailAddress: {
              address: "meena.rawat@capanicus.com",
              name: "Meena Rawat",
            },
            type: "required",
          },
        ],
        allowNewTimeProposals: false,
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
      };

      const resp = await client.api(`/me/calendars/${calendarId}/events/${eventId}`).update(event);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      console.log("🚀 ~ MeetingController ~ outlookCalenderEventPatch ~ error:", error);

      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public outlookCalenderEventDelete = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = request.body;
      const calendarId = requestData.calendarId;
      const eventId = requestData.eventId;

      const result = await msalClient.acquireTokenByRefreshToken({
        refreshToken: requestData.refresh_token,
        scopes: [...msalScope],
      });

      const accessToken = result.accessToken;

      const client = Client.init({
        authProvider: (done) => {
          done(null, accessToken);
        },
      });

      const resp = await client.api(`/me/calendars/${calendarId}/events/${eventId}`).delete();

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [resp],
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingFeedbackSave = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.meetingFeedbackSave(requestData, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Thank you for your feedback! We really appreciate your time and support.",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingSharedVideo = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.meetingSharedVideo(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Recording video shared successfully.",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingSharedVideoList = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.meetingSharedVideoList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public videoCompanyList = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.videoCompanyList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public leaveMeeting = async (request: any, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.leaveMeeting(requestData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public OngoingMeetingUpdate = async (request: any, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await MeetingRepository.OngoingMeetingUpdate(requestData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public globalSearchMeeting = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const rows = await MeetingRepository.globalSearchMeeting(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            rows,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingStatsAdmin = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.meetingStatsAdmin(request.body, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public meetingStatsDashboard = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.meetingStatsDashboard(request.body, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getStats = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MeetingRepository.getStats(request.body, req?.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
}
