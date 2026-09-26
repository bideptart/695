"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const AdminNotificationController_1 = __importDefault(require("../../controllers/Admin/AdminNotificationController"));
const responseHelper_1 = require("../../helpers/responseHelper");
const validator_1 = require("../../middlewares/validator");
const AdminNotificationValidator_1 = require("../../validators/AdminNotificationValidator");
const express_1 = __importDefault(require("express"));
const notificationsRoute = express_1.default.Router();
const main = new AdminNotificationController_1.default();
notificationsRoute.post("/create", (0, validator_1.validate)(AdminNotificationValidator_1.adminNotificationCreateValidation), (0, responseHelper_1.catchErrors)(main.create));
notificationsRoute.post("/update", (0, validator_1.validate)(AdminNotificationValidator_1.adminNotificationUpdateValidation), (0, responseHelper_1.catchErrors)(main.update));
notificationsRoute.post("/list", (0, validator_1.validate)(AdminNotificationValidator_1.adminNotificationListValidation), (0, responseHelper_1.catchErrors)(main.list));
exports.default = notificationsRoute;
