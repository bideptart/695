"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const SiteController_1 = __importDefault(require("../controllers/SiteController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const { list, upsert, rDelete, siteUserList } = new SiteController_1.default();
const siteRoute = express_1.default.Router();
siteRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
siteRoute.post("/upsert/:uuid?", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(upsert));
siteRoute.delete("/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(rDelete));
siteRoute.post("/user", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(siteUserList));
exports.default = siteRoute;
