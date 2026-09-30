"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantQueueAlertController_1 = __importDefault(require("../../controllers/Tenant/TenantQueueAlertController"));
const tenantQueueAlertsRoute = express_1.default.Router();
const { rules, save, history } = new TenantQueueAlertController_1.default();
/* Reading the rules and the recent alerts needs a signed-in person of the
   company; changing the rules is refused inside `save` for any role but
   ADMIN (tenant-api refuses the section save on the same rule). */
tenantQueueAlertsRoute.post("/queue-alerts/rules", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(rules));
tenantQueueAlertsRoute.post("/queue-alerts/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(save));
tenantQueueAlertsRoute.post("/queue-alerts/history", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(history));
exports.default = tenantQueueAlertsRoute;
