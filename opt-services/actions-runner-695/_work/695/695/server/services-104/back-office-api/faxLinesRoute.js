"use strict";
/* MCM_BACK_OFFICE_API_V1: mounted at /api/admin/fax behind AdminMiddleware
   (routers/Admin/index.js) - and each route carries the administrator's guard
   ITSELF, first, before anything reads the body: a route must not depend on
   where it happens to be mounted to be the administrator's alone. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const BackOfficeController_1 = require("../../controllers/Admin/BackOfficeController");
const faxLinesRoute = express_1.default.Router();
const Main = new BackOfficeController_1.BackOfficeController();
faxLinesRoute.post("/lines", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => Main.faxLines(req, res)));
faxLinesRoute.post("/lines/carrier", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => Main.faxLineCarrier(req, res)));
exports.default = faxLinesRoute;
