import { IAuth, IRequestAdmin } from "@/interfaces/IRequest";
import BaseController from "../BaseController";
import { TenantApiError, TenantApiService } from "@/services/admin/TenantApiService";
import { ResponseModel } from "@/base/ResponseModel";
import { Response } from "express";
import Company from "@/models/Company";
import { log } from "console";
import Logger from "@/middlewares/Logger";
import { loggers } from "winston";

export default class TenantController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.callGraph = this.callGraph.bind(this);
    }

    public async list(request: IRequestAdmin, response: Response): Promise<any> {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const company = await Company.findOne({ where: { uuid: request.body.company_uuid, db_status: 1 } })
            if (!company?.db_name) return response.status(422).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: 'Company not found or invalid database name.',
                    },
                })
            );
            const videoApiResponse = await TenantApiService.callTenantApi(
                company?.db_name,
                `company/${request.body.company_uuid}/call-history`,
                "POST",
                requestedData,
                req
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            console.error("List API error:", error); // ✅ Full log for debugging

            if (error instanceof TenantApiError) {
                // Specific error from the tenant API (like DB not found)
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error.message || 'Error occurred in tenant API',
                            service: error?.service
                        },
                    })
                );
            }

            // Check for Sequelize connection errors
            if (error.name === 'SequelizeConnectionError' || error.name === 'SequelizeDatabaseError') {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Database error: ${error.message}`,
                            details: error.original?.message || null
                        },
                    })
                );
            }

            // Generic server-side error fallback
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                })
            );
        }

    }

    protected async getCompany(company_uuid: string): Promise<Company> {
        const company = await Company.findOne({ where: { uuid: company_uuid, db_status: 1 } });
        return company!;
    }

    public async callGraph(request: IRequestAdmin, response: Response): Promise<any> {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const company = await Company.findOne({ where: { uuid: requestedData.company_uuid, db_status: 1 } });
            // if (!company) return response.status(422).send(
            //     new ResponseModel({
            //         success: false,
            //         error: {
            //             message: 'Company not found or invalid database name.',
            //         },
            //     })
            // );

            const videoApiResponse = await TenantApiService.callTenantApi(
                company?.db_name!,
                `dashboard/call-history-graph`,
                "POST",
                requestedData,
                req
            );

            return videoApiResponse.data?.data?.result?.callGraph || {};
            // return response.status(200).json(videoApiResponse.data?.data);
        } catch (error: any) {
            log("call graph api error", error?.message)
            // if (error instanceof TenantApiError) {
            //     return response.status(error.statusCode).send(
            //         new ResponseModel({
            //             success: false,
            //             error: {
            //                 message: error?.message,
            //             },
            //         })
            //     );
            // } else {
            //     return response.status(500).send(
            //         new ResponseModel({
            //             success: false,
            //             error: {
            //                 message: `${error?.message}`,
            //             },
            //         })
            //     );
            // }
        }
    }

}