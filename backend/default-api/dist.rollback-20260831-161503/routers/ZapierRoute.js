"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const ZapierController_1 = __importDefault(require("../controllers/Zapier/ZapierController"));
const ZapierRoute = express_1.default.Router();
const Main = new ZapierController_1.default();
ZapierRoute.get("/user/authorization", (0, responseHelper_1.catchErrors)(Main.checkUserAuthorization));
ZapierRoute.get("/trigger/did/number", (0, responseHelper_1.catchErrors)(Main.getUserDidNumbers));
ZapierRoute.get("/trigger/sms/send", (0, responseHelper_1.catchErrors)(Main.sendSms));
ZapierRoute.get("/trigger/contact/create", (0, responseHelper_1.catchErrors)(Main.createContact));
ZapierRoute.get("/trigger/contact/validate", (0, responseHelper_1.catchErrors)(Main.validateContact));
exports.default = ZapierRoute;
