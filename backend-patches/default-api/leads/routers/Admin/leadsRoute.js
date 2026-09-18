"use strict";
/* Sales-lead list/status, mounted under /api/admin/leads next to plansRoute. adminAuth-guarded, same as plansRoute. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const LeadsController_1 = __importDefault(require("../../controllers/Admin/LeadsController"));
const leadsRoute = express_1.default.Router();
const Main = new LeadsController_1.default();
leadsRoute.get("/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list.bind(Main)));
leadsRoute.put("/status/:uuid", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateStatus.bind(Main)));
exports.default = leadsRoute;
