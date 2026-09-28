import { Router } from "express";
import Validator from "@/middleware/Validator";
import { CalenderAuth } from "@/middleware/CalenderAuth";
import { Routes } from "./interfaces/IRoutesInterface";
import { ApiErrors } from "@/constants/ApiErrors";
import { CalendarController } from "@/controllers/CalendarController";
import { roomValidation } from "@/schemas/RoomValidation";
import {
  saveEventTaskValidation,
  eventTaskRemoveValidation,
  eventTaskUpdateStatusValidation,
  eventTaskSummaryValidation,
  clientTaskCountValidation,
  saveAccessToken,
  eventTaskAssignMembersValidation,
  calendarDisconnectValidation,
  calendarEventCreateValidation,
  calendarEventUpdateValidation,
  calendarConnectValidation,
  calenderAccessTokenValidation,
  calendarEventDeleteValidation,
  calendarEventListValidation,
  calendarEventUpdateUserDataValidation,
} from "@/schemas/CalendarValidation";
import { EventTaskController } from "@/controllers/EventTaskController";
export class ApiRoute implements Routes {
  public path = "/api/v1";
  public router = Router();
  public calendar = new CalendarController();
  public eventTask = new EventTaskController();

  constructor() {
    this.initializeRoutes();
  }

  private initializeRoutes() {
    this.router.get(`/`, this.calendar.serverVersion);

    /** event and task endpoints (Start) **/
    this.router.post(
      `${this.path}/calendar/event-task/save`,
      Validator(saveEventTaskValidation, "body"),
      CalenderAuth,
      this.eventTask.saveEventTask,
    );
    this.router.post(
      `${this.path}/calendar/event-task/detail/:eventTaskId`,
      CalenderAuth,
      this.eventTask.eventTaskDetailById,
    );
    this.router.post(
      `${this.path}/calendar/event-task/list`,
      CalenderAuth,
      this.eventTask.eventTaskList,
    );
    this.router.post(
      `${this.path}/calendar/event-task/summary`,
      Validator(eventTaskSummaryValidation, "body"),
      CalenderAuth,
      this.eventTask.eventTaskSummary,
    );
    this.router.post(
      `${this.path}/calendar/event-task/client-task-count`,
      Validator(clientTaskCountValidation, "body"),
      CalenderAuth,
      this.eventTask.clientTaskCount,
    );
    this.router.post(
      `${this.path}/calendar/webhook/schedule/task`,
      Validator(saveEventTaskValidation, "body"),
      CalenderAuth,
      this.eventTask.saveEventTask,
    );
    this.router.delete(
      `${this.path}/calendar/event-task/remove`,
      CalenderAuth,
      Validator(eventTaskRemoveValidation, "body"),
      this.eventTask.eventTaskRemove,
    );
    this.router.post(
      `${this.path}/calendar/event-task/update-status`,
      CalenderAuth,
      Validator(eventTaskUpdateStatusValidation, "body"),
      this.eventTask.updateEventTaskStatus,
    );
    this.router.post(
      `${this.path}/calendar/event-task/assign-members`,
      CalenderAuth,
      Validator(eventTaskAssignMembersValidation, "body"),
      this.eventTask.assignEventTaskMembers,
    );
    this.router.post(
      `${this.path}/calendar/tokens`,
      CalenderAuth,
      this.eventTask.getMeetingAccess,
    );
    this.router.post(
      `${this.path}/calendar/save-access-token`,
      Validator(saveAccessToken, "body"),
      CalenderAuth,
      this.eventTask.saveAccessToken,
    );
    this.router.post(
      `${this.path}/calendar/get-access-token`,
      CalenderAuth,
      this.eventTask.getCalendarAccess,
    );
    this.router.post(
      `${this.path}/calendar/event/list`,
      Validator(calendarEventListValidation, "body"),
      CalenderAuth,
      this.eventTask.getCalendarEventList,
    );
    this.router.post(
      `${this.path}/calendar/update-user-data`,
      Validator(calendarEventUpdateUserDataValidation, "body"),
      CalenderAuth,
      this.eventTask.calendarEventUpdateUserData,
    );
    /** event and task endpoints (End) **/

    // this.router.post(
    //     `${this.path}/meeting/save`,
    //     Validator(roomValidation, "body"),
    //     CalenderAuth
    //     // this.calendar.saveMeeting
    // );

    // this.router.post(
    //     `${this.path}/calendar/event-task/save`,
    //     CalenderAuth,
    //     Validator(saveEventTaskValidation, "body"),
    //     this.calendar.saveEventTask
    // );

    // this.router.post(
    //     `${this.path}/calendar/webhook/schedule/task`,
    //     // Validator(saveEventTaskValidation, "body"),
    //     this.calendar.saveEventTask
    // );

    // this.router.post(
    //     `${this.path}/calendar/event-task/list`,
    //     CalenderAuth,
    //     this.calendar.eventTaskList
    // );

    // this.router.get(
    //     `${this.path}/calendar/event-task/:eventTaskId`,
    //     CalenderAuth,
    //     this.calendar.eventTaskDetailById
    // );

    // this.router.delete(
    //     `${this.path}/calendar/event-task/remove`,
    //     CalenderAuth,
    //     Validator(eventTaskRemoveValidation, "body"),
    //     this.calendar.eventTaskRemove
    // );

    // this.router.post(
    //     `${this.path}/calendar/event-task/update-status`,
    //     CalenderAuth,
    //     Validator(eventTaskUpdateStatusValidation, "body"),
    //     this.calendar.updateEventTaskStatus
    // );

    this.router.post(
      `${this.path}/calendar/connect`,
      Validator(calendarConnectValidation, "body"),
      this.calendar.AuthCalendarConnect,
    );

    this.router.post(
      `${this.path}/calendar/access/token`,
      Validator(calenderAccessTokenValidation, "body"),
      this.calendar.CalenderAccessToken,
    );

    this.router.post(
      `${this.path}/calendar/event/create`,
      Validator(calendarEventCreateValidation, "body"),
      this.calendar.calendarEventCreate,
    );

    this.router.post(
      `${this.path}/calendar/event/update`,
      Validator(calendarEventUpdateValidation, "body"),
      this.calendar.calendarEventUpdate,
    );

    this.router.post(
      `${this.path}/calendar/event/delete`,
      Validator(calendarEventDeleteValidation, "body"),
      this.calendar.calendarEventDelete,
    );

    this.router.post(
      `${this.path}/calendar/disconnect`,
      Validator(calendarDisconnectValidation, "body"),
      this.calendar.calendarDisconnect,
    );

    /*hubsopt api*/
    // this.router.post(
    //   `${this.path}/calendar/event/create/hubspot`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventCreateHubspot
    // );
    // this.router.post(
    //   `${this.path}/calendar/event/update/hubspot`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventUpdateHubspot
    // );

    // this.router.post(
    //   `${this.path}/calendar/event/get/hubspot`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventGetHubspot
    // );
    // this.router.post(
    //   `${this.path}/calendar/event/delete/hubspot`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventDeleteHubspot
    // );

    /*zoho api*/
    // this.router.post(
    //   `${this.path}/calendar/event/create/zoho`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventCreateZoho
    // );
    // this.router.post(
    //   `${this.path}/calendar/event/update/zoho`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventUpdateZoho
    // );

    // this.router.post(
    //   `${this.path}/calendar/event/get/zoho`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventGetZoho
    // );
    // this.router.post(
    //   `${this.path}/calendar/event/delete/zoho`,
    //   Validator(calendarDisconnectValidation, "body"),
    //   this.calendar.calendarEventDeleteZoho
    // );

    /*piprdrive api's*/
    this.router.post(
      `${this.path}/calendar/event/create/pipedrive`,
      Validator(calendarDisconnectValidation, "body"),
      this.calendar.calendarEventCreatePipedrive,
    );
    this.router.post(
      `${this.path}/calendar/event/update/pipedrive`,
      Validator(calendarDisconnectValidation, "body"),
      this.calendar.calendarEventUpdatePipedrive,
    );

    this.router.post(
      `${this.path}/calendar/event/get/pipedrive`,
      Validator(calendarDisconnectValidation, "body"),
      this.calendar.calendarEventGetPipedrive,
    );
    this.router.post(
      `${this.path}/calendar/event/delete/pipedrive`,
      Validator(calendarDisconnectValidation, "body"),
      this.calendar.calendarEventDeletePipedrive,
    );

    this.router.post(
      `${this.path}/calendar/event-task/send-reminder`,
      this.eventTask.sendEventTaskReminder,
    );

    this.router.post(
      `${this.path}/calendar/event-task/update-reminder-status`,
      this.eventTask.updateEventTaskReminderStatus,
    );

    this.router.post(
      `${this.path}/event-task/remove-reminder-logs`,
      this.eventTask.removeEventTaskReminderLogs,
    );

    this.router.use(`/*`, (req, res) => {
      res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
    });
  }
}
