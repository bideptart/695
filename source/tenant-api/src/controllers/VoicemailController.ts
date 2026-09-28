import { Request, Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { VoicemailActionRepository } from "@/repositories/VoicemailActionRepository";

/**
 * The workflow on a voicemail: who owns it, whether it is dealt with, and the
 * note left on it. A voicemail is a call_history row; this controller manages
 * the separate voicemail_actions row that carries the team's handling of it.
 */
export class VoicemailController extends BaseController {
    /** Current assignee / resolved / note for one voicemail (null if untouched). */
    public getAction = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const callUuid = String(request.params?.call_uuid || "").trim();
            if (!callUuid) {
                return super.handleError(ApiErrors.Unexpected, new Error("call_uuid is required"), response);
            }
            const result = await VoicemailActionRepository.get(globalReq.tenantDbName, callUuid);
            return response.status(200).send(
                new ResponseModel({ success: true, data: { message: "Success.", result } }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    /** Assignee / resolved / note for a page of voicemails, keyed by call_uuid,
     *  so the inbox badges a whole list in one round trip. */
    public listActions = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const callUuids: string[] = Array.isArray(request.body?.call_uuids)
                ? request.body.call_uuids.map((v: any) => String(v)).filter(Boolean)
                : [];
            const result = callUuids.length
                ? await VoicemailActionRepository.map(globalReq.tenantDbName, callUuids)
                : {};
            return response.status(200).send(
                new ResponseModel({ success: true, data: { message: "Success.", result } }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    /**
     * Assign / resolve / note a voicemail. Body carries only the fields being
     * changed; the actor and timestamp are taken from the authenticated user and
     * the server clock, never the body.
     */
    public upsertAction = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const actorUuid = String(globalReq.user?.userUuid || "").trim();
            const body = request.body || {};
            const callUuid = String(body.call_uuid || "").trim();
            if (!callUuid) {
                return super.handleError(ApiErrors.Unexpected, new Error("call_uuid is required"), response);
            }

            const changes: { assigned_to?: string | null; resolved?: boolean; note?: string | null } = {};
            if (Object.prototype.hasOwnProperty.call(body, "assigned_to")) {
                changes.assigned_to = body.assigned_to ? String(body.assigned_to).slice(0, 36) : null;
            }
            if (Object.prototype.hasOwnProperty.call(body, "resolved")) {
                changes.resolved = !!body.resolved;
            }
            if (Object.prototype.hasOwnProperty.call(body, "note")) {
                // Notes are read aloud in a handover; keep them plain text and bounded.
                changes.note = body.note ? String(body.note).slice(0, 2000) : null;
            }
            if (!Object.keys(changes).length) {
                return super.handleError(ApiErrors.Unexpected, new Error("Nothing to update"), response);
            }

            const result = await VoicemailActionRepository.upsert(
                globalReq.tenantDbName,
                callUuid,
                actorUuid,
                changes,
            );
            return response.status(200).send(
                new ResponseModel({ success: true, data: { message: "Voicemail updated.", result } }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };
}

export default VoicemailController;
