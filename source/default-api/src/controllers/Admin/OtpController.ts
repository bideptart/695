import { Response } from "express";
import BaseController from "@/controllers/BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { OtpCountryService } from "@/services/OtpCountryService";

export default class OtpController extends BaseController {
    public countries = async (_request: IRequest, response: Response): Promise<any> => {
        const result = await OtpCountryService.listCountries();
        return this.sendSuccess(response, "Success", result);
    };

    public saveCountries = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        const admin = request.auth as IAuth;
        const result = await OtpCountryService.saveCountries(
            request.body,
            admin?.uuid,
        );

        return this.sendSuccess(response, "OTP countries updated successfully", result);
    };
}
