"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const BillingsController_1 = __importDefault(require("../../controllers/Admin/BillingsController"));
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const billingsRoute = express_1.default.Router();
const Main = new BillingsController_1.default();
billingsRoute.post("/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
billingsRoute.delete("/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
billingsRoute.get("/info/:uuid", (0, responseHelper_1.catchErrors)(Main.info));
exports.default = billingsRoute;
