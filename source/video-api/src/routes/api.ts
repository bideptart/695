import { Router } from "express";
import Validator from "@/middleware/Validator";
import { VideoAuth } from "@/middleware/VideoAuth";
import { Routes } from "./interfaces/IRoutesInterface";
import { ApiErrors } from "@/constants/ApiErrors";
import { MeetingController } from "@/controllers/MeetingController";
import {
  endOngoingMeeting,
  meetingEntryValidation,
  meetingFeedbackSaveValidation,
  meetingSharedVideoValidation,
  recordMeeting,
  roomValidation,
  saveAccessToken,
  sendMeetingInvites,
  hashDecodeUserInfoValidation,
  leaveMeetingValidator,
  meetingPasswordValidation,
  updateUserDataValidation,
} from "@/schemas/RoomValidation";

import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

export class ApiRoute implements Routes {
  public path = "/api/v1";
  public router = Router();
  public room = new MeetingController();

  constructor() {
    this.initializeRoutes();
  }

  private initializeRoutes() {
    this.router.get(`/`, this.room.serverVersion);
    this.router.post(
      `${this.path}/meeting/update-user-data`,
      Validator(updateUserDataValidation, "body"),
      VideoAuth,
      this.room.updateUserDataMeeting,
    );
    this.router.post(`${this.path}/meeting/save`, Validator(roomValidation, "body"), VideoAuth, this.room.saveMeeting);
    this.router.post(`${this.path}/meeting/listing`, VideoAuth, this.room.listingMeeting);
    this.router.post(`${this.path}/meeting/listing/admin`, VideoAuth, this.room.listingMeetingAdmin);
    this.router.get(`${this.path}/meeting/invitation`, VideoAuth, this.room.invitationMeeting);
    this.router.post(
      `${this.path}/meeting/validate`,
      Validator(meetingEntryValidation, "body"),
      this.room.joinMeetingValidation,
    );
    this.router.post(
      `${this.path}/meeting/validate/password`,
      Validator(meetingPasswordValidation, "body"),
      this.room.meetingPasswordValidation,
    );
    this.router.post(`${this.path}/meeting/detail/:meetingId`, this.room.getMeetingDetail);
    this.router.post(
      `${this.path}/meeting/send-invite`,
      Validator(sendMeetingInvites, "body"),
      VideoAuth,
      this.room.sendMeetingInvites,
    );
    this.router.delete(`${this.path}/meeting/:meetingId`, VideoAuth, this.room.deleteMeeting);
    this.router.post(`${this.path}/meeting/save-recording`, this.room.saveRecording);
    this.router.post(`${this.path}/meeting/recording-list`, VideoAuth, this.room.videoRecordingList);
    this.router.post(`${this.path}/meeting/summary`, VideoAuth, this.room.getMeetingSummary);
    this.router.get(`${this.path}/meeting/dashboard`, VideoAuth, this.room.dashboard);
    this.router.post(
      `${this.path}/meeting/end`,
      VideoAuth,
      Validator(endOngoingMeeting, "body"),
      this.room.endOngoingMeeting,
    );
    this.router.post(`${this.path}/meeting/webhook/endOngoingCall`, this.room.webhookEndOngoingMeeting);
    this.router.post(`${this.path}/meeting/generate-private-link`, VideoAuth, this.room.generatePrivateMeetingLink);
    this.router.post(`${this.path}/meeting/permanent-link`, VideoAuth, this.room.getPermanentMeeting);
    this.router.post(`${this.path}/meeting/calendar`, VideoAuth, this.room.calendarMeetings);
    this.router.post(`${this.path}/meeting/calendar/tokens`, VideoAuth, this.room.getMeetingAccess);
    this.router.post(
      `${this.path}/meeting/save-access-token`,
      Validator(saveAccessToken, "body"),
      VideoAuth,
      this.room.saveAccessToken,
    );

    this.router.post(`${this.path}/meeting/get-access-token`, VideoAuth, this.room.getCalendarAccess);

    this.router.post(
      `${this.path}/meeting/record`,
      Validator(recordMeeting, "body"),
      VideoAuth,
      this.room.recordMeeting,
    );

    this.router.post(
      `${this.path}/meeting/hash/decode`,
      Validator(hashDecodeUserInfoValidation, "body"),
      this.room.hashDecodeUserInfo,
    );

    this.router.post(`${this.path}/meeting/send-reminder`, this.room.sendMeetingReminder);

    /**Google Calender Integration */
    this.router.post(`${this.path}/google/calender/auth`, this.room.googleCalenderAuth);

    this.router.get(`${this.path}/google/calender/redirect/url`, this.room.googleCalenderRedirectURL);

    this.router.post(`${this.path}/google/calender/access/tokens`, this.room.googleCalenderAccessTokens);

    this.router.post(`${this.path}/google/calender/access/token`, this.room.googleCalenderAccessToken);

    this.router.post(`${this.path}/google/calender/create`, this.room.googleCalenderCreate);

    this.router.post(`${this.path}/google/calender/event/list`, this.room.googleCalenderEventList);

    this.router.post(`${this.path}/google/calender/event/create`, this.room.googleCalenderEventCreate);

    this.router.post(`${this.path}/google/calender/event/patch`, this.room.googleCalenderEventPatch);

    this.router.post(`${this.path}/google/calender/event/delete`, this.room.googleCalenderEventDelete);
    /**Google Calender Integration */

    /**Outlook Calender Integration */
    this.router.post(`${this.path}/outlook/calender/auth`, this.room.outlookCalenderAuth);

    this.router.get(`${this.path}/outlook/calender/redirect/url`, this.room.outlookCalenderRedirectURL);

    this.router.post(`${this.path}/outlook/calender/access/tokens`, this.room.outlookCalenderAccessTokens);

    this.router.post(`${this.path}/outlook/calender/access/token`, this.room.outlookCalenderAccessToken);

    this.router.post(`${this.path}/outlook/calender/create`, this.room.outlookCalenderCreate);

    this.router.post(`${this.path}/outlook/calender/event/list`, this.room.outlookCalenderEventList);

    this.router.post(`${this.path}/outlook/calender/event/create`, this.room.outlookCalenderEventCreate);

    this.router.post(`${this.path}/outlook/calender/event/patch`, this.room.outlookCalenderEventPatch);

    this.router.post(`${this.path}/outlook/calender/event/delete`, this.room.outlookCalenderEventDelete);

    this.router.post(
      `${this.path}/meeting/feedback/save`,
      Validator(meetingFeedbackSaveValidation, "body"),
      this.room.meetingFeedbackSave,
    );
    this.router.post(
      `${this.path}/meeting/shared-video`,
      Validator(meetingSharedVideoValidation, "body"),
      VideoAuth,
      this.room.meetingSharedVideo,
    );
    this.router.get(`${this.path}/meeting/shared-video-list`, VideoAuth, this.room.meetingSharedVideoList);
    this.router.post(`${this.path}/video/company-list`, this.room.videoCompanyList);
    /**Outlook Calender Integration */

    this.router.post(
      `${this.path}/meeting/leave-meeting`,
      Validator(leaveMeetingValidator, "body"),
      this.room.leaveMeeting,
    );

    this.router.post(`${this.path}/meeting/ongoing-meeting-update`, this.room.OngoingMeetingUpdate);

    this.router.post(`${this.path}/meeting/stats`, VideoAuth, this.room.getStats);
    this.router.post(`${this.path}/meeting/global-search`, VideoAuth, this.room.globalSearchMeeting);
    this.router.post(`${this.path}/meeting/stats/admin`, VideoAuth, this.room.meetingStatsAdmin);
    this.router.post(`${this.path}/meeting/dashboard/stats`, VideoAuth, this.room.meetingStatsDashboard);

    this.router.use(`/*`, (req, res) => {
      res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
    });
  }
}
