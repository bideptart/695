"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const SiteController_1 = __importDefault(require("../../controllers/Admin/SiteController"));
const responseHelper_1 = require("../../helpers/responseHelper");
const express_1 = __importDefault(require("express"));
const Main = new SiteController_1.default();
const siteRoute = express_1.default.Router();
//company/site-list
siteRoute.post("/site-list", (0, responseHelper_1.catchErrors)(Main.list));
siteRoute.post("/site/upsert/:uuid?", (0, responseHelper_1.catchErrors)(Main.upsert));
siteRoute.delete("/site/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
exports.default = siteRoute;
