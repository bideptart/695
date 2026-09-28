import { NextFunction, Request, Response } from "express";
import { SignupIdentityValidationService } from "@/services/SignupIdentityValidationService";

const rejectSignup = (response: Response, code: string, message: string) =>
    response.status(403).send({
        success: false,
        message,
        error: { code, message },
    });

export const signupIdentityValidationGuard = async (
    request: Request,
    response: Response,
    next: NextFunction,
) => {
    try {
        const isMobilePhone = await SignupIdentityValidationService.isMobilePhone(
            request.body.phone,
        );

        if (!isMobilePhone) {
            return rejectSignup(
                response,
                "INVALID_PHONE_TYPE",
                "Please use a valid mobile phone number.",
            );
        }

        return next();
    } catch (error: any) {
        console.error("SignupIdentityValidationGuard ~ provider error:", {
            message: error?.message,
            status: error?.response?.status || error?.statusCode || error?.status,
        });

        return response.status(503).send({
            success: false,
            message: "Signup validation is temporarily unavailable.",
            error: {
                code: "SIGNUP_VALIDATION_UNAVAILABLE",
                message: "Signup validation is temporarily unavailable.",
            },
        });
    }
};
