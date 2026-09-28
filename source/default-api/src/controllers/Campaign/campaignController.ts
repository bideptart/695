import { ResponseModel } from "@/base/ResponseModel";
import CommonHelper from "@/helpers/CommonHelper";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Company from "@/models/Company";
import DIDNumber from "@/models/DIDNumber";
import QueueAgentModel from "@/models/QueueAgentModel";
import QueueModel from "@/models/QueueModel";
import QueueTierModel from "@/models/QueueTierModel";
import User from "@/models/User";
import {
    CampaignApiError,
    CampaignApiService,
} from "@/services/CampaignApiService";
import BaseController from "@controllers/BaseController";
import API_RESPONSE from "@/responses/globalResponse";
import { Request, Response } from "express";
import mongoose from "mongoose";
import { literal, Op } from "sequelize";
import { SmsController } from "../SmsController";
import { SocketApiService } from "@/services/SocketApiService";
import { CRMApiService } from "@/services/CRMApiService";

export class CampaignController extends BaseController {
    public campaignUserContextByUuid = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const userUuid = String(request.body?.user_uuid || "").trim();

            if (!userUuid) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "user_uuid is required",
                        },
                    }),
                );
            }

            const userDetail: any = await User.findOne({
                where: {
                    uuid: userUuid,
                },
                attributes: [
                    "uuid",
                    "company_uuid",
                    "role",
                    "first_name",
                    "last_name",
                    "extension",
                    "caller_id",
                ],
                include: [
                    {
                        model: Company,
                        as: "company",
                        attributes: ["db_name"],
                        required: false,
                    },
                ],
            });

            if (!userDetail) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "User not found",
                        },
                    }),
                );
            }

            const connectionTenant = userDetail?.company?.db_name || "";
            const username =
                [userDetail?.first_name, userDetail?.last_name]
                    .filter(Boolean)
                    .join(" ")
                    .trim() || null;
            const domain = connectionTenant
                ? connectionTenant
                    .replace("mcm_", "")
                    .concat(process.env.DOMAIN_SUFFIX ?? "")
                    .replace("@", ".")
                : undefined;

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        user_uuid: String(userDetail?.uuid || ""),
                        company_uuid: String(userDetail?.company_uuid || ""),
                        role: userDetail?.role ?? null,
                        username,
                        extension:
                            userDetail?.extension !== null &&
                                userDetail?.extension !== undefined
                                ? String(userDetail?.extension)
                                : "",
                        callerId: userDetail?.caller_id ?? null,
                        userFromName: username || undefined,
                        domain,
                        connectionTenant,
                    },
                }),
            );
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const { uuid, company_uuid, domain, first_name, last_name, db_name } =
                req;
            let requestBody = request.body;

            const campaignApiResponse: any = await CampaignApiService.callCampaignApi(
                "upsert",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            if (campaignApiResponse?.data?.success) {
                // Case of new campaign

                let notificationDesc: string;

                if (requestBody?.campaignId) {
                    notificationDesc = `The campaign ${requestBody?.name} has been updated by ${first_name} ${last_name}. Campaign activities or settings may now be different.`;
                } else {
                    notificationDesc = `You've been added to the campaign ${requestBody?.name} created by ${first_name} ${last_name}. You can now start participating in campaign activities.`;
                }

                for (const member of requestBody?.members || []) {
                    const notificationPayloadData: any = {
                        type: "new_campaign",
                        email_notification: null,
                        extension: member.extension,
                        db_name: db_name,
                        description: notificationDesc,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: member.extension,
                                type: "new_campaign",
                                from: "INTERNAL",
                                time: new Date(),
                                description: notificationDesc,
                                db_name: db_name,
                            },
                        },
                        push_notification: {
                            service_type: "FIREBASE",
                            data: {
                                user: req,
                                title: "Campaign",
                                body: notificationDesc,
                            },
                        },
                        sms_notification: null,
                    };
                    // await SmsController.sendNotification(notificationPayloadData, member?.email);
                }
            }

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignJoinUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request?.body;

            const campaignApiResponse: any = await CampaignApiService.callCampaignApi(
                "join/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignDelete = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "delete",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public templateCampaignList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "template/list",
                "POST",
                requestBody,
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;
            const message =
                error instanceof Error ? error.message : "Unknown error occurred";
            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public templateCampaignUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "template/upsert",
                "POST",
                requestBody,
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;
            const message =
                error instanceof Error ? error.message : "Unknown error occurred";
            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public templateCampaignDelete = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "template/delete",
                "DELETE",
                requestBody,
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;
            const message =
                error instanceof Error ? error.message : "Unknown error occurred";
            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public templateCampaignDetail = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "template/detail",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public validateAssignedLead = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/validate-assignment",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;
            const message = error instanceof Error ? error.message : "Unknown error occurred";
            const service = error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public changeCampaignState = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "change-state",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    /** Pass-through to the dialer's calling rules for one country (GET). */
    public campaignCallingRules = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const country = String((request.query as any)?.country ?? "").trim().slice(0, 2);
            const apiResponse = await CampaignApiService.callCampaignApi(
                `calling-rules?country=${encodeURIComponent(country)}`,
                "GET",
                undefined,
                req,
            );
            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;
            const message =
                error instanceof Error ? error.message : "Unknown error occurred";
            return response.status(statusCode).json({ success: false, message });
        }
    };

    public campaignDetail = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "detail",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignRandomLeads = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "random-leads",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public campaignMemberBasedList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "member-based",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    // ================================  Campaign (Lead) Function ======================

    public leadList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public addLeadCsvXlsx = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            if (!request?.file) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    }),
                );
            }

            const uploadFile = request.file as any;
            console.info("[campaign/lead/upload] inbound request", {
                hasFile: !!uploadFile,
                fileName: uploadFile?.originalname,
                mimeType: uploadFile?.mimetype,
                size: uploadFile?.size,
                bodyKeys: Object.keys(request.body || {}),
                groupId: request.body?.groupId,
                countryPrefix: request.body?.countryPrefix,
                strictCountryCode: request.body?.strictCountryCode,
            });

            const req = request.auth as IAuth;
            const requestObj: any = { file: request.file, body: request.body };

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/upload",
                "POST",
                requestObj, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public deleteLead = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/delete",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public updateLead = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/update",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public memberBasedCampaign = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "member-based",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public activeCampaignList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "active/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public memberCampaignLeadList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "member-leads",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public retryCallLogList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "retry-call-log",
                "POST",
                requestData, // Data if it's a POST request
                req
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;
        }
    }

    public campaignAnalytics = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "analytics",
                "POST",
                requestData, // Data if it's a POST request
                req
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;
        }
    }

    public contactActivityCallSave = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body || {};
            const rawDomain = String(requestData?.domain ?? "").trim();
            const dbNameFromDomain = rawDomain
                ? rawDomain.startsWith("mcm_")
                    ? rawDomain
                    : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                : rawDomain;

            const accountcode = String(requestData?.accountcode ?? "").trim();
            const dbName = String(requestData?.dbName ?? requestData?.db_name ?? dbNameFromDomain).trim();

            if (!accountcode && !dbName) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }),
                );
            }

            const company = await Company.findOne({
                where: accountcode ? { uuid: accountcode } : { db_name: dbName },
            });
            if (!company) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }),
                );
            }

            requestData.accountcode = accountcode || company?.uuid;

            requestData.db_name = company?.db_name;

            const resolvedCompanyId = String(requestData?.accountcode || company?.uuid || "").trim();
            const connectionTenant = String(company?.db_name || "").trim();
            const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".") : "");
            const normalizedExtension = requestData?.extension !== null && requestData?.extension !== undefined ? String(requestData?.extension).trim() : "";

            let extensionUser: any = null;
            if (normalizedExtension) {
                extensionUser = await User.findOne({
                    where: {
                        extension: normalizedExtension,
                        company_uuid: requestData.accountcode,
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "extension",
                        "role_uuid",
                        "role",
                        "caller_id",
                    ],
                });
            }

            const firstName = String(requestData?.first_name ?? extensionUser?.first_name ?? "").trim();
            const lastName = String(requestData?.last_name ?? extensionUser?.last_name ?? "").trim();
            const username = String(requestData?.username ?? requestData?.userFromName ?? [firstName, lastName].filter(Boolean).join(" ")).trim();

            requestData = {
                ...requestData,
                accountcode: resolvedCompanyId,
                db_name: connectionTenant,
                domain: derivedDomain,
                userDetail: {
                    user_uuid: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    company_uuid: resolvedCompanyId,
                    username,
                    extension: normalizedExtension,
                    role: extensionUser?.role || null,
                    callerId: extensionUser?.caller_id || null,
                    userFromName: username,
                    domain: derivedDomain,
                    connectionTenant,
                },
                user: {
                    userId: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    companyId: resolvedCompanyId,
                    extension: normalizedExtension,
                    first_name: firstName,
                    last_name: lastName,
                    email: extensionUser?.email || "",
                    roleId: extensionUser?.role_uuid ? String(extensionUser.role_uuid) : "",
                    role: extensionUser?.role || "",
                    domain: derivedDomain || "",
                    db_name: connectionTenant,
                },
            };

            let callReceivers: any = [];
            if (requestData?.extension) {
                let getExtensionUser = await User.findOne({ where: { extension: requestData?.extension, company_uuid: requestData?.accountcode } });
                callReceivers.push({
                    user_uuid: getExtensionUser?.uuid,
                    first_name: getExtensionUser?.first_name,
                    last_name: getExtensionUser?.last_name,
                    email: getExtensionUser?.email,
                    extension: getExtensionUser?.extension
                });
                requestData.callReceivers = callReceivers;
            }

            const apiResponse = await CampaignApiService.callCampaignApi(
                "calls/contact-activity",
                "POST",
                requestData, // Data if it's a POST request
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public walletUpdateWebhookLegacy = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body || {};

            const rawDomain = String(requestData?.domain ?? "").trim();
            const dbNameFromDomain = rawDomain
                ? rawDomain.startsWith("mcm_")
                    ? rawDomain
                    : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                : rawDomain;

            const accountcode = String(requestData?.accountcode ?? "").trim();
            const dbName = String(requestData?.dbName ?? requestData?.db_name ?? dbNameFromDomain).trim();

            if (!accountcode && !dbName) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }),
                );
            }

            const company = await Company.findOne({
                where: accountcode ? { uuid: accountcode } : { db_name: dbName },
            });

            if (!company) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }),
                );
            }

            requestData.accountcode = accountcode || company?.uuid;

            requestData.db_name = company?.db_name;

            const resolvedCompanyId = String(requestData?.accountcode || company?.uuid || "").trim();
            const connectionTenant = String(company?.db_name || "").trim();
            const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".") : "");
            const normalizedExtension = requestData?.extension !== null && requestData?.extension !== undefined ? String(requestData?.extension).trim() : "";

            let extensionUser: any = null;
            if (normalizedExtension) {
                extensionUser = await User.findOne({
                    where: {
                        extension: normalizedExtension,
                        company_uuid: requestData.accountcode,
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "extension",
                        "role_uuid",
                        "role",
                        "caller_id",
                    ],
                });
            }

            const firstName = String(requestData?.first_name ?? extensionUser?.first_name ?? "").trim();
            const lastName = String(requestData?.last_name ?? extensionUser?.last_name ?? "").trim();
            const username = String(requestData?.username ?? requestData?.userFromName ?? [firstName, lastName].filter(Boolean).join(" ")).trim();

            requestData = {
                ...requestData,
                accountcode: resolvedCompanyId,
                db_name: connectionTenant,
                domain: derivedDomain,
                userDetail: {
                    user_uuid: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    company_uuid: resolvedCompanyId,
                    username,
                    extension: normalizedExtension,
                    role: extensionUser?.role || null,
                    callerId: extensionUser?.caller_id || null,
                    userFromName: username,
                    domain: derivedDomain,
                    connectionTenant,
                },
                user: {
                    userId: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    companyId: resolvedCompanyId,
                    extension: normalizedExtension,
                    first_name: firstName,
                    last_name: lastName,
                    email: extensionUser?.email || "",
                    roleId: extensionUser?.role_uuid ? String(extensionUser.role_uuid) : "",
                    role: extensionUser?.role || "",
                    domain: derivedDomain || "",
                    db_name: connectionTenant,
                },
            };

            let callReceivers: any = [];
            if (requestData?.extension) {
                let getExtensionUser = await User.findOne({ where: { extension: requestData?.extension, company_uuid: requestData?.accountcode } });
                callReceivers.push({
                    user_uuid: getExtensionUser?.uuid,
                    first_name: getExtensionUser?.first_name,
                    last_name: getExtensionUser?.last_name,
                    email: getExtensionUser?.email,
                    extension: getExtensionUser?.extension
                });
                requestData.callReceivers = callReceivers;
            }

            const apiResponse = await CampaignApiService.callCampaignApi(
                "calls/wallet-update-webhook",
                "POST",
                requestData, // Data if it's a POST request
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public walletUpdateWebhook = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body || {};

            const rawDomain = String(requestData?.domain ?? "").trim();
            const dbNameFromDomain = rawDomain
                ? rawDomain.startsWith("mcm_")
                    ? rawDomain
                    : `mcm_${rawDomain.replace(/\.mycountrymobile\.com$/i, "")}`
                : rawDomain;

            const accountcode = String(requestData?.accountcode ?? "").trim();
            const dbName = String(requestData?.dbName ?? requestData?.db_name ?? dbNameFromDomain).trim();

            if (!accountcode && !dbName) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "accountcode or dbName is required",
                        },
                    }),
                );
            }

            const company = await Company.findOne({
                where: accountcode ? { uuid: accountcode } : { db_name: dbName },
            });

            if (!company) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found",
                        },
                    }),
                );
            }

            requestData.accountcode = accountcode || company?.uuid;

            requestData.db_name = company?.db_name;

            const resolvedCompanyId = String(requestData?.accountcode || company?.uuid || "").trim();
            const connectionTenant = String(company?.db_name || "").trim();
            const derivedDomain = rawDomain || (connectionTenant ? connectionTenant.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".") : "");
            const normalizedExtension = requestData?.extension !== null && requestData?.extension !== undefined ? String(requestData?.extension).trim() : "";

            let extensionUser: any = null;
            if (normalizedExtension) {
                extensionUser = await User.findOne({
                    where: {
                        extension: normalizedExtension,
                        company_uuid: requestData.accountcode,
                    },
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "extension",
                        "role_uuid",
                        "role",
                        "caller_id",
                    ],
                });
            }

            const firstName = String(requestData?.first_name ?? extensionUser?.first_name ?? "").trim();
            const lastName = String(requestData?.last_name ?? extensionUser?.last_name ?? "").trim();
            const username = String(requestData?.username ?? requestData?.userFromName ?? [firstName, lastName].filter(Boolean).join(" ")).trim();

            requestData = {
                ...requestData,
                accountcode: resolvedCompanyId,
                db_name: connectionTenant,
                domain: derivedDomain,
                userDetail: {
                    user_uuid: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    company_uuid: resolvedCompanyId,
                    username,
                    extension: normalizedExtension,
                    role: extensionUser?.role || null,
                    callerId: extensionUser?.caller_id || null,
                    userFromName: username,
                    domain: derivedDomain,
                    connectionTenant,
                },
                user: {
                    userId: extensionUser?.uuid ? String(extensionUser.uuid) : "",
                    companyId: resolvedCompanyId,
                    extension: normalizedExtension,
                    first_name: firstName,
                    last_name: lastName,
                    email: extensionUser?.email || "",
                    roleId: extensionUser?.role_uuid ? String(extensionUser.role_uuid) : "",
                    role: extensionUser?.role || "",
                    domain: derivedDomain || "",
                    db_name: connectionTenant,
                },
            };

            let callReceivers: any = [];
            if (requestData?.extension) {
                let getExtensionUser = await User.findOne({ where: { extension: requestData?.extension, company_uuid: requestData?.accountcode } });
                callReceivers.push({
                    user_uuid: getExtensionUser?.uuid,
                    first_name: getExtensionUser?.first_name,
                    last_name: getExtensionUser?.last_name,
                    email: getExtensionUser?.email,
                    extension: getExtensionUser?.extension
                });
                requestData.callReceivers = callReceivers;
            }

            void CampaignApiService.callCampaignApi(
                "calls/wallet-update-webhook",
                "POST",
                requestData, // Data if it's a POST request
            ).catch((err: unknown) => {
            });

            void CRMApiService.callCRMApi(
                `create-call-log`,
                "POST",
                requestData,
                {
                    company_uuid: requestData?.user?.companyId,
                    uuid: requestData?.user?.userId,
                    first_name: requestData?.user?.first_name,
                    last_name: requestData?.user?.last_name,
                    role: requestData?.user?.role,
                    extension: requestData?.userDetail?.extension,
                    domain: requestData?.userDetail?.domain,
                    caller_id: requestData?.userDetail?.callerId,
                },
            ).catch((err: unknown) => {
            });
        } catch (error: unknown) {
        } finally {
            return response.status(200).json({});
        }
    };

    public callcenterUpdateWebhook = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body || {};

            await SocketApiService.callSocketApi(
                "callcenter-update-webhook",
                "POST",
                requestData,
            );
        } catch (error: unknown) {
        } finally {
            return response.status(200).json({});
        }
    }

    public campaignAvailableDidList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const requestBody: any = request.body || {};
            const page = Math.max(Number(requestBody?.page) || 1, 1);
            const standardLimit = Math.max(Number(requestBody?.limit) || 25, 1);
            const initialLargeLimit = 200;

            let skip = 0;
            let currentLimit = initialLargeLimit;
            if (page > 1) {
                skip = initialLargeLimit + (page - 2) * standardLimit;
                currentLimit = standardLimit;
            }

            const companyId = String(req?.company_uuid || "").trim();
            const allowedSortKeys = new Set(["created_at", "did_number", "did_name"]);
            const requestedSortKey = String(requestBody?.sort?.key || "created_at").trim();
            const sortKey = allowedSortKeys.has(requestedSortKey) ? requestedSortKey : "created_at";
            const sortOrder =
                requestBody?.sort?.desc === true ||
                    String(requestBody?.sort?.desc).toUpperCase() === "DESC"
                    ? "DESC"
                    : "ASC";

            const campaignTypePredicates = [
                literal(
                    `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`,
                ),
                literal(
                    `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`,
                ),
                literal(
                    `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`,
                ),
                literal(
                    `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.business_hours.type')) ELSE NULL END = 'CAMPAIGN'`,
                ),
            ];

            const lockedCampaignDid: any = await DIDNumber.findOne({
                where: {
                    company_uuid: companyId,
                    [Op.or]: campaignTypePredicates,
                },
                order: [["created_at", "ASC"]],
                attributes: [["uuid", "_id"], "uuid", "did_number", "did_name"],
                raw: true,
            });

            if (lockedCampaignDid) {
                return this.sendSuccess(
                    response,
                    API_RESPONSE.SUCCESS,
                    {
                        rows: page === 1 ? [lockedCampaignDid] : [],
                        total: 1,
                        page,
                        limit: page === 1 ? 1 : currentLimit,
                        totalPages: 1,
                    },
                    200,
                );
            }

            const where: any = {
                company_uuid: companyId,
                [Op.and]: [
                    {
                        user_uuid: {
                            [Op.or]: ["", null],
                        },
                    },
                    {
                        forward_call_actions: {
                            [Op.or]: ["", null, "[]"],
                        },
                    },
                ],
            };

            const search = String(requestBody?.search ?? "").trim();
            if (search) {
                const escapedSearch = search.replace(/[\\%_]/g, "\\$&");
                const numericSearch = search.replace(/\D/g, "");
                const searchConditions: any[] = [
                    {
                        did_number: {
                            [Op.like]: `%${escapedSearch}%`,
                        },
                    },
                ];

                if (numericSearch && numericSearch !== search) {
                    searchConditions.push({
                        did_number: {
                            [Op.like]: `%${numericSearch}%`,
                        },
                    });
                }

                where[Op.and].push({
                    [Op.or]: searchConditions,
                });
            }

            const totalCount = await DIDNumber.count({
                where,
            });

            const rows = await DIDNumber.findAll({
                where,
                order: [[sortKey, sortOrder]],
                offset: skip,
                limit: currentLimit,
                attributes: [["uuid", "_id"], "uuid", "did_number", "did_name"],
                raw: true,
            });

            const totalPages =
                totalCount <= initialLargeLimit
                    ? 1
                    : 1 + Math.ceil((totalCount - initialLargeLimit) / standardLimit);

            return this.sendSuccess(
                response,
                API_RESPONSE.SUCCESS,
                {
                    rows,
                    total: totalCount,
                    page,
                    limit: currentLimit,
                    totalPages,
                },
                200,
            );
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                })
            );
        }
    }

    public queuePublicInfo = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "queue/public-info",
                "POST",
                requestData, // Data if it's a POST request
                req
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                })
            );
        }
    }

    // public contactActivityNoteSave = async (
    //     request: IRequest,
    //     response: Response,
    // ): Promise<any> => {
    //     try {
    //         const req = request.auth as IAuth;
    //         let requestBody = request.body;

    //         const apiResponse = await CampaignApiService.callCampaignApi(
    //             "contact/activity-note/save",
    //             "POST",
    //             requestBody, // Data if it's a POST request
    //             req,
    //         );

    //         return response.status(200).json(apiResponse.data);
    //     } catch (error: unknown) {
    //         const statusCode =
    //             error instanceof CampaignApiError ? error.statusCode : 500;

    //         const message =
    //             error instanceof Error ? error.message : "Unknown error occurred";

    //         const service =
    //             error instanceof CampaignApiError ? error.service : undefined;

    //         return response.status(statusCode).send(
    //             new ResponseModel({
    //                 success: false,
    //                 error: {
    //                     message,
    //                     service,
    //                 },
    //             }),
    //         );
    //     }
    // };

    public complianceReport = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const apiResponse = await CampaignApiService.callCampaignApi("compliance/report", "POST", request.body, req);
            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof CampaignApiError ? error.statusCode : 500;
            const message = error instanceof Error ? error.message : "Unknown error occurred";
            const service = error instanceof CampaignApiError ? error.service : undefined;
            return response.status(statusCode).send(new ResponseModel({ success: false, error: { message, service } }));
        }
    };

    // ================================  Call Script Function ======================
    public callScriptUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "call-script/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public callScriptList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "call-script/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public callScriptById = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "call-script/detail",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public callScriptDelete = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "call-script/delete",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    // ================================ Campaign (Disposition) Function ======================

    public dispositionUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "disposition/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public dispositionList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "disposition/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    /* Every /api/campaign/skills/* call, any verb, forwarded as-is to
       campaign-api. */
    public skillsPassthrough = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const endpoint = `skills/${String(request.params[0] ?? "").replace(/^\/+/, "")}`;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                endpoint,
                request.method.toUpperCase(),
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public dispositionDelete = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "disposition/delete",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public addNumberToDnc = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "dnc/add",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public dncList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "dnc/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public removeDnc = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "dnc/remove",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public dncUpload = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            if (!(request as any)?.file) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    }),
                );
            }

            const req = request.auth as IAuth;
            const requestObj: any = {
                file: (request as any).file,
                body: request.body,
            };

            const apiResponse = await CampaignApiService.callCampaignApi(
                "dnc/upload",
                "POST",
                requestObj,
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    // ================================ Campaign (Group) Function ======================

    public leadGroupUpsert = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/group/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public leadGroupList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/group/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public leadGroupById = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/group/detail",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public deleteGroup = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "lead/group/delete",
                "DELETE",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };
    public callStatisticsList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "statistics",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };
    public campaignDropdownList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "dropdown/list",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public memberCallsReport = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestBody = request.body;

            const apiResponse = await CampaignApiService.callCampaignApi(
                "member/call/report",
                "POST",
                requestBody, // Data if it's a POST request
                req,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode =
                error instanceof CampaignApiError ? error.statusCode : 500;

            const message =
                error instanceof Error ? error.message : "Unknown error occurred";

            const service =
                error instanceof CampaignApiError ? error.service : undefined;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        service,
                    },
                }),
            );
        }
    };

    public saveCallNotesDisposition = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let callHistory = request.body;

            const smsApiResponse = await CampaignApiService.callCampaignApi(
                "notes-disposition/save",
                "POST",
                callHistory, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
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

    public callNotesList = async (
        request: IRequest,
        response: Response,
    ): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let callHistory = request.body;

            const smsApiResponse = await CampaignApiService.callCampaignApi(
                "notes/list",
                "POST",
                callHistory, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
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
