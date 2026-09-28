import { Request, Response } from "express";
import { ResponseModel } from "@/base/ResponseModel";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import jwt from "jsonwebtoken";
import { VideoApiError, VideoApiService } from "@/services/VideoApiService";
import User from "@/models/User";
import { IVideoRequest } from "@/interfaces/IVideoRequest";
import BaseController from "./BaseController";
import Company from "@/models/Company";
import { SmsController } from "./SmsController";
import { CalendarApiService } from "@/services/CalendarApiService";
import { CRMApiService } from "@/services/CRMApiService";
import CommonHelper from "@/helpers/CommonHelper";
import { NotificationApiService } from "@/services/NotificationApiService";
import axios, { AxiosResponse } from "axios";
import Webhook from "@/models/WebhookModel";
import { SocketApiService } from "@/services/SocketApiService";
import { log } from "console";
import { Op } from "sequelize";

export class VideoController extends BaseController {
    public saveMeeting = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            requestedData.hostName = `${req?.first_name} ${req?.last_name}`;
            let returnResponse: any = await CommonHelper.saveMeetingDetail(
                requestedData,
                req,
            );
            let meetingId: string = returnResponse?.data?.result?.meetingId;
            let meetingName: string =
                returnResponse?.data?.result?.name ??
                requestedData?.name ??
                "Meeting";
            let domain: string = req?.domain;

            let updatedMembers: any = returnResponse?.data?.result?.members;
            const responseMeetingType: string = String(
                returnResponse?.data?.result?.meetingType ??
                returnResponse?.data?.result?.type ??
                requestedData?.meetingType ??
                "",
            ).trim().toUpperCase();

            const normalizedStatus = String(Array.isArray(requestedData?.status) ? requestedData?.status[0] : requestedData?.status || "").trim().toUpperCase();
            const isCancelRequest = [
                "CANCEL",
                "CANCELLED",
                "CANCELED",
            ].includes(normalizedStatus);
            const isExistingMeetingRequest = responseMeetingType ? responseMeetingType !== "NEW" : Boolean(requestedData?.meetingId);
            if (isCancelRequest) {
                this.sendMeetingNotification(
                    updatedMembers,
                    meetingId,
                    meetingName,
                    domain,
                    `The ${meetingName} meeting has been cancelled. Updates will be shared if it is rescheduled.`,
                    req.company_uuid,
                    {
                        forceAll: true,
                        notificationType: "meeting_cancel",
                        emailSubject: "Meeting cancelled",
                        emailBody: "MEETING_CANCEL_NOTIFICATION",
                    },
                    request,
                );
                return response.status(200).json(returnResponse);
            } else {
                let desc = isExistingMeetingRequest
                    ? `The ${meetingName} meeting has been updated. Please review the updated schedule.`
                    : `The ${meetingName} meeting has been created. Please review the meeting details.`;

                this.sendMeetingNotification(
                    updatedMembers,
                    meetingId,
                    meetingName,
                    domain,
                    desc,
                    req.company_uuid,
                    {
                        forceAll: true,
                        notificationType: "meeting_update",
                        emailSubject: "Meeting Notification",
                        emailBody: "MEETING_UPDATE_NOTIFICATION",
                    },
                    request,
                );
            }

            const inviteMembers = requestedData?.queueMembers ?? requestedData?.members;
            if (inviteMembers?.length) {
                this.sendMeetingNotification(
                    inviteMembers,
                    meetingId,
                    meetingName,
                    domain,
                    `You have been invited to join the meeting "${meetingName}".`,
                    req.company_uuid,
                    {},
                    request,
                );
            }

