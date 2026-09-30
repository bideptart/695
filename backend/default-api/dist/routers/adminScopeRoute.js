"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const AdminScopeController_1 = __importDefault(require("../controllers/AdminScopeController"));
/* Mounted at /api/person (app.ts), beside personStateRoute. Setting a scope is
   an administrator's action (RequireAdminRole); the finer rules - only the
   owner or an account admin, never yourself, never the owner, only the owner
   for an account admin - run inside the service. Reading the list needs a
   login only: it is what the People list shows beside each role. */
const adminScopeRoute = express_1.default.Router();
const Main = new AdminScopeController_1.default();
adminScopeRoute.post("/scope/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.set));
adminScopeRoute.post("/scope", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
exports.default = adminScopeRoute;
