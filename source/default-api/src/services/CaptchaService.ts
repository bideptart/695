import {
    CAPTCHA_BYPASS,
    CAPTCHA_SECRET_KEY,
    CAPTCHA_VERIFY_URL,
} from "@/config/captchaConfig";
import CommonHelper from "@/helpers/CommonHelper";
import axios from "axios";
import { Request } from "express";

interface CaptchaVerifyResponse {
    success: boolean;
    "error-codes"?: string[];
    challenge_ts?: string;
    hostname?: string;
    action?: string;
    cdata?: string;
}

class CaptchaValidationError extends Error {
    public statusCode = 422;

    constructor(message: string) {
        super(message);
        this.name = "CaptchaValidationError";
    }
}

export class CaptchaService {
    public static async validateRequest(requestData: any, request?: Request): Promise<void> {
        if (CAPTCHA_BYPASS) {
            return;
        }

        const token = String(requestData?.captchaToken || "").trim();

        if (!token) {
            throw new CaptchaValidationError("Captcha token is required");
        }

        const secretKey = String(CAPTCHA_SECRET_KEY || "").trim();
        if (!secretKey) {
            throw new CaptchaValidationError("Captcha secret key is not configured");
        }

        const verifyUrl = String(CAPTCHA_VERIFY_URL || "").trim();
        if (!verifyUrl) {
            throw new CaptchaValidationError("Captcha verify URL is not configured");
        }

        const remoteip = request ? await CommonHelper.getClientIp(request) : "";

        try {
            const response = await axios.post<CaptchaVerifyResponse>(
                verifyUrl,
                {
                    secret: secretKey,
                    response: token,
                    remoteip: remoteip || undefined,
                },
                {
                    headers: { "Content-Type": "application/json" },
                    timeout: 30000,
                },
            );

            if (!response.data?.success) {
                console.error("[CaptchaService] captcha validation failed", {
                    errors: response.data?.["error-codes"],
                    hostname: response.data?.hostname,
                    action: response.data?.action,
                });
                throw new CaptchaValidationError("Captcha verification failed");
            }
        } catch (error: any) {
            if (error instanceof CaptchaValidationError) {
                throw error;
            }

            console.error("[CaptchaService] captcha validation error", {
                message: error?.message,
                status: error?.response?.status,
                data: error?.response?.data,
            });
            throw new CaptchaValidationError("Captcha verification failed");
        }
    }
}
