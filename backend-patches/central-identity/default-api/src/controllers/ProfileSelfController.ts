/* Signed-in person's authoritative profile resource.
 * Tenant, actor and user IDs come only from the authenticated session. */

import { Response } from "express";
import BaseController from "./BaseController";
import { sendSuccess } from "../helpers/responseHelper";
import { IAuth, IRequest } from "../interfaces/IRequest";
import { sanitiseSelfProfile } from "../services/profileSelfLogic";
import { readSelfProfile, writeSelfProfile } from "../services/ProfileSelfService";

export default class ProfileSelfController extends BaseController {
    public async self(req: IRequest, res: Response) {
        const { uuid } = req.auth as IAuth;
        const row = await readSelfProfile(uuid);
        if (!row) return super.sendError(res, "Your account could not be found.", null, 404);
        return sendSuccess(res, "Success", row);
    }

    public async updateSelf(req: IRequest, res: Response) {
        const { uuid, company_uuid } = req.auth as IAuth;
        const checked = sanitiseSelfProfile(req.body);
        if (checked.ok === false) return super.sendError(res, checked.message, null, 422);
        if (!company_uuid) return super.sendError(res, "Your company identity is missing from this session.", null, 401);

        const result = await writeSelfProfile({
            userUuid: uuid,
            tenantId: company_uuid,
            actorUuid: uuid,
            actorType: "user",
            correlationId: req.header("x-correlation-id"),
            values: checked.values,
        });
        if (!result.profile) return super.sendError(res, "Your account could not be found.", null, 404);
        return sendSuccess(res, result.changed.length ? "Profile saved." : "Nothing has changed.", {
            ...result.profile,
            saved: result.changed,
            event_id: result.event_id,
            correlation_id: result.correlation_id,
        });
    }
}
