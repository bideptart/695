import DIDNumber from "@/models/DIDNumber";
import { SecurityAlertApiService } from "@/services/SecurityAlertApiService";

interface OtpDestinationValidationResult {
    allowed: boolean;
    phone: string | null;
    line_type: string | null;
    owned_did: boolean;
    reason_code: string | null;
    message: string | null;
}

const OTP_VALIDATION_UNAVAILABLE_MESSAGE =
    "OTP validation is temporarily unavailable. Please try again later.";

const createOtpDestinationError = (
    message: string,
    statusCode = 422,
): Error & { statusCode: number } => {
    const error = new Error(message) as Error & { statusCode: number };
    error.statusCode = statusCode;
    return error;
};

export class SignupIdentityValidationService {
    private static normalizePhoneNumber(phone: string): string | null {
        const digits = String(phone || "").replace(/\D/g, "");
        return /^\d{11,14}$/.test(digits) ? `+${digits}` : null;
    }

    private static invalidPhoneResult(phone: string): OtpDestinationValidationResult {
        return {
            allowed: false,
            phone: String(phone || "").trim() || null,
            line_type: null,
            owned_did: false,
            reason_code: "INVALID_PHONE_NUMBER",
            message: "Invalid phone number",
        };
    }

    private static extractErrorStatus(error: any): number {
        return Number(error?.statusCode || error?.status || error?.response?.status || 0);
    }

    private static extractErrorMessage(error: any): string {
        return String(
            error?.data?.data?.message ||
            error?.data?.message ||
            error?.response?.data?.data?.message ||
            error?.response?.data?.message ||
            error?.message ||
            OTP_VALIDATION_UNAVAILABLE_MESSAGE,
        );
    }

    private static async validateOtpDestination(
        phone: string,
    ): Promise<OtpDestinationValidationResult> {
        const normalizedPhone = this.normalizePhoneNumber(phone);

        if (!normalizedPhone) {
            return this.invalidPhoneResult(phone);
        }

        const ownedDid = await this.isOwnedDidNumber(normalizedPhone);

        return SecurityAlertApiService.validateOtpDestination({
            phone: normalizedPhone,
            owned_did: ownedDid,
        });
    }

    public static async isOwnedDidNumber(phone: string): Promise<boolean> {
        const normalizedPhone = this.normalizePhoneNumber(phone);
        if (!normalizedPhone) {
            return false;
        }

        const existingDid = await DIDNumber.findOne({
            where: { did_number: normalizedPhone },
            attributes: ["uuid"],
            raw: true,
        });

        return Boolean(existingDid);
    }

    public static async isMobilePhone(phone: string): Promise<boolean> {
        const result = await this.validateOtpDestination(phone);
        return Boolean(result?.allowed);
    }

    public static async assertOtpDestinationAllowed(
        phone: string,
    ): Promise<OtpDestinationValidationResult> {
        let result: OtpDestinationValidationResult;

        try {
            result = await this.validateOtpDestination(phone);
        } catch (error: any) {
            const status = this.extractErrorStatus(error);
            const message = this.extractErrorMessage(error);
            throw createOtpDestinationError(message, status === 422 ? 422 : 503);
        }

        if (!result?.allowed) {
            throw createOtpDestinationError(
                result?.message || "OTP can only be sent to a valid mobile phone number.",
            );
        }

        return result;
    }
}
