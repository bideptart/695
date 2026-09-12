"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantCoachingController_1 = __importDefault(require("../../controllers/Tenant/TenantCoachingController"));
const tenantCoachingRoute = express_1.default.Router();
const { coachingList, coachingMine, coachingGet, coachingSave, coachingDelete, screenSave, screenList } = new TenantCoachingController_1.default();
/* Coaching teams and agent screen recordings: a signed-in person of the company;
   tenant-api decides the rest (10 Sep 2026). */
tenantCoachingRoute.post("/coaching-team/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(coachingList));
tenantCoachingRoute.get("/coaching-team/mine", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(coachingMine));
tenantCoachingRoute.get("/coaching-team/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(coachingGet));
tenantCoachingRoute.post("/coaching-team/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(coachingSave));
tenantCoachingRoute.delete("/coaching-team/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(coachingDelete));
tenantCoachingRoute.post("/screen-recording/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(screenSave));
tenantCoachingRoute.post("/screen-recording/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(screenList));
exports.default = tenantCoachingRoute;
