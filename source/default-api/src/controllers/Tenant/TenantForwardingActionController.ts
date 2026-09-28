import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { IRequestTenant } from "@/interfaces/IRequestBody";
import {
    CampaignApiError,
    CampaignApiService,
} from "@/services/CampaignApiService";
import User from "@/models/User";
import Site from "@/models/Site";
import Role from "@/models/Role";
import CustomRole from "@/models/CustomRole";
import RoleFeature from "@/models/RoleFeature";
import { Op, Sequelize } from "sequelize";

interface IDepartment {
    uuid?: string;
    name: string;
    members: any;
    manager: string;
    description: string;
    created_by: string;
}

export default class TenantForwardingActionController extends BaseController {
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
        const { db_name, plan_uuid, company_uuid } = req.auth as IAuth;
        const body: IRequestTenant = req.body;
        try {
            const { limit = 100, page = 1, sort, site_uuid, type, search } = body;
            const offset = (page - 1) * limit;

            if (type == "EXTENSION" || type == "VOICEMAIL") {
                let where: any = {};
                if (site_uuid) {
                    const validateSite = await Site.findOne({
                        where: { uuid: site_uuid },
                    });
                    if (!validateSite) {
                        return res.status(422).json({ message: "Invalid Site ID" });
                    }
                    where = {
                        site_uuid,
                        company_uuid,
                    };

                    if (search) {
                        const searchTerm = search.trim();

                        where = {
                            site_uuid,
                            company_uuid,
                            [Op.or]: [
                                { email: { [Op.like]: `%${searchTerm}%` } },
                                { extension: { [Op.like]: `%${searchTerm}%` } },
                                {
                                    [Op.or]: [
                                        Sequelize.where(
                                            Sequelize.fn(
                                                "concat",
                                                Sequelize.col("first_name"),
                                                " ",
                                                Sequelize.col("last_name"),
                                            ),
                                            { [Op.like]: `%${searchTerm}%` },
                                        ),
                                        Sequelize.where(
                                            Sequelize.fn(
                                                "concat",
                                                Sequelize.col("last_name"),
                                                " ",
                                                Sequelize.col("first_name"),
                                            ),
                                            { [Op.like]: `%${searchTerm}%` },
                                        ),
                                    ],
                                },
                            ],
                        };
                    }
                }

                const queryObject: any = {
                    where,
                    include: [
                        {
                            model: Role,
                            as: "role_data",
                            required: false,
                            include: [
                                {
                                    model: RoleFeature,
                                    as: "plan_role_feature",
                                    where: { plan_uuid: plan_uuid },
                                    required: false,
                                    attributes: ["permission"],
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
                    limit,
                    offset,
                    order: [[sort?.key ?? "created_at", sort?.desc ?? "desc"]],
                };

                let { count, rows } = await User.findAndCountAll(queryObject);


                if (rows.length > 0) {
                    rows = await Promise.all(
                        rows.map(async (user: any) => {
                            const userData = user.toJSON();
                            if (userData?.role_data?.plan_role_feature?.permission) {
                                userData.role_data.permission = userData.role_data.plan_role_feature.permission;
                                delete userData.role_data.plan_role_feature;
                            }
                            const country_info = await super.getCountryInfo(userData.phone);
                            return {
                                ...userData,
                                country_info,
                            };
                        }),
                    );
                }

                const totalPages = Math.ceil(count / limit);

                let response = {
                    success: true,
                    data: {
                        message: "Success",
                        result: {
                            limit,
                            currentPage: page,
                            totalItems: count,
                            totalPages,
                            rows,
                        },
                    },
                };

                return res.status(200).json(response);
            }

            // Call the tenant API using the service
            if (type == "DEPARTMENT" || type == "IVR") {
                const tenantApiResponse = await TenantApiService.callTenantApi(
                    db_name,
                    "forwarding-action/type", // Tenant API endpoint
                    "POST",
                    body, // Data if it's a POST request
                    req?.auth,
                );
                return res.status(200).json(tenantApiResponse.data);
            }

            if (type == "QUEUE") {
                const campaignApiResponse = await CampaignApiService.callCampaignApi(
                    "queue/list",
                    "POST",
                    body,
                    req?.auth,
                );
                return res.status(200).json(campaignApiResponse.data);
            }

            // Handle the response (pass it back to client)
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service,
                });
            } else if (error instanceof CampaignApiError) {
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service,
                });
            } else {
                // Handle generic errors
                return res.status(500).json({ message: "Something went wrong" });
            }
        }
    }
}