            return response.status(200).json(returnResponse);
        } catch (error: any) {
            console.error("VideoController ~ error:", error);
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getMeeting = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const queryParams = request.query;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/listing",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getMeetingDetail = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const queryParams = request.params;

            const videoApiResponse = await VideoApiService.callVideoApi(
                `meeting/detail/${queryParams?.meetingId}`,
                "POST",
                requestedData, // Data if it's a POST request
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public validateMeeting = async (request: any, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let requestedData: any = request.body;
            const { token } = requestedData;
            const jwtSecret = process.env.JWT_SECRET as string;
            if (token) {
                const decoded: any = jwt.verify(
                    token,
                    jwtSecret,
                    (err: any, data: any) => {
                        if (err) {
                            return {
                                message: "Invalid Token!",
                            };
                        }
                        return data;
                    },
                );
                if (decoded.message) {
                    return response.status(401).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid Token!",
                            },
                        }),
                    );
                }

                const { uuid } = decoded;
                const user: any = await User.findOne({ where: { uuid } });
                if (!user) {
                    return response.status(401).json({
                        message: "Un-authenticate or deleted User",
                    });
                }

                const userDetail = {
                    ...user.toJSON(),
                    ...(user.toJSON()?.company ?? {}),
                };
                requestedData.userDetail = userDetail;
            }
            const videoApiResponse: any = await VideoApiService.callVideoApi(
                `meeting/validate`,
                "POST",
                requestedData,
                req,
            );

            let company_id = videoApiResponse?.data?.data?.result?.companyId;
            if (company_id) {
                const getCompany: any = await Company.findOne({
                    where: { uuid: company_id },
                    attributes: ["plan_features"],
                });
                if (getCompany) {
                    videoApiResponse.data.data.result.videoFeatures =
                        getCompany?.plan_features?.plan_features?.video;
                }
            }

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public validateMeetingPassword = async (request: any, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let requestedData: any = request.body;

            const videoApiResponse: any = await VideoApiService.callVideoApi(
                `meeting/validate/password`,
                "POST",
                requestedData,
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public validateMeetingLegacy = async (request: any, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let requestedData: any = request.body;
            const { token } = requestedData;
            const jwtSecret = process.env.JWT_SECRET as string;
            if (token) {
                const decoded: any = jwt.verify(
                    token,
                    jwtSecret,
                    (err: any, data: any) => {
                        if (err) {
                            return {
                                message: "Invalid Token!",
                            };
                        }
                        return data;
                    },
                );
                if (decoded.message) {
                    return response.status(401).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid Token!",
                            },
                        }),
                    );
                }

                const { uuid } = decoded;
                const user: any = await User.findOne({ where: { uuid } });
                if (!user) {
                    return response.status(401).json({
                        message: "Un-authenticate or deleted User",
                    });
                }

                const userDetail = {
                    ...user.toJSON(),
                    ...(user.toJSON()?.company ?? {}),
                };
                requestedData.userDetail = userDetail;
            }
            const videoApiResponse: any = await VideoApiService.callVideoApi(
                `meeting/validate`,
                "POST",
                requestedData,
                req,
            );

            let company_id = videoApiResponse?.data?.data?.result?.companyId;
            if (company_id) {
                const getCompany: any = await Company.findOne({
                    where: { uuid: company_id },
                    attributes: ["plan_features"],
                });
                if (getCompany) {
                    videoApiResponse.data.data.result.videoFeatures =
                        getCompany?.plan_features?.plan_features?.video;
                }
            }

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public sendMeetingInvites = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const requestedMembers = Array.isArray(requestedData?.members)
                ? requestedData.members
                : [];
            const memberEmails: string[] = [
                ...new Set<string>(
                    requestedMembers
                        .map((member: any) => String(member?.email ?? "").trim())
                        .filter(Boolean),
                ),
            ];

            const existingUsers: any = memberEmails.length
                ? await User.findAll({
                    where: { email: { [Op.in]: memberEmails } },
                    attributes: ["uuid", "first_name", "last_name", "email"],
                })
                : [];
            const usersByEmail = new Map(
                existingUsers.map((user: any) => [
                    String(user?.email ?? "").trim().toLowerCase(),
                    user,
                ]),
            );

            for (let member of requestedMembers) {
                const userExist: any = usersByEmail.get(
                    String(member?.email ?? "").trim().toLowerCase(),
                );
                if (userExist) {
                    member.user_uuid = userExist?.uuid;
                    member.name = `${userExist?.first_name} ${userExist?.last_name}`;
                }
            }

            const videoApiResponse: any = await VideoApiService.callVideoApi(
                "meeting/send-invite",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            if (videoApiResponse?.data?.success == true) {
                let members: any =
                    videoApiResponse?.data?.data?.result?.members;
                let meetingId: string = requestedData?.meetingId;
                let meetingName: string =
                    videoApiResponse?.data?.data?.result?.name;
                let domain: string = req?.domain;
                let description = `You have been invited to join the meeting "${meetingName}".`;
                if (members?.length) {
                    void this.sendMeetingNotification(
                        members,
                        meetingId,
                        meetingName,
                        domain,
                        description,
                        req.company_uuid,
                        {},
                        request,
                    ).catch((error: any) => {
                        console.error("VideoController ~ sendMeetingInvites ~ sendMeetingNotification error:", error);
                    });
                }
            }

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public removeMeeting = async (request: IRequest, response: Response) => {
        try {
            let videoApiResponse: any =
                await VideoController.removeMeeting(request);
            return response.status(200).json(videoApiResponse);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public videoRecordingWebhook = async (
        request: Request,
        response: Response,
    ) => {
        try {
            const requestedData: IVideoRequest = request.body;

            // TODO: Need to check and verify user data is correct or not

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/save-recording",
                "POST",
                requestedData, // Data if it's a POST request
            );

            return response.status(200).json(videoApiResponse.data);
            // return response.status(200).json({status: true, message: 'work in process'});
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public videoRecordingList = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/recording-list",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getMeetingSummary = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/summary",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public endOngoingMeeting = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/end",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public generatePrivateMeetingLink = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/generate-private-link",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getPrivateMeetingLink = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/permanent-link",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getCalendarMeeting = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const queryParams = request.query;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/calendar",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public saveAccessToken = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            let calendarEventPayload: any = {
                ...requestedData,
            };
            if (requestedData?.type === "google") {
                calendarEventPayload.type = "google";
                calendarEventPayload.googleCode = requestedData?.token;
            } else if (requestedData?.type === "outlook") {
                calendarEventPayload.type = "outlook";
                calendarEventPayload.outlookCode = requestedData?.token;
            }
            let calendarServiceResponse =
                await CalendarApiService.callCalendarApi(
                    "calendar/access/token",
                    "POST",
                    calendarEventPayload,
                    req,
                );

            if (calendarServiceResponse?.data?.data?.result) {
                requestedData.token =
                    requestedData?.type === "google"
                        ? calendarServiceResponse?.data?.data?.result
                            ?.googleAccessToken
                        : calendarServiceResponse?.data?.data?.result
                            ?.outlookAccessToken;
            }

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/save-access-token",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getAccessToken = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/get-access-token",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public recordMeeting = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/record",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public hashDecodeUserInfo = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/hash/decode",
                "POST",
                requestedData,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public async ongoingVideoStatus(request: any, response: any) {
        try {
            const requestedData: any = request.body;
            const body = requestedData?.body?.[0];

            if (!body || !body["room"]) {
                return response.status(422).json({
                    success: false,
                    message: "Invalid request: 'room' not found in body",
                });
            }

            const devUrl = process.env.DEV_API_URL;
            const env = process.env.ENVIRONMENT;

            const room = body["room"].slice(
                body["room"].indexOf("(") + 1,
                body["room"].indexOf("@"),
            );
            const prefix = room.split("_")[0];

            if (env === "production") {
                if (prefix === "qa") {
                    const apiResponse: AxiosResponse<any> = await axios.post(
                        `${devUrl}/api/video/get-event`,
                        requestedData,
                        {
                            headers: {
                                Accept: "application/json",
                                "Content-Type": "application/json",
                            },
                            timeout: 10000,
                        },
                    );
                } else if (prefix === "live") {
                    await VideoController.changeOngoingVideoStatus(
                        requestedData,
                    );
                } else {
                }
            } else if (env === "development") {
                await VideoController.changeOngoingVideoStatus(requestedData);
            } else {
            }

            return response.status(200).json({
                status: "ok",
                success: true,
            });
        } catch (error: any) {
            console.error(
                "[ongoingVideoStatus] Error occurred:",
                error?.message,
            );

            return response.status(500).send({
                success: false,
                error: {
                    message: `${error?.message}`,
                },
            });
        }
    }

    public async prosodyEvents(request: any, response: any) {
        try {
            const requestedData: any = request.body;
            const body = requestedData?.body?.[0];
            
            if (!body || !body["room"]) {
                return response.status(422).json({
                    success: false,
                    message: "Invalid request: 'room' not found in body",
                });
            }

            const room = body["room"].slice(
                body["room"].indexOf("(") + 1,
                body["room"].indexOf("@"),
            );
            const prefix = room.split("_")[0];

            await VideoController.changeOngoingVideoStatus(requestedData);

            return response.status(200).json({
                status: "ok",
                success: true,
            });
        } catch (error: any) {
            console.error(
                "[ongoingVideoStatus] Error occurred:",
                error?.message,
            );

            return response.status(500).send({
                success: false,
                error: {
                    message: `${error?.message}`,
                },
            });
        }
    }

    public async saveRecording(request: any, response: any) {
        try {
            const requestedData: any = request.body;

            /**Save webhook payload */
            await Webhook.create({
                response: JSON.stringify(requestedData),
            });
            /**Save webhook payload */

            requestedData.meetingId = requestedData.meetingId?.replace(
                /^(dev_|qa_|live_)/,
                "",
            );

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/save-recording",
                "POST",
                requestedData, // Data if it's a POST request
            );

            return response.status(200).json({
                status: "ok",
                success: true,
            });
        } catch (error: any) {
            console.error(
                "[ongoingVideoStatus] Error occurred:",
                error?.message,
            );

            return response.status(500).send({
                success: false,
                error: {
                    message: `${error?.message}`,
                },
            });
        }
    }

    // public async ongoingVideoStatus(request: any, response: any) {
    //     try {
    //         const requestedData: any = request.body;
    //         const body = requestedData?.body[0];

    //         const devUrl = process.env.DEV_WEBSITE_URL;
    //         const env = process.env.ENVIRONMENT;

    //         const room = body['room'].slice(body['room'].indexOf('(') + 1, body['room'].indexOf('@'));
    //         const prefix = room.split('_')[0];
    //         if (env === 'production') {
    //             if (prefix === 'qa') {
    //                 const apiResponse: AxiosResponse<any> = await axios.post(
    //                     `${devUrl}/api/video/get-event`,
    //                     requestedData,
    //                     {
    //                         headers: {
    //                             Accept: "application/json",
    //                             "Content-Type": "application/json",
    //                         },
    //                         timeout: 10000,
    //                     }
    //                 )
    //             } else if (prefix === 'live') {
    //                 await Webhook.create({
    //                     response: JSON.stringify(requestedData)
    //                 });
    //             }
    //         } else if (env === 'development') {
    //             await Webhook.create({
    //                 response: JSON.stringify(requestedData)
    //             });
    //         }

    //         return response.status(200).json({
    //             status: "ok",
    //             success: true
    //         });

    //     } catch (error: any) {
    //         console.error("Error in ongoingVideoStatus:", error.message);
    //         return response.status(500).send({
    //             success: false,
    //             error: {
    //                 message: `${error?.message}`,
    //             },
    //         });
    //     }
    // }

    // public async ongoingVideoStatus(request: any, response: any) {
    //     try {
    //         const requestedData: any = request.body;

    //         const sendPayloadToWebhook = await Webhook.create({
    //             response: JSON.stringify(requestedData)
    //         });

    //         // const socketApiResponse = await SocketApiService.callSocketApi(
    //         //     "change-video-status", // Socket API endpoint
    //         //     "POST", // HTTP method
    //         //     requestedData
    //         // );


    //         const apiResponse: AxiosResponse<any> = await axios.post(
    //             `${process.env.QA_WEBSITE_URL}/api/video/get-event`,
    //             requestedData,
    //             {
    //                 headers: {
    //                     Accept: "application/json",
    //                     "Content-Type": "application/json",
    //                 },
    //                 timeout: 10000,
    //             }
    //         );


    //         return response.status(200).json({
    //             status: "Testing",
    //             success: true
    //         });
    //     } catch (error: any) {
    //         if (error instanceof VideoApiError) {
    //             return response.status(error.statusCode).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: error?.message,
    //                         service: error?.service
    //                     },
    //                 })
    //             );
    //         } else {
    //             return response.status(500).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: `${error?.message}`,
    //                     },
    //                 })
    //             );
    //         }
    //     }
    // }

    public static async removeMeeting(request: any) {
        const req = request.auth as IAuth;
        const requestedData: any = request.body;
        const queryParams = request.params;
        const videoApiResponse = await VideoApiService.callVideoApi(
            `meeting/${queryParams?.meetingId}`,
            "DELETE",
            requestedData, // Data if it's a POST request
            req,
        );
        let videoPayloadResponse = videoApiResponse?.data?.data?.result ?? null;
        // if (videoPayloadResponse) {
        //     let calendarEventPayload = {
        //         googleAccessToken: videoPayloadResponse?.googleAccessToken,
        //         outlookAccessToken: videoPayloadResponse?.outlookAccessToken,
        //         googleCalendarId: videoPayloadResponse?.googleCalendarId,
        //         googleEventId: videoPayloadResponse?.googleEventId,
        //         outlookCalendarId: videoPayloadResponse?.outlookCalendarId,
        //         outlookEventId: videoPayloadResponse?.outlookEventId,
        //         origin: requestedData?.origin,
        //     };
        //     await CalendarApiService.callCalendarApi(
        //         "calendar/event/delete",
        //         "POST",
        //         calendarEventPayload,
        //         req,
        //     );
        // }

        const controller = new VideoController();
        const deletedMeetingName = videoPayloadResponse?.name ?? videoPayloadResponse?.meetingName ?? "Meeting";
        await controller.sendMeetingNotification(
            videoPayloadResponse?.members,
            queryParams?.meetingId,
            deletedMeetingName,
            req?.domain,
            `The ${deletedMeetingName} meeting has been deleted.`,
            req.company_uuid,
            {
                forceAll: true,
                notificationType: "meeting_delete",
                emailSubject: "Meeting deleted",
                emailBody: "MEETING_DELETE_NOTIFICATION",
            },
            request,
        );

        return true;
    }

    public async sendNotificationTest(request: any) {
        const req = request.auth as IAuth;
        const requestedData: any = request.body;
        const queryParams = request.params;
        const notificationApiResponse =
            await NotificationApiService.callNotificationApi(
                "notification/send",
                "POST",
                requestedData, // Data if it's a POST request
                request.auth.user,
            );

        return true;
    }

    public saveVideoFeedback = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/feedback/save",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public async sendMeetingNotificationLegacy(
        members: any,
        meetingId: string,
        meetingName: string,
        domain: string,
        description: string,
        options?: {
            forceAll?: boolean;
            notificationType?: string;
            emailSubject?: string;
            emailBody?: string;
            emailUseTemplate?: boolean;
        },
        requestContext?: IRequest,
    ) {
        if (members?.length) {
            const filteredMembers = options?.forceAll
                ? members
                : members.filter(
                    (member: any) => member?.invitation_sent !== true,
                );

            const fallbackWebsiteUrl =
                domain && String(domain).trim() !== ""
                    ? String(domain).startsWith("http")
                        ? String(domain)
                        : `https://${String(domain)}`
                    : "";

            for (let member of filteredMembers) {
                const getUser: any = await User.findOne({
                    where: { email: member?.email },
                    attributes: [
                        "first_name",
                        "last_name",
                        "extension",
                        "caller_id",
                        "company_uuid",
                    ],
                });

                const getWebsiteUrl = getUser?.company_uuid
                    ? await CommonHelper.getWebsiteUrl(getUser.company_uuid)
                    : fallbackWebsiteUrl;
                const recipientName =
                    String(member?.name ?? "").trim() ||
                    `${getUser?.first_name ?? ""} ${getUser?.last_name ?? ""}`.trim() ||
                    "there";

                let meetingLink = `${getWebsiteUrl}/video-meet?meetCode=${meetingId}&hash=${member?.hash}`;

                let notificationPayloadData: any = {
                    type: options?.notificationType ?? "meeting_invite",
                    email_notification: {
                        subject: options?.emailSubject ?? "Video meeting link",
                        body: options?.emailBody ?? "MEETING_INVITE_NOTIFICATION",
                        template: options?.emailUseTemplate ?? true,
                        data: {
                            meeting_name: meetingName,
                            meeting_id: meetingId,
                            name: recipientName,
                            url: meetingLink,
                        },
                    },
                    // socket_notification: null,
                    socket_notification: {
                        data: {
                            domain: domain,
                            extension: getUser?.extension,
                            type: options?.notificationType ?? "meeting_invite",
                            meeting_id: meetingId,
                            from: "INTERNAL",
                            didNumber: getUser?.caller_id,
                            time: new Date(),
                            // description: `You have been invited to join the meeting "${meetingName}".`
                            description: description,
                        },
                    },
                    sms_notification: null,
                };

                await SmsController.sendNotification(
                    notificationPayloadData,
                    member?.email,
                    null,
                    requestContext ?? null,
                    getUser?.company_uuid ?? null,
                );
            }
        }
    }

    public async sendMeetingNotification(
        members: any,
        meetingId: string,
        meetingName: string,
        domain: string,
        description: string,
        company_uuid: string,
        options?: {
            forceAll?: boolean;
            notificationType?: string;
            emailSubject?: string;
            emailBody?: string;
            emailUseTemplate?: boolean;
        },
        requestContext?: IRequest,
    ) {
        if (members?.length) {
            const filteredMembers = options?.forceAll
                ? members
                : members.filter(
                    (member: any) => member?.invitation_sent !== true,
                );

            const getWebsiteUrl = await CommonHelper.getWebsiteUrl(company_uuid);
            const memberEmails: string[] = [
                ...new Set<string>(
                    filteredMembers
                        .map((member: any) => String(member?.email ?? "").trim())
                        .filter(Boolean),
                ),
            ];
            const users: any = memberEmails.length
                ? await User.findAll({
                    where: { email: { [Op.in]: memberEmails } },
                    attributes: [
                        "first_name",
                        "last_name",
                        "extension",
                        "caller_id",
                        "company_uuid",
                        "email",
                    ],
                })
                : [];
            const usersByEmail = new Map(
                users.map((user: any) => [
                    String(user?.email ?? "").trim().toLowerCase(),
                    user,
                ]),
            );

            await Promise.allSettled(filteredMembers.map(async (member: any) => {
                const getUser: any = usersByEmail.get(
                    String(member?.email ?? "").trim().toLowerCase(),
                );
                const recipientName = String(member?.name ?? "").trim() || `${getUser?.first_name ?? ""} ${getUser?.last_name ?? ""}`.trim() || "there";
                let meetingLink = `${getWebsiteUrl}/video-meet?meetCode=${meetingId}&hash=${member?.hash}`;

                let notificationPayloadData: any = {
                    type: options?.notificationType ?? "meeting_invite",
                    email_notification: {
                        subject: options?.emailSubject ?? "Video meeting link",
                        body: options?.emailBody ?? "MEETING_INVITE_NOTIFICATION",
                        template: options?.emailUseTemplate ?? true,
                        data: {
                            name: recipientName,
                            meeting_name: meetingName,
                            meeting_id: meetingId,
                            url: meetingLink,
                        },
                    },
                    // socket_notification: null,
                    socket_notification: {
                        data: {
                            domain: domain,
                            extension: getUser?.extension,
                            type: options?.notificationType ?? "meeting_invite",
                            meeting_id: meetingId,
                            from: "INTERNAL",
                            didNumber: getUser?.caller_id,
                            time: new Date(),
                            // description: `You have been invited to join the meeting "${meetingName}".`
                            description: description,
                        },
                    },
                    sms_notification: null,
                };

                await SmsController.sendNotification(
                    notificationPayloadData,
                    member?.email,
                    null,
                    requestContext ?? null,
                    company_uuid ?? null,
                );
            }));
        }
    }

    public meetingSharedVideo = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/shared-video",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            const senderName = [
                requestedData?.senderUserDetail?.firstName,
                requestedData?.senderUserDetail?.lastName,
            ].filter(Boolean).join(" ").trim() || "Someone";
            const sharedVideoPayload = {
                meetingId: requestedData?.meetingId,
                videoRecordingId: requestedData?.videoRecordingId,
            };
            const sharedVideoDescription = `${senderName} has shared a recording with you.`;

            const receiverIds = Array.isArray(requestedData?.recevierId)
                ? requestedData.recevierId.filter(Boolean)
                : [];
            const users: any = receiverIds.length
                ? await User.findAll({
                    attributes: ['email', 'caller_id', 'extension', 'company_uuid'],
                    where: { uuid: { [Op.in]: receiverIds } },
                    include: [
                        {
                            model: Company,
                            as: "company",
                            attributes: ['db_name'],
                            required: true
                        }
                    ]
                })
                : [];

            //
            for (let user of users) {
                const domain = user?.company?.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");
                let notificationPayloadData: any = {
                    type: 'recording_shared',
                    email_notification: null,
                    socket_notification: {
                        data: {
                            domain: domain,
                            extension: user?.extension,
                            type: 'recording_shared',
                            from: 'INTERNAL',
                            didNumber: user?.caller_id,
                            time: new Date(),
                            description: sharedVideoDescription,
                            payload: sharedVideoPayload
                        }
                    },
                    sms_notification: null
                }

                SmsController.sendNotification(notificationPayloadData, user?.email, null, request, user?.company_uuid ?? req?.company_uuid ?? null);
            }
            //

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public meetingSharedVideoList = async (
        request: IRequest,
        response: Response,
    ) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/shared-video-list",
                "GET",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public static async changeOngoingVideoStatus(requestedData: any) {
        /**Save webhook payload */
        await Webhook.create({
            response: JSON.stringify(requestedData),
        });
        /**Save webhook payload */

        /**Call socket-api to manage status  */
        const socketApiResponse = await SocketApiService.callSocketApi(
            "change-video-status", // Socket API endpoint
            "POST", // HTTP method
            requestedData,
        );
        /**Call socket-api to manage status  */

        return socketApiResponse;
    }

    public leaveMeeting = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/leave-meeting",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };
}
