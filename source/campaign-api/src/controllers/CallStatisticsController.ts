import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { IUser } from "@/RequestWithUser";
import { CallStatisticsRepository } from "@/repositories/CallStatisticsRepository";
import { ComplianceRepository } from "@/repositories/ComplianceRepository";
import { HttpException } from "@/utils/HttpException";
import { Request, Response } from "express";


export class CallStatisticsController extends BaseController {
    private getRequestUser(request: Request): IUser {
        if (!request.user) {
            throw new HttpException(401, "Unauthorized");
        }
        return request.user;
    }

    public callStatisticsList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CallStatisticsRepository.callStatisticsList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign Call Statistic',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public retryCallLogList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CallStatisticsRepository.retryCallLogList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Retry call list',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    /** Per campaign per day against the abandon cap, and per number per day. */
    public complianceReport = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await ComplianceRepository.complianceReport(request.body || {}, user);
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Compliance report", result } }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public callStatisticsCampaignList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CallStatisticsRepository.callStatisticsCampaignList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign List',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

     public memberCallsReport = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CallStatisticsRepository.memberCallsReport(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign List',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    

}
