import { ContactApiService } from "../services/ContactApiService";
import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import ContactController from "@/controllers/Contact/ContactController";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import { upload } from "@/middlewares/upload";
import { CampaignApiError, CampaignApiService } from "@/services/CampaignApiService";
import { ResponseModel } from "@/base/ResponseModel";
import { blockReachFor, reachAllows } from "@/lib/blockReach";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { routeGuardMode } from "@/helpers/routeGuardMode";
// Per-operation permissions (audit row 9.4) - see didRoute for the switch.
const CONTACTS = "contact.action";
const shadow = routeGuardMode("contacts");

const contactRoute = express.Router();

const { contactUpload, contactExport, info1, sync, updateTag, sourceUpdate, groupUpsert, groupList, groupContactLeadList, groupDelete, contactList, bulkUpsert, upsert, addAiContact, updateContact, deleteContact, contactDetails, contactDialerPhoneInfo, contactActivityList, contactActivityCallSave, searchContact, phoneInfo, contactFetch, getCallNotes, contactCampaignActivityList, contactActivityCallTranscriptionSave } = new ContactController();

// CONTACT GROUP 
contactRoute.post("/group/upsert", auth, RequirePermission(`${CONTACTS}.edit`, shadow), catchErrors(groupUpsert));
contactRoute.post("/group/list", auth, catchErrors(groupList));
contactRoute.post("/group/contact-lead/list", auth, catchErrors(groupContactLeadList));
contactRoute.post("/group/delete", auth, RequirePermission(`${CONTACTS}.delete`, shadow), catchErrors(groupDelete));

contactRoute.post("/list", auth, catchErrors(contactList));
contactRoute.post("/bulk/upsert", auth, RequirePermission(`${CONTACTS}.add`, shadow), catchErrors(bulkUpsert));
contactRoute.post("/upsert", auth, (req: any, res: any, next: any) => RequirePermission(req?.body?.uuid ? `${CONTACTS}.edit` : `${CONTACTS}.add`, shadow)(req, res, next), catchErrors(upsert));
contactRoute.delete("/delete", auth, RequirePermission(`${CONTACTS}.delete`, shadow), catchErrors(deleteContact));
contactRoute.post("/search", PrivateCallAuth, catchErrors(searchContact));
contactRoute.post("/info", auth, catchErrors(phoneInfo));
contactRoute.post("/info/1", auth, catchErrors(info1));

// New Routes 
contactRoute.post("/sync", auth, catchErrors(sync));
contactRoute.post("/tag", auth, catchErrors(updateTag));
contactRoute.post("/source/update", auth, catchErrors(sourceUpdate));
contactRoute.post("/upload", auth, upload.single("file"), catchErrors(contactUpload));
contactRoute.get("/export", auth, catchErrors(contactExport));
// OLD ROUTES 
contactRoute.post("/add/ai", PrivateCallAuth, catchErrors(addAiContact));
contactRoute.post("/update", auth, catchErrors(updateContact));
contactRoute.post("/detail", auth, catchErrors(contactDetails));
contactRoute.post("/dialer-phone-info", auth, catchErrors(contactDialerPhoneInfo));
/* One more number on a saved contact, and taking one off again: the
   "add to existing contact" action on any unknown number. */
contactRoute.post("/phone/add", auth, catchErrors(async (request: any, response: any) => {
    const apiResponse = await ContactApiService.callContactApi("contact/phone/add", "POST", request.body, request.auth);
    return response.status(apiResponse?.status || 200).json(apiResponse.data);
}));
contactRoute.post("/phone/remove", auth, catchErrors(async (request: any, response: any) => {
    const apiResponse = await ContactApiService.callContactApi("contact/phone/remove", "POST", request.body, request.auth);
    return response.status(apiResponse?.status || 200).json(apiResponse.data);
}));
/* The block list (Directory > Blocked): numbers, prefixes and anonymous
   callers a company or a person has stopped hearing from. contact-api owns
   the records; the switch and the SMS gateway read them. */
for (const action of ["list", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, auth, catchErrors(async (request: any, response: any) => {
        const apiResponse = await ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status(apiResponse?.status || 200).json(apiResponse.data);
    }));
}
/* Reach: which numbers this person may block a caller on (lib/blockReach.ts).
   The screen reads it to offer the right choices; add checks it again. */
contactRoute.post("/blocked/reach", auth, catchErrors(async (request: any, response: any) => {
    return response.status(200).json({ success: true, data: await blockReachFor(request.auth) });
}));
contactRoute.post("/blocked/add", auth, catchErrors(async (request: any, response: any) => {
    const line = String(request.body?.line || "personal");
    if (line === "company" || line === "shared") {
        const verdict = reachAllows(await blockReachFor(request.auth), line, request.body?.dids);
        if (!verdict.ok) return response.status(403).json({ success: false, error: { message: verdict.message } });
    }
    const apiResponse = await ContactApiService.callContactApi("contact/blocked/add", "POST", request.body, request.auth);
    return response.status(apiResponse?.status || 200).json(apiResponse.data);
}));
/* Re-enabled 6 Sep 2026. The running-campaign page and the dialpad's
   "Schedule callback" post here; the route had been commented out since the
   first commit, so both answered "Cannot POST". campaign-api owns the handler
   (call note, lead CALLBACK_SCHEDULED + date, reservation release). */
contactRoute.post("/activity-note/save", auth, catchErrors(async (request: any, response: any) => {
    try {
        const apiResponse = await CampaignApiService.callCampaignApi(
            "contact/activity-note/save",
            "POST",
            request.body,
            request.auth,
        );
        return response.status(200).json(apiResponse.data);
    } catch (error: unknown) {
        const isApiError = error instanceof CampaignApiError;
        const statusCode = isApiError ? (error as CampaignApiError).statusCode : 500;
        return response.status(statusCode).send(
            new ResponseModel({
                success: false,
                error: {
                    message: error instanceof Error ? error.message : "Unknown error occurred",
                    service: isApiError ? (error as CampaignApiError).service : undefined,
                },
            }),
        );
    }
}));
contactRoute.post("/activity/list", auth, catchErrors(contactActivityList));
contactRoute.post("/activity-call/save", catchErrors(contactActivityCallSave));
contactRoute.get("/fetch", auth, catchErrors(contactFetch));
contactRoute.post("/call-notes", auth, catchErrors(getCallNotes));
contactRoute.post("/campaign-activity/list", auth, catchErrors(contactCampaignActivityList));
contactRoute.post("/activity-call-transcription/save", catchErrors(contactActivityCallTranscriptionSave));
// contactRoute.post("/call-activity-logs", auth, catchErrors(getCallActivityLogs));

export default contactRoute;