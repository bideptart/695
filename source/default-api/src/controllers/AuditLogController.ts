/* Reading the configuration-change log.
 *
 * Read-only. Nothing here writes or deletes a log row, and there is no route
 * that does: an audit log an administrator can edit is not evidence. Rows are
 * written by the features that make the changes, through AuditLogService.record.
 */

import { Response } from "express";
import BaseController from "./BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import AuditLogService from "@/services/AuditLogService";

export default class AuditLogController extends BaseController {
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

    public async list(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const q = req.query ?? {};

        const str = (v: any): string | undefined => {
            const s = Array.isArray(v) ? v[0] : v;
            const t = String(s ?? "").trim();
            return t ? t : undefined;
        };

        const result = await AuditLogService.list(auth.company_uuid, {
            action_prefix: str(q.action_prefix),
            entity_type: str(q.entity_type),
            entity_uuid: str(q.entity_uuid),
            actor_uuid: str(q.actor_uuid),
            from: str(q.from),
            to: str(q.to),
            page: Number(str(q.page)) || 1,
            limit: Number(str(q.limit)) || 50,
        });

        /* `changes` is stored as a JSON string. Parsed here so the screen does
           not have to know that, and so a row written by an older build with
           something unparseable in it shows as null instead of breaking the
           whole page. */
        const rows = result.rows.map((r) => {
            let changes: unknown = null;
            if (r.changes) {
                try {
                    changes = JSON.parse(r.changes);
                } catch {
                    changes = null;
                }
            }
            return { ...r, changes };
        });

        return super.sendSuccess(res, "Audit log", { ...result, rows });
    }
}
