import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import { ResponseModel } from "@/base/ResponseModel";
import { IAddContactRequest, IContactActivityListRequest, IContactDetailRequest, IContactDialerPhoneInfoRequest, IContactListRequest, IPhoneInfoRequest, IUpdateContactRequest } from "@/interfaces/IContact";
import { ContactApiError, ContactApiService } from "@/services/ContactApiService";
import CommonHelper from "@/helpers/CommonHelper";
import User from "@/models/User";
import { Op } from "sequelize";
import { IUser } from "@/interfaces/IUser";
import { userPhoneInfo } from "@/validators/ContactValidator";
import { ValidationError } from "joi";
import UserController from "../UserController";
import { ISendVoicemailData } from "@/interfaces/ISmsRequest";
import { CRMApiService } from "@/services/CRMApiService";
import { SmsController } from "../SmsController";
import Company from "@/models/Company";
import { TenantApiService } from "@/services/TenantApiService";
import { SmsApiService } from "@/services/SmsApiService";
import { hasHtmlMarkup, hasUnsafeContactText } from "@/utils/inputSecurity";
const dotenv = require("dotenv");

dotenv.config();

const userMethods = new UserController()

const CONTACT_NAME_PATHS = [
    ["first_name"],
    ["last_name"],
    ["firstName"],
    ["lastName"],
    ["name"],
    ["name", "first"],
    ["name", "last"],
    ["name", "firstName"],
    ["name", "lastName"],
];

const getValueAtPath = (payload: any, path: string[]): unknown =>
    path.reduce((value, key) => value?.[key], payload);

const hasUnsafeContactName = (payload: any): boolean => {
    if (Array.isArray(payload)) {
        return payload.some(hasUnsafeContactName);
    }

    if (!payload || typeof payload !== "object") {
        return false;
    }

    return CONTACT_NAME_PATHS.some((path) => hasHtmlMarkup(getValueAtPath(payload, path))) ||
        Object.values(payload).some((value) => hasUnsafeContactName(value));
};

const hasUnsafeContactInput = (payload: any): boolean => hasUnsafeContactName(payload) || hasUnsafeContactText(payload);

export default class ContactController extends BaseController {
    public contactList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactListRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/list",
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

