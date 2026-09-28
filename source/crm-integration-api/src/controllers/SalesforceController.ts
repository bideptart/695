import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { SalesforceRepository } from "@/repositories/SalesforceRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class SalesforceController extends BaseController {
  public Auth = async (request: Request, response: Response): Promise<any> => {
    try {
      const requestData = {
        ...(request.query || {}),
        ...(request.body || {}),
      };
      const result = await SalesforceRepository.Auth(requestData);
      return this.successResponse(response, result);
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
      const requestData = request.body;
      // const result = await SalesforceRepository.getToken(requestData, req?.user);
      const result = await SalesforceRepository.getSalesforceToken(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public callback = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = {
        ...(request.query || {}),
        ...(request.body || {}),
      };
      const result = await SalesforceRepository.callback(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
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
      const requestData = request.body;
      const result = await SalesforceRepository.createContact(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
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
      const requestData = {
        ...(request.params || {}),
        ...(request.body || {}),
      };
      const result = await SalesforceRepository.updateContact(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public getContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await SalesforceRepository.getContact(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public listContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await SalesforceRepository.listContacts(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public removeContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await SalesforceRepository.removeContact(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public searchContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await SalesforceRepository.searchContact(
        requestData,
        req?.user,
      );
      return this.successResponse(response, result);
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
      const result = await SalesforceRepository.accountDetail(
        request.body,
        req?.user,
      );
      return this.successResponse(response, result);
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
      const result = await SalesforceRepository.isConnected(req?.user);
      return this.successResponse(response, result);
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
      const result = await SalesforceRepository.disconnect(req?.user);
      return this.successResponse(response, result);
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
      const result = await SalesforceRepository.createCallLog(
        request.body,
        req?.user,
      );
      return this.successResponse(response, result);
    } catch (error: any) {
      return this.successResponse(response, {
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
      const req = request as RequestWithUser;
      const result = await SalesforceRepository.webhook(request.body);
      return this.successResponse(response, result);
    } catch (error: any) {
      return this.successResponse(response, {
        success: false,
        message: error?.message || "Failed to create call log.",
      });
    }
  };

  private successResponse(response: Response, result: any): Response {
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
