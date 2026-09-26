"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const V1Controller_1 = __importDefault(require("../controllers/V1/V1Controller"));
const { sendMessage, smsList, chatList, incomingSms } = new V1Controller_1.default();
const v1RouteOld = express_1.default.Router();
v1RouteOld.post("/send-sms", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sendMessage));
v1RouteOld.post("/sms-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsList));
v1RouteOld.post("/individual-chat", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(chatList));
v1RouteOld.post("/webhook/incoming-sms", (0, responseHelper_1.catchErrors)(incomingSms));
exports.default = v1RouteOld;