    public bulkUpsert = async (request: IRequest, response: Response): Promise<any> => {
        try {
            if (hasUnsafeContactInput(request.body)) {
                return response.status(422).json({
                    success: false,
                    message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                });
            }

            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/bulk/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                request?.auth,
            );

            const result = apiResponse?.data?.data?.data || apiResponse.data?.data?.data?.result;

            if (result) {
                // await TenantApiService.callTenantApi(
                //     request.auth?.db_name!,
                //     "update/contact-data", // Tenant API endpoint
                //     "POST",
                //     {
                //         contact_uuid: result._id, phone: result?.contact?.phone, name: `${result?.name?.first || ''} ${result?.name?.last || ''}`
                //     },
                //     request?.auth,
                // );
            }

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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

    public upsert = async (request: IRequest, response: Response): Promise<any> => {
        try {
            if (hasUnsafeContactInput(request.body)) {
                return response.status(422).json({
                    success: false,
                    message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                });
            }

            const crmDetails = await CommonHelper.getCrmDetails(
                request.auth?.company_uuid || null,
                request.auth?.website_uuid || null,
            );
            let requestBody: any = {
                ...request.body,
                crm_details: crmDetails,
            };

            const apiResponse = await ContactApiService.callContactApi(
                "contact/upsert",
                "POST",
                requestBody, // Data if it's a POST request
                request?.auth,
            );

            const result = apiResponse?.data?.data?.data || apiResponse.data?.data?.data?.result;

            if (result) {
                const contactName = `${result?.name?.first || ''} ${result?.name?.last || ''}`.trim();
                const contactData = {
                    contact_uuid: result._id,
                    phone: result?.contact?.phone,
                    name: contactName,
                    deleted: false,
                    type: result?.type,
                };

                void (async () => {
                    try {
                        const syncResults = await Promise.allSettled([
                            TenantApiService.callTenantApi(
                                request.auth?.db_name!,
                                "update/contact-data", // Tenant API endpoint
                                "POST",
                                contactData,
                                request?.auth,
                            ),
                            SmsApiService.callSmsApi(
                                "sms/update-contact-data",
                                "POST",
                                {
                                    to: contactData.phone,
                                    contact_uuid: contactData.contact_uuid,
                                    name: contactData.name,
                                    deleted: contactData.deleted,
                                },
                                request?.auth,
                            ),
                        ]);

                        syncResults.forEach((syncResult, index) => {
                            if (syncResult.status === "rejected") {
                                const service = index === 0 ? "tenant" : "SMS";
                                console.error(`ContactController ~ ${service} contact sync error:`, syncResult.reason);
                            }
                        });
                    } catch (error) {
                        console.error("ContactController ~ contact sync error:", error);
                    }
                })();
            }

            // const contactResponse = await CRMApiService.callCRMApi(
            //     "crm/integrated/create-contact",
            //     "POST",
            //     requestBody, // Data if it's a POST request
            //     req?.user,
            // );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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

    public addAiContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body;
            if (hasUnsafeContactInput(requestData)) {
                return response.status(422).json({
                    success: false,
                    message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                });
            }

            const companyUuid = String(
                requestData?.company_uuid || requestData?.companyUuid || "",
            ).trim();

            if (!companyUuid) {
                return response.status(422).json({ message: `company_uuid is required` });
            }

            const company: any = await Company.findOne({ where: { uuid: companyUuid } });
            if (!company) {
                return response.status(422).json({ message: `Company not found` });
            }

            const domain = company?.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");

            const postedData: any = {
                ...requestData,
                company_uuid: company?.uuid,
                domain: domain,
                db_name: company?.db_name
            };

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/add/ai",
                "POST",
                postedData, // Data if it's a POST request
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

    public updateContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            if (hasUnsafeContactInput(request.body)) {
                return response.status(422).json({
                    success: false,
                    message: "Contact fields cannot contain HTML, SQL, or template expressions.",
                });
            }

            const req = request.auth as IAuth;
            let requestData: IUpdateContactRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/update",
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

    public deleteContact = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            const crmDetails = await CommonHelper.getCrmDetails(
                req?.company_uuid || null,
                req?.website_uuid || null,
            );
            let requestData: any = {
                ...request.body,
                crm_details: crmDetails,
            };

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/delete",
                "DELETE",
                requestData, // Data if it's a POST request
                req,
            );

            const result = contactApiResponse?.data?.data || contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
            if (result && result.deleted_count) {

                for (const user of result?.deleted_users) {
                    try {
                        TenantApiService.callTenantApi(
                            request.auth?.db_name!,
                            "update/contact-data", // Tenant API endpoint
                            "POST",
                            {
                                contact_uuid: user?._id,
                                phone: user?.phone,
                                name: null,
                                deleted: true
                            },
                            request?.auth,
                        );

                        SmsApiService.callSmsApi(
                            "sms/update-contact-data", // SMS API endpoint
                            "POST",
                            {
                                to: user?.phone
                            },
                            request?.auth,
                        );
                    } catch (error) {
                        console.error(" ContactController ~ error:", error)
                    }
                }
            }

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

    public contactDetails = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactDetailRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/detail",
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

    public contactDialerPhoneInfo = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactDialerPhoneInfoRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/dialer-phone-info",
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

    // public contactActivityNoteSave = async (request: IRequest, response: Response): Promise<any> => {
    //     try {
    //         const req = request.auth as IAuth;
    //         let requestData: IContactActivityNoteSaveRequest = request.body;

    //         const contactApiResponse = await ContactApiService.callContactApi(
    //             "contact/activity-note/save",
    //             "POST",
    //             requestData, // Data if it's a POST request
    //             req,
    //         );

    //         return response.status(200).json(contactApiResponse.data);
    //     } catch (error: any) {
    //         if (error instanceof ContactApiError) {
    //             return response.status(error.statusCode).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: error?.message,
    //                     }
    //                 })
    //             );
    //         } else {
    //             return response.status(500).send(
    //                 new ResponseModel({
    //                     success: false,
    //                     error: {
    //                         message: `${error?.message}`,
    //                     }
    //                 })
    //             );
    //         }
    //     }
    // };

    public contactActivityList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactActivityListRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/activity/list",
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

    public contactCampaignActivityList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const req = request.auth as IAuth;
            let requestData: IContactActivityListRequest = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/campaign-activity/list",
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

    public contactActivityCallSave = async (request: any, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body;
            const getUser = await UserController.getContactActivityUserData(requestData);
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

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/activity-call/save",
                "POST",
                requestData, // Data if it's a POST request
                getUser,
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

    public searchContact = async (request: any, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body;

            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/search",
                "POST",
                requestData, // Data if it's a POST request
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

    public contactActivityCallTranscriptionSave = async (request: any, response: Response): Promise<any> => {
        try {
            let requestData: any = request.body;


            const contactApiResponse = await ContactApiService.callContactApi(
                "contact/activity-call-transcription/save",
                "POST",
                requestData // Data if it's a POST request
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

    public phoneInfo = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const { error, value } = userPhoneInfo.validate(request.body) as {
                error: ValidationError;
                value: { ext: string; phone: string };
            };

            if (error) {
                return BaseController.sendErrorStatic(response, error.details[0].message, 422);
            }

            const requestData: IPhoneInfoRequest = value;
            const req = request.auth as IAuth;
            // if (requestData?.ext?.length > 4 && !requestData?.ext.includes('+')) {
            //     requestData.ext = CommonHelper.sanitizePhoneNumber(requestData?.ext);
            // }
            // const contactApiResponse = await ContactApiService.callContactApi(
            //     "contact/find/info",
            //     "POST",
            //     requestData, // Data if it's a POST request
            //     req,
            // ); 

            // if (contactApiResponse?.data?.data?.result != null) {
            //     return response.status(200).json(contactApiResponse.data);
            // }
            // const plainPhone = requestData?.phone?.startsWith('+')
            //     ? requestData.phone.slice(1)
            //     : requestData.phone;

            // const plusPhone = `+${plainPhone}`;

            const result = await User.findOne({
                attributes: [
                    "first_name",
                    "last_name",
                ],
                where: {
                    company_uuid: req?.company_uuid,
                    extension: requestData?.ext
                }
            });

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    },
                }),
            );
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

    public async contactFetch(req: IRequest, res: Response) {
        try {
            // Call the tenant API using the service
            const ContactApiResponse = await ContactApiService.callContactApi(
                "contact/fetch", // Tenant API endpoint
                "GET",
                null, //data
                req?.auth
            );
            return res.status(200).json(ContactApiResponse.data);
        } catch (error) {
            if (error instanceof ContactApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({ message: error.message });
            } else {
                // Handle generic errors
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }

    // public async callNotesBySipCallId(req: IRequest, res: Response) {
    //     try {
    //         let requestData: any = req.body;
    //         // Call the tenant API using the service
    //         const ContactApiResponse = await ContactApiService.callContactApi(
    //             "contact/call-notes", // Tenant API endpoint
    //             "POST",
    //             requestData, //data
    //             req?.auth
    //         );
    //         return res.status(200).json(ContactApiResponse.data);
    //     } catch (error) {
    //         if (error instanceof ContactApiError) {
    //             // Handle tenant API-specific errors
    //             return res.status(error.statusCode).json({ message: error.message });
    //         } else {
    //             // Handle generic errors
    //             return res.status(500).json({ message: "Something went wrong" });
    //         }
    //     }
    // }

    public async getCallNotes(req: IRequest, res: Response) {
        try {
            let requestData: any = req.body;
            // Call the tenant API using the service
            const ContactApiResponse = await ContactApiService.callContactApi(
                "contact/call-notes", // Tenant API endpoint
                "POST",
                requestData, //data
                req?.auth
            );
            return res.status(200).json(ContactApiResponse.data);
        } catch (error) {
            if (error instanceof ContactApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({ message: error.message });
            } else {
                // Handle generic errors
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }



    public groupUpsert = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;
            const apiResponse = await ContactApiService.callContactApi(
                "contact/group/add",
                "POST",
                requestBody, // Data if it's a POST request
                request?.auth,
            );
            return response.status(200).json(apiResponse.data);
        } catch (error: any) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };


    public groupList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/group/list",
                "POST",
                requestBody,
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };

    public groupContactLeadList = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/group/contact-lead/list",
                "POST",
                requestBody,
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };

    public groupDelete = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/group/delete",
                "POST",
                requestBody,
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };

    public sync = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/sync",
                "POST",
                requestBody, // Data if it's a POST request
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };

    public updateTag = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/tag",
                "POST",
                requestBody, // Data if it's a POST request
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };


