"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const CalendarController_1 = require("../controllers/CalendarController");
const DetectRequestSource_1 = require("../middlewares/DetectRequestSource");
const calendarRoute = express_1.default.Router();
const { connectCalendar, disconnectCalendar, saveAccessToken, eventTaskList, eventTaskDetailById, saveCalendarEventTask, removeEventTask, updateEventTaskStatus, assignEventTaskMembers, saveScheduleTaskWebhook, } = new CalendarController_1.CalendarController();
/** Calendar Routes **/
calendarRoute.post("/connect", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(connectCalendar));
calendarRoute.post("/disconnect", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(disconnectCalendar));
calendarRoute.post("/save-access-token", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(saveAccessToken));
calendarRoute.post("/event-task/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(eventTaskList));
calendarRoute.get("/event-task/:eventTaskId", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(eventTaskDetailById));
calendarRoute.post("/event-task/save", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(saveCalendarEventTask));
calendarRoute.delete("/event-task/remove", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(removeEventTask));
calendarRoute.post("/event-task/update-status", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(updateEventTaskStatus));
calendarRoute.post("/event-task/assign-members", AuthMiddleware_1.default, DetectRequestSource_1.detectRequestSource, (0, responseHelper_1.catchErrors)(assignEventTaskMembers));
calendarRoute.post("/webhook/schedule/task", (0, responseHelper_1.catchErrors)(saveScheduleTaskWebhook));
exports.default = calendarRoute;
