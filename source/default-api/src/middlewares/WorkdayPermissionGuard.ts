/* Route-level "may this person do `key`?" for the agent-workday keys.
 *
 *   callQueueRoute.post("/agent/duty", auth,
 *       RequireWorkdayPermission("duty.own", { target: (req) => req.body?.user_uuid, othersKey: "duty.others" }),
 *       catchErrors(callQueue.setAgentDuty));
 *
 * Runs after `auth` (it needs req.auth). It is the gateway's half of one
 * decision written in constants/workdayPermissions.ts; campaign-api makes the
 * same decision again from the role it is forwarded, so the two cannot
 * drift, and only this half can read what the other cannot:
 *
 *   1. The caller's RESOLVED system role (PermissionTreeService ->
 *      RoleResolverService): a custom role reads as its parent, and the
 *      free-text users.role string is never compared on its own.
 *   2. The company's role tree, for an explicit `agent_workday.action.*`
 *      box on a custom role. A box decides; a missing key falls back to the
 *      role's built-in column (unlike PermissionGuard, where a missing key
 *      is a refusal - these keys were never seeded into any tree, so that
 *      rule would lock everybody out on day one).
 *   3. The company lock (section duty_policy, lock_own_status): duty.own is
 *      refused for an AGENT while it is on, with the sentence the chip shows.
 *   4. The company's supervisor switch (same section,
 *      supervisor_may_change_duty, off by default): duty.others is refused
 *      for a SUPERVISOR while it is off. Admins are not read against it.
 *
 * On success the resolved system role is written back to req.auth.role, so
 * the forwarder's X-User-role header carries ADMIN / MANAGER / SUB-ADMIN /
 * AGENT to campaign-api rather than a custom role's name or a uuid; that is
 * what lets campaign-api's built-in column agree with this decision. The
 * tree can therefore NARROW what campaign-api allows, never widen it: a box
 * ticked beyond the parent's column passes here and is still refused there.
 *
 * ALWAYS ENFORCED. PermissionGuard has a report mode because its trees were
 * never checked against real traffic; here every role has a built-in answer,
 * so there is nothing to observe first. If the tree lookup itself fails
 * (database away) the decision falls back to the role string on req.auth
 * with no tree - the same answer campaign-api would give - and is logged;
 * the lock read already fails open inside CompanyPolicyService.
 *
 * SCOPE. When the role has answered yes and the target is somebody else,
 * the admin-scope question is asked as well (AdminScopeService.decide, the
 * same call PermissionGuard makes): a supervisor changes duty only for the
 * people at their locations or in their groups; the owner passes. This part
 * follows PERMISSION_ENFORCE like every other scope check - report mode
 * logs the same "would have refused" line with reason "scope" and lets the
 * call through; enforce answers 403. */

import { NextFunction, Response } from "express";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import PermissionTreeService from "@/services/PermissionTreeService";
import CompanyPolicyService from "@/services/CompanyPolicyService";
import AdminScopeService from "@/services/AdminScopeService";
import { applyMode, permissionMode, readPermission } from "@/helpers/permissionTree";
import {
    isSupervisorRole,
    isWorkdayKey,
    readDutyLock,
    readSupervisorDutySwitch,
    resolveWorkdayPermission,
    workdayTreePath,
    WorkdayKey,
} from "@/constants/workdayPermissions";

export interface RequireWorkdayPermissionOptions {
    /** For routes that act on one person: the target's uuid. */
    target?: (req: IRequest) => unknown;
    /** The key asked instead of `key` when the target is somebody else. */
    othersKey?: WorkdayKey;
}

const routeOf = (req: IRequest): string => `${req.method} ${(req.originalUrl || "").split("?")[0]}`;

/** What a scoped supervisor hears when the target is outside their reach. */
export const DUTY_SCOPE_REFUSAL = "You can change duty only for people at your locations or in your groups.";

