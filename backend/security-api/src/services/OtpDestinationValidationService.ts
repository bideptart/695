import secret from "@/config/secret";

const TELNYX_NUMBER_LOOKUP_URL = "https://api.telnyx.com/v2/number_lookup";
const REQUEST_TIMEOUT_MS = 10000;
const MOBILE_LINE_TYPES = new Set(["mobile", "wireless"]);
const OTP_DESTINATION_BLOCKED_MESSAGE =
  "OTP can only be sent to a valid mobile phone number.";

interface TelnyxNumberLookupResponse {
  data?: {
    carrier?: {
      type?: string | null;
    };
    portability?: {
      line_type?: string | null;
    };
  };
}

export interface OtpDestinationValidationResult {
  allowed: boolean;
  phone: string | null;
  line_type: string | null;
  owned_did: boolean;
  reason_code: string | null;
  message: string | null;
}

const createStatusError = (status: number, message: string) =>
  Object.assign(new Error(message), { status });

export class OtpDestinationValidationService {
  public static normalizePhoneNumber(value: unknown): string | null {
    const digits = String(value || "").replace(/\D/g, "");
    return /^\d{11,14}$/.test(digits) ? `+${digits}` : null;
  }

  public static async validate(
    requestData: any,
  ): Promise<OtpDestinationValidationResult> {
    const normalizedPhone = this.normalizePhoneNumber(requestData?.phone);
    const requestedPhone = String(requestData?.phone || "").trim() || null;
    const ownedDid = Boolean(requestData?.owned_did);

    if (!normalizedPhone) {
      return {
        allowed: false,
        phone: requestedPhone,
        line_type: null,
        owned_did: ownedDid,
        reason_code: "INVALID_PHONE_NUMBER",
        message: "Invalid phone number",
      };
    }

    if (ownedDid) {
      return {
        allowed: false,
        phone: normalizedPhone,
        line_type: null,
        owned_did: true,
        reason_code: "OWNED_DID",
        message: "OTP cannot be sent to a Callmama DID number.",
      };
    }

    const apiKey = String(secret.TELNYX_API_KEY || "").trim();
    if (!apiKey) {
      throw createStatusError(503, "TELNYX_API_KEY is not configured");
    }

    try {
      const response = await fetch(
        `${TELNYX_NUMBER_LOOKUP_URL}/${encodeURIComponent(normalizedPhone)}?type=carrier`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );

      if (response.status === 404 || response.status === 422) {
        return {
          allowed: false,
          phone: normalizedPhone,
          line_type: null,
          owned_did: false,
          reason_code: "LOOKUP_NOT_FOUND",
          message: OTP_DESTINATION_BLOCKED_MESSAGE,
        };
      }

      if (!response.ok) {
        throw createStatusError(
          response.status,
          "OTP validation is temporarily unavailable. Please try again later.",
        );
      }

      const responseBody =
        (await response.json()) as TelnyxNumberLookupResponse;

      const lineType =
        String(
          responseBody?.data?.carrier?.type ||
            responseBody?.data?.portability?.line_type ||
            "",
        )
          .trim()
          .toLowerCase() || null;

      if (!lineType || !MOBILE_LINE_TYPES.has(lineType)) {
        return {
          allowed: false,
          phone: normalizedPhone,
          line_type: lineType,
          owned_did: false,
          reason_code: "INVALID_PHONE_TYPE",
          message: OTP_DESTINATION_BLOCKED_MESSAGE,
        };
      }

      return {
        allowed: true,
        phone: normalizedPhone,
        line_type: lineType,
        owned_did: false,
        reason_code: null,
        message: null,
      };
    } catch (error: any) {
      throw createStatusError(
        503,
        "OTP validation is temporarily unavailable. Please try again later.",
      );
    }
  }
}
