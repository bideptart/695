import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import MetaController from "@/controllers/MetaController";
import { verifyWebhook } from "@/controllers/MetaWebhook";
import { validate } from "@/middlewares/validator";
import {
    deleteOmniChannelValidation,
    getWhatsAppMessageTemplatesValidation,
    updateOmniChannelStatusValidation,
} from "@/validators/MetaValidator";

const omniRoute = express.Router();

/** Omni Routes **/
omniRoute.post("/connect", auth, catchErrors(MetaController.connect));
omniRoute.post("/instagram/messages", auth, catchErrors(MetaController.sendInstagramMessage));

omniRoute.post("/system-token/generate", auth, catchErrors(MetaController.generateSystemToken));
omniRoute.post("/system-token/refresh", auth, catchErrors(MetaController.refreshSystemToken));

omniRoute.post("/webhook/meta", catchErrors(verifyWebhook));
omniRoute.get("/webhook/meta", catchErrors(verifyWebhook));

omniRoute.get("/auth/facebook/start", catchErrors(MetaController.startFacebookAuth));
omniRoute.get("/auth/facebook/callback", catchErrors(MetaController.facebookCallback));
omniRoute.post("/change-status", auth, validate(updateOmniChannelStatusValidation), catchErrors(MetaController.updateOmniChannelStatus));
omniRoute.post("/whatsapp/message-templates", auth, validate(getWhatsAppMessageTemplatesValidation), catchErrors(MetaController.getWhatsAppMessageTemplates));
omniRoute.delete("/delete", auth, validate(deleteOmniChannelValidation), catchErrors(MetaController.deleteOmniChannel));

export default omniRoute;
