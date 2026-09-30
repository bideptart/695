import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { IRequestTenant } from "@/interfaces/IRequestBody";
import { SmsController } from "../SmsController";
import { sequelize } from "@/config/database";
import { QueryTypes } from "sequelize";
import { stripTargetFromNumberRouting } from "@/helpers/removalRouting";

interface IDepartment {
    uuid?: string;
    name: string;
    members: any;
    manager: string;
    description: string;
    created_by: string;
}

export default class TenantDepartmentController extends BaseController {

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
            /* D6, the department instance: the same defect as C7 and as
               ivrDelete next door. This used to set forward_call_actions to
               NULL on every number whose business-hours slot named the
               department, and that column is the NUMBER's whole routing
               record -- opening hours, holidays, welcome greeting, hold music,
               geographic routing -- not the department's.

               Now the slot that named the department is emptied and the rest
               is left exactly as it was. The closed-hours slots are covered
               too, which the old statement never looked at. */
            const departmentUuid = String(uuid ?? "").trim();
            if (departmentUuid) {
                const numbers: any[] = await sequelize.query(
                    `
                        SELECT uuid, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND deleted_at IS NULL
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions <> ''
                            AND CAST(forward_call_actions AS CHAR) LIKE :needle
                        `,
                    {
                        replacements: { company_uuid, needle: `%${departmentUuid}%` },
                        type: QueryTypes.SELECT,
                    },
                );

                for (const number of numbers) {
                    const result = stripTargetFromNumberRouting(
                        number.forward_call_actions,
                        departmentUuid,
                    );
                    if (!result.changed) continue;
                    await sequelize.query(
                        `
                            UPDATE did_numbers
                            SET forward_call_actions = :forward_call_actions
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                        `,
                        {
                            replacements: {
                                uuid: number.uuid,
                                company_uuid,
                                forward_call_actions: JSON.stringify(result.value),
                            },
                            type: QueryTypes.UPDATE,
                        },
                    );
                    console.log(
                        `TenantDepartmentController.remove: took department ${departmentUuid} out of number ${number.uuid}:`,
                        JSON.stringify(result.cleared),
                    );
                }
            }

            /* The clean-up is BEFORE the delete on purpose, the same as
               ivrDelete. A failure now leaves the department alive and the
               numbers repairable instead of the department gone and the
               numbers pointing at a uuid that no longer resolves. Pressing
               delete again is safe: an already-empty slot reports
               changed: false and is not written twice. Not a transaction. */
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                `department/delete/${uuid}`, // Tenant API endpoint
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
