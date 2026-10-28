"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const CompanyAddonController_1 = __importDefault(require("../controllers/CompanyAddonController"));
/*MCM_NUMBERS_ROUND3_V1*/
/* BUYING an add-on, and stopping one, spend or commit the company's money.
   These two routes asked only that somebody was signed in, so any member could
   buy on a saved company card, or stop an add-on, with a hand-made request.
   They ask now for the permission the role editor shows for changing what the
   company pays for - `billing.action.change_plan`, the key the saved role
   trees carry - following PERMISSION_ENFORCE. The account owner passes, as
   everywhere. The catalogue, what is held and a quote stay readable. If an
   administrator who should be able to buy is refused,
   ADDON_PERMISSION_MODE=report in .env (and a restart) turns these two - and
   only these - back into log lines until the role is put right. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const addonGuardMode = String(process.env.ADDON_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangeAddons = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", addonGuardMode);
const companyAddonRoute = express_1.default.Router();
const Main = new CompanyAddonController_1.default();
/* Every route needs a signed-in user; the company comes from the token, never
   from the body. */
companyAddonRoute.get("/catalogue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.catalogue));
companyAddonRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
companyAddonRoute.post("/quote", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.quote));
companyAddonRoute.post("/buy", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, canChangeAddons, (0, responseHelper_1.catchErrors)(Main.buy));
companyAddonRoute.post("/cancel", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, canChangeAddons, (0, responseHelper_1.catchErrors)(Main.cancel));
exports.default = companyAddonRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
