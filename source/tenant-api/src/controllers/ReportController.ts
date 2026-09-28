import { Request, Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { CallListRepository } from "@/repositories/CallListRepository";
import { ResponseModel } from "./ResponseModel";
import { CallHistoryByIdRequest, CallListRequest, RequestCallHistory, InboundCallRequest, ICallVolumeRequest, IReportAgentRequest, ICallQueueListRequest, ICallQueueRequest, CallAnalyticsRequest, localCallListRequest } from "@/interfaces/CallListRequest";
import { ContactActivityRequest } from "@/interfaces/requests/ICallHandlingInterface";

export class ReportController extends BaseController {
    public callHistory = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: RequestCallHistory = request.body;
            const result = await CallListRepository.callHistory(
                tenantDbName,
                callListRequest,
                user,
            );

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public localCallList = async (request: Request, response: Response): Promise<any> => {
         try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: localCallListRequest = request.body;
            const result = await CallListRepository.getLocalCallList(
                tenantDbName,
                callListRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                super.handleError(ApiErrors.ServerError, error, response);
            } else {
                super.handleError(error, error, response);
            }
        }
    };

    public callList = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: CallListRequest = request.body;
            const result = await CallListRepository.getCallListNew(
                tenantDbName,
                callListRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public phoneCallList = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: CallListRequest = request.body;
            const result = await CallListRepository.getPhoneCallList(
                tenantDbName,
                callListRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callAnalytics = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: CallAnalyticsRequest = request.body;
            const result = await CallListRepository.callAnalytics(
                tenantDbName,
                callListRequest
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public inboundCalls = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const inboundCallRequest: InboundCallRequest = request.body;
            const result = await CallListRepository.inboundCalls(
                tenantDbName,
                inboundCallRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
            // if (result.success) {
            //     response.status(200).send(
            //         new ResponseModel({
            //             success: true,
            //             data: { message: "Success.", result },
            //         }),
            //     );
            // } else {
            //     response.status(400).send(
            //         new ResponseModel({
            //             success: false,
            //             data: { message: `Failed. ${result.message}` },
            //         }),
            //     );
            // }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callVolume = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callVolumeRequest: ICallVolumeRequest = request.body;
            const result = await CallListRepository.callVolume(
                tenantDbName,
                callVolumeRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
            // if (result.success) {
            //     response.status(200).send(
            //         new ResponseModel({
            //             success: true,
            //             data: { message: "Success.", result },
            //         }),
            //     );
            // } else {
            //     response.status(400).send(
            //         new ResponseModel({
            //             success: false,
            //             data: { message: `Failed. ${result.message}` },
            //         }),
            //     );
            // }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public reportAgents = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const reportAgentRequest: IReportAgentRequest = request.body;
            const result = await CallListRepository.reportAgents(
                tenantDbName,
                reportAgentRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callQueueList = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callQueueRequest: ICallQueueListRequest = request.body;
            const result = await CallListRepository.callQueueList(
                tenantDbName,
                callQueueRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callQueueSeries = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const result = await CallListRepository.queueSeries(globalReq.tenantDbName, request.body, globalReq.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callQueue = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callQueueRequest: ICallQueueRequest = request.body;
            const result = await CallListRepository.callQueue(
                tenantDbName,
                callQueueRequest,
                user,
            );
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success.", result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callListStats = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: CallListRequest = request.body;
            const result = await CallListRepository.getCallListStats(
                tenantDbName,
                callListRequest,
                user,
            );
            if (result.success) {
                response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }),
                );
            } else {
                response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }),
                );
            }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callGraph = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: CallListRequest = request.body;
            const result = await CallListRepository.callGraph(
                tenantDbName,
                callListRequest,
                user,
            );
            if (result.success) {
                response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }),
                );
            } else {
                response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }),
                );
            }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    // public reportLiveDashboard = async (request: Request, response: Response): Promise<any> => {
    //     try {
    //         const globalReq = request as GlobalRequest;
    //         const tenantDbName = globalReq.tenantDbName;
    //         const user = globalReq.user;
    //         const callListRequest: any = request.body;
    //         const result = await CallListRepository.reportLiveDashboard(
    //             tenantDbName,
    //             callListRequest,
    //             user,
    //         );
    //         if (result.success) {
    //             response.status(200).send(
    //                 new ResponseModel({
    //                     success: true,
    //                     data: { message: "Success.", result },
    //                 }),
    //             );
    //         } else {
    //             response.status(400).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     data: { message: `Failed. ${result.message}` },
    //                 }),
    //             );
    //         }
    //     } catch (error) {
    //         if (!super.isNull(error.status)) {
    //             super.handleError(error, error, response);
    //         } else {
    //             super.handleError(ApiErrors.ServerError, error, response);
    //         }
    //     }
    // };

    public callHistoryById = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const uuid = request?.params?.uuid as string;

            const callListRequest: CallHistoryByIdRequest = request.body;
            const result = await CallListRepository.callHistoryById(
                tenantDbName,
                user,
                uuid,
                callListRequest,
            );

            if (result.success) {
                response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }),
                );
            } else {
                response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }),
                );
            }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public callHistoryDelete = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const uuid = request?.params?.uuid as string;

            const result = await CallListRepository.callHistoryDeleteById(
                tenantDbName,
                user,
                uuid
            );

            if (result.success) {
                response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }),
                );
            } else {
                response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: { message: `Failed. ${result.message}` },
                    }),
                );
            }
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public sendVoicemail = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestedData: any = request.body;
            const result = await CallListRepository.sendVoicemail(requestedData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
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

    public sendEmailWebhook = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestedData: any = request.body;
            const result = await CallListRepository.sendEmailWebhook(requestedData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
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

    public callContactActivity = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const requestedData: ContactActivityRequest = request.body;

            const result = await CallListRepository.callContactActivity(tenantDbName, requestedData);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success.",
                        result
                    },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

}
