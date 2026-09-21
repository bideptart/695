"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
/*MCM_PERM_SHADOW_V2*/const mcmShadow = { mode: "report" };
const mcmAddOrEdit = (base, has) => (req, res, next) => (0, PermissionGuard_1.RequirePermission)(has(req) ? `${base}.edit` : `${base}.add`, mcmShadow)(req, res, next);
/*MCM_PERM_SHADOW_V1*/const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const CallQueueControllerNew_1 = __importDefault(require("../controllers/CallQueue/CallQueueControllerNew"));
const WorkdayPermissionGuard_1 = require("../middlewares/WorkdayPermissionGuard");
const callQueueRoute = express_1.default.Router();
const callQueue = new CallQueueControllerNew_1.default();
/*
callQueueRoute.post("/save", validate(saveCallQueue), auth, (req, res, next) => (0, PermissionGuard_1.RequirePermission)(req && req.body && req.body.uuid ? "phone_system_action.access.QUEUE.action.edit" : "phone_system_action.access.QUEUE.action.add", { mode: "report" })(req, res, next), catchErrors(Main.callQueueSave));
callQueueRoute.post("/list", validate(callQueueList), auth, catchErrors(Main.getCallQueueList));
callQueueRoute.post("/detail", validate(callQueueDetail), auth, catchErrors(Main.getCallQueueDetail));
callQueueRoute.delete("/remove", validate(RemoveCallQueue), auth, (0, PermissionGuard_1.RequirePermission)("phone_system_action.access.QUEUE.action.delete", { mode: "report" }), catchErrors(Main.removeCallQueue));
callQueueRoute.post("/role-based-queue", auth, catchErrors(Main.getRoleBasedQueue));
callQueueRoute.post("/queue-involvement", auth, catchErrors(Main.getQueueInvolvement));
callQueueRoute.post("/agent/status", auth, catchErrors(Main.setAgentQueueStatus));
callQueueRoute.post("/user", auth, catchErrors(Main.getAgentCallQueues));
callQueueRoute.post("/monitoring", auth, catchErrors(Main.callQueueMonitoring));
*/
callQueueRoute.post("/save", AuthMiddleware_1.default, mcmAddOrEdit("phone_system_action.access.QUEUE.action", (req) => !!(req.body && (req.body.uuid || req.body.id || req.body._id))), (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));
callQueueRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getCallQueueList));
callQueueRoute.post("/info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getCallQueueDetail));
callQueueRoute.delete("/remove", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("phone_system_action.access.QUEUE.action.delete", mcmShadow), (0, responseHelper_1.catchErrors)(callQueue.removeCallQueue));
callQueueRoute.post("/role-based-queue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getRoleBasedQueue));
callQueueRoute.post("/queue-involvement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getQueueInvolvement));
/* In-queue callbacks (the ledger lives in campaign-api; forwarded verbatim). */
callQueueRoute.post("/callbacks/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listQueueCallbacks.bind(callQueue)));
callQueueRoute.post("/callbacks/cancel", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.cancelQueueCallback.bind(callQueue)));
callQueueRoute.post("/agent/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.setAgentQueueStatus));
/* The duty axis (on duty / on break / off duty) lives in campaign-api;
   both calls are forwarded as they are. */
callQueueRoute.post("/agent/duty", AuthMiddleware_1.default, (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("duty.own", { target: (req) => { var _a; return (_a = req.body) === null || _a === void 0 ? void 0 : _a.user_uuid; }, othersKey: "duty.others" }), (0, responseHelper_1.catchErrors)(callQueue.setAgentDuty.bind(callQueue)));
callQueueRoute.post("/agent/duty/list", AuthMiddleware_1.default, (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("reports.agents.view"), (0, responseHelper_1.catchErrors)(callQueue.listAgentDuty.bind(callQueue)));
/* Agent-day reports (where each person's day went, half-hour intervals, every
   break, preview figures per campaign) are read from the duty history by
   campaign-api; forwarded as they are. */
callQueueRoute.post("/agent-day/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDaySummary.bind(callQueue)));
callQueueRoute.post("/agent-day/intervals", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayIntervals.bind(callQueue)));
callQueueRoute.post("/agent-day/breaks", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayBreaks.bind(callQueue)));
callQueueRoute.post("/agent-day/preview", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.agentDayPreview.bind(callQueue)));
/* Workforce: schedules, time off and coverage live in campaign-api next to
   the duty history they are measured against; forwarded as they are. */
callQueueRoute.post("/workforce/schedule/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceScheduleList.bind(callQueue)));
callQueueRoute.post("/workforce/schedule/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceScheduleSave.bind(callQueue)));
callQueueRoute.post("/workforce/schedule/publish", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceSchedulePublish.bind(callQueue)));
callQueueRoute.post("/workforce/timeoff/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffList.bind(callQueue)));
callQueueRoute.post("/workforce/timeoff/request", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffRequest.bind(callQueue)));
callQueueRoute.post("/workforce/timeoff/decide", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceTimeOffDecide.bind(callQueue)));
callQueueRoute.post("/workforce/coverage", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.workforceCoverage.bind(callQueue)));
callQueueRoute.post("/notes-disposition/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.saveCallNotesDisposition));
callQueueRoute.post("/notes/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listCallNotesDisposition));
/* mcm:disposition-reads:v1 — read the queue's wrap-up codes back. */
callQueueRoute.post("/notes-disposition/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.summaryCallNotesDisposition));
// callQueueRoute.post("/user", auth, catchErrors(callQueue.getAgentCallQueues));
// callQueueRoute.post("/monitoring", auth, catchErrors(callQueue.callQueueMonitoring));
exports.default = callQueueRoute;
