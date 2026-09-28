import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Company from "@/models/Company";
import { executeTenant } from "@/helpers/tenantHelper";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { MediaApiError, MediaApiService } from "@/services/MediaApiService";
import { IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest, IvrVoiceBase64UploadRequest, IvrVoiceSynthesisRequest, IvrVoicesListRequest, UpdateIvrFilesRequest } from "@/interfaces/IvrFilesRequest";
import { IvrDeleteRequest, IvrInfoRequest, IvrListRequest, IvrRequest } from "@/interfaces/IvrRequest";
import { CallAnalyticsRequest, CallListRequest, ICallQueueListRequest, ICallQueueRequest, ICallVolumeRequest, InboundCallRequest, IReportAgentRequest } from "@/interfaces/CallListRequest";
import { IRequestTenant } from "@/interfaces/IRequestBody";
import { IContact } from "@/interfaces/IContact";
import DidController from "../DID/DidController";
import DIDNumber from "@/models/DIDNumber";
import User from "@/models/User";
import Role from "@/models/Role";
import RoleFeature from "@/models/RoleFeature";
import CustomRole from "@/models/CustomRole";
import Site from "@/models/Site";
import { sequelize } from "@/config/database";
import { getString } from "@/utils/request";
import { Op, Sequelize } from "sequelize";
import path from "path";
import fs from "fs";
import { randomUUID } from "crypto";
import { sleep } from "@/utils/commonUtils";
import QueueModel from "@/models/QueueModel";
import QueueAgentModel from "@/models/QueueAgentModel";
import AzureTtsVoice from "@/models/AzureTtsVoice";
import axios from "axios";
import { synthesizeAzureTtsSpeech } from "@/helpers/azureTtsHelper";
import { hasHtmlMarkup, hasUnsafeContactText } from "@/utils/inputSecurity";

export default class TenantController extends BaseController {
    private async appendCallDisplayNames(tenantApiResponse: any, company_uuid: string) {
        const dataRows = tenantApiResponse.data?.data?.result?.rows;

        if (!Array.isArray(dataRows) || !dataRows.length) {
            return;
        }

        const normalizeExtension = (value: any) => String(value ?? "").replace(/\D/g, "").trim();
        const extensions = [
            ...new Set(
                dataRows
                    .flatMap((row: any) => [row?.extension, row?.display_caller_number, row?.destination_number, row?.caller_id_number])
                    .map((value: any) => normalizeExtension(value))
                    .filter(Boolean),
            ),
        ];

        const users = extensions.length ? await User.findAll({
            where: {
                company_uuid,
                extension: { [Op.in]: extensions },
            },
            attributes: ["first_name", "last_name", "extension"],
            raw: true,
        }) : [];

        const extensionUserMap = new Map<string, string>();
        users.forEach((user: any) => {
            const extensionKey = normalizeExtension(user?.extension);
            const displayName = `${user?.first_name || ""} ${user?.last_name || ""}`.trim();

            if (extensionKey) extensionUserMap.set(extensionKey, displayName);
        });

        tenantApiResponse.data.data.result.rows = dataRows.map((row: any) => ({
            ...row,
            from_display_name: extensionUserMap.get(normalizeExtension(row?.extension)) || "",
            caller_id_display_name: extensionUserMap.get(normalizeExtension(row?.caller_id_number)) || "",
            to_display_name:
                extensionUserMap.get(normalizeExtension(row?.display_caller_number)) ||
                extensionUserMap.get(normalizeExtension(row?.destination_number)) ||
                "",
        }));
    }

