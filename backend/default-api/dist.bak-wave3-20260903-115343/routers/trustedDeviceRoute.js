"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const TrustedDeviceController_1 = __importDefault(require("../controllers/TrustedDeviceController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const { list, revoke, revokeAll } = new TrustedDeviceController_1.default();
const trustedDeviceRoute = express_1.default.Router();
trustedDeviceRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
trustedDeviceRoute.post("/revoke", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(revoke));
trustedDeviceRoute.post("/revoke-all", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(revokeAll));
exports.default = trustedDeviceRoute;
