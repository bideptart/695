"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const SmsController_1 = require("../../controllers/SmsController");
const smsV1Route = express_1.default.Router();
const Main = new SmsController_1.SmsController();
//admin/sms/list
/** SMS Routes **/
smsV1Route.post("/list", (0, responseHelper_1.catchErrors)(Main.smsLogs));
exports.default = smsV1Route;
