"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const companyLicenseRoute = express_1.default.Router();
const CompanyLicenseController_1 = __importDefault(require("../controllers/CompanyLicenseController"));
const Main = new CompanyLicenseController_1.default();
companyLicenseRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
exports.default = companyLicenseRoute;
