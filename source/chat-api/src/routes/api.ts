import { Router } from "express";
import { Routes } from "./interfaces/IRoutesInterface";
import { ApiErrors } from "@/constants/ApiErrors";
import Validator from "@/middleware/Validator";
import { AuthVerifier } from "@/middleware/AuthVerifier";
import { AuthController } from "@/controllers/AuthController";
import { LogController } from "@/controllers/LogController";
import {
  authLogout,
  guestLogin,
} from "@/schemas/User";
import {
  prosodyEvents,
  validateActivityList,
  validateCreateChannel,
  validateSendInvite,
  validateUpdateStatusInvite,
} from "@/schemas/ChatRequest";
import { ChatController } from "@/controllers/ChatController";
import {
  createMeeting,
  deleteMeeting,
  joinMeeting,
  updateMeeting,
} from "@/schemas/Meeting";
import { MeetingController } from "@/controllers/MeetingController";

export class ApiRoute implements Routes {
  public path = "/api/v2";
  public router = Router();
  public auth = new AuthController();
  public logs = new LogController();
  public chat = new ChatController();
  public meeting = new MeetingController();

  constructor() {
    this.initializeRoutes();
  }

  private initializeRoutes() {
    this.router.get(`/`, this.auth.serverVersion);
    this.router.post(`/api/v1/check-version`, this.auth.checkVersion);
    this.router.post(`${this.path}/check-version`, this.auth.checkVersion);
    this.router.post(
      `${this.path}/auth/guest-login`,
      Validator(guestLogin, "body"),
      this.auth.guestLogin,
    );
    this.router.post(
      `${this.path}/auth/logout`,
      Validator(authLogout, "body"),
      AuthVerifier,
      this.auth.logout,
    );

    // /**Temp Routes */
    this.router.post(`${this.path}/test/route`, this.auth.testRoute);
    this.router.post(`${this.path}/chatSendMessage`, this.chat.chatSendMessage);
    this.router.post(
      `${this.path}/chatJoinWaitingRoom`,
      this.chat.chatJoinWaitingRoom,
    );
    this.router.post(
      `${this.path}/chatApproveWaitingRoom`,
      this.chat.chatApproveWaitingRoom,
    );
    // /**Temp Routes */

    // /* chat request */
    this.router.post(
      `${this.path}/chat/create-channel`,
      Validator(validateCreateChannel, "body"),
      AuthVerifier,
      this.chat.createChannel,
    );
    this.router.post(
      `${this.path}/chat/recordings`,
      AuthVerifier,
      this.chat.chatRecordings,
    );
    this.router.post(
      `${this.path}/chat/send-invite`,
      Validator(validateSendInvite, "body"),
      AuthVerifier,
      this.chat.sendInvite,
    );
    this.router.post(
      `${this.path}/chat/update-invite-status`,
      Validator(validateUpdateStatusInvite, "body"),
      AuthVerifier,
      this.chat.acceptOrRejectInvite,
    );
    this.router.post(
      `${this.path}/chat/activity-list`,
      Validator(validateActivityList, "body"),
      AuthVerifier,
      this.chat.activityList,
    );
    this.router.post(
      `/api/v1/prosody/events`,
      Validator(prosodyEvents, "body"),
      this.chat.prosodyEvents,
    );
    this.router.post(
      `/api/v1/prosody/events/dev`,
      Validator(prosodyEvents, "body"),
      this.chat.processProsodyEvents,
    );
    this.router.post(
      `/api/v1/prosody/events/qa`,
      Validator(prosodyEvents, "body"),
      this.chat.processProsodyEvents,
    );
    // this.router.post(`${this.path}/prosody/events/live`, Validator(prosodyEvents, 'body'), this.chat.processProsodyEvents);
    // /* Video/Meet Routes */
    this.router.post(
      `${this.path}/meeting/list`,
      AuthVerifier,
      this.meeting.meetingList,
    );
    this.router.post(
      `${this.path}/meeting/create`,
      Validator(createMeeting, "body"),
      AuthVerifier,
      this.meeting.createMeeting,
    );
    this.router.post(
      `${this.path}/meeting/update`,
      Validator(updateMeeting, "body"),
      AuthVerifier,
      this.meeting.updateMeeting,
    );
    this.router.post(
      `${this.path}/meeting/delete`,
      Validator(deleteMeeting, "body"),
      AuthVerifier,
      this.meeting.deleteMeeting,
    );
    this.router.post(
      `${this.path}/meeting/join`,
      Validator(joinMeeting, "body"),
      AuthVerifier,
      this.meeting.joinMeeting,
    );

    /* Logger Routes */
    this.router.get(`${this.path}/view-logs`, this.logs.getLogs);
    this.router.get(`/logs/files`, this.logs.getLogFiles);
    this.router.get(`/logs/:filename`, this.logs.getLogOfFile);

    this.router.use(`/*`, (req, res) => {
      res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
    });
  }
}