    public async fetchApi(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        // const { action } = req.params;
        const action = getString(req.params.action);

        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });

        const db_name: string = model?.db_name ?? "";

        const tenantResponse = await executeTenant({
            action
        }, {
            ...req.body,
            uuid
        }, db_name);
        res.send(tenantResponse);
    }

    public callHistory = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-history", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public localCallList = async (req: IRequest, response: Response) => {
        const { company_uuid, uuid } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: CallListRequest = req.body;

        const getUserPlan = await Company.findOne({
            where: {
                uuid: company_uuid
            },
            attributes: ['plan_uuid']
        });

        // let userDetail: any = await User.findOne({
        //     where: {
        //         uuid: req?.auth?.uuid
        //     },
        //     attributes: ['first_name', 'last_name', 'role_uuid'],
        //     include: [
        //         {
        //             model: Role,
        //             as: "role_data",
        //             required: false,
        //             include: [
        //                 {
        //                     model: RoleFeature,
        //                     as: "plan_role_feature",
        //                     where: {
        //                         plan_uuid: getUserPlan?.plan_uuid
        //                     },
        //                     attributes: ["permission"]
        //                 },
        //             ],
        //             attributes: ["name", "description"],
        //         },
        //         {
        //             model: CustomRole,
        //             as: "custom_role_data",
        //             required: false,
        //             attributes: ["name", "permission", "description"],
        //         },
        //     ],
        //     raw: true
        // });

        const userDetail: any = await User.findOne({
            where: {
                uuid: req?.auth?.uuid
            },
            attributes: ["first_name", "last_name", "role_uuid"],
            include: [
                {
                    model: Role,
                    as: "role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
                {
                    model: CustomRole,
                    as: "custom_role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
            ],
            raw: true,
        });

        let permission = (userDetail['custom_role_data.permission'] ?? userDetail['role_data.plan_role_feature.permission'])
        callListRequest.permission = permission;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/local-call-list", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth
            );

            await this.appendCallDisplayNames(tenantApiResponse, company_uuid);

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callList = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: CallListRequest = req.body;

        const getUserPlan = await Company.findOne({
            where: {
                uuid: company_uuid
            },
            attributes: ['plan_uuid']
        });

        // let userDetail: any = await User.findOne({
        //     where: {
        //         uuid: req?.auth?.uuid
        //     },
        //     attributes: ['first_name', 'last_name', 'role_uuid'],
        //     include: [{
        //         model: Role,
        //         as: "role_data",
        //         required: false,
        //         include: [{
        //             model: RoleFeature,
        //             as: "plan_role_feature",
        //             where: {
        //                 plan_uuid: getUserPlan?.plan_uuid
        //             },
        //             attributes: ["permission"]
        //         },],
        //         attributes: ["name", "description"],
        //     },
        //     {
        //         model: CustomRole,
        //         as: "custom_role_data",
        //         required: false,
        //         attributes: ["name", "permission", "description"]
        //     },
        //     ],
        //     raw: true
        // });

        const userDetail: any = await User.findOne({
            where: {
                uuid: req?.auth?.uuid
            },
            attributes: ["first_name", "last_name", "role_uuid"],
            include: [
                {
                    model: Role,
                    as: "role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
                {
                    model: CustomRole,
                    as: "custom_role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
            ],
            raw: true,
        });

        let permission = (userDetail['custom_role_data.permission'] ?? userDetail['role_data.permission']);
        callListRequest.permission = permission;
        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-list", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth
            );

            await this.appendCallDisplayNames(tenantApiResponse, company_uuid);

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public phoneCallList = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: CallListRequest = req.body;

        const getUserPlan = await Company.findOne({
            where: {
                uuid: company_uuid
            },
            attributes: ['plan_uuid']
        });

        const userDetail: any = await User.findOne({
            where: {
                uuid: req?.auth?.uuid
            },
            attributes: ["first_name", "last_name", "role_uuid"],
            include: [
                {
                    model: Role,
                    as: "role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
                {
                    model: CustomRole,
                    as: "custom_role_data",
                    required: false,
                    attributes: ["name", "permission", "description"],
                },
            ],
            raw: true,
        });

        let permission = (userDetail['custom_role_data.permission'] ?? userDetail['role_data.permission']);
        callListRequest.permission = permission;
        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/phone-call-list",
                "POST",
                callListRequest,
                req?.auth
            );

            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callAnalytics = async (req: IRequest, response: Response) => {
        const {
            company_uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const requestData: CallAnalyticsRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-analytics",
                "POST",
                requestData,
                req?.auth
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public inboundCalls = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: InboundCallRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/inbound-calls", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth
            );

            await this.appendCallDisplayNames(tenantApiResponse, company_uuid);

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callVolume = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: ICallVolumeRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-volume", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public reportAgents = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        let callListRequest: IReportAgentRequest = req.body;
        let userData = req.auth as IAuth;

        /* Two callers, two questions. The Reports screen sends no extensions and
           wants "every agent": the paged AGENT-role list decides who. A campaign
           summary sends the extensions of the campaign's members, who may be
           admins or supervisors, and wants figures for exactly those people -
           the role filter used to throw them all away and the panel showed 0. */
        const explicitExtensions: string[] = Array.isArray(req.body?.extensions)
            ? req.body.extensions.map((e: any) => String(e || "").trim()).filter(Boolean).slice(0, 200)
            : [];

        const agentsData: any = explicitExtensions.length
            ? { limit: explicitExtensions.length, currentPage: 1, totalItems: explicitExtensions.length, totalPages: 1, rows: [] }
            : await this.invitedAgentReportList(callListRequest, userData);

        const extensions = explicitExtensions.length
            ? explicitExtensions
            : agentsData.rows.map((u: any) => u.extension || u.dataValues?.extension).filter(Boolean);

        callListRequest = {
            ...callListRequest,
            extensions: extensions
        };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/agents", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth
            );

            const rowsData = tenantApiResponse.data;
            const tenantResult = rowsData?.data?.result || {};

            let agents: any = [];
            let tenantRows: any = tenantResult?.rows || [];
            for (let data of agentsData.rows) {
                agents.push(data.dataValues)
            }

            const mergedRows = explicitExtensions.length
                /* Asked for named extensions: one row per extension, figures on
                   the row and under `stats` so both readers get them. */
                ? tenantRows.map((r: any) => ({ extension: r.extension, ...r, stats: r }))
                : agents.map((agent: any) => {
                    const tenantRow = tenantRows.find((r: any) =>
                        String(r.extension) === String(agent.extension)
                    );

                    return {
                        ...agent,
                        stats: tenantRow || null
                    };
                });


            return response.status(200).json({
                ...rowsData,
                data: {
                    ...rowsData?.data,
                    result: {
                        ...tenantResult,
                        ...agentsData,
                        rows: mergedRows,
                    },
                },
            });

        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public agentCallAnalytics = async (req: IRequest, response: Response) => {
        const { company_uuid, uuid } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        let callListRequest: IReportAgentRequest = req.body;
        const userData = req.auth as IAuth;
        const agentsData: any = await this.invitedAgentReportList(callListRequest, userData);
        const extensions = await this.invitedAgentReportExtensions(callListRequest, userData);

        callListRequest = {
            ...callListRequest,
            extensions,
        };

        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/agent/analytics",
                "POST",
                callListRequest,
                req?.auth
            );

            const tenantResult = tenantApiResponse?.data?.data?.result || {};
            const tenantRows: any[] = tenantResult?.rows || [];
            const agents = agentsData.rows.map((data: any) =>
                data?.get ? data.get({ plain: true }) : data?.dataValues || data
            );

            const mergedRows = agents.map((agent: any) => {
                const tenantRow = tenantRows.find((row: any) =>
                    String(row?.extension || "") === String(agent?.extension || "")
                );

                return {
                    ...agent,
                    stats: tenantRow || null,
                };
            });

            return response.status(200).json({
                ...agentsData,
                analytics: tenantResult?.analytics || null,
                rows: mergedRows,
            });

        } catch (error) {
            console.error("🚀 ~ TenantController ~ reportAgents ~ error:", error);
            if (error instanceof TenantApiError) {
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callQueueList = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        let userData = req?.auth as IAuth
        const result: any = await this.getCallQueueReportList(req.body, userData);
        const queueUuidsAr: Array<any> = (result as any)?.rows?.map((row: any) => row?.uuid) || [];
        /* Each queue's own answering target, for the service level in the report.
           Off, missing or nonsense means the queue is not sent and tenant-api keeps
           the platform's 20 seconds. */
        const serviceLevels: any = {};
        /* The floor under which a hang-up is a misdial, not an abandon. Applies
           whether or not the target is switched on. */
        const shortAbandons: any = {};
        (result?.rows || []).forEach((row: any) => {
            const plain = row?.get ? row.get({ plain: true }) : row;
            let settings = plain?.settings || {};
            if (typeof settings === "string") {
                /* One queue with malformed settings must not take the whole report
                   down; it simply keeps the default target. */
                try { settings = JSON.parse(settings || "{}"); } catch (e) { settings = {}; }
            }
            const level = settings?.after_call?.service_level;
            const floor = Number(level?.short_abandon_seconds);
            if (plain?.uuid && Number.isFinite(floor) && floor >= 0) {
                shortAbandons[String(plain.uuid)] = Math.min(60, Math.round(floor));
            }
            const seconds = Number(level?.seconds);
            if (level?.enabled && plain?.uuid && Number.isFinite(seconds) && seconds > 0) {
                serviceLevels[String(plain.uuid)] = Math.min(600, Math.round(seconds));
            }
        });
        const callQueueRequest: ICallQueueListRequest = {
            ...req.body,
            queue_uuids: queueUuidsAr,
            service_levels: serviceLevels,
            short_abandons: shortAbandons,
        };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-queue/list", // Tenant API endpoint
                "POST",
                callQueueRequest, // Data if it's a POST request
                req?.auth
            );

            const rowsData = tenantApiResponse?.data?.data?.result?.rows;

            const mergedRows = result.rows?.map((localRow: any) => {
                const plainLocalRow = localRow.get ? localRow.get({
                    plain: true
                }) : localRow;
                const tenantRow = rowsData.find((r: any) => r.queue_uuid === plainLocalRow.uuid);
                return {
                    ...plainLocalRow,
                    queue_stats: tenantRow || null,
                };
            }) || [];

            return response.status(200).json({
                ...result,
                rows: mergedRows,
            });

            // Handle the response (pass it back to client)
            // response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callQueue = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callQueueRequest: ICallQueueRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/call-queue", // Tenant API endpoint
                "POST",
                callQueueRequest, // Data if it's a POST request
                req?.auth
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callListStats = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: CallListRequest = req.body;

        try {

            let didController = new DidController()
            const total_did = await didController.getDidCount(req, response);

            const getUserPlan = await Company.findOne({
                where: {
                    uuid: company_uuid
                },
                attributes: ['plan_uuid']
            });

            let userDetail: any = await User.findOne({
                where: {
                    uuid: req?.auth?.uuid
                },
                attributes: ['first_name', 'last_name', 'role_uuid'],
                include: [
                    {
                        model: Role,
                        as: "role_data",
                        required: false,
                        include: [
                            {
                                model: RoleFeature,
                                as: "plan_role_feature",
                                where: {
                                    plan_uuid: getUserPlan?.plan_uuid
                                },
                                attributes: ["permission"]
                            },
                        ],
                        attributes: ["name", "description"],
                    },
                    {
                        model: CustomRole,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                ],
                raw: true
            });

            let permission = (userDetail['custom_role_data.permission'] ?? userDetail['role_data.plan_role_feature.permission'])
            callListRequest.permission = permission;

            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "calls/graph", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth,
            );

            // Add total_did to the call_stats object
            const responseData = tenantApiResponse.data;

            if (
                responseData?.data?.result?.data?.call_stats &&
                typeof responseData?.data?.result.data.call_stats === "object"
            ) {
                responseData.data.result.data.call_stats.total_did = total_did;
            }


            // Send the modified response
            response.status(200).json(responseData);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callHistoryById = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const requestUuid = req?.params?.uuid;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callHistoryByIdRequest: CallListRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `report/history/${requestUuid}`, // Tenant API endpoint
                "POST",
                callHistoryByIdRequest, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public callListDelete = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
        } = req.auth as IAuth;
        const requestUuid = req?.params?.uuid;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `report/history/delete/${requestUuid}`, // Tenant API endpoint
                "GET",
                null, // null if it's a DELETE request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public async createIvrFile(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const newGreeting: IvrFilesRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "greeting/create", // Tenant API endpoint
                "POST",
                newGreeting, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async greetingList(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const greeting: IvrFilesListRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "greeting/listing", // Tenant API endpoint
                "POST",
                greeting, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async greetingVoiceList(req: IRequest, res: Response) {
        const voiceRequest = req.body as IvrVoicesListRequest;
        const targetLocale = String(voiceRequest?.locale ?? "").trim();
        if (!targetLocale) {
            return res.status(422).json({
                message: "locale is required"
            });
        }

        try {
            const localeLower = targetLocale.toLowerCase();
            const rows: any[] = await AzureTtsVoice.findAll({
                where: Sequelize.where(
                    Sequelize.fn("LOWER", Sequelize.col("locale")),
                    localeLower
                ),
                attributes: [
                    "display_name",
                    "local_name",
                    "short_name",
                    "gender",
                    "locale"
                ],
                order: [["display_name", "ASC"]],
                raw: true
            });

            return res.status(200).json({
                success: true,
                message: "Voice list fetched successfully",
                data: {
                    locale: targetLocale,
                    total: rows.length,
                    voices: rows
                }
            });
        } catch (error: any) {
            return res.status(500).json({
                message: "Internal server error"
            });
        }
    }

    public async greetingUploadV2(req: IRequest, res: Response) {
        const requestData = req.body as IvrVoiceSynthesisRequest;
        const text = String(requestData?.text ?? "").trim();
        const short_name = String(requestData?.short_name ?? "hi-IN-AaravNeural").trim();
        const locale = String(requestData?.locale ?? "hi-IN").trim();

        if (!text) {
            return res.status(422).json({
                message: "text is required"
            });
        }

        if (text.length > 300) {
            return res.status(422).json({
                message: "Max text lenght 300 is allowed."
            });
        }

        if (!short_name) {
            return res.status(422).json({
                message: "short_name is required"
            });
        }

        if (!locale) {
            return res.status(422).json({
                message: "locale is required"
            });
        }

        const audioBuffer = await synthesizeAzureTtsSpeech({
            text,
            shortName: short_name,
            locale,
        });

        return res.status(200).json({
            success: true,
            data: {
                message: "Success.",
                result: audioBuffer.toString("base64")
            }
        });
    }

    public async greetingVoiceBase64Upload(req: IRequest, res: Response) {
        const requestData = req.body as IvrVoiceBase64UploadRequest;
        const company_uuid = String((req.auth as IAuth | undefined)?.company_uuid ?? "").trim();
        const rawBase64 = String(requestData?.audio_base64 ?? "").trim();
        const uploadType = String(requestData?.type ?? "").trim() || "greeting";
        const greetingName = String(requestData?.name ?? "").trim() || "Greeting";
        const isDefault = Boolean(requestData?.is_default ?? false);
        const requestSize = Number(requestData?.size);
        const requestDuration = Number(requestData?.duration);

        if (!company_uuid) {
            return res.status(422).json({
                message: "company_uuid is required"
            });
        }

        if (!rawBase64) {
            return res.status(422).json({
                message: "audio_base64 is required"
            });
        }

        if (!Number.isFinite(requestSize) || requestSize <= 0) {
            return res.status(422).json({
                message: "size is required and must be greater than 0"
            });
        }

        if (!Number.isFinite(requestDuration) || requestDuration < 0) {
            return res.status(422).json({
                message: "duration is required and must be 0 or greater"
            });
        }

        const dataUriMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/i);
        const normalizedBase64 = String(dataUriMatch?.[2] ?? rawBase64).replace(/\s/g, "");
        const mimeType = String(requestData?.mime_type ?? dataUriMatch?.[1] ?? "audio/mpeg").trim().toLowerCase();

        if (!/^[A-Za-z0-9+/=]+$/.test(normalizedBase64)) {
            return res.status(422).json({
                message: "Invalid base64 payload"
            });
        }

        const audioBuffer = Buffer.from(normalizedBase64, "base64");
        if (!audioBuffer.length) {
            return res.status(422).json({
                message: "Decoded audio is empty"
            });
        }

        const normalizedDuration = Math.round(requestDuration);
        const normalizedSize = Math.round(requestSize);

        const extensionByMime: Record<string, string> = {
            "audio/mpeg": "mp3",
            "audio/mp3": "mp3",
            "audio/wav": "wav",
            "audio/x-wav": "wav",
            "audio/ogg": "ogg",
            "audio/webm": "webm",
            "audio/mp4": "m4a",
            "audio/aac": "aac"
        };
        const extension = extensionByMime[mimeType] ?? "mp3";
        const fileName = `${randomUUID()}.${extension}`;

        try {
            const company = await Company.findOne({
                where: {
                    uuid: company_uuid
                },
                attributes: ["db_name"]
            });
            const db_name = String(company?.db_name ?? "").trim();
            if (!db_name) {
                return res.status(422).json({
                    message: "Tenant database not found for company"
                });
            }

            const mediaApiResponse = await MediaApiService.callMediaApi(
                "upload/url",
                "POST",
                {
                    uuid: company_uuid,
                    type: uploadType,
                    file_name: fileName
                }
            );

            const mediaResult = mediaApiResponse?.data?.data?.result ?? mediaApiResponse?.data?.result ?? {};
            const signedUploadUrl = String(mediaResult?.url).trim();
            const uploadedFileName = String(mediaResult?.file_name).trim();

            if (!signedUploadUrl) {
                return res.status(502).json({
                    message: "Unable to fetch signed upload URL from media service"
                });
            }

            await axios.put(signedUploadUrl, audioBuffer, {
                headers: {
                    "Content-Type": mimeType,
                    "Content-Length": audioBuffer.length.toString()
                },
                timeout: 30000,
                maxBodyLength: Infinity
            });

            const greetingCreatePayload = {
                name: greetingName,
                filename: uploadedFileName,
                size: normalizedSize,
                duration: normalizedDuration,
                type: uploadType,
                is_default: isDefault
            };

            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "greeting/create",
                "POST",
                greetingCreatePayload,
                req?.auth
            );

            return res.status(200).json(tenantApiResponse.data);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            }

            if (error instanceof TenantApiError) {
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            }

            if (axios.isAxiosError(error)) {
                return res.status(error.response?.status ?? 500).json({
                    message: error.response?.data?.message ?? error.message ?? "Unable to upload audio file"
                });
            }

            return res.status(500).json({
                message: "Internal server error"
            });
        }
    }

    public async greetingDelete(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const deleteGreeting: IvrFilesDeleteRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "greeting/delete", // Tenant API endpoint
                "DELETE",
                deleteGreeting, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async upsertIvr(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const ivr: IvrRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "ivr/upsert", // Tenant API endpoint
                "POST",
                ivr, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async ivrList(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const listIvr: IvrListRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "ivr/listing", // Tenant API endpoint
                "POST",
                listIvr, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async ivrDelete(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const listIvr: IvrDeleteRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "ivr/delete", // Tenant API endpoint
                "DELETE",
                listIvr, // Data if it's a POST request
                req?.auth,
            );

            const deletedIvrUuid = String(listIvr?.uuid ?? "").trim();
            if (deletedIvrUuid) {
                await DIDNumber.update(
                    { forward_call_actions: null },
                    {
                        where: {
                            company_uuid,
                            forward_call_actions: { [Op.ne]: "", [Op.not]: null },
                            [Op.or]: [
                                sequelize.where(
                                    sequelize.literal(
                                        `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) ELSE NULL END`,
                                    ),
                                    deletedIvrUuid,
                                ),
                                sequelize.where(
                                    sequelize.literal(
                                        `CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) ELSE NULL END`,
                                    ),
                                    deletedIvrUuid,
                                ),
                            ],
                        },
                    },
                );
            }

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async ivrInfo(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const IvrRequest: IvrInfoRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `ivr/info/${uuid}`,
                "POST",
                IvrRequest,
                req?.auth,
            );

            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }


    /******
     * CONTACT APIS
     */

    public async contactList(req: IRequest, res: Response) {
        const {
            db_name
        } = req.auth as IAuth;
        const contacts: IRequestTenant = req.body;
        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "contact/list", // Tenant API endpoint
                "POST",
                contacts, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async contactUpsert(req: IRequest, res: Response) {
        const {
            company_uuid,
            db_name,
            uuid: user_uuid
        } = req.auth as IAuth;
        const {
            uuid = null
        } = req.params as {
            uuid?: string
        };
        const contact: IContact = req.body;

        if (hasHtmlMarkup(contact?.name) || hasUnsafeContactText(contact)) {
            return this.sendError(res, "Contact fields cannot contain HTML, SQL, or template expressions.");
        }

        if (uuid) {
            contact.uuid = uuid
        }

        contact.user_uuid = user_uuid;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "contact/upsert", // Tenant API endpoint
                "POST",
                contact, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }
    public async contactDelete(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `contact/delete/${uuid}`, // Tenant API endpoint
                "DELETE", {},
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async contactFav(req: IRequest, res: Response) {
        const {
            db_name
        } = req.auth as IAuth;
        const {
            uuid
        } = req.params as {
            uuid: string
        };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `contact/favourite/${uuid}`, // Tenant API endpoint
                "GET", {},
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    //sms list

    public smsList = async (req: IRequest, response: Response) => {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";
        const callListRequest: CallListRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "report/sms-list", // Tenant API endpoint
                "POST",
                callListRequest, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            response.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return response.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return response.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    };

    public async updateIvrFile(req: IRequest, res: Response) {
        const {
            company_uuid,
            uuid
        } = req.auth as IAuth;
        const model = await Company.findOne({
            where: {
                uuid: company_uuid
            }
        });
        const db_name: string = model?.db_name ?? "";

        const updateGreeting: UpdateIvrFilesRequest = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "greeting/update", // Tenant API endpoint
                "POST",
                updateGreeting, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    /* Voicemail workflow (POST "voicemail/action"): pass-through to tenant-api, which owns
       the voicemail_actions table (assign to a person / resolved / note). */
    public async voicemailActionUpsert(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(db_name, "voicemail/action", "POST", req.body, req?.auth);
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                return res.status(error.statusCode).json({ message: error.message, service: error?.service });
            }
            return res.status(500).json({ message: "Something went wrong" });
        }
    }

    /* Voicemail workflow (GET `voicemail/action/${encodeURIComponent(String(req.params.call_uuid || ""))}`): pass-through to tenant-api, which owns
       the voicemail_actions table (assign to a person / resolved / note). */
    public async voicemailActionGet(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(db_name, `voicemail/action/${encodeURIComponent(String(req.params.call_uuid || ""))}`, "GET", undefined, req?.auth);
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                return res.status(error.statusCode).json({ message: error.message, service: error?.service });
            }
            return res.status(500).json({ message: "Something went wrong" });
        }
    }

    /* Voicemail workflow (POST "voicemail/actions"): pass-through to tenant-api, which owns
       the voicemail_actions table (assign to a person / resolved / note). */
    public async voicemailActionList(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(db_name, "voicemail/actions", "POST", req.body, req?.auth);
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                return res.status(error.statusCode).json({ message: error.message, service: error?.service });
            }
            return res.status(500).json({ message: "Something went wrong" });
        }
    }

    public async callContactActivity(req: IRequest, res: Response) {
        const {
            company_uuid,
            db_name,
            uuid: user_uuid
        } = req.auth as IAuth;
        const contact: any = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "calls/contact/activity", // Tenant API endpoint
                "POST",
                contact, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async xmlBasedCallLogs(req: IRequest, res: Response) {
        const {
            db_name
        } = req.auth as IAuth;
        const xmlCallLogRequest: any = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse: any = await TenantApiService.callTenantApi(
                db_name,
                "xml/call-logs", // Tenant API endpoint
                "POST",
                xmlCallLogRequest, // Data if it's a POST request
                req?.auth,
            );

            // if (tenantApiResponse?.data?.data?.result?.result?.length == 0) {

            //     let rows = tenantApiResponse?.data?.data?.result.calls;

            //     let callQueueId: any = null;

            //     for (let callHistory of rows) {
            //         if (xmlCallLogRequest?.type === 'QUEUE' && callHistory?.forward_type === xmlCallLogRequest?.type && callHistory?.forward_value) {
            //             callQueueId = callHistory?.forward_value;
            //             break;
            //         }
            //     }

            //     const getCallQueues = await Queue.findOne({
            //         where: {
            //             uuid: callQueueId
            //         },
            //         include: [{
            //             model: Agent,
            //             as: 'agent'
            //         }, {
            //             model: Site,
            //             as: 'site'
            //         }]
            //     });

            //     if (getCallQueues) {
            //         let queue_name = `${getCallQueues?.extension}@${getCallQueues?.domain}`
            //         const agents: any = await Agent.findAndCountAll({
            //             where: {
            //                 queue_uuid: callQueueId
            //             }
            //         });
            //         const members: any = await Member.findAndCountAll({
            //             where: {
            //                 queue: queue_name,
            //                 // state: {
            //                 //   [Op.not]: 'Abandoned'
            //                 // }
            //             }
            //         });
            //         tenantApiResponse.data.data.result.result = {
            //             queue: getCallQueues,
            //             members,
            //             agents
            //         };
            //     }
            // }


            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async userInvolvement(req: IRequest, res: Response) {
        const {
            db_name
        } = req.auth as IAuth;
        const requestBody: any = req.body;

        try {
            // Call the tenant API using the service
            const tenantApiResponse: any = await TenantApiService.callTenantApi(
                db_name,
                "user/involvement", // Tenant API endpoint
                "POST",
                requestBody, // Data if it's a POST request
                req?.auth,
            );

            // Handle the response (pass it back to client)
            return res.status(200).json(tenantApiResponse.data);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong"
                });
            }
        }
    }

    public async getCallQueueReportList(req: ICallQueueListRequest, userData: IAuth): Promise<object | Array<Object>> {
        try {
            const page = req.page || 1;
            const limit = req.limit || 10;
            const offset = (page - 1) * limit;
            const sort = req?.sort ? req?.sort : {
                key: "created_at",
                desc: true
            };
            const sortBy = sort?.key || "created_at";
            const sortOrder = sort?.desc === true || String(sort?.desc).toUpperCase() === "DESC" ? -1 : 1;
            const filters = req?.filter || [];

            const where: any = {
                company_uuid: userData?.company_uuid,
                type: "QUEUE"
            }
            if (filters?.length > 0) {
                filters.forEach(({
                    key,
                    value
                }: {
                    key: string,
                    value: string
                }): void => {
                    if (key === 'name') {
                        const escapedValue = String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                        where[key] = { $regex: escapedValue, $options: "i" };
                    }
                })
            }

            const [count, queueRows] = await Promise.all([
                QueueModel.countDocuments(where),
                QueueModel.find(where)
                    .select("_id user_uuid name extension created_at settings")
                    .sort({ [sortBy]: sortOrder })
                    .skip(offset)
                    .limit(limit || 25)
                    .lean(),
            ]);

            const queueIds = queueRows.map((queue: any) => queue?._id).filter(Boolean);
            const queueAgents = queueIds.length
                ? await QueueAgentModel.find({
                    queue_uuid: { $in: queueIds },
                }).lean()
                : [];

            const agentsByQueueId = new Map<string, any[]>();
            queueAgents.forEach((agent: any) => {
                const queueId = String(agent?.queue_uuid || "");
                if (!queueId) return;
                if (!agentsByQueueId.has(queueId)) {
                    agentsByQueueId.set(queueId, []);
                }
                agentsByQueueId.get(queueId)?.push(agent);
            });

            const rows = queueRows.map((queue: any) => {
                const queueId = String(queue?._id || "");
                return {
                    ...queue,
                    uuid: queueId,
                    agent: agentsByQueueId.get(queueId) || [],
                };
            });

            const totalPages = Math.ceil(count / limit);

            return {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows
            };
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async invitedAgentReportList(request: IReportAgentRequest, userData: IAuth): Promise<object | null> {
        const page = request?.page || 1;
        const limit = request?.limit || 10;
        const sort = request?.sort ? request?.sort : {
            key: "first_name",
            desc: false
        };
        const sortBy = sort?.key || "first_name";
        const sortOrder = sort?.desc ? "DESC" : "ASC";
        const filters = request?.filters || [];

        const whereFilter: any = {};
        if (filters && filters?.length > 0) {
            filters.forEach((filter: any) => {
                if (filter?.key == "first_name") {
                    whereFilter[filter?.key] = {
                        [Op.like]: `${filter.value}%`,
                    };
                }
            });
        }

        const {
            count,
            rows
        } = await User.findAndCountAll({
            attributes: [
                "uuid",
                "company_uuid",
                "role",
                "first_name",
                "last_name",
                "extension",
                "email",
                "phone",
                "caller_id",
                "created_at",
            ],
            where: {
                company_uuid: userData?.company_uuid,
                role: "AGENT",
                ...whereFilter,
            },
            limit,
            offset: (page - 1) * limit,
            order: [
                [sortBy, sortOrder]
            ],
            distinct: true
        });



        const totalPages = Math.ceil(count / limit);

        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows,
        };
    }

    private async invitedAgentReportExtensions(request: IReportAgentRequest, userData: IAuth): Promise<string[]> {
        const sort = request?.sort ? request?.sort : {
            key: "first_name",
            desc: false
        };
        const sortBy = sort?.key || "first_name";
        const sortOrder = sort?.desc ? "DESC" : "ASC";
        const filters = request?.filters || [];

        const whereFilter: any = {};
        if (filters && filters?.length > 0) {
            filters.forEach((filter: any) => {
                if (filter?.key == "first_name") {
                    whereFilter[filter?.key] = {
                        [Op.like]: `${filter.value}%`,
                    };
                }
            });
        }

        const rows = await User.findAll({
            attributes: ["extension"],
            where: {
                company_uuid: userData?.company_uuid,
                role: "AGENT",
                ...whereFilter,
            },
            order: [[sortBy, sortOrder]],
            raw: true,
        });

        return rows.map((row: any) => String(row?.extension || "").trim()).filter(Boolean);
    }
    
    public async runCallHistorySentimentMigrationAllTenant(req: IRequest, response: Response): Promise<any> {
        try {
            const companies = await Company.findAll({
                attributes: ["uuid", "db_name"],
                raw: true,
            });

            const migrationFilePath = path.join(
                __dirname,
                "../../../migrations/tenant/20260508133000-add-sentiment-column-to-call-history-table.js",
            );

            if (!fs.existsSync(migrationFilePath) || !fs.statSync(migrationFilePath).isFile()) {
                return response.status(404).json({
                    success: false,
                    message: `Migration file not found: ${migrationFilePath}`,
                });
            }

            delete require.cache[require.resolve(migrationFilePath)];
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const migration = require(migrationFilePath);
            if (!migration || typeof migration.up !== "function") {
                return response.status(422).json({
                    success: false,
                    message: "Invalid migration module. Expected an 'up' function.",
                });
            }

            const results: Array<{
                company_uuid: string | null;
                db_name: string | null;
                status: "success" | "failed" | "skipped";
                message: string;
            }> = [];

            for (const company of companies as Array<{ uuid: string; db_name: string }>) {
                const dbName = String(company?.db_name ?? "").trim();
                const companyUuid = String(company?.uuid ?? "").trim();

                if (!dbName) {
                    results.push({
                        company_uuid: companyUuid || null,
                        db_name: null,
                        status: "skipped",
                        message: "db_name missing",
                    });
                    continue;
                }

                const sequelizeConCreateTables = new Sequelize(dbName, process.env.DB_USER!, process.env.DB_PASSWORD, {
                    host: process.env.DB_HOST,
                    dialect: "mysql",
                    port: Number(process.env.DB_PORT),
                    logging: false,
                    dialectOptions: {
                        multipleStatements: true,
                    },
                    define: {
                        charset: "utf8mb4",
                        collate: "utf8mb4_unicode_ci",
                    },
                });

                try {
                    await migration.up(sequelizeConCreateTables.getQueryInterface(), Sequelize);
                    results.push({
                        company_uuid: companyUuid || null,
                        db_name: dbName,
                        status: "success",
                        message: "Migration executed",
                    });
                } catch (error: any) {
                    results.push({
                        company_uuid: companyUuid || null,
                        db_name: dbName,
                        status: "failed",
                        message: error?.message ?? "Unknown migration error",
                    });
                } finally {
                    await sequelizeConCreateTables.close();
                    await sleep(100);
                }
            }

            const successCount = results.filter((item) => item.status === "success").length;
            const failedCount = results.filter((item) => item.status === "failed").length;
            const skippedCount = results.filter((item) => item.status === "skipped").length;

            return response.status(failedCount ? 207 : 200).json({
                success: failedCount === 0,
                message: "Tenant call_history migrations completed.",
                data: {
                    total: results.length,
                    success: successCount,
                    failed: failedCount,
                    skipped: skippedCount,
                    results,
                },
            });
        } catch (error: any) {
            return response.status(500).json({
                success: false,
                message: error?.message ?? "Unable to execute tenant migration.",
            });
        }
    }

    public getAiAgentData = async (req: IRequest, response: Response) => {
        return response.status(410).json({
            success: false,
            message: "Legacy AI tenant agent data has been removed.",
        });
    };
}

