"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const CompanySelfController_1 = __importDefault(require("../controllers/CompanySelfController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
/* Both routes: a signed-in session, then an administrator's role. Reading is
   admin-only too, because the row carries the registered address that
   ordinary users have no screen for. */
const { self, updateSelf } = new CompanySelfController_1.default();
const companySelfRoute = express_1.default.Router();
companySelfRoute.post("/self", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(self));
companySelfRoute.post("/self/update", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(updateSelf));
exports.default = companySelfRoute;
