import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import { ResponseModel } from "@/base/ResponseModel";
import { CRMAuthEnum, IAuthCrm, ICallLog, ICallWebhookPayload, IContactGET, IDisconnect, IGetBoardID, IGetToken } from "@/interfaces/ICRM";
import { ContactApiError, ContactApiService } from "@/services/ContactApiService";

import { crmApiError, CRMApiService } from "@/services/CRMApiService";
import Company from "@/models/Company";
import User from "@/models/User";
import { TenantApiService } from "@/services/TenantApiService";
import CommonHelper from "@/helpers/CommonHelper";
const dotenv = require("dotenv");

dotenv.config();

export default class CRMController extends BaseController {
    private appendIntegrationDetails = async (payload: any, auth?: IAuth, request?: IRequest): Promise<any> => {
        let requestData = payload && typeof payload === "object" ? payload : {};
        const crmType = String(requestData?.type ?? "").trim().toUpperCase();
        const requestOriginHeader = request?.headers?.origin;
        const requestRefererHeader = request?.headers?.referer;
        const origin = Array.isArray(requestOriginHeader) ? requestOriginHeader[0] : requestOriginHeader;
        const referer = Array.isArray(requestRefererHeader) ? requestRefererHeader[0] : requestRefererHeader;
        let callbackUrl: string | null = null;

        try {
            if (origin) {
                const parsedOrigin = new URL(origin);
                callbackUrl = `${parsedOrigin.protocol}//${parsedOrigin.host}/integration`;
            } else if (referer) {
                const parsedReferer = new URL(referer);
                callbackUrl = `${parsedReferer.protocol}//${parsedReferer.host}/integration`;
            }
        } catch (error) {
            callbackUrl = null;
        }

        const companyUuid = String(auth?.company_uuid ?? requestData?.company_uuid ?? "").trim();
        const websiteUuid = String(auth?.website_uuid ?? requestData?.website_uuid ?? "").trim();

        if (!companyUuid && !websiteUuid) {
            return {
                ...requestData,
                callback_url: requestData?.callback_url ?? callbackUrl,
            };
        }

        if (crmType === CRMAuthEnum.MS_TEAMS) {
            const crmDetails = await CommonHelper.getAzureDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                azure_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.ZOHO) {
            const crmDetails = await CommonHelper.getZohoDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                zoho_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.HUBSPOT) {
            const crmDetails = await CommonHelper.getHubspotDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                hubspot_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.MONDAY) {
            const crmDetails = await CommonHelper.getMondayDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                monday_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.PIPEDRIVE) {
            const crmDetails = await CommonHelper.getPipedriveDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                pipedrive_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.ZENDESK) {
            const crmDetails = await CommonHelper.getZenddeskDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                zenddesk_details: crmDetails,
            };
        }

        if (crmType === CRMAuthEnum.SALESFORCE) {
            const crmDetails = await CommonHelper.getSalesforceDetails(companyUuid || null, websiteUuid || null);

            requestData =  {
                ...requestData,
                salesforce_details: crmDetails,
            };
        }

        const response = {
            ...requestData,
            callback_url: requestData?.callback_url ?? callbackUrl,
        }

