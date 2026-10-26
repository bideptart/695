import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import { MediaController } from "@/controllers/Media/MediaController";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import auth from "@/middlewares/AuthMiddleware";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { AuditTrail, MEDIA_RULES } from "@/middlewares/AuditTrail";

const mediaRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
mediaRoute.use(AuditTrail(MEDIA_RULES));
const {
    getUploadSignedUrl,
    getUploadSignedUrlProsody,
    getMediaFile,
    getDirectMediaFile,
    getDefaultMediaFile,
    deleteFile,
    getBucketSize,
} = new MediaController();

mediaRoute.post("/upload/url", auth, catchErrors(getUploadSignedUrl));
mediaRoute.post("/direct/upload/url", PrivateCallAuth, catchErrors(getUploadSignedUrl));
mediaRoute.post("/upload/url/prosody", PrivateCallAuth, catchErrors(getUploadSignedUrlProsody));
/*MCM_REPORT_MAIL_V1 (26 Oct 2026) scheduled report CSVs, <company>/reports/<uuid>.csv: signed in, the call reports permission,
   the caller's own company and the whole company's reach (services/analytics/McmReportMailV1.ts reportFileGuard).
   Streamed with Content-Disposition, never redirected to a storage URL. Only the type "reports" enters this
   route; every other type (and the built-in /default/ folder) goes on to the routes below, unchanged. */
const mcmReportMail = require("../services/analytics/McmReportMailV1");
mediaRoute.get("/:uuid/:type/:file_name", mcmReportMail.onlyReports, auth, RequirePermission("reports.action.call"), catchErrors(mcmReportMail.reportFileGuard));
/* Playing a call recording needs the "call recording listen" box in the
   caller's role tree - the same key every call-log page gates the play
   button on. Other media types are not the tree's business. */
mediaRoute.get(
    "/:uuid/:type/:file_name",
    auth,
    RequirePermission("reports.action.call_recording_listen", {
        when: (req) => String(req.params?.type ?? "").trim().toLowerCase() === "recording",
    }),
    catchErrors(getMediaFile),
);
// Media served with NO login at all. This route exists so an outside party can
// fetch a file, and only two kinds of file genuinely need that:
//   fax             - the URL is handed to the fax carrier, which has no token
//   video_recording - meeting links are opened by people with no account here
// Every other type used to be fetchable by anyone who knew a company uuid and a
// file name, call recordings included. Those now need a signed-in caller and the
// authenticated route above.
const DIRECT_PUBLIC_TYPES = new Set(["fax", "video_recording"]);

const directTypeGuard = (request: any, response: any, next: any) => {
    const type = String(request?.params?.type ?? "");
    if (DIRECT_PUBLIC_TYPES.has(type)) {
        return next();
    }
    // The switch (fs-configuration-manager, the lua scripts) proves who it is
    // with the internal secret as a bearer token - the same check
    // PrivateCallAuth does for the other internal routes. Accept it here so a
    // menu's greeting can still be fetched by the one caller that must fetch it.
    const expectedSecret = String(process.env.PRIVATE_CALL_SECRET || "").trim();
    const parts = String(request?.headers?.authorization || "").trim().split(/\s+/);
    if (expectedSecret && parts.length === 2 && parts[0].toLowerCase() === "bearer" && parts[1] === expectedSecret) {
        return next();
    }
    return response.status(401).json({
        success: false,
        error: { message: "Authentication required", service: "MEDIA" },
    });
};

mediaRoute.get("/direct/:uuid/:type/:file_name", directTypeGuard, catchErrors(getDirectMediaFile));
mediaRoute.get("/default/:type/:file_name", auth, catchErrors(getDefaultMediaFile));
mediaRoute.delete("/delete", auth, catchErrors(deleteFile));
mediaRoute.post(`/get-bucket-size`, auth, catchErrors(getBucketSize));

// mediaRoute.post("/url", catchErrors(preAssignedUrlWasabi));
// mediaRoute.get("/url/:uuid/:type/:filename", catchErrors(download));

export default mediaRoute;
