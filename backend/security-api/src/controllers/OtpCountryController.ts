import { Request, Response } from "express";
import { OtpCountryRepository } from "@/repositories/OtpCountryRepository";

const jsonSuccess = (response: Response, message: string, result: any) =>
  response.status(200).send({
    success: true,
    data: {
      message,
      result,
    },
  });

const jsonError = (response: Response, message: string, status = 422) =>
  response.status(status).send({
    success: false,
    data: {
      message,
    },
  });

export class OtpCountryController {
  public bootstrap = async (request: Request, response: Response) => {
    try {
      const result = await OtpCountryRepository.bootstrap(request.body || {});
      return jsonSuccess(response, "OTP countries bootstrapped successfully", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public list = async (_request: Request, response: Response) => {
    try {
      const result = await OtpCountryRepository.list();
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public save = async (request: Request, response: Response) => {
    try {
      const result = await OtpCountryRepository.save(
        request.body || {},
        String(request.body?.actor_uuid || "system"),
      );
      return jsonSuccess(response, "OTP countries updated successfully", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };

  public check = async (request: Request, response: Response) => {
    try {
      const result = await OtpCountryRepository.check(request.body || {});
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(response, error?.message || "Server error", 422);
    }
  };
}
