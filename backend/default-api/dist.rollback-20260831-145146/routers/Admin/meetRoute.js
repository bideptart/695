"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const MeetingController_1 = require("../../controllers/Admin/MeetingController");
const validator_1 = require("../../middlewares/validator");
const MeetingValidator_1 = require("../../validators/MeetingValidator");
const meetRoute = express_1.default.Router();
const Main = new MeetingController_1.MeetingController();
meetRoute.post("/listing", (0, validator_1.validate)(MeetingValidator_1.meetingListAdmin), (0, responseHelper_1.catchErrors)(Main.list));
meetRoute.get("/dashboard", (0, responseHelper_1.catchErrors)(Main.dashboard));
// meetRoute.delete("/delete/:uuid", catchErrors(Main.remove));
exports.default = meetRoute;
