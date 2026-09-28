import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { CalendarController } from "@/controllers/CalendarController";
import { detectRequestSource } from "@/middlewares/DetectRequestSource";

const calendarRoute = express.Router();

const {
  connectCalendar,
  disconnectCalendar,
  saveAccessToken,
  eventTaskList,
  eventTaskDetailById,
  saveCalendarEventTask,
  removeEventTask,
  updateEventTaskStatus,
  assignEventTaskMembers,
  saveScheduleTaskWebhook,
} = new CalendarController();

/** Calendar Routes **/
calendarRoute.post("/connect", auth, detectRequestSource, catchErrors(connectCalendar));
calendarRoute.post("/disconnect", auth, detectRequestSource, catchErrors(disconnectCalendar));
calendarRoute.post("/save-access-token", auth, detectRequestSource, catchErrors(saveAccessToken));
calendarRoute.post("/event-task/list", auth, catchErrors(eventTaskList));
calendarRoute.get("/event-task/:eventTaskId", auth, catchErrors(eventTaskDetailById));
calendarRoute.post("/event-task/save", auth, detectRequestSource, catchErrors(saveCalendarEventTask));
calendarRoute.delete("/event-task/remove", auth, detectRequestSource, catchErrors(removeEventTask));
calendarRoute.post("/event-task/update-status", auth, detectRequestSource, catchErrors(updateEventTaskStatus));
calendarRoute.post("/event-task/assign-members", auth, detectRequestSource, catchErrors(assignEventTaskMembers));
calendarRoute.post("/webhook/schedule/task", catchErrors(saveScheduleTaskWebhook));
export default calendarRoute;
