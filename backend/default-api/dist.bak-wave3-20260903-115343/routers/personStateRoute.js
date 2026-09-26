"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const PersonStateController_1 = __importDefault(require("../controllers/PersonStateController"));
/* Mounted at /api/person (app.ts). Suspend and reactivate carry the same
   route-level gate as delete / list-deleted / restore; the per-target rules
   (never yourself, never the owner) run inside the service. */
const personStateRoute = express_1.default.Router();
const Main = new PersonStateController_1.default();
personStateRoute.post("/suspend/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.suspend));
personStateRoute.post("/reactivate/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.reactivate));
personStateRoute.post("/state/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.state));
personStateRoute.post("/state", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.states));
exports.default = personStateRoute;
