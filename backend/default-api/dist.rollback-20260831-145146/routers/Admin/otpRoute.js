"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const OtpController_1 = __importDefault(require("../../controllers/Admin/OtpController"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const validator_1 = require("../../middlewares/validator");
const OtpValidator_1 = require("../../validators/OtpValidator");
const express_1 = __importDefault(require("express"));
const otpRoute = express_1.default.Router();
const Main = new OtpController_1.default();
otpRoute.post("/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
otpRoute.get("/countries", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.countries));
otpRoute.put("/countries", AdminMiddleware_1.default, (0, validator_1.validate)(OtpValidator_1.otpCountriesUpdate), (0, responseHelper_1.catchErrors)(Main.saveCountries));
exports.default = otpRoute;
