import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
// import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { AuthRepository } from "@/repositories/AuthRepository";
import { UserSessionModel } from "@/models/UserSessionModel";
import { ResponseModel } from "@/base/ResponseModel";

export class AuthController extends BaseController {
  public serverVersion = async (request: Request, response: Response) => {
    try {
      UserSessionModel.find();
      response.status(200).send(`App version: ${process.version}`);
    } catch (error) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  public handleQueueTask = async (request?: Request, response?: Response) => {
    try {

      const handleQueueTask = await AuthRepository.handleQueueTask();

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            ...handleQueueTask,
          },
        })
      );
    } catch (error) {
      console.error(error);

      // if (!super.isNull(error.status)) {
      //   super.handleError(error, error, response);
      // } else {
      //   super.handleError(ApiErrors.ServerError, error, response);
      // }
    }
  };

  public accountDelete = async (request?: Request, response?: Response) => {
    try {
      const requestedData = request.body;
      const result = await AuthRepository.accountDelete(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            result,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public userActivityList = async (request?: Request, response?: Response) => {
    try {
      const requestedData = request.body;
      const result = await AuthRepository.userActivityListNew(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            result,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public socketDisconnect = async (request?: Request, response?: Response) => {
    try {
      const requestedData = request.body;
      const result = await AuthRepository.socketDisconnect(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            result,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  // public getUser = async (request: express.Request, response: Response) => {
  //   try {
  //     const req = request as NextereRequest;

  //     const getUser = req.user;
  //     const user = await AuthRepository.getUserDetails(getUser);
  //     response.status(200).send(
  //       new ResponseModel({
  //         success: true,
  //         data: {
  //           message: "User.",
  //           ...user,
  //         },
  //       }),
  //     );

  //     // response.status(200).send(
  //     //   new ResponseModel({
  //     //     success: true,
  //     //     data: { message: "User.", user },
  //     //   }),
  //     // );
  //   } catch (error) {
  //     if (!super.isNull(error.status)) {
  //       super.handleError(error, error, response);
  //     } else {
  //       super.handleError(ApiErrors.ServerError, error, response);
  //     }
  //   }
  // };

  // public createUser = async (request: Request, response: Response) => {
  //   try {
  //     const userData: User = request.body;
  //     const user = await AuthRepository.createUser(userData);
  //     response.status(200).send(
  //       new ResponseModel({
  //         success: true,
  //         data: {
  //           message: "Your account have been created successfully.",
  //           user,
  //         },
  //       }),
  //     );
  //   } catch (error) {
  //     if (!super.isNull(error.status)) {
  //       super.handleError(error, error, response);
  //     } else {
  //       super.handleError(ApiErrors.ServerError, error, response);
  //     }
  //   }
  // };
}
