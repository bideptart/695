/* Retention policy screens: read the rules, write a rule, set or clear a legal
 * hold, and preview what a rule would cover.
 *
 * Nothing here deletes anything. `preview` reports a cut-off date and says so
 * in its own payload (`acts: false`). See RetentionPolicyService for why.
 */

import { Response } from "express";
import BaseController from "./BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import RetentionPolicyService, {
    SCOPE_TYPES,
    DATA_TYPES,
    ACTIONS,
} from "@/services/RetentionPolicyService";
import AuditLogService from "@/services/AuditLogService";
import CommonHelper from "@/helpers/CommonHelper";
import {
    RetentionDataType,
    RetentionScopeType,
    RetentionAction,
} from "@/models/request/IRetentionPolicyAttributes";

export default class RetentionPolicyController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

    /* The actor is taken from the authenticated request, never from the body.
       acting_for_uuid stays null until the product grows impersonation; the
       column exists so that when it does, the admin's identity is not the one
       that gets overwritten. */
    private async actorOf(req: IRequest) {
        const auth = req.auth as IAuth;
        let client_ip: string | null = null;
        try {
            client_ip = await CommonHelper.getClientIp(req as any);
        } catch {
            client_ip = null;
        }
        return {
            company_uuid: auth.company_uuid,
            actor_uuid: auth.uuid ?? null,
            actor_role: auth.role ?? null,
            acting_for_uuid: null,
            client_ip,
        };
    }

    public async list(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const rows = await RetentionPolicyService.list(auth.company_uuid);
        return super.sendSuccess(res, "Retention policies", {
            policies: rows,
            /* The screen builds its dropdowns from these rather than hard-coding
               a second copy that can drift from the server's idea of valid. */
            scope_types: SCOPE_TYPES,
            data_types: DATA_TYPES,
            actions: ACTIONS,
        });
    }

    public async upsert(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const { scope_type, scope_uuid, data_type, retain_days, access_days, action } = req.body ?? {};

        if (!DATA_TYPES.includes(data_type as RetentionDataType)) {
            return super.sendError(res, "Choose what kind of data this rule is for.");
        }
        const scope = (scope_type ?? "company") as RetentionScopeType;
        if (!SCOPE_TYPES.includes(scope)) {
            return super.sendError(res, "That is not a scope this rule can apply to.");
        }
        if (scope !== "company" && !scope_uuid) {
            return super.sendError(res, `A ${scope} rule needs to say which ${scope} it is for.`);
        }
        if (action != null && !ACTIONS.includes(action as RetentionAction)) {
            return super.sendError(res, "That is not something this rule can do.");
        }

        /* Day counts: a number of whole days, or nothing at all. Zero would mean
           "delete immediately", which is never what somebody meant to type. */
        const days = (v: any): number | null | undefined => {
            if (v === null || v === undefined || v === "") return null;
            const n = Number(v);
            if (!Number.isInteger(n) || n < 1) return undefined;
            return n;
        };
        const retain = days(retain_days);
        const access = days(access_days);
        if (retain === undefined || access === undefined) {
            return super.sendError(res, "A retention period is a whole number of days, at least 1.");
        }
        /* Keeping something reachable for longer than it exists is not a thing.
           Caught here rather than left to produce a confusing empty screen. */
        if (retain != null && access != null && access > retain) {
            return super.sendError(
                res,
                "Data cannot stay reachable for longer than it is kept. Lower the access period, or raise how long the data is kept.",
            );
        }

        const { policy, before } = await RetentionPolicyService.upsert(
            auth.company_uuid,
            auth.uuid ?? null,
            {
                scope_type: scope,
                scope_uuid: scope === "company" ? null : String(scope_uuid),
                data_type: data_type as RetentionDataType,
                retain_days: retain,
                access_days: access,
                action: (action ?? "delete") as RetentionAction,
            },
        );

        await AuditLogService.record(await this.actorOf(req), {
            action: before ? "retention.policy.update" : "retention.policy.create",
            entity_type: "retention_policy",
            entity_uuid: policy.uuid,
            summary: `${before ? "Changed" : "Created"} the ${policy.scope_type} retention rule for ${policy.data_type}`,
            changes: AuditLogService.diff(before, policy, [
                "retain_days", "access_days", "action",
            ]),
        });

        return super.sendSuccess(res, "Retention rule saved", { policy });
    }

    public async setLegalHold(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        /* req.params types as string | string[] on this Request shape. */
        const uuid = String(req.params.uuid);
        const { hold, reason } = req.body ?? {};
        if (typeof hold !== "boolean") {
            return super.sendError(res, "Say whether the hold is being put on or taken off.");
        }
        if (hold && !String(reason ?? "").trim()) {
            /* A hold with no reason is unreviewable six months later. */
            return super.sendError(res, "Give a reason for the hold, so whoever reviews it later knows why.");
        }
        const row = await RetentionPolicyService.setLegalHold(
            auth.company_uuid, uuid, auth.uuid ?? null, hold, String(reason ?? "").trim() || null,
        );
        if (!row) return super.sendError(res, "That retention rule does not exist.");

        /* A hold going ON or OFF is the single most reviewable thing on this
           screen, so it is recorded as its own action rather than folded into
           a general update. */
        await AuditLogService.record(await this.actorOf(req), {
            action: hold ? "retention.legal_hold.set" : "retention.legal_hold.clear",
            entity_type: "retention_policy",
            entity_uuid: row.uuid,
            summary: hold
                ? `Legal hold set on the ${row.scope_type} rule for ${row.data_type}: ${row.legal_hold_reason ?? ""}`.trim()
                : `Legal hold cleared on the ${row.scope_type} rule for ${row.data_type}`,
            changes: { legal_hold: { from: !hold, to: hold } },
        });

        return super.sendSuccess(res, hold ? "Legal hold set" : "Legal hold cleared", { policy: row });
    }

    public async remove(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const ok = await RetentionPolicyService.remove(auth.company_uuid, String(req.params.uuid));
        if (!ok) {
            return super.sendError(
                res,
                "That rule was not removed. A rule under a legal hold cannot be deleted - clear the hold first.",
            );
        }
        await AuditLogService.record(await this.actorOf(req), {
            action: "retention.policy.delete",
            entity_type: "retention_policy",
            entity_uuid: String(req.params.uuid),
            summary: "Removed a retention rule",
            changes: null,
        });
        return super.sendSuccess(res, "Retention rule removed");
    }

    /** Reports only. Deletes nothing, and says so in the payload. */
    public async preview(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const data_type = String(req.query.data_type ?? "") as RetentionDataType;
        if (!DATA_TYPES.includes(data_type)) {
            return super.sendError(res, "Choose what kind of data to preview.");
        }
        const result = await RetentionPolicyService.preview(auth.company_uuid, data_type, {
            site_uuid: (req.query.site_uuid as string) ?? null,
            group_uuid: (req.query.group_uuid as string) ?? null,
            user_uuid: (req.query.user_uuid as string) ?? null,
        });
        return super.sendSuccess(res, "Retention preview", result);
    }
}
