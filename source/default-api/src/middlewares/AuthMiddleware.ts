import dotenv from "dotenv";
import { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { IRequest, IRequestAdmin } from "../interfaces/IRequest";
import Company from "@/models/Company";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import User from "@/models/User";
import CommonHelper from "@/helpers/CommonHelper";
import { checkIpAllowlist } from "@/services/IpAllowlistService";
import { ipAllowlistEnforcementEnabled } from "@/middlewares/ipAllowlistFeatureFlag";
import { Op } from "sequelize";
import { planEntitlementCheck } from "@/helpers/PlanEntitlementGuard"; // plan-entitlement-guard

dotenv.config();

const PLAN_RENEW_SCOPE = "PLAN_RENEW";
const DEFAULT_MAX_CONCURRENT_LOGINS = 3;
const MAX_CONCURRENT_LOGINS = Math.max(1, Number.parseInt(String(process.env.MAX_CONCURRENT_LOGINS ?? DEFAULT_MAX_CONCURRENT_LOGINS), 10) || DEFAULT_MAX_CONCURRENT_LOGINS);
const LOGIN_LIMIT_EXCEEDED_MESSAGE = `Your session has been logged out because this account reached the ${MAX_CONCURRENT_LOGINS} active login limit.`;
const PLAN_RENEW_ALLOWED_ROUTES = new Set([
    "GET:/api/user/info",
    "POST:/api/user/current-plan-detail",
    "POST:/api/card/list",
    "POST:/api/payment/plan-renew",
    "POST:/api/payment/upgrade-trial-plan",
]);

const auth = async (req: IRequestAdmin, res: Response, next: NextFunction): Promise<any> => {
    try {
        const jwtSecret = process.env.JWT_SECRET as string;
        const authHeader = req.headers.authorization;
        if (!authHeader) {
            return res.status(401).json({ message: "Authorization header missing" });
        }

        const parts = authHeader.split(" ");
        if (parts.length !== 2 || parts[0] !== "Bearer") {
            return res.status(401).json({ message: "Invalid token format" });
        }

        const token = parts[1];

        let decoded: any;

        try {
            decoded = jwt.verify(token, jwtSecret);
        } catch (err: any) {
            return res.status(401).json({ message: `Unauthorized: ${err.message}` });
        }


        // ✅ CHECK: skip device check for guest
        const isGuest = ["guest", "aiBot"].includes(decoded?.type);

        if (!isGuest) {
            const decodedUserUuid = String(decoded?.uuid ?? "").trim();
            if (!decodedUserUuid) {
                return res.status(401).json({ message: `Your session has been logged out. Please log in again.` });
            }

            const activeSessions: any[] = await DeviceSecurity.findAll({
                where: { user_uuid: decodedUserUuid },
                attributes: ["uuid", "user_uuid", "token", "created_at"],
                include: [
                    {
                        model: User,
                        as: "user_detail",
                        required: false,
                        attributes: {
                            exclude: ["auto_recharge_setting", "low_balance_settings"],
                        },
                        include: [
                            {
                                model: Company,
                                as: "company",
                                attributes: [
                                    "amount",
                                    "stripe_token",
                                    "plan_uuid",
                                    "db_name",
                                    "website_uuid",
                                    "plan_status",
                                    "plan_features", // plan-entitlement-guard
                                ],
                                required: false,
                            },
                        ],
                    },
                ],
                order: [["created_at", "DESC"]],
                limit: MAX_CONCURRENT_LOGINS,
            });

            let deviceTokenExist: any = null;
            for (const session of activeSessions) {
                const storedToken = String(session?.token ?? "").trim();
                if (!storedToken) {
                    continue;
                }

                // Keep existing plaintext sessions valid while new sessions are stored encrypted.
                if (storedToken === token) {
                    await session.update({ token: await CommonHelper.encrypt(token) });
                    deviceTokenExist = session;
                    break;
                }

                try {
                    if (await CommonHelper.decrypt(storedToken) === token) {
                        deviceTokenExist = session;
                        break;
                    }
                } catch(error: any) {
                    // A decrypt failure means this is not a matching encrypted token.
                    // One line, no stack: this fires for every request a browser makes
                    // with a stale token, and the ten-line stack was flooding the log.
                    console.warn(
                        "auth: stored session token could not be decrypted (" +
                            ((error && (error.code || error.message)) || error) +
                            ") " +
                            req.method +
                            " " +
                            (req.originalUrl || "").split("?")[0],
                    );
                    // A decrypt failure means this is not a matching encrypted token.
                }
            }

            if (!deviceTokenExist) {
                const encryptedToken = await CommonHelper.encrypt(token);
                const storedSession: any = await DeviceSecurity.findOne({
                    where: {
                        token: {
                            [Op.in]: [encryptedToken, token],
                        },
                    },
                    attributes: ["user_uuid"],
                });

                const storedSessionUserUuid = String(storedSession?.user_uuid ?? "").trim();
                if (!storedSession || !storedSessionUserUuid || storedSessionUserUuid !== decodedUserUuid) {
                    return res.status(401).json({ message: `Your session has been logged out. Please log in again.` });
                }

                return res.status(401).json({ message: LOGIN_LIMIT_EXCEEDED_MESSAGE });
            }

            // continue with your existing logic
            const { access_scope } = decoded;
            const sessionUserUuid = String(deviceTokenExist?.user_uuid ?? "").trim();
            const user: any = deviceTokenExist?.user_detail;

            if (
                !sessionUserUuid ||
                sessionUserUuid !== decodedUserUuid ||
                !user ||
                !user.role ||
                !user.company
            ) {
                return res.status(401).json({ message: "Un-authenticate or deleted User" });
            }
            /* People module stage 2 (11 Sep 2026): the company's inactivity timeout,
               enforced here rather than only in the browser. A session row that was
               never touched (updated_at = created_at) is treated as seen now, so
               switching the rule on does not sign every existing session out at once. */
            try {
                const idleSeconds = await (await import("@/services/ScimService")).idleSecondsFor({ ...user, db_name: user.company.db_name, company_uuid: user.company_uuid || user.company.uuid });
                const createdAt = new Date(deviceTokenExist.created_at || Date.now()).getTime();
                const updatedAt = new Date(deviceTokenExist.updated_at || createdAt).getTime();
                const touchedBefore = updatedAt - createdAt > 1000;
                if (idleSeconds > 0 && touchedBefore && Date.now() - updatedAt > idleSeconds * 1000) {
                    await DeviceSecurity.destroy({ where: { uuid: deviceTokenExist.uuid } });
                    return res.status(401).json({ message: "Signed out after inactivity. Please sign in again.", reason: "idle_timeout" });
                }
                if (!touchedBefore || Date.now() - updatedAt > 5 * 60 * 1000) {
                    DeviceSecurity.update({ updated_at: new Date() } as any, { where: { uuid: deviceTokenExist.uuid } }).catch(() => undefined);
                }
            } catch (idleError) { /* never on the request path */ }

            if (ipAllowlistEnforcementEnabled()) {
                const clientIp = await CommonHelper.getClientIp(req);
                const allowlistResult = await checkIpAllowlist({
                    dbName: user.company.db_name,
                    companyUuid: user.company_uuid,
                    clientIp,
                    userUuid: sessionUserUuid,
                    userRole: user.role,
                });
                if (!allowlistResult.allowed) {
                    // Refuse this request AND end the session, so the next
                    // attempt - from anywhere - has to go through login again,
                    // which is gated by the identical check.
                    await DeviceSecurity.destroy({
                        where: { user_uuid: sessionUserUuid },
                    });
                    return res.status(403).json({
                        message: "This session is no longer valid from this network. Please sign in again.",
                        error: { code: "IP_NOT_ALLOWED" },
                    });
                }
            }

            // (rest of your logic unchanged...)
            if (access_scope === PLAN_RENEW_SCOPE) {
                const routePath = (req.originalUrl || "").split("?")[0];
                const routeKey = `${req.method.toUpperCase()}:${routePath}`;
                const isCompanyPlanInactive = user?.company?.plan_status === "EXPIRED";

                if (user?.role !== "ADMIN" || !isCompanyPlanInactive) {
                    return res.status(403).json({ message: "Your account is currently restricted. Please try again later." });
                }

                if (!PLAN_RENEW_ALLOWED_ROUTES.has(routeKey)) {
                    return res.status(403).json({ message: "This endpoint is not available for plan renewal token." });
                }
            } else if (user?.status !== "ACTIVE") {
                /* Person states (3 Sep 2026): say which state it is, in plain
                   words. A suspended person's sessions are destroyed when they
                   are suspended, so this is mostly reached by a request that
                   was already in flight, or by a token minted before the
                   change. */
                const restricted: Record<string, string> = {
                    SUSPENDED: "Your account has been suspended. Ask your administrator to reactivate it.",
                    PENDING: "Your account is waiting to be activated. Accept your invitation or ask your administrator.",
                };
                return res.status(403).json({
                    message: restricted[String(user?.status ?? "")] || "Your account is currently restricted and cannot perform this action.",
                });
            } else if (user?.company?.plan_status !== "ACTIVE") {
                await DeviceSecurity.destroy({
                    where: { user_uuid: sessionUserUuid },
                });

                return res.status(401).json({
                    message: "Your session has been logged out because your company plan is no longer active.",
                });
            }

            let response: any = {
                ...user.toJSON(),
                ...(user.toJSON()?.company ?? {}),
            };
            const domain = response?.company.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");
            response.domain = domain;
            response.token = token;
            response.access_scope = access_scope;
            response.current_device_uuid = deviceTokenExist.uuid;
            delete response["company"];
            req.auth = response;
            // req.auth = {
            //     ...user.toJSON(),
            //     token,
            //     access_scope
            // };
        } else {
            const nameParts = (decoded?.name || "").trim().split(/\s+/).filter(Boolean);
            const first_name = nameParts[0] || "Guest User";
            const last_name = nameParts.slice(1).join(" ") || "";

            req.auth = {
                ...decoded,
                first_name,
                last_name,
                token,
            };
        }

        /* People module (10 Sep 2026): last sign-in / last activity, stamped at
           most once every ten minutes per person, never on the request path. */
        try {
            const stampUuid = String((req.auth && (req.auth.uuid || (req.auth as any).user_uuid)) || "").trim();
            const stampType = String((req.auth && (req.auth as any).type) || "");
            if (stampUuid && stampType !== "guest" && stampType !== "aiBot") {
                const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
                User.update({ last_login_at: new Date() } as any, { where: { uuid: stampUuid, [Op.or]: [{ last_login_at: null }, { last_login_at: { [Op.lt]: tenMinutesAgo } }] } as any, hooks: false }).catch(() => undefined);
            }
        } catch (stampError) { /* never on the request path */ }
        // plan-entitlement-guard: does the company's plan include the module this route belongs to?
        // Report mode logs what it would refuse; PLAN_ENFORCE=enforce answers 403. Never throws.
        const planAnswer = await planEntitlementCheck(req, res);
        if (planAnswer) return planAnswer;
        next();
    } catch (err: any) {
        console.error("🚀 Unauthorized ~ auth ~ err:", err);
        return res.status(401).json({ message: `Unauthorized: ${err?.message}` });
    }
};
export default auth;
