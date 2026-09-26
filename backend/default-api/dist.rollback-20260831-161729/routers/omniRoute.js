"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const MetaController_1 = __importDefault(require("../controllers/MetaController"));
const MetaWebhook_1 = require("../controllers/MetaWebhook");
const validator_1 = require("../middlewares/validator");
const MetaValidator_1 = require("../validators/MetaValidator");
const omniRoute = express_1.default.Router();
/** Omni Routes **/
omniRoute.post("/connect", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(MetaController_1.default.connect));
omniRoute.post("/instagram/messages", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(MetaController_1.default.sendInstagramMessage));
omniRoute.post("/system-token/generate", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(MetaController_1.default.generateSystemToken));
omniRoute.post("/system-token/refresh", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(MetaController_1.default.refreshSystemToken));
omniRoute.post("/webhook/meta", (0, responseHelper_1.catchErrors)(MetaWebhook_1.verifyWebhook));
omniRoute.get("/webhook/meta", (0, responseHelper_1.catchErrors)(MetaWebhook_1.verifyWebhook));
omniRoute.get("/auth/facebook/start", (0, responseHelper_1.catchErrors)(MetaController_1.default.startFacebookAuth));
omniRoute.get("/auth/facebook/callback", (0, responseHelper_1.catchErrors)(MetaController_1.default.facebookCallback));
omniRoute.post("/change-status", AuthMiddleware_1.default, (0, validator_1.validate)(MetaValidator_1.updateOmniChannelStatusValidation), (0, responseHelper_1.catchErrors)(MetaController_1.default.updateOmniChannelStatus));
omniRoute.post("/whatsapp/message-templates", AuthMiddleware_1.default, (0, validator_1.validate)(MetaValidator_1.getWhatsAppMessageTemplatesValidation), (0, responseHelper_1.catchErrors)(MetaController_1.default.getWhatsAppMessageTemplates));
omniRoute.delete("/delete", AuthMiddleware_1.default, (0, validator_1.validate)(MetaValidator_1.deleteOmniChannelValidation), (0, responseHelper_1.catchErrors)(MetaController_1.default.deleteOmniChannel));
exports.default = omniRoute;
