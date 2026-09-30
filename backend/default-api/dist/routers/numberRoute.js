"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const DidController_1 = __importDefault(require("../controllers/DID/DidController"));
const AuditTrail_1 = require("../middlewares/AuditTrail");
const { list, release } = new DidController_1.default();
const numberRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
numberRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.NUMBER_RELEASE_RULES));
numberRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
numberRoute.get("/release/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(release));
exports.default = numberRoute;
