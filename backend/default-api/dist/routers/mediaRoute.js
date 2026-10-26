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
const AuditTrail_1 = require("../middlewares/AuditTrail");
const mediaRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
mediaRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.MEDIA_RULES));
const { getUploadSignedUrl, getUploadSignedUrlProsody, getMediaFile, getDirectMediaFile, getDefaultMediaFile, deleteFile, getBucketSize, } = new MediaController_1.MediaController();
mediaRoute.post("/upload/url", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getUploadSignedUrl));
mediaRoute.post("/direct/upload/url", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getUploadSignedUrl));
mediaRoute.post("/upload/url/prosody", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getUploadSignedUrlProsody));
/*MCM_REPORT_MAIL_V1 (26 Oct 2026) scheduled report CSVs, <company>/reports/<uuid>.csv: signed in, the call reports permission,
   the caller's own company and the whole company's reach (services/analytics/McmReportMailV1.js reportFileGuard).
   Streamed with Content-Disposition, never redirected to a storage URL. Only the type "reports" enters this
   route; every other type (and the built-in /default/ folder) goes on to the routes below, unchanged. */
mediaRoute.get("/:uuid/:type/:file_name", require("../services/analytics/McmReportMailV1").onlyReports, AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("reports.action.call"), (0, responseHelper_1.catchErrors)(require("../services/analytics/McmReportMailV1").reportFileGuard));
/*MCM_BUILTIN_AUDIO_ROUTE_V1 (16 Oct 2026): the built-in recordings route must be
   registered BEFORE "/:uuid/:type/:file_name", or that route catches
   /default/recording/<file> with uuid="default" and the company check in
   getMediaFile answers 403 "That file does not belong to your company." */
mediaRoute.get("/default/:type/:file_name", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getDefaultMediaFile));
/* Playing a call recording needs the "call recording listen" box in the
   caller's role tree - the same key every call-log page gates the play
   button on. Other media types are not the tree's business. */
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
const directTypeGuard = (request, response, next) => {
    var _a, _b, _c;
    const type = String((_b = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "");
    if (DIRECT_PUBLIC_TYPES.has(type)) {
        return next();
    }
    // The switch (fs-configuration-manager, the lua scripts) proves who it is
    // with the internal secret as a bearer token - the same check
    // PrivateCallAuth does for the other internal routes. Accept it here so a
    // menu's greeting can still be fetched by the one caller that must fetch it.
    const expectedSecret = String(process.env.PRIVATE_CALL_SECRET || "").trim();
    const parts = String(((_c = request === null || request === void 0 ? void 0 : request.headers) === null || _c === void 0 ? void 0 : _c.authorization) || "").trim().split(/\s+/);
    if (expectedSecret && parts.length === 2 && parts[0].toLowerCase() === "bearer" && parts[1] === expectedSecret) {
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
