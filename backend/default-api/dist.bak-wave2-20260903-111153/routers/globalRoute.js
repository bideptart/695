"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const GlobalController_1 = __importDefault(require("../controllers/GlobalController"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const GlobalValidator_1 = require("../validators/GlobalValidator");
const globalRoute = express_1.default.Router();
const Main = new GlobalController_1.default();
globalRoute.post("/search", AuthMiddleware_1.default, (0, validator_1.validate)(GlobalValidator_1.globalSearchValidation), (0, responseHelper_1.catchErrors)(Main.search));
exports.default = globalRoute;
