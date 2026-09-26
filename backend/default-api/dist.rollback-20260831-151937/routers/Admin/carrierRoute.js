"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const CarrierController_1 = __importDefault(require("../../controllers/Admin/CarrierController"));
const carrierRoute = express_1.default.Router();
const Main = new CarrierController_1.default();
carrierRoute.post("/list", (0, responseHelper_1.catchErrors)(Main.list));
exports.default = carrierRoute;
