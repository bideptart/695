import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { IRequestTenant } from "@/interfaces/IRequestBody";
import { SmsController } from "../SmsController";
import { sequelize } from "@/config/database";

interface IDepartment {
    uuid?: string;
    name: string;
    members: any;
    manager: string;
    description: string;
    created_by: string;
}

export default class TenantDepartmentController extends BaseController {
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
                "department/listing", // Tenant API endpoint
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
        const { db_name, uuid: user_uuid, domain, extension, first_name, last_name, company_uuid } = req.auth as IAuth;
        const { uuid = null } = req.params as { uuid?: string };
        const body: IDepartment = req.body;
        body.members = JSON.stringify(body.members);
        body.manager = JSON.stringify(body.manager);

        if (uuid) {
            body.uuid = uuid
        }

        body.created_by = user_uuid;

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "department/upsert", // Tenant API endpoint
                "POST",
                body, // Data if it's a POST request
                req?.auth,
            );

            if (tenantApiResponse?.data?.success) { //New department case
                let notificationMessage: string;
                if (uuid) {
                    notificationMessage = `Your membership in the department ${body.name} has been updated by ${first_name} ${last_name}. Please review the changes, as they may impact your responsibilities within the department.`;
                } else {
                    notificationMessage = `You've been added to the department ${body.name} created by ${first_name} ${last_name}. Calls and tasks for this department may now be routed to you.`;
                }
                let members = JSON.parse(body.members);
                for (let member of members) {
                    let notificationPayloadData: any = {
                        type: 'department_create',
                        email_notification: null,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: member?.value,
                                type: 'department_create',
                                from: 'INTERNAL',
                                time: new Date(),
                                description: notificationMessage
                            }
                        },
                        sms_notification: null
                    }

                    await SmsController.sendNotification(notificationPayloadData, member?.email, null, req, company_uuid ?? null);
                }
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
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }

    public async remove(req: IRequest, res: Response) {
        const { db_name, company_uuid } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `department/delete/${uuid}`, // Tenant API endpoint
                "DELETE",
                {},
                req?.auth,
            );

            await sequelize.query(
                `
                    UPDATE did_numbers
                    SET forward_call_actions = NULL
                    WHERE deleted_at IS NULL
                      AND company_uuid = :companyUuid
                      AND forward_call_actions IS NOT NULL
                      AND JSON_VALID(forward_call_actions)
                      AND (
                        JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) = :departmentUuid
                        OR JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) = :departmentUuid
                      )
                `,
                {
                    replacements: {
                        companyUuid: company_uuid,
                        departmentUuid: uuid,
                    },
                },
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
                `department/info/${uuid}`, // Tenant API endpoint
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

    public async roleBasedDepartment(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const body: IRequestTenant = req.body;
        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "department/role-based-list", // Tenant API endpoint
                "GET",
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

}
