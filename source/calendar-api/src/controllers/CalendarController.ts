import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { CalendarRepository } from "@/repositories/CalendarRepository";

export class CalendarController extends BaseController {
  public serverVersion = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      return response.status(200).send(`App version: ${process.version}`);
    } catch (error: any) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };
  public AuthCalendarConnect = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarAuth(requestData);
      console.log("CalendarController ~ AuthCalendarConnect ~ result:", result);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [{ result }],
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

  public CalenderAccessToken = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      console.log(
        "🚀 ~ CalendarController ~ CalenderAccessToken:",
        requestData,
      );
      const result = await CalendarRepository.CalenderAccessToken(requestData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: result,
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

  public calendarEventList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarEventList(requestData);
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

  public calendarEventCreate = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarEventCreate(requestData);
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

  public calendarEventUpdate = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarEventUpdate(requestData);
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

  public calendarEventDelete = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarEventDelete(requestData);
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

  public calendarDisconnect = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      const result = await CalendarRepository.calendarDisconnect(requestData);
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

  //public calendarEventCreateHubspot = async (
  //  public calendarEventCreateZoho = async (
  public calendarEventCreatePipedrive = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      // const result = await CalendarRepository.calendarEventCreateHubspot(requestData);
      // const result = await CalendarRepository.calendarEventCreateZoho(requestData);
      const result =
        await CalendarRepository.calendarEventCreatePipedrive(requestData);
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
  //  public calendarEventUpdateHubspot = async (
  //  public calendarEventUpdateZoho = async (
  public calendarEventUpdatePipedrive = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      //  const result = await CalendarRepository.calendarEventUpdateHubspot(requestData);
      const result =
        await CalendarRepository.calendarEventUpdatePipedrive(requestData);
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
  //public calendarEventGetHubspot = async (
  //public calendarEventGetZoho = async (
  public calendarEventGetPipedrive = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      // const result = await CalendarRepository.calendarEventGetHubspot(requestData);
      const result =
        await CalendarRepository.calendarEventGetPipedrive(requestData);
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
  //public calendarEventDeleteHubspot = async (
  //public calendarEventDeleteZoho = async (
  public calendarEventDeletePipedrive = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData = request.body;
      // const result = await CalendarRepository.calendarEventDeleteHubspot(requestData);
      // const result = await CalendarRepository.calendarEventDeleteZoho(requestData);
      const result =
        await CalendarRepository.calendarEventDeletePipedrive(requestData);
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
}
