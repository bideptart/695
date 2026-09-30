"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const RcsComplianceController_1 = __importDefault(require("../../controllers/Admin/RcsComplianceController"));
const rcsComplianceRoute = express_1.default.Router();
const Main = new RcsComplianceController_1.default();
rcsComplianceRoute.post("/senders/list", (0, responseHelper_1.catchErrors)(Main.listSenders));
rcsComplianceRoute.post("/senders/:id/approve", (0, responseHelper_1.catchErrors)(Main.approveSender));
rcsComplianceRoute.post("/senders/:id/reject", (0, responseHelper_1.catchErrors)(Main.rejectSender));
exports.default = rcsComplianceRoute;
