"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const DashboardController_1 = __importDefault(require("../../controllers/Admin/DashboardController"));
const meetRoute = express_1.default.Router();
const Main = new DashboardController_1.default();
meetRoute.post("/", (0, responseHelper_1.catchErrors)(Main.dashboard));
exports.default = meetRoute;
