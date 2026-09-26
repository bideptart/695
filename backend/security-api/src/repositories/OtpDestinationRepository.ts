import {
  OtpDestinationValidationResult,
  OtpDestinationValidationService,
} from "@/services/OtpDestinationValidationService";

export class OtpDestinationRepository {
  public static async validate(
    requestData: any,
  ): Promise<OtpDestinationValidationResult> {
    return OtpDestinationValidationService.validate(requestData || {});
  }
}
