export interface OtpDestinationValidationResult {
    allowed: boolean;
    phone: string | null;
    line_type: string | null;
    owned_did: boolean;
    reason_code: string | null;
    message: string | null;
}
export declare class OtpDestinationValidationService {
    static normalizePhoneNumber(value: unknown): string | null;
    static validate(requestData: any): Promise<OtpDestinationValidationResult>;
}
