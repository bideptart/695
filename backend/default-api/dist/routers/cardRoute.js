"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const CardController_1 = __importDefault(require("../controllers/Card/CardController"));
const CardValidator_1 = require("../validators/CardValidator");
const validator_1 = require("../middlewares/validator");
const SecurityActionGuard_1 = require("../middlewares/SecurityActionGuard");
const CardRoute = express_1.default.Router();
const Main = new CardController_1.default();
const paymentActionGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "payment_action_velocity",
    message: "Too many payment actions.",
    contextBuilder: SecurityActionGuard_1.authenticatedUserScope,
});
CardRoute.post("/list", AuthMiddleware_1.default, (0, validator_1.validate)(CardValidator_1.cardListValidation), (0, responseHelper_1.catchErrors)(Main.cardList));
CardRoute.post("/add", AuthMiddleware_1.default, paymentActionGuard, (0, validator_1.validate)(CardValidator_1.addCardValidation), (0, responseHelper_1.catchErrors)(Main.addCardDetail));
CardRoute.post("/set-default", AuthMiddleware_1.default, paymentActionGuard, (0, validator_1.validate)(CardValidator_1.setCardDefaultValidation), (0, responseHelper_1.catchErrors)(Main.setDefaultCard));
CardRoute.post("/delete", AuthMiddleware_1.default, paymentActionGuard, (0, validator_1.validate)(CardValidator_1.deleteCardValidation), (0, responseHelper_1.catchErrors)(Main.deleteCard));
exports.default = CardRoute;