        return response;
    };

    private appendWebhookIntegrationDetails = async (
        payload: any,
        crmType: CRMAuthEnum,
        auth?: IAuth,
        request?: IRequest,
    ): Promise<any> => {
        const requestData = Array.isArray(payload)
            ? {
                events: payload,
                type: crmType,
            }
            : {
                ...(payload && typeof payload === "object" ? payload : {}),
                type: payload?.type ?? crmType,
            };

        return this.appendIntegrationDetails(requestData, auth, request);
    };

    public auth = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const rawType = request.query.type;
            if (typeof rawType !== "string") {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    })
                );
            }

            const normalizedType = rawType.toUpperCase();
            const validTypes = Object.values(CRMAuthEnum);
            const isCRMAuthType = (value: string): value is CRMAuthEnum =>
                validTypes.includes(value as CRMAuthEnum);

            if (!isCRMAuthType(normalizedType)) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    })
                );
            }

            const requestData: IAuthCrm = await this.appendIntegrationDetails(
                { type: normalizedType },
                req,
                request,
            );

            const crmIdentifier = requestData.type.toLowerCase()
            const contactApiResponse = await CRMApiService.callCRMApi(
                `${crmIdentifier}/auth`,
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getToken = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const rawType = request.body.type;
            if (typeof rawType !== "string") {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    })
                );
            }

            const normalizedType = rawType.toUpperCase();
            const validTypes = Object.values(CRMAuthEnum);
            const isCRMAuthType = (value: string): value is CRMAuthEnum => validTypes.includes(value as CRMAuthEnum);

            if (!isCRMAuthType(normalizedType)) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    })
                );
            }

            const crmIdentifier = requestData.type.toLowerCase()
            const url = `${crmIdentifier}/get-token`;
            requestData = await this.appendIntegrationDetails(requestData, req, request);


            const contactApiResponse = await CRMApiService.callCRMApi(
                url,
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public isConnected = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;
            requestData = await this.appendIntegrationDetails(requestData, req, request);

            const contactApiResponse = await CRMApiService.callCRMApi(
                "is-connected",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public disconnect = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IDisconnect = request.body;
            const rawType = request.body.type;
            if (typeof rawType !== "string") {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required query parameter: type",
                        }
                    })
                );
            }

            const normalizedType = rawType.toUpperCase();
            const validTypes = Object.values(CRMAuthEnum);
            const isCRMAuthType = (value: string): value is CRMAuthEnum => validTypes.includes(value as CRMAuthEnum);

            if (!isCRMAuthType(normalizedType)) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Invalid type. Allowed values: ${validTypes.join(", ")}`,
                        }
                    })
                );
            }

            const crmIdentifier = requestData.type.toLowerCase()
            requestData = await this.appendIntegrationDetails(requestData, req, request);
            const contactApiResponse = await CRMApiService.callCRMApi(
                `${crmIdentifier}/disconnect`,
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getTokenZoho = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "zoho/callback",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getTokenPipedrive = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "pipedrive/get-token",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public createCallLogsPipedrive = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "pipedrive/create-call-log",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public createContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/create-contact",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/create-contact",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public hubspotWebhook = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.HUBSPOT, req, request);

            const crmApiResponse = await CRMApiService.callCRMApi(
                "hubspot/webhook",
                "POST",
                requestData,
                req,
            );

            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                console.error("CRMController ~ webhookMsTeamPost ~ CRM API failed, skipping contact webhook");
                return;
            }
            
            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;
            const hubspotResults = Array.isArray(result?.results) && result.results.length
                ? result.results
                : [result];

            for (const hubspotResult of hubspotResults) {
                if (hubspotResult?.settings && hubspotResult?.settings?.contacts2WaySync) {

                    const company = await Company.findOne({
                        where: {
                            uuid: hubspotResult?.hubspotAccount?.companyId || hubspotResult?.account?.companyId
                        }
                    });

                    if (!company) {
                        console.error("CRMController ~ hubspotWebhook ~ Company not found");
                        continue;
                    }

                    const hubspotUserId = hubspotResult?.hubspotAccount?.userId || hubspotResult?.account?.userId;
                    const userWhere: any = { company_uuid: company?.uuid };
                    if (hubspotUserId) {
                        userWhere.uuid = hubspotUserId;
                    }

                    const userDetails: any = await User.findOne({
                        where: userWhere,
                        attributes: ["caller_id", "extension", "role"],
                    });

                    const payload = {
                        ...hubspotResult,
                        db_name: company?.db_name || null,
                    };

                    let domain: string =
                        (company?.db_name ?? "").replace("mcm_", "") +
                        ".mycountrymobile.com";

                    const contactApiResponse = await ContactApiService.callContactApi(
                        "hubspot/contact/webhook",
                        "POST",
                        payload,
                        { company_uuid: company?.uuid, db_name: company?.db_name, uuid: hubspotUserId, domain }
                    );

                    const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
                    
                    const isDeleted =
                        hubspotResult?.subscriptionType === "contact.deletion" ||
                        hubspotResult?.event?.subscriptionType === "contact.deletion" ||
                        hubspotResult?.event?.changeFlag === "DELETED" ||
                        hubspotResult?.events?.some((event: any) =>
                            event?.subscriptionType === "contact.deletion" ||
                            event?.changeFlag === "DELETED"
                        );

                    if (contactResult) {
                        await TenantApiService.callTenantApi(
                            company?.db_name!,
                            "update/contact-data", // Tenant API endpoint
                            "POST",
                            {
                                contact_uuid: contactResult._id,
                                phone: contactResult?.contact?.phone,
                                name: `${contactResult?.name?.first || ''} ${contactResult?.name?.last || ''}`,
                                deleted: Boolean(isDeleted)
                            },
                            {
                                company_uuid: company?.uuid,
                                db_name: company?.db_name,
                                uuid: hubspotUserId,
                                domain,
                                caller_id: userDetails?.caller_id,
                                extension: userDetails?.extension,
                                role: userDetails?.role,
                            },
                        );
                    }
                }
            }
        } catch (error: any) {
            console.error("CRMController ~ hubspotWebhook ~ error:", error);
        } finally {
            return response.status(200).json({ success: true });
        }
    };

    public salesforceWebhook = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.SALESFORCE, req, request);

            const crmApiResponse = await CRMApiService.callCRMApi(
                "salesforce/webhook",
                "POST",
                requestData,
                req,
            );

            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                return response.status(422).json({
                    success: false,
                    message: "CRM API failed, skipping contact webhook",
                });
            }
            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

            if (result?.settings && result?.settings?.contacts2WaySync) {
                const company = await Company.findOne({
                    where: {
                        uuid: result?.account?.companyId
                    }
                });

                if (!company) {
                    return response.status(404).json({
                        success: false,
                        message: "Company not found",
                    });
                }

                const accountUserId = result?.account?.userId;
                const userDetails: any = accountUserId
                    ? await User.findOne({
                        where: { uuid: accountUserId, company_uuid: company?.uuid },
                        attributes: ["caller_id", "extension", "role"],
                    })
                    : null;

                const payload = {
                    ...result,
                    db_name: company?.db_name || null,
                };
                let domain: string =
                    (company?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";

                const contactApiResponse = await ContactApiService.callContactApi(
                    "salesforce/contact/webhook",
                    "POST",
                    payload,
                    {
                        company_uuid: company?.uuid,
                        db_name: company?.db_name,
                        uuid: accountUserId,
                        domain,
                    }
                );

                const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
                if (contactResult) {
                    void TenantApiService.callTenantApi(
                        company?.db_name!,
                        "update/contact-data", // Tenant API endpoint
                        "POST",
                        {
                            contact_uuid: contactResult._id, 
                            phone: contactResult?.contact?.phone, 
                            name: `${contactResult?.name?.first || ''} ${result?.name?.last || ''}`,
                            deleted: false
                        },
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails?.caller_id,
                            extension: userDetails?.extension,
                            role: userDetails?.role,
                        }
                    ).catch((error: any) => {
                        console.error("CRMController ~ salesforceWebhook ~ TenantApiService.callTenantApi error:", error);
                    });
                }
            }
        } catch (error: any) {
            console.error("CRMController ~ salesforceWebhook ~ error:", error);
        } finally {
            return response.status(200).json({ success: true });
        }
    };

    public webhookPipeDrive = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;

            void (async () => {
                requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.PIPEDRIVE, req, request);

                const crmApiResponse = await CRMApiService.callCRMApi(
                    "pipedrive/webhook",
                    "POST",
                    requestData,
                    req,
                );

                if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                    console.error("CRMController ~ webhookPipeDrive ~ error:", "CRM API failed, skipping contact webhook");
                    return;
                }

                const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

                if (result?.settings && result?.settings?.contacts2WaySync) {
                    const company = await Company.findOne({
                        where: {
                            uuid: result?.account?.companyId
                        }
                    });

                    if (!company) {
                        console.error("CRMController ~ webhookPipeDrive ~ error:", "Company not found");
                        return;
                    }
                    const accountUserId = result?.account?.userId;
                    const userDetails: any = accountUserId
                        ? await User.findOne({
                            where: { uuid: accountUserId, company_uuid: company?.uuid },
                            attributes: ["caller_id", "extension", "role"],
                        })
                        : null;

                    const payload = {
                        ...result,
                        db_name: company?.db_name || null,
                    };
                    let domain: string =
                        (company?.db_name ?? "").replace("mcm_", "") +
                        ".mycountrymobile.com";

                    const contactApiResponse = await ContactApiService.callContactApi(
                        "pipedrive/contact/webhook",
                        "POST",
                        payload,
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                        }
                    );

                    const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
                    if (contactResult) {
                        void TenantApiService.callTenantApi(
                            company?.db_name!,
                            "update/contact-data", // Tenant API endpoint
                            "POST",
                            {
                                contact_uuid: contactResult._id, 
                                phone: contactResult?.contact?.phone, 
                                name: `${contactResult?.name?.first || ''} ${result?.name?.last || ''}`,
                                deleted: false
                            },
                            {
                                company_uuid: company?.uuid,
                                db_name: company?.db_name,
                                uuid: accountUserId,
                                domain,
                                caller_id: userDetails?.caller_id,
                                extension: userDetails?.extension,
                                role: userDetails?.role,
                            }
                        ).catch((error: any) => {
                            console.error("CRMController ~ webhookPipeDrive ~ TenantApiService.callTenantApi error:", error);
                        });
                    }     
                }
            })().catch((error: any) => {
                console.error("CRMController ~ webhookPipeDrive ~ async processing error:", error);
            });

            return response.sendStatus(204);
        } catch (error: any) {
            console.error("CRMController ~ webhookPipeDrive ~ error:", error);
            console.error("CRMController ~ webhookPipeDrive ~ response:", {
                statusCode: 204,
            });
            return response.sendStatus(204);
        }
    };
    
    public webhookZOHO = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.ZOHO, req, request);
            const crmApiResponse = await CRMApiService.callCRMApi(
                "zoho/webhook",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );
            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                return response.status(422).json({
                    success: false,
                    message: "CRM API failed, skipping contact webhook",
                });
            }

            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

            if (result?.settings && result?.settings?.contacts2WaySync) {
                const company = await Company.findOne({
                    where: {
                        uuid: result?.account?.companyId
                    }
                });

                if (!company) {
                    return response.status(404).json({
                        success: false,
                        message: "Company not found",
                    });
                }
                const accountUserId = result?.account?.userId;
                const userDetails: any = accountUserId
                    ? await User.findOne({
                        where: { uuid: accountUserId, company_uuid: company?.uuid },
                        attributes: ["caller_id", "extension", "role"],
                    })
                    : null;

                const payload = {
                    ...result,
                    db_name: company?.db_name || null,
                };
                let domain: string =
                    (company?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";

                const contactApiResponse = await ContactApiService.callContactApi(
                    "zoho/contact/webhook",
                    "POST",
                    payload,
                    {
                        company_uuid: company?.uuid,
                        db_name: company?.db_name,
                        uuid: accountUserId,
                        domain,
                    }
                );
                const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
                
                if (contactResult) {
                    await TenantApiService.callTenantApi(
                        company?.db_name!,
                        "update/contact-data", // Tenant API endpoint
                        "POST",
                        {
                            contact_uuid: contactResult._id,
                            phone: contactResult?.contact?.phone,
                            name: `${contactResult?.name?.first || ''} ${contactResult?.name?.last || ''}`,
                            deleted: false
                        },
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails?.caller_id,
                            extension: userDetails?.extension,
                            role: userDetails?.role,
                        },
                    );
                }
            }
        } catch (error: any) {
            console.error("CRMController ~ webhookZOHO ~ error:", error);
        } finally {
            return response.status(200).json({ success: true });
        }
    };

    public webhookMonday = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.MONDAY, req, request);

            const crmApiResponse = await CRMApiService.callCRMApi(
                "monday/webhook",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );
            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                return response.status(422).json({
                    success: false,
                    message: "CRM API failed, skipping contact webhook",
                });
            }

            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

            if (result?.settings && result?.settings?.contacts2WaySync) {
                const company = await Company.findOne({
                    where: {
                        uuid: result?.account?.companyId
                    }
                });

                if (!company) {
                    return response.status(404).json({
                        success: false,
                        message: "Company not found",
                    });
                }
                const accountUserId = result?.account?.userId;
                const userDetails: any = accountUserId
                    ? await User.findOne({
                        where: { uuid: accountUserId, company_uuid: company?.uuid },
                        attributes: ["caller_id", "extension", "role"],
                    })
                    : null;

                const payload = {
                    ...result,
                    db_name: company?.db_name || null,
                };
                let domain: string =
                    (company?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";

                const contactApiResponse = await ContactApiService.callContactApi(
                    "monday/contact/webhook",
                    "POST",
                    payload,
                    {
                        company_uuid: company?.uuid,
                        db_name: company?.db_name,
                        uuid: accountUserId,
                        domain,
                    }
                );
                const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;

                if (contactResult) {
                    await TenantApiService.callTenantApi(
                        company?.db_name!,
                        "update/contact-data", // Tenant API endpoint
                        "POST",
                        {
                            contact_uuid: contactResult._id,
                            phone: contactResult?.contact?.phone,
                            name: `${contactResult?.name?.first || ''} ${contactResult?.name?.last || ''}`,
                            deleted: false
                        },
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails?.caller_id,
                            extension: userDetails?.extension,
                            role: userDetails?.role,
                        },
                    );
                }
            }
        } catch (error: any) {
            console.error("CRMController ~ webhookMonday ~ error:", error);
        } finally {
            return response.status(200).json({ success: true });
        }
    };

    public webhookZenddesk = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.body;
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.ZENDESK, req, request);

            const crmApiResponse = await CRMApiService.callCRMApi(
                "zendesk/webhook",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                return response.status(422).json({
                    success: false,
                    message: "CRM API failed, skipping contact webhook",
                });
            }

            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

            if (result?.settings && result?.settings?.contacts2WaySync) {
                const company = await Company.findOne({
                    where: {
                        uuid: result?.account?.companyId
                    }
                });

                if (!company) {
                    return response.status(404).json({
                        success: false,
                        message: "Company not found",
                    });
                }
                const accountUserId = result?.account?.userId;
                const userDetails: any = accountUserId
                    ? await User.findOne({
                        where: { uuid: accountUserId, company_uuid: company?.uuid },
                        attributes: ["caller_id", "extension", "role"],
                    })
                    : null;

                const payload = {
                    ...result,
                    db_name: company?.db_name || null,
                };
                let domain: string =
                    (company?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";

                const contactApiResponse = await ContactApiService.callContactApi(
                    "zenddesk/contact/webhook",
                    "POST",
                    payload,
                    {
                        company_uuid: company?.uuid,
                        db_name: company?.db_name,
                        uuid: accountUserId,
                        domain,
                    }
                );
                const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;

                if (contactResult) {
                    await TenantApiService.callTenantApi(
                        company?.db_name!,
                        "update/contact-data", // Tenant API endpoint
                        "POST",
                        {
                            contact_uuid: contactResult._id,
                            phone: contactResult?.contact?.phone,
                            name: `${contactResult?.name?.first || ''} ${contactResult?.name?.last || ''}`,
                            deleted: false
                        },
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails?.caller_id,
                            extension: userDetails?.extension,
                            role: userDetails?.role,
                        },
                    );
                }
            }
        } catch (error: any) {
            console.error("CRMController ~ webhookMonday ~ error:", error);
        } finally {
            return response.status(200).json({ success: true });
        }
    };

    public webhookMsTeams = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;

            // const contactApiResponse = await CRMApiService.callCRMApi(
            //     "ms_teams/webhook",
            //     "POST",
            //     requestData, // Data if it's a POST request
            //     req,
            // );
            requestData = {
                validationToken: Array.isArray(requestData.validationToken) ? requestData.validationToken[0] : requestData.validationToken
            }
            requestData = await this.appendWebhookIntegrationDetails(requestData, CRMAuthEnum.MS_TEAMS, req, request);


            const contactApiResponse = await CRMApiService.callCRMApi(
                "ms_teams/outlook/webhook",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );
            response.set("Content-Type", "text/plain");


            return response.status(202).send(contactApiResponse?.data?.data?.result);
        } catch (error: any) {
            console.error("CRMController ~ webhookMsTeams ~ error:", error);
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        } finally {
            response.set("Content-Type", "text/plain");
            return response.status(202).send({});
        }
    };

    public webhookMsTeamPost = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            let requestBody: any = request.body;

            requestData = {
                validationToken: Array.isArray(requestData.validationToken) ? requestData.validationToken[0] : requestData.validationToken
            }
            requestBody = await this.appendWebhookIntegrationDetails(requestBody, CRMAuthEnum.MS_TEAMS, req, request);

            const crmApiResponse = await CRMApiService.callCRMApi(
                "ms_teams/outlook/webhook",
                "POST",
                requestBody, // Data if it's a POST request
                req,
                requestData
            );

            if (!crmApiResponse || !crmApiResponse.status || !crmApiResponse.data) {
                console.error("CRMController ~ webhookMsTeamPost ~ error:", "CRM API failed, skipping contact webhook");
            }

            const result = crmApiResponse.data?.data?.result || crmApiResponse.data?.data?.data?.result;

            if (result?.settings && result?.settings?.contacts2WaySync) {
                const company = await Company.findOne({
                    where: {
                        uuid: result?.account?.companyId
                    }
                });

                if (!company) {
                    console.error("CRMController ~ webhookMsTeamPost ~ error:", "Company not found");
                    return;
                }
                const accountUserId = result?.account?.userId;
                const userDetails: any = accountUserId
                    ? await User.findOne({
                        where: { uuid: accountUserId, company_uuid: company?.uuid },
                        attributes: ["caller_id", "extension", "role"],
                    })
                    : null;
                 
                const payload = {
                    ...result,
                    db_name: company?.db_name || null,
                };
                let domain: string =
                    (company?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";

                const contactApiResponse = await ContactApiService.callContactApi(
                    "ms_teams/contact/webhook",
                    "POST",
                    payload,
                    {
                        company_uuid: company?.uuid,
                        db_name: company?.db_name,
                        uuid: accountUserId,
                        domain,
                    }
                );
                const contactResult = contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;

                /* update call history */
                if (contactResult) {
                    await TenantApiService.callTenantApi(
                        company?.db_name!,
                        "update/contact-data", // Tenant API endpoint
                        "POST",
                        {
                            contact_uuid: contactResult?._id, 
                            phone: `+${result?.contact?.mobilePhone}`, 
                            name: `${result?.contact?.displayName || ''} ${result?.name?.last || ''}`,
                            deleted: false
                        },
                        {
                            company_uuid: company?.uuid,
                            db_name: company?.db_name,
                            uuid: accountUserId,
                            domain,
                            caller_id: userDetails?.caller_id,
                            extension: userDetails?.extension,
                            role: userDetails?.role,
                        }
                    );
                }   
            } 
        } catch (error: any) {
            console.error("CRMController ~ webhookMsTeamPost ~ error:", error)   
        } finally{
            response.set("Content-Type", "text/plain");
            return response.status(202).send({});
        }
    };

    public contactInfo = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/contact-info",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public logCall = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/log-call",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public dialerConfiguration = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/dialer-configuration",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public searchContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactGET = request.params.objectId ? request.params as unknown as IContactGET : request.query as unknown as IContactGET;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/search-contact/",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error} || ${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public searchContactByObjectId = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactGET = request.params.objectId ? request.params as unknown as IContactGET : request.query as unknown as IContactGET;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "hubspot/search-contact/" + requestData.objectId,
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error} || ${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public createCallLogLegacy = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: ICallWebhookPayload = request.body;

            if (!requestData.sourceCrm.trim()) {
                return;
            }

            const source = (requestData.sourceCrm).toLowerCase()
            const uriToCreateCallLog = `${source}/create-call-log`


            const contactApiResponse = await CRMApiService.callCRMApi(
                uriToCreateCallLog,
                "POST",
                requestData, // Data if it's a POST request
                {
                    company_uuid: requestData?.user?.companyId,
                    uuid: requestData?.user?.userId,
                    first_name: requestData?.user?.first_name,
                    last_name: requestData?.user?.last_name,
                    role: requestData?.user?.role,
                    extension: requestData?.userDetail?.extension,
                    domain: requestData?.userDetail?.domain,
                    caller_id: requestData?.userDetail?.callerId
                }
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            console.error("CRMController ~ createCallLogs ~ error:", error)
            // if (error instanceof ContactApiError) {
            //     return response.status(error.statusCode).send(
            //         new ResponseModel({
            //             success: false,
            //             error: {
            //                 message: error?.message,
            //             }
            //         })
            //     );
            // } else {
            //     return response.status(500).send(
            //         new ResponseModel({
            //             success: false,
            //             error: {
            //                 message: `${error}`,
            //             }
            //         })
            //     );
            // }
        }
    };

    public createCallLog = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: ICallWebhookPayload = request.body;

            if (!requestData.sourceCrm.trim()) {
                return;
            }

            const source = (requestData.sourceCrm).toLowerCase()
            const uriToCreateCallLog = `${source}/create-call-log`


            await CRMApiService.callCRMApi(
                uriToCreateCallLog,
                "POST",
                requestData, // Data if it's a POST request
                {
                    company_uuid: requestData?.user?.companyId,
                    uuid: requestData?.user?.userId,
                    first_name: requestData?.user?.first_name,
                    last_name: requestData?.user?.last_name,
                    role: requestData?.user?.role,
                    extension: requestData?.userDetail?.extension,
                    domain: requestData?.userDetail?.domain,
                    caller_id: requestData?.userDetail?.callerId
                }
            );
        } catch (error: any) {
            console.error("CRMController ~ createCallLogs ~ error:", error)
        } finally {
            return response.status(200).json({});
        }
    };

    public createContactZoho = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "zoho/create-contact",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public createContactMonday = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "monday/create-contact",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public fetchMondayContacts = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const requestData = request.query as unknown as IGetBoardID;
            if (!requestData.board_id) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Missing required parameter: board_id",
                        }
                    })
                );
            }

            const contactApiResponse = await CRMApiService.callCRMApi(
                "monday/get-contacts",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getContactZoho = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IGetToken = request.body;

            const contactApiResponse = await CRMApiService.callCRMApi(
                "zoho/create-contact",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public crmSettings = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;

            let requestData: any = request.body;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "settings",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public crmSettingsGet = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;

            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "get-settings",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public crmSettingsAllGet = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;

            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "get-settings-all",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public callback = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "callback",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getAllTokens = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "get-all-tokens",
                "POST",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getCRMLogs = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "crm/logs",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );
            return response.send(`${contactApiResponse.data}`);

        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public deleteCRMLogs = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "crm/logs/delete",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };

    public getTokenMonday = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: any = request.query;
            const contactApiResponse = await CRMApiService.callCRMApi(
                "monday/get-token",
                "GET",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(contactApiResponse.data);
        } catch (error: any) {
            if (error instanceof ContactApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        }
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        }
                    })
                );
            }
        }
    };
}
