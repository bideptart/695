"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const UserController_1 = __importDefault(require("../../controllers/Admin/UserController"));
const validator_1 = require("../../middlewares/validator");
const UserValidator_1 = require("../../validators/UserValidator");
const userRoute = express_1.default.Router();
const Main = new UserController_1.default();
//admin/user
userRoute.post("/add-member/:company_uuid", (0, responseHelper_1.catchErrors)(Main.addMember));
userRoute.post("/role-list", (0, responseHelper_1.catchErrors)(Main.roleList));
userRoute.post("/assign-did", (0, validator_1.validate)(UserValidator_1.assignDidToUserValidator), (0, responseHelper_1.catchErrors)(Main.assignDidNumberToUser));
exports.default = userRoute;
