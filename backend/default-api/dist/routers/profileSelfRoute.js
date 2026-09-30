"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const ProfileSelfController_1 = __importDefault(require("../controllers/ProfileSelfController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const { self, updateSelf } = new ProfileSelfController_1.default();
const profileSelfRoute = express_1.default.Router();
profileSelfRoute.post("/self", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(self));
profileSelfRoute.post("/update-self", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(updateSelf));
exports.default = profileSelfRoute;
