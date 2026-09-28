import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { MSRepository } from "@/repositories/MSRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class MSController extends BaseController {
  public Auth = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.auth({
        ...(request.query || {}),
        ...(request.body || {}),
      });
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.getMSToken(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public accountDetail = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.accountDetail(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public createContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.createContact(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public updateContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.updateContact(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public deleteContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.deleteContact(
        {
          ...(request.params || {}),
          ...(request.body || {}),
        },
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public createCallLog = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.createCallLog(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      return this.success(response, {
        success: false,
        message: error?.message || "Failed to create call log.",
      });
    }
  };

  public webhook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const validationToken = request.query?.validationToken;
      if (validationToken) {
        return response
          .status(200)
          .type("text/plain")
          .send(decodeURIComponent(String(validationToken)));
      }

      const result = await MSRepository.webhook(request.body, request.query);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public isConnected = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.isConnected(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public disconnect = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.disconnect(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public setupHook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await MSRepository.setupHook(req?.user);
      // response.set("Content-Type", "text/plain")
      // return response.status(200).send(result)
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  private success(response: Response, result: any): Response {
    return response.status(200).send(
      new ResponseModel({
        success: true,
        data: {
          message: "Success",
          result,
        },
      }),
    );
  }

  private handleControllerError(error: any, response: Response): void {
    if (!super.isNull(error?.status)) {
      super.handleError(error, error, response);
      return;
    }
    super.handleError(ApiErrors.ServerError, error, response);
  }
}
