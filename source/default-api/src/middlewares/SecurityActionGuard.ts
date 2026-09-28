import { NextFunction, Request, Response } from "express";
import { IRequest } from "@/interfaces/IRequest";
import { AlertService } from "@/services/alerts/AlertService";
import CommonHelper from "@/helpers/CommonHelper";

export type SecurityScopeType =
    | "user"
    | "company"
    | "ip"
    | "device"
    | "card"
    | "phone"
    | "system";

export type SecurityAlertContext = {
    scopeType: SecurityScopeType;
    scopeValue: string;
    scopeCountry?: string | null;
    userUuid?: string | null;
    companyUuid?: string | null;
    payload?: Record<string, any>;
};

export type SecurityContextBuilder = (request: Request) => SecurityAlertContext | Promise<SecurityAlertContext>;

interface SecurityActionGuardOptions {
    ruleKey: string;
    message: string;
    contextBuilder: SecurityContextBuilder;
    service?: string;
}

const buildBlockedMessage = (
    message: string,
    retryAfterSeconds?: number | null,
) =>
    retryAfterSeconds && retryAfterSeconds > 0
        ? `${message} Please try again after ${retryAfterSeconds} seconds.`
        : `${message} Please try again later.`;

const getAuthenticatedContext = (request: Request) => {
    const auth = (request as IRequest)?.auth as any;

    return {
        userUuid: auth?.uuid || null,
        companyUuid: auth?.company_uuid || null,
    };
};

export const authenticatedUserScope = async (request: Request) => {
    const authContext = getAuthenticatedContext(request);
    const clientIp = await CommonHelper.getClientIp(request);
    const scopeCountry = await CommonHelper.getClientIpGeolocation(request, clientIp);

    return {
        scopeType: "user" as SecurityScopeType,
        scopeValue: authContext.userUuid || clientIp,
        scopeCountry,
        ...authContext,
        payload: {
            path: request.path,
            method: request.method,
            ip_address: clientIp,
        },
    };
};

const enrichIpScopeCountry = async (
    request: Request,
    context: SecurityAlertContext,
) => {
    if (String(context?.scopeType || "").toLowerCase() !== "ip" || context?.scopeCountry) {
        return context;
    }

    const clientIp = String(context?.payload?.ip_address || await CommonHelper.getClientIp(request)).trim();
    const scopeCountry = await CommonHelper.getClientIpGeolocation(request, clientIp);

    return {
        ...context,
        scopeCountry,
    };
};

export const createSecurityActionGuard = ({
    ruleKey,
    message,
    contextBuilder,
    service = "mycountrymobile-api",
}: SecurityActionGuardOptions) => {
    return async (request: Request, response: Response, next: NextFunction) => {
        try {
            const context = await enrichIpScopeCountry(
                request,
                await contextBuilder(request),
            );
            const guardResult = await AlertService.evaluateGuard({
                rule_key: ruleKey,
                service,
                message,
                context,
            });

            if (!guardResult?.allowed) {
                const responseMessage =
                    guardResult?.message ||
                    buildBlockedMessage(
                        message,
                        guardResult?.activeBlock?.retry_after_seconds,
                    );

                return response.status(guardResult?.statusCode || 429).send({
                    success: false,
                    message: responseMessage,
                    error: {
                        message: responseMessage,
                    },
                });
            }

            return next();
        } catch (error: any) {
            const responseMessage =
                error?.message ||
                "Security rule evaluation is temporarily unavailable.";

            return response.status(error?.statusCode || error?.status || 503).send({
                success: false,
                message: responseMessage,
                error: {
                    message: responseMessage,
                },
            });
        }
    };
};
