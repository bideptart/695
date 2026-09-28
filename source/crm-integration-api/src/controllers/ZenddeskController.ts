import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { ZenddeskRepository } from "@/repositories/ZenddeskRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class ZenddeskController extends BaseController {
  public Auth = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZenddeskRepository.Auth(
        {
          ...(request.query || {}),
          ...(request.body || {}),
        },
        req?.user,
      );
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
      const result = await ZenddeskRepository.getToken(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZenddeskRepository.getContacts(
        {
          ...(request.query || {}),
          ...(request.body || {}),
        },
        req?.user,
      );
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
      const result = await ZenddeskRepository.createContact(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getContactById = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZenddeskRepository.getContactById(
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

  public updateContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZenddeskRepository.updateContact(
        { ...request.body, ...request.params },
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
      const result = await ZenddeskRepository.deleteContact(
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

  public upsertContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await ZenddeskRepository.upsertContact(
        {
          ...request.body,
          filters: {
            ...(request.query || {}),
            ...(request.body?.filters || {}),
          },
        },
        req?.user,
      );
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
        const result = await ZenddeskRepository.webhook(request.body, req?.user);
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
