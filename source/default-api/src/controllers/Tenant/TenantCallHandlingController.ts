import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Company from "@/models/Company";
import API_RESPONSE from "@/responses/globalResponse";
import { executeTenant } from "@/helpers/tenantHelper";
import { log } from "console";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest } from "@/interfaces/IvrFilesRequest";
import { IvrDeleteRequest, IvrListRequest, IvrRequest } from "@/interfaces/IvrRequest";
import { CallListRequest } from "@/interfaces/CallListRequest";
import { IRequestTenant } from "@/interfaces/IRequestBody";

interface ICallHandling {
    uuid?: string;
    name: string;
    forward_call_actions: any;
    created_by: string;
}

export default class TenantCallHandlingController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


    public async list(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const body: IRequestTenant = req.body;
        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "call-handling/template/listing", // Tenant API endpoint
                "POST",
                body, // Data if it's a POST request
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
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }

    public async upsert(req: IRequest, res: Response) {
        const { company_uuid, db_name, uuid: user_uuid } = req.auth as IAuth;
        const { uuid = null } = req.params as { uuid?: string };
        const body: ICallHandling = req.body;
        body.forward_call_actions = JSON.stringify(body.forward_call_actions);

        if (uuid) {
            body.uuid = uuid
        }

        body.created_by = user_uuid;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "call-handling/template/upsert", // Tenant API endpoint
                "POST",
                body, // Data if it's a POST request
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
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }

    public async remove(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `call-handling/template/delete/${uuid}`, // Tenant API endpoint
                "DELETE",
                {},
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
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }

    public async info(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `call-handling/template/info/${uuid}`, // Tenant API endpoint
                "GET",
                {},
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
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }
}