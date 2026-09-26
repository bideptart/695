"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const BillingController_1 = __importDefault(require("../controllers/BillingController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const billingRoute = express_1.default.Router();
const Main = new BillingController_1.default();
billingRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
exports.default = billingRoute;
