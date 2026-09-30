"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const DncController_1 = __importDefault(require("../controllers/DNC/DncController"));
const dncRoute = express_1.default.Router();
const { getDncComplaints } = new DncController_1.default();
dncRoute.post("/complaints", (0, responseHelper_1.catchErrors)(getDncComplaints));
exports.default = dncRoute;
