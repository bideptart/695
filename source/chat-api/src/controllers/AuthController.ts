import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { AuthRepository } from "@/repositories/AuthRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { AuthenticationService } from "@/services/AuthenticationService";
import secret from "@/config/secret";

export class AuthController extends BaseController {
  public serverVersion = async (request: Request, response: Response) => {
    try {
      return response.status(200).send(`App version: ${process.version}`);
    } catch (error) {
      console.error("AuthController ~ serverVersion ~ error:", error);
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  public testRoute = async (request: Request, response: Response) => {
    try {
      await AuthRepository.testRoute();

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
          },
        }),
      );
    } catch (error) {
      console.error("AuthController ~ testRoute ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public logout = async (request: Request, response: Response) => {
    try {
      const requestData: any = request.body;
      const result = await AuthRepository.logout(requestData, request);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Logout successfully",
            result,
          },
        }),
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public checkVersion = async (request: Request, response: Response) => {
    try {
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            version: "v2",
          },
        }),
      );
    } catch (error) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  public guestLogin = async (request: Request, response: Response) => {
    try {
      const requestedData: any = request.body;
      const req = {
        headers: {
          authorization: `Bearer ${secret.PRIVATE_CALL_SECRET}`,
        },
      };

      const authenticationService =
        await AuthenticationService.callAuthenticationProcess(
          "/v2/guest-login",
          requestedData,
          req,
        );
//       console.log(
//         "AuthController ~ authenticationService:",
//         authenticationService,
//       );

      return response.status(200).send(authenticationService);
    } catch (error) {
      console.error("AuthController ~ guestLogin ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
}
