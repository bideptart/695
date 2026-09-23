"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const MediaController_1 = require("../controllers/Media/MediaController");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const mediaRoute = express_1.default.Router();
/*MCM_AUDIT_TRAIL_V1*/const AuditTrail_1 = require("../middlewares/AuditTrail");
mediaRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.MEDIA_RULES));
const { getUploadSignedUrl, getUploadSignedUrlProsody, getMediaFile, getDirectMediaFile, getDefaultMediaFile, deleteFile, getBucketSize, } = new MediaController_1.MediaController();
mediaRoute.post("/upload/url", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getUploadSignedUrl));
mediaRoute.post("/direct/upload/url", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getUploadSignedUrl));
mediaRoute.post("/upload/url/prosody", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getUploadSignedUrlProsody));
/* Playing a call recording needs the "call recording listen" box in the
   caller's role tree - the same key every call-log page gates the play
   button on. Other media types are not the tree's business. */
/* Registered BEFORE /:uuid/:type/:file_name on purpose: that pattern is
   greedy enough to match /default/recording/x.mp3 with uuid="default",
   and its company-ownership check then refuses the request 403. Any new
   literal media path has to go above it for the same reason. */
mediaRoute.get("/default/:type/:file_name", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getDefaultMediaFile));
mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("reports.action.call_recording_listen", {
    when: (req) => { var _a, _b; return String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase() === "recording"; },
}), (0, responseHelper_1.catchErrors)(getMediaFile));
// Media served with NO login at all. This route exists so an outside party can
// fetch a file, and only two kinds of file genuinely need that:
//   fax             - the URL is handed to the fax carrier, which has no token
//   video_recording - meeting links are opened by people with no account here
// Every other type used to be fetchable by anyone who knew a company uuid and a
// file name, call recordings included. Those now need a signed-in caller and the
// authenticated route above.
const DIRECT_PUBLIC_TYPES = new Set(["fax", "video_recording"]);
/*MCM_DIRECT_SECRET_SCOPE_V1*/
/* B-NEW-3: the ONLY types the switch's shared secret may open. The switch fetches
   `greeting` and nothing else (fs-configuration-manager's single /direct/ format
   string is `%s/direct/%s/greeting/%s`); `prompt` is allowed as the same
   sensitivity class - audio played to any inbound caller. `recording`,
   `voicemail`, `mms` and every other type are refused even with a valid secret,
   because that secret is world-readable on the switch host. */
const DIRECT_SECRET_TYPES = new Set(["greeting", "prompt"]);
const directTypeGuard = (request, response, next) => {
    var _a, _b;
    const type = String((_b = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "");
    if (DIRECT_PUBLIC_TYPES.has(type)) {
        return next();
    }
    // The switch (fs-configuration-manager, the lua scripts) proves who it is
    // with the internal secret as a bearer token - the same check
    // PrivateCallAuth does for the other internal routes. Accept it here so a
    // menu's greeting can still be fetched by the one caller that must fetch it.
    const expectedSecret = String(process.env.PRIVATE_CALL_SECRET || "").trim();
    const parts = String((request && request.headers && request.headers.authorization) || "").trim().split(/\s+/);
    const mcmSecretType = String(type || "").trim().toLowerCase();
    if (DIRECT_SECRET_TYPES.has(mcmSecretType) && expectedSecret && parts.length === 2 && parts[0].toLowerCase() === "bearer" && parts[1] === expectedSecret) {
        return next();
    }
    return response.status(401).json({
        success: false,
        error: { message: "Authentication required", service: "MEDIA" },
    });
};
mediaRoute.get("/direct/:uuid/:type/:file_name", directTypeGuard, (0, responseHelper_1.catchErrors)(getDirectMediaFile));
mediaRoute.delete("/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteFile));
mediaRoute.post(`/get-bucket-size`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getBucketSize));
// mediaRoute.post("/url", catchErrors(preAssignedUrlWasabi));
// mediaRoute.get("/url/:uuid/:type/:filename", catchErrors(download));
exports.default = mediaRoute;
