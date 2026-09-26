"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const AlertController_1 = __importDefault(require("../controllers/AlertController"));
const SecurityAlertBarrier_1 = __importDefault(require("../middlewares/SecurityAlertBarrier"));
const responseHelper_1 = require("../helpers/responseHelper");
const validator_1 = require("../middlewares/validator");
const AlertValidator_1 = require("../validators/AlertValidator");
const internalRoute = express_1.default.Router();
const Main = new AlertController_1.default();
internalRoute.post("/notifications/security-alert", SecurityAlertBarrier_1.default, (0, validator_1.validate)(AlertValidator_1.operatorSecurityAlertNotification), (0, responseHelper_1.catchErrors)(Main.sendOperatorSecurityAlertNotification));
internalRoute.post("/alerts/ingest", SecurityAlertBarrier_1.default, (0, validator_1.validate)(AlertValidator_1.ingestAlertEvent), (0, responseHelper_1.catchErrors)(Main.ingest));
exports.default = internalRoute;
