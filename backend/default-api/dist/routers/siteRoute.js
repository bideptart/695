"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const SiteController_1 = __importDefault(require("../controllers/SiteController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const AuditTrail_1 = require("../middlewares/AuditTrail");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
/* Per-operation permissions (audit row 9.4), shadow mode - see didRoute. */
const SITES = "account_setting.access.SITE.action";
const shadow = { mode: "report" };
const siteUpsertKey = (req) => { var _a; return (((_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid) ? `${SITES}.edit` : `${SITES}.add`); };
const { list, upsert, rDelete, siteUserList } = new SiteController_1.default();
const siteRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
siteRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.SITE_RULES));
siteRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
siteRoute.post("/upsert/:uuid?", AuthMiddleware_1.default, (req, res, next) => (0, PermissionGuard_1.RequirePermission)(siteUpsertKey(req), shadow)(req, res, next), (0, responseHelper_1.catchErrors)(upsert));
siteRoute.delete("/delete/:uuid", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${SITES}.delete`, shadow), (0, responseHelper_1.catchErrors)(rDelete));
siteRoute.post("/user", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(siteUserList));
exports.default = siteRoute;
