"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const CallQueueControllerNew_1 = __importDefault(require("../controllers/CallQueue/CallQueueControllerNew"));
const callQueueRoute = express_1.default.Router();
const callQueue = new CallQueueControllerNew_1.default();
/*
callQueueRoute.post("/save", validate(saveCallQueue), auth, catchErrors(Main.callQueueSave));
callQueueRoute.post("/list", validate(callQueueList), auth, catchErrors(Main.getCallQueueList));
callQueueRoute.post("/detail", validate(callQueueDetail), auth, catchErrors(Main.getCallQueueDetail));
callQueueRoute.delete("/remove", validate(RemoveCallQueue), auth, catchErrors(Main.removeCallQueue));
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
callQueueRoute.post("/agent/status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.setAgentQueueStatus));
callQueueRoute.post("/notes-disposition/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.saveCallNotesDisposition));
callQueueRoute.post("/notes/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.listCallNotesDisposition));
// callQueueRoute.post("/user", auth, catchErrors(callQueue.getAgentCallQueues));
// callQueueRoute.post("/monitoring", auth, catchErrors(callQueue.callQueueMonitoring));
exports.default = callQueueRoute;
