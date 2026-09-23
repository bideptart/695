"use strict";
/* /api/invite - invite links for new people. See controllers/InviteController.ts. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const InviteController_1 = __importDefault(require("../controllers/InviteController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const RateLimit_1 = require("../middlewares/RateLimit");
const inviteRoute = express_1.default.Router();
const invite = new InviteController_1.default();
/* Public: the person holds the link, the link is the secret. Same per-IP
   limiter as /login and /forgot-password. */
inviteRoute.post("/inspect", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(invite.inspect));
inviteRoute.post("/accept", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(invite.accept));
/* Administrators only (same guard as add-member), own company only. */
inviteRoute.post("/resend", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(invite.resend));
inviteRoute.post("/pending", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(invite.pending));
exports.default = inviteRoute;
