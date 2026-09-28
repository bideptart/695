import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { EventTaskRepository } from "@/repositories/EventTaskRepository";
import { RequestWithUser } from "@/RequestWithUser";

export class EventTaskController extends BaseController {
  public saveEventTask = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.saveEventTask(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: `${requestData?.requestStatus === "CALLBACK_SCHEDULED" ? "Call rescheduled" : `${requestData?.category === "EVENT" ? "Event" : "Task"} saved`} successfully`,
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

  public eventTaskList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.eventTaskList(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task list retrieved successfully",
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

  public eventTaskSummary = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.eventTaskSummary(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task summary retrieved successfully",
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

  public clientTaskCount = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.clientTaskCount(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Client task count fetched successfully",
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

  public eventTaskDetailById = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const queryParams = request.params;
      const result = await EventTaskRepository.eventTaskDetailById(queryParams);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task details retrieved successfully",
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

  public eventTaskRemove = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await EventTaskRepository.eventTaskRemove(requestData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task removed successfully",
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

  public updateEventTaskStatus = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.updateEventTaskStatus(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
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

  public assignEventTaskMembers = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.assignEventTaskMembers(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task members assigned successfully",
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

  public sendEventTaskReminder = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const result = await EventTaskRepository.sendEventTaskReminder();

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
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

  public updateEventTaskReminderStatus = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await EventTaskRepository.updateEventTaskReminderStatus(
        requestData,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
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

  public removeEventTaskReminderLogs = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await EventTaskRepository.removeEventTaskReminderLogs(
        requestData,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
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

  public getMeetingAccess = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await EventTaskRepository.getMeetingAccess(req.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task list retrieved successfully",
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

  public saveAccessToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.saveAccessToken(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task list retrieved successfully",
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

  public getCalendarAccess = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await EventTaskRepository.getCalendarAccess(req.user);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Event task list retrieved successfully",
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

  public getCalendarEventList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.getCalendarEventList(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Calendar events retrieved successfully",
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

  public calendarEventUpdateUserData = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData = request.body;
      const result = await EventTaskRepository.calendarEventUpdateUserData(
        requestData,
        req.user,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Calendar event user data updated successfully",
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
}
