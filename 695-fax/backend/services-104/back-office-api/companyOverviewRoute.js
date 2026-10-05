"use strict";
/* MCM_BACK_OFFICE_API_V1: mounted at /api/admin/company-ops behind
   AdminMiddleware, AFTER the company-ops router that has been there all along
   (routers/Admin/index.js): a path that router does not have falls through to
   this one. The route carries the administrator's guard ITSELF as well, first,
   before anything reads the body. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const BackOfficeController_1 = require("../../controllers/Admin/BackOfficeController");
const companyOverviewRoute = express_1.default.Router();
const Main = new BackOfficeController_1.BackOfficeController();
companyOverviewRoute.post("/overview", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => Main.overview(req, res)));
exports.default = companyOverviewRoute;