    public sourceUpdate = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;

            const apiResponse = await ContactApiService.callContactApi(
                "contact/source/update",
                "DELETE",
                requestBody, // Data if it's a POST request
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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

    public contactUpload = async (request: IRequest, response: Response): Promise<any> => {
        try {
            if (!(request as any)?.file) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "File is required. Send form-data with key `file`.",
                        },
                    })
                );
            }


            const requestObj: any = { file: (request as any).file, body: request.body };

            const apiResponse = await ContactApiService.callContactApi(
                "contact/upload",
                "POST",
                requestObj,
                request?.auth,
            );

            return response.status(200).json(apiResponse.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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

    public contactExport = async (request: IRequest, response: Response): Promise<any> => {
        try {
            const apiResponse = await ContactApiService.callContactApi(
                "contact/export",
                "GET",
                request.query,
                request?.auth,
                { responseType: "stream" },
            );

            const format = `${request?.query?.format || "csv"}`.toLowerCase() === "xlsx" ? "xlsx" : "csv";
            const fallbackFileName = `contacts_export.${format}`;
            const rawContentType = apiResponse?.headers?.["content-type"];
            const contentType =
                typeof rawContentType === "string" || typeof rawContentType === "number"
                    ? rawContentType
                    : "application/octet-stream";

            const rawContentDisposition = apiResponse?.headers?.["content-disposition"];
            const contentDisposition =
                typeof rawContentDisposition === "string" || typeof rawContentDisposition === "number"
                    ? rawContentDisposition
                    : `attachment; filename="${fallbackFileName}"`;
            const contentDispositionText = String(contentDisposition);
            const fileNameMatch = contentDispositionText.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
            const safeFileName = fileNameMatch?.[1] ? decodeURIComponent(fileNameMatch[1]) : fallbackFileName;
            const exportTotal = apiResponse?.headers?.["x-export-total"];

            response.setHeader("Content-Type", contentType);
            response.setHeader("Content-Disposition", contentDisposition);
            response.setHeader("X-File-Name", safeFileName);
            response.setHeader("Access-Control-Expose-Headers", "Content-Disposition,Content-Type,X-Export-Total,X-File-Name");
            if (exportTotal !== undefined) {
                response.setHeader("X-Export-Total", String(exportTotal));
            }

            const upstreamStream = apiResponse.data;

            return await new Promise((resolve, reject) => {
                upstreamStream.on("error", (streamError: Error) => {
                    if (!response.headersSent) {
                        reject(streamError);
                        return;
                    }

                    response.destroy(streamError);
                });

                response.on("finish", () => resolve(response));
                upstreamStream.pipe(response);
            });
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;
            const message = error instanceof Error ? error.message : "Unknown error occurred";
            const service = error instanceof ContactApiError ? error : undefined;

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

    public info1 = async (request: IRequest, response: Response): Promise<any> => {
        try {
            let requestBody = request.body;
            let apiResponse
            if (requestBody?.type === "phone") {

                delete requestBody?.type
                delete requestBody?.extension

                apiResponse = await ContactApiService.callContactApi(
                    "contact/info",
                    "POST",
                    requestBody,
                    request?.auth,
                );
            } else {
                apiResponse = await userMethods?.getUserByExtension(request, response)
            }

            return response.status(200).json(apiResponse?.data);
        } catch (error: unknown) {
            const statusCode = error instanceof ContactApiError ? error.statusCode : 500;

            const message = error instanceof Error ? error.message : "Unknown error occurred";

            const service = error instanceof ContactApiError ? error : undefined;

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
    };


}
