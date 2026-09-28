import { Request, Response } from "express";
import { OtpDestinationRepository } from "@/repositories/OtpDestinationRepository";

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

export class OtpDestinationController {
  public validate = async (request: Request, response: Response) => {
    try {
      const result = await OtpDestinationRepository.validate(request.body || {});
      return jsonSuccess(response, "Success", result);
    } catch (error: any) {
      return jsonError(
        response,
        error?.message || "Server error",
        Number(error?.status || 422),
      );
    }
  };
}
