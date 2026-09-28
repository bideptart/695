import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { ZohoRepository } from "@/repositories/ZohoRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class ZohoController extends BaseController {
  public Auth = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZohoRepository.Auth({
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
      const result = await ZohoRepository.getToken(request.body, req?.user);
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
      const result = await ZohoRepository.createContact(
        request.body,
        req?.user,
      );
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
      const result = await ZohoRepository.updateContact(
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

  public deleteContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZohoRepository.deleteContact(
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
      const result = await ZohoRepository.createCallLog(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      return this.success(response, {
        success: false,
        message: error?.message || "Failed to create call log.",
      });
    }
  };

  public accountDetail = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZohoRepository.accountDetail(request.body, req?.user);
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
      const result = await ZohoRepository.isConnected(req?.user);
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
      const result = await ZohoRepository.disconnect(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public webhook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZohoRepository.webhook(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public renewWebhooks = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const result = await ZohoRepository.renewWebhookSubscriptions();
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
