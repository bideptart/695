import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import callQueueControllerNew from "@/controllers/CallQueue/CallQueueControllerNew";
import { RequireWorkdayPermission } from "@/middlewares/WorkdayPermissionGuard";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { routeGuardMode } from "@/helpers/routeGuardMode";
// Per-operation permissions (audit row 9.4) - see didRoute for the switch.
// Was "phone_system_action.access.QUEUE.action", but access.QUEUE is a boolean area gate; the verbs live here.
const QUEUES = "phone_system_action.action";
const shadow = routeGuardMode("queues");
const callQueueRoute = express.Router();

const callQueue = new callQueueControllerNew();

/*
callQueueRoute.post("/save", validate(saveCallQueue), auth, (req: any, res: any, next: any) => RequirePermission(req?.body?.uuid ? `${QUEUES}.edit` : `${QUEUES}.add`, shadow)(req, res, next), catchErrors(Main.callQueueSave));
callQueueRoute.post("/list", validate(callQueueList), auth, catchErrors(Main.getCallQueueList));
callQueueRoute.post("/detail", validate(callQueueDetail), auth, catchErrors(Main.getCallQueueDetail));
callQueueRoute.delete("/remove", validate(RemoveCallQueue), auth, RequirePermission(`${QUEUES}.delete`, shadow), catchErrors(Main.removeCallQueue));
callQueueRoute.post("/role-based-queue", auth, catchErrors(Main.getRoleBasedQueue));
callQueueRoute.post("/queue-involvement", auth, catchErrors(Main.getQueueInvolvement));
callQueueRoute.post("/agent/status", auth, catchErrors(Main.setAgentQueueStatus));
callQueueRoute.post("/user", auth, catchErrors(Main.getAgentCallQueues));
callQueueRoute.post("/monitoring", auth, catchErrors(Main.callQueueMonitoring));
*/

callQueueRoute.post("/save", auth, catchErrors(callQueue.callQueueSave));
callQueueRoute.post("/list", auth, catchErrors(callQueue.getCallQueueList));
callQueueRoute.post("/info", auth, catchErrors(callQueue.getCallQueueDetail));
callQueueRoute.delete("/remove", auth, catchErrors(callQueue.removeCallQueue));
callQueueRoute.post("/role-based-queue", auth, catchErrors(callQueue.getRoleBasedQueue));
callQueueRoute.post("/queue-involvement", auth, catchErrors(callQueue.getQueueInvolvement));
callQueueRoute.post("/agent/status", auth, catchErrors(callQueue.setAgentQueueStatus));
/* The duty axis (on duty / on break / off duty) lives in campaign-api; both
   calls are forwarded as they are, once the caller's role has answered:
   duty.own for oneself (refused for an agent under the company lock),
   duty.others when the body names somebody else, reports.agents.view for the
   list. See middlewares/WorkdayPermissionGuard.ts. */
callQueueRoute.post(
    "/agent/duty",
    auth,
    RequireWorkdayPermission("duty.own", { target: (req) => req.body?.user_uuid, othersKey: "duty.others" }),
    catchErrors(callQueue.setAgentDuty),
);
callQueueRoute.post(
    "/agent/duty/list",
    auth,
    RequireWorkdayPermission("reports.agents.view"),
    catchErrors(callQueue.listAgentDuty),
);
/* Agent-day reports (where each person's day went, half-hour intervals, every
   break, preview figures per campaign) are read from the duty history by
   campaign-api and forwarded as they are; campaign-api scopes an agent to
   their own day. */
const canViewAgentReports = RequireWorkdayPermission("reports.agents.view");
callQueueRoute.post("/agent-day/summary", auth, canViewAgentReports, catchErrors(callQueue.agentDaySummary));
callQueueRoute.post("/agent-day/intervals", auth, canViewAgentReports, catchErrors(callQueue.agentDayIntervals));
callQueueRoute.post("/agent-day/breaks", auth, canViewAgentReports, catchErrors(callQueue.agentDayBreaks));
callQueueRoute.post("/agent-day/preview", auth, canViewAgentReports, catchErrors(callQueue.agentDayPreview));
/* Workforce: schedules, time off and coverage live in campaign-api next to
   the duty history they are measured against; forwarded as they are. campaign-api
   decides reach (reads: reports.agents.view, writes: duty.others). */
callQueueRoute.post("/workforce/schedule/list", auth, catchErrors(callQueue.workforceScheduleList));
callQueueRoute.post("/workforce/schedule/save", auth, catchErrors(callQueue.workforceScheduleSave));
callQueueRoute.post("/workforce/schedule/publish", auth, catchErrors(callQueue.workforceSchedulePublish));
callQueueRoute.post("/workforce/timeoff/list", auth, catchErrors(callQueue.workforceTimeOffList));
callQueueRoute.post("/workforce/timeoff/request", auth, catchErrors(callQueue.workforceTimeOffRequest));
callQueueRoute.post("/workforce/timeoff/decide", auth, catchErrors(callQueue.workforceTimeOffDecide));
callQueueRoute.post("/workforce/coverage", auth, catchErrors(callQueue.workforceCoverage));
callQueueRoute.post("/notes-disposition/save", auth, catchErrors(callQueue.saveCallNotesDisposition));
callQueueRoute.post("/notes/list", auth, catchErrors(callQueue.listCallNotesDisposition));
// callQueueRoute.post("/user", auth, catchErrors(callQueue.getAgentCallQueues));
// callQueueRoute.post("/monitoring", auth, catchErrors(callQueue.callQueueMonitoring));

export default callQueueRoute;
