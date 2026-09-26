import express, { Response } from "express";
import { BaseController } from "./BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { ResponseModel } from "./ResponseModel";
import { GlobalRequest } from "@/globalRequest";
import { AiRepository } from "@/repositories/AiRepository";
import {
  AiAgentDeleteRequest,
  AiAgentAnalyticsRequest,
  AiAgentListRequest,
  AiAgentRequest,
  AiAgentStatusRequest,
  AiChatAgentRequest,
  UpdateAiAgentRequest,
  UpdateAiChatAgentRequest,
  UpdateDIDToAiAgentRequest,
} from "@/interfaces/requests/AiAgentRequest";

export class AiController extends BaseController {
  public createKnowledgeBase = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.createKnowledgeBase(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Knowledge base created", result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status || 500).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message || "Could not create knowledge base",
          },
        }),
      );
    }
  };

  public updateKnowledgeBase = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.updateKnowledgeBase(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Knowledge base updated", result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status || 500).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message || "Could not update knowledge base",
          },
        }),
      );
    }
  };

  public knowledgeBaseList = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.knowledgeBaseList(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Knowledge base list", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public knowledgeChunks = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.knowledgeChunks(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Knowledge chunks", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public deleteKnowledgeBase = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.deleteKnowledgeBase(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Knowledge base deleted", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public createAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentRequest = globalReq?.body;
      const result = await AiRepository.createAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public updateAiAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgentRequest: UpdateAiAgentRequest = globalReq?.body;
      let result = await AiRepository.updateAiAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgentRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message,
          },
        }),
      );
    }
  };

  public updateDIDToAiAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgentRequest: UpdateDIDToAiAgentRequest = globalReq?.body;
      let result = await AiRepository.updateDIDToAiAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgentRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message,
          },
        }),
      );
    }
  };

  public removeDIDToAiAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgentRequest: UpdateDIDToAiAgentRequest = globalReq?.body;
      let result = await AiRepository.removeDIDToAiAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgentRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message,
          },
        }),
      );
    }
  };

  public agentList = async (request: express.Request, response: Response) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentListRequest = globalReq?.body;
      
      const result = await AiRepository.agentList(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Agent List", result },
        }),
      );
    } catch (error: any) {
      console.error("AiController ~ agentList ~ error:", error);
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public agentAnalytics = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      const result = await AiRepository.agentAnalytics(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body as AiAgentAnalyticsRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Agent analytics",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getAgentById = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq: any = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentDeleteRequest = globalReq?.body;
      const result = await AiRepository.getAgentById(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Agent Info", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public agentById = async (request: express.Request, response: Response) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentDeleteRequest = globalReq?.body;
      const result = await AiRepository.agentById(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Agent Info", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public deleteAiAgent = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq.tenantDbName;
      const tenantCompanyUuid = globalReq.user.companyUuid;
      const deleteAgent: AiAgentDeleteRequest = globalReq.body;
      const result = await AiRepository.deleteAiAgent(
        tenantDbName,
        tenantCompanyUuid,
        deleteAgent,
      );
      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Ai Agent deleted successfully.", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public createChatAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiChatAgentRequest = globalReq?.body;
      const result = await AiRepository.createChatAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public updateAiChatAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgentRequest: UpdateAiChatAgentRequest = globalReq?.body;
      let result = await AiRepository.updateAiChatAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgentRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message,
          },
        }),
      );
    }
  };

  public updateDIDToAiChatAgent = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgentRequest: UpdateDIDToAiAgentRequest = globalReq?.body;
      let result = await AiRepository.updateDIDToAiChatAgent(
        tenantDbName,
        tenantCompanyUuid,
        aiAgentRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: result },
        }),
      );
    } catch (error: any) {
      return response.status(error.status).send(
        new ResponseModel({
          success: false,
          error: {
            message: error?.message,
          },
        }),
      );
    }
  };

  public chatAgentList = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentListRequest = globalReq?.body;
      const result = await AiRepository.chatAgentList(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Agent List", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public chatAgentById = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq?.tenantDbName;
      const tenantCompanyUuid = globalReq?.user?.companyUuid;
      const aiAgent: AiAgentDeleteRequest = globalReq?.body;
      const result = await AiRepository.chatAgentById(
        tenantDbName,
        tenantCompanyUuid,
        aiAgent,
      );

      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Agent Info", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public deleteAiChatAgent = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const tenantDbName = globalReq.tenantDbName;
      const tenantCompanyUuid = globalReq.user.companyUuid;
      const deleteAgent: AiAgentDeleteRequest = globalReq.body;
      const result = await AiRepository.deleteAiChatAgent(
        tenantDbName,
        tenantCompanyUuid,
        deleteAgent,
      );
      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Ai Agent deleted successfully.", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public agentIntegrationList = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const result = await AiRepository.agentIntegrationList(
        globalReq.tenantDbName,
        globalReq.user.companyUuid,
        globalReq.body,
      );
      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Integration list", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public agentIntegrationAdd = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const result = await AiRepository.agentIntegrationAdd(
        globalReq.tenantDbName,
        globalReq.user.companyUuid,
        globalReq.body,
      );
      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Domain added successfully.", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public agentIntegrationDelete = async (
    request: express.Request,
    response: Response,
  ) => {
    const globalReq = request as GlobalRequest;
    try {
      const result = await AiRepository.agentIntegrationDelete(
        globalReq.tenantDbName,
        globalReq.user.companyUuid,
        globalReq.body,
      );
      response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Domain deleted successfully.", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getAiAgentData = async (
    request: express.Request,
    response: Response,
  ) => {
    try {
      const tenantDbName = request.headers["x-db-name"] as string;
      const requestedData: any = request.body;

      const result = await AiRepository.getAiAgentData(
        tenantDbName,
        requestedData,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public updateAiAgentStatus = async (
    request: express.Request,
    response: Response,
  ): Promise<any> => {
    const globalReq = request as GlobalRequest;

    try {
      await AiRepository.updateAiAgentStatus(
        globalReq?.tenantDbName,
        globalReq?.user?.companyUuid,
        globalReq?.body as AiAgentStatusRequest,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Agent status updated successfully",
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
}
