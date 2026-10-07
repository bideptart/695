"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const DidController_1 = __importDefault(require("../controllers/DID/DidController"));
const AuditTrail_1 = require("../middlewares/AuditTrail");
const { list, release } = new DidController_1.default();
const numberRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
numberRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.NUMBER_RELEASE_RULES));
numberRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
/*MCM_NUMBERS_ROUND3_V1*/
/* RETIRED. This emptied the call handling of the number with that uuid - ANY
   company's - for anybody signed in: no company in the match, no permission.
   Nothing in the portal calls it, and no request for it is in any kept log.
   Taking call handling off a number is POST /api/did/remove-forward-call-actions
   (the caller's own number, behind the remove-forwarding permission). The
   handler itself is kept to the caller's company too, should anything ever be
   pointed at it again (controllers/DID/DidController: release). */
numberRoute.get("/release/:uuid", AuthMiddleware_1.default, require("../helpers/exposureStore").retired(require("../helpers/exposure").RELEASE_INSTEAD));
exports.default = numberRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
