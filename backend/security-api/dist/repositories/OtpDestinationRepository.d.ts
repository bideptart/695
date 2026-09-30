import { OtpDestinationValidationResult } from "@/services/OtpDestinationValidationService";
export declare class OtpDestinationRepository {
    static validate(requestData: any): Promise<OtpDestinationValidationResult>;
}
