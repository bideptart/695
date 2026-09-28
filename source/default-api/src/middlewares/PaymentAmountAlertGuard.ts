import { NextFunction, Request, Response } from "express";
import { IRequest } from "@/interfaces/IRequest";
import { AlertService } from "@/services/alerts/AlertService";
import CommonHelper from "@/helpers/CommonHelper";

interface PaymentAmountAlertGuardOptions {
    amountField?: string;
    maxDecimalPlaces?: number;
    service?: string;
}

export const createPaymentAmountAlertGuard =
    ({
        amountField = "charge_amount",
        maxDecimalPlaces,
        service = "mycountrymobile-api",
    }: PaymentAmountAlertGuardOptions = {}) =>
        async (request: Request, response: Response, next: NextFunction) => {
            try {
                const req = request as IRequest;
                const clientIp = await CommonHelper.getClientIp(request);
                const scopeCountry = await CommonHelper.getClientIpGeolocation(request, clientIp);
                const amountValue = request.body?.[amountField];
                const guardResult = await AlertService.evaluateGuard({
                    rule_key: "payment_invalid_amount_velocity",
                    service,
                    message: "Too many invalid payment amount attempts.",
                    context: {
                        scopeType: "ip",
                        scopeValue: clientIp,
                        scopeCountry,
                        userUuid: req.auth?.uuid || null,
                        companyUuid: req.auth?.company_uuid || null,
                        payload: {
                            path: request.path,
                            method: request.method,
                            ip_address: clientIp,
                            [amountField]: amountValue,
                            payment_type: request.body?.type,
                        },
                    },
                    validation: {
                        type: "positive_number",
                        field: amountField,
                        value: amountValue,
                        max_decimal_places: maxDecimalPlaces,
                        invalid_message: "Invalid charge amount",
                    },
                });

                if (!guardResult?.allowed) {
                    const responseMessage =
                        guardResult?.message ||
                        "Payment amount failed security validation.";

                    return response.status(guardResult?.statusCode || 422).send({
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