export const RequireWorkdayPermission = (key: WorkdayKey | string, options: RequireWorkdayPermissionOptions = {}) => {
    if (!isWorkdayKey(key)) {
        /* A typo in a route file must fail at start-up, not at request time. */
        throw new Error(`RequireWorkdayPermission: "${key}" is not an agent-workday permission key`);
    }
    if (options.othersKey && !isWorkdayKey(options.othersKey)) {
        throw new Error(`RequireWorkdayPermission: "${options.othersKey}" is not an agent-workday permission key`);
    }

    return async (req: IRequest, res: Response, next: NextFunction): Promise<any> => {
        const auth = req.auth as IAuth | undefined;
        if (!auth?.uuid || !auth?.company_uuid) {
            return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
        }

        const self = String(auth.uuid).trim();
        const target = options.target ? String(options.target(req) ?? "").trim() : "";
        const isSelf = !target || target === self;
        const asked: WorkdayKey = !isSelf && options.othersKey ? options.othersKey : key;

        let role: unknown = auth.role;
        let box: boolean | undefined;
        let systemRole: string | null = null;
        try {
            const context = await PermissionTreeService.contextForCaller(auth);
            systemRole = context.systemRole;
            if (!systemRole && context.customRoleUuid) {
                /* A custom role on the row that resolved to nothing (deleted,
                   another company's, parentless): the narrowest column, and
                   AGENT is what is forwarded - never the free-text string,
                   which on such a row is the custom role's old name. */
                systemRole = "AGENT";
            }
            role = systemRole ?? auth.role;
            box = readPermission(context.chosen.tree, workdayTreePath(asked));
        } catch (error: any) {
            console.error(
                "workdayPermission: tree lookup failed, deciding on the role string alone:",
                JSON.stringify({ user: auth.uuid, company: auth.company_uuid, key: asked, route: routeOf(req) }),
                error?.message || error,
            );
        }

        /* The company's duty policy is read only when a rule will look at it:
           the lock for an own-duty call, the supervisor switch for a
           SUPERVISOR's call on somebody else. Admins asking duty.others cost
           no policy read, as before. */
        let lockOwnStatus = false;
        let supervisorMayChangeDuty = false;
        if (asked === "duty.own" || (asked === "duty.others" && isSupervisorRole(role))) {
            const policy = await CompanyPolicyService.readPolicy(auth);
            if (policy.source !== "none") {
                lockOwnStatus = readDutyLock(policy.settings);
                supervisorMayChangeDuty = readSupervisorDutySwitch(policy.settings);
            }
        }

        const decision = resolveWorkdayPermission({ role, key: asked, tree: box, lockOwnStatus, supervisorMayChangeDuty });
        if (decision.ok === false) {
            return res.status(403).json({ success: false, message: decision.message, permission: asked });
        }

        /* The role says yes. For somebody else's duty, is that person inside
           the caller's admin scope? A supervisor over one location or a few
           groups may change duty there and nowhere else; the owner and a
           company-wide admin pass without a lookup. Same mode switch and
           log line as PermissionGuard's scope check. */
        if (!isSelf) {
            const mode = permissionMode(process.env.PERMISSION_ENFORCE);
            try {
                const scoped = await AdminScopeService.decide(auth, target, { key: asked, body: req.body });
                if (!scoped.decision.ok) {
                    const outcome = applyMode({ ok: false, message: DUTY_SCOPE_REFUSAL }, mode, asked);
                    if (!outcome.pass) return res.status(outcome.status).json(outcome.body);
                    console.warn(
                        "permissionGuard: report mode, would have refused",
                        JSON.stringify({
                            user: auth.uuid,
                            company: auth.company_uuid,
                            role: scoped.context.callerRole,
                            key: asked,
                            reason: "scope",
                            scope_reason: scoped.decision.reason,
                            scope_level: scoped.context.effective_scope.level,
                            scope_source: scoped.context.scope_source,
                            stored_level: scoped.context.stored_scope?.level ?? null,
                            target,
                            target_site: scoped.context.target?.site_uuid ?? null,
                            target_groups: scoped.context.target?.group_uuids ?? [],
                            route: routeOf(req),
                        }),
                    );
                }
            } catch (error: any) {
                console.error("workdayPermission: scope check failed:", error?.message || error);
                if (mode === "enforce") {
                    return res.status(403).json({
                        success: false,
                        message: "Your admin scope could not be checked, so this was not allowed. Please try again.",
                        permission: asked,
                    });
                }
            }
        }

        /* Forward the resolved key, not the free-text column, to campaign-api. */
        if (systemRole) auth.role = systemRole;
        return next();
    };
};

export default RequireWorkdayPermission;
