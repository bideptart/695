"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const LogController_1 = __importDefault(require("../controllers/log/LogController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const logRoute = express_1.default.Router();
const Main = new LogController_1.default();
logRoute.get("/", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.view));
logRoute.get("/file", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
logRoute.get("/:filename", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.fileDetail));
exports.default = logRoute;
