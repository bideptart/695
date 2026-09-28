import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { HubspotRepository } from "@/repositories/HubspotRepository";
import { RequestWithUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class HubspotController extends BaseController {
  public Auth = async (request: Request, response: Response): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.Auth(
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
      const result = await HubspotRepository.getToken(request.body, req?.user);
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
      const result = await HubspotRepository.createContact(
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
      const result = await HubspotRepository.updateContact(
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

  public searchContact = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.searchContact(
        request.body,
        req?.user,
      );
      return this.success(response, result);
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
      const result = await HubspotRepository.removeContact(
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

  public searchContactMultiple = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.searchContactMultiple(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public searchContactByObjectId = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.searchContactByObjectId(
        request.params,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public contactInfo = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.contactInfo(
        request.body,
        req?.user,
      );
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
      const result = await HubspotRepository.isConnected(req?.user);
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
      const result = await HubspotRepository.disconnect(req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public logCall = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.logCall(request.body, req?.user);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public createMultipleContacts = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.createMultipleContacts(
        request.body,
        req?.user,
      );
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
      const result = await HubspotRepository.accountDetail(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public accountDetailHubspot = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const result = await HubspotRepository.accountDetailByToken(request.body);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public dialerConfiguration = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.dialerConfiguration(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public dialerConfigurationDelete = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.dialerConfigurationDelete(
        request.body,
        req?.user,
      );
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public uploadCallRecord = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.uploadCallRecord(
        request.body,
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
      const result = await HubspotRepository.createCallLog(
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

  public webhook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const result = await HubspotRepository.webhook(request.body);
      return this.success(response, result);
    } catch (error: any) {
      this.handleControllerError(error, response);
    }
  };

  public findContactByPhone = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await HubspotRepository.findContactByPhone(
        request.body,
        req?.user,
      );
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
