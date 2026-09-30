"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const CallQueueControllerNew_1 = __importDefault(require("../controllers/CallQueue/CallQueueControllerNew"));
const WorkdayPermissionGuard_1 = require("../middlewares/WorkdayPermissionGuard");
/* Per-operation permissions (audit row 9.4), shadow mode - see didRoute. */
const QUEUES = "phone_system_action.access.QUEUE.action";
const shadow = { mode: "report" };
const callQueueRoute = express_1.default.Router();
const callQueue = new CallQueueControllerNew_1.default();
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
callQueueRoute.post("/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));
callQueueRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getCallQueueList));
callQueueRoute.post("/info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getCallQueueDetail));
callQueueRoute.delete("/remove", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.removeCallQueue));
callQueueRoute.post("/role-based-queue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getRoleBasedQueue));
callQueueRoute.post("/queue-involvement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getQueueInvolvement));
/* mcm:queue-callbacks:v1 — in-queue callbacks (the ledger lives in campaign-api; forwarded verbatim). */
callQueueRoute.post("/callbacks/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listQueueCallbacks.bind(callQueue)));
callQueueRoute.post("/callbacks/cancel", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.cancelQueueCallback.bind(callQueue)));
callQueueRoute.post("/agent/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.setAgentQueueStatus));
/* The duty axis (on duty / on break / off duty) lives in campaign-api; both
   calls are forwarded as they are, once the caller's role has answered:
   duty.own for oneself (refused for an agent under the company lock),
   duty.others when the body names somebody else, reports.agents.view for the
   list. See middlewares/WorkdayPermissionGuard.ts. */
callQueueRoute.post("/agent/duty", AuthMiddleware_1.default, (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("duty.own", { target: (req) => { var _a; return (_a = req.body) === null || _a === void 0 ? void 0 : _a.user_uuid; }, othersKey: "duty.others" }), (0, responseHelper_1.catchErrors)(callQueue.setAgentDuty));
callQueueRoute.post("/agent/duty/list", AuthMiddleware_1.default, (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("reports.agents.view"), (0, responseHelper_1.catchErrors)(callQueue.listAgentDuty));
callQueueRoute.post("/agent/duty/idle-settings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.saveDutyIdleSettings));
/* Agent-day reports (where each person's day went, half-hour intervals, every
   break, preview figures per campaign) are read from the duty history by
   campaign-api and forwarded as they are; campaign-api scopes an agent to
   their own day. */
const canViewAgentReports = (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("reports.agents.view");
callQueueRoute.post("/agent-day/summary", AuthMiddleware_1.default, canViewAgentReports, (0, responseHelper_1.catchErrors)(callQueue.agentDaySummary));
callQueueRoute.post("/agent-day/intervals", AuthMiddleware_1.default, canViewAgentReports, (0, responseHelper_1.catchErrors)(callQueue.agentDayIntervals));
callQueueRoute.post("/agent-day/breaks", AuthMiddleware_1.default, canViewAgentReports, (0, responseHelper_1.catchErrors)(callQueue.agentDayBreaks));
callQueueRoute.post("/agent-day/preview", AuthMiddleware_1.default, canViewAgentReports, (0, responseHelper_1.catchErrors)(callQueue.agentDayPreview));
/* Workforce: schedules, time off and coverage live in campaign-api next to
   the duty history they are measured against; forwarded as they are. campaign-api
   decides reach (reads: reports.agents.view, writes: duty.others). */
callQueueRoute.post("/workforce/schedule/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceScheduleList));
callQueueRoute.post("/workforce/schedule/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceScheduleSave));
callQueueRoute.post("/workforce/schedule/publish", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceSchedulePublish));
callQueueRoute.post("/workforce/timeoff/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffList));
callQueueRoute.post("/workforce/timeoff/request", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffRequest));
callQueueRoute.post("/workforce/timeoff/decide", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffDecide));
callQueueRoute.post("/workforce/coverage", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceCoverage));
callQueueRoute.post("/notes-disposition/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.saveCallNotesDisposition));
callQueueRoute.post("/notes/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listCallNotesDisposition));
// callQueueRoute.post("/user", auth, catchErrors(callQueue.getAgentCallQueues));
// callQueueRoute.post("/monitoring", auth, catchErrors(callQueue.callQueueMonitoring));
exports.default = callQueueRoute;
