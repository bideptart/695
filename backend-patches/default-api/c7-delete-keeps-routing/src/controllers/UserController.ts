import { Response, Request } from "express";
import User from "../models/User";
import { sendSuccess } from "../helpers/responseHelper";
import USER from "../responses/userResponse";
import BaseController from "./BaseController";
import { IRequest, IAuth } from "../interfaces/IRequest";
import Company from "@/models/Company";
import API_RESPONSE from "@/responses/globalResponse";
import {
    createUserValidator,
    velidateNotificationSettings,
} from "@/validators/UserValidator";
import Plan from "@/models/Plan";
import Role from "@/models/Role";
import { paginate } from "@/utils/paginate";
import {
    buildMetadataListPatch,
    createPaymentIntent,
    listSavedCards,
    updatePaymentIntentMetadata,
} from "@/helpers/stripeHelper";
import { createCredentials } from "@/helpers/stunHelper";
import Site from "@/models/Site";
import {
    Op,
    fn,
    col,
    Sequelize,
    Transaction,
    where,
    QueryTypes,
} from "sequelize";
import { IRequestBody } from "@/interfaces/IRequestBody";
import { sequelize } from "../config/database";
import { sendEmail } from "@/helpers/emailHelper";
import DIDNumber from "@/models/DIDNumber";
import RateCard from "@/models/Admin/RateCard";
import CallRate from "@/models/Admin/CallRate";
import { IQuery } from "@/interfaces/IQuery";
import AiMongoService from "@/services/AiMongoService";
import { isValidJson } from "@/utils";
import fs from "fs";
import { hash, genSalt } from "bcryptjs";
import TempUser from "@/models/TempUser";
import { ISendVoicemailData } from "@/interfaces/ISmsRequest";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import RequestPlan from "@/models/RequestPlan";
import CompanyLicense from "@/models/CompanyLicense";
import CommonHelper from "@/helpers/CommonHelper";
import {
    stripExtensionFromNumberRouting,
    stripExtensionFromPersonForwarding,
} from "@/helpers/removalRouting";
import { ownerFromRouting } from "@/lib/numberOwner";
import moment from "moment";
import Billing from "@/models/Billing";
import Stripe from "stripe";
import { ValidationError } from "joi";
import Country from "@/models/Country";
import { generatePassword } from "@/helpers/authHelper";
import { SmsController } from "./SmsController";
import { userStatus } from "@/validators/AuthValidator";
import AuthController from "./AuthController";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import CustomRole from "@/models/CustomRole";
import RoleFeature from "@/models/RoleFeature";
import { CampaignApiService } from "@/services/CampaignApiService";
import Card from "@/models/Card";
import { SocketApiService } from "@/services/SocketApiService";
import QueueModel from "@/models/QueueModel";
import QueueAgentModel from "@/models/QueueAgentModel";
import SmsRate from "@/models/Admin/SmsRate";
import { getString } from "@/utils/request";
import { log } from "util";
import { NatsController } from "./NatsController";
import WebsiteSettings from "@/models/Admin/Organisation";

interface UpsertRequest {
    first_name?: string;
    last_name?: string;
    site_uuid?: string;
    role_uuid?: string;
    custom_role_uuid?: string;
    profile?: string;
    caller_id?: string;
    job_title?: string;
    settings?: any;
    greetings?: string;
    call_forwarding?: string;
}

interface NotificationPreferences {
    email?: boolean;
    socket?: boolean;
    sms?: boolean;
    push?: boolean;
}

interface NotificationSetting {
    voicemail?: NotificationPreferences;
    missed?: NotificationPreferences;
    sms?: NotificationPreferences;
    forgot_password?: NotificationPreferences;
}

export default class UserController extends BaseController {
    public async info(req: IRequest, res: Response): Promise<object> {
        const {
            company_uuid,
            website_uuid,
            uuid,
            status,
            current_device_uuid,
        } = req.auth as IAuth;

        const model: any = await Company.findOne({
            attributes: [
                "uuid",
                "payment_status",
                "db_name",
                "plan_uuid",
                "amount",
                "plan_duration",
                "plan_start_date",
                "plan_expiration_date",
                "plan_status",
                "address",
                "call_duration",
                "call_duration_used",
                "toll_free_duration",
                "toll_free_duration_used",
                "credits",
                "ai_message_free_reply",
                "ai_call_free_minutes",
                "allow_country",
                "allow_sms_countries",
                "allow_fax_countries",
                "allow_did_countries",
                "plan_features",
                "is_trial",
                "plan_features_temp",
                "payment_verified",
                "free_did",
                ["licenses", "total_licenses"],
            ],
            where: {
                uuid: company_uuid,
            },
            raw: true,
        });

        const lastBilling = await Billing.findOne({
            where: {
                company_uuid,
                type: "Plan Payment",
            },
            order: [["created_at", "DESC"]],
            raw: true,
        });

        model.last_billing = lastBilling;

        const revokedLicenses = await CompanyLicense.count({
            where: {
                company_uuid: company_uuid,
                is_license_revoked: true,
            },
        });
        let upcomingLicenseBilling = Number(
            Number(model?.total_licenses) - Number(revokedLicenses),
        );

        const user_info = await User.findOne({
            attributes: [
                "uuid",
                "password",
                "extension",
                "caller_id",
                "profile",
                "notification_settings",
                "email",
                "phone",
                "role",
                "role_uuid",
                "custom_role_uuid",
                "first_name",
                "last_name",
                "job_title",
                "site_uuid",
                "socket_status",
                "auto_recharge_setting",
                "low_balance_settings",
                "call_forwarding",
                "settings",
                "greetings",
                "permission",
            ],
            include: [
                {
                    model: Site,
                    as: "site_detail",
                    attributes: ["name"],
                },
                {
                    model: DIDNumber,
                    as: "did_detail",
                    attributes: ["did_name"],
                },
                {
                    model: Role,
                    as: "role_data",
                    required: false,
                    include: [
                        {
                            model: RoleFeature,
                            as: "plan_role_feature",
                            where: {
                                plan_uuid: model?.plan_uuid,
                            },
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
            where: {
                uuid,
            },
        });
        let phone_no = user_info?.phone;
        let domain: string =
            (model?.db_name ?? "").replace("mcm_", "") + ".mycountrymobile.com";
        let sip_credentials: any = createCredentials(user_info?.extension ?? 0);
        sip_credentials = {
            ...sip_credentials,
            extension: user_info?.extension ?? "",
            password: user_info?.password ?? "",
            domain,
            caller_id: user_info?.caller_id,
        };

        const didCounts: any[] = await DIDNumber.count({
            where: {
                company_uuid: company_uuid,
                type: {
                    [Op.in]: ["F", "P"],
                },
            },
            group: ["type"],
        });
        const free_did = Number(
            didCounts.find((didCount: any) => didCount.type === "F")?.count ?? 0,
        );
        const paid_did = Number(
            didCounts.find((didCount: any) => didCount.type === "P")?.count ?? 0,
        );

        const assigned_did = await DIDNumber.findAll({
            attributes: [
                "did_name",
                "did_number",
                "did_country",
                "did_city",
                "did_state",
                "did_name",
                "buy_date",
                "renewal_date",
                "monthly_cost",
                "type",
                "did_type",
                "forward_call_actions",
            ],
            where: {
                user_uuid: uuid,
            },
        });

        let countryInfo = await super.getCountryInfo(phone_no);
        let user_data: any = user_info?.toJSON();

        // These fields are needed for the top-level response and SIP credentials,
        // but were not part of the previous user_info response object.
        delete user_data?.password;
        delete user_data?.socket_status;
        delete user_data?.call_forwarding;
        delete user_data?.settings;
        delete user_data?.greetings;

        if (user_data?.role !== "ADMIN") {
            delete model?.plan_features_temp;
        }

        if (user_data?.role_data?.plan_role_feature?.permission) {
            user_data.role_data.permission =
                user_data.role_data.plan_role_feature.permission;
            delete user_data.role_data.plan_role_feature;
        }

        const response: any = {
            uuid,
            status,
            user_info: user_data,
            countryInfo,
            company_info: model,
            sip_credentials,
            free_did: free_did,
            paid_did: paid_did,
        };

        response["caller_id"] = user_info?.caller_id ?? "";
        response["profile"] = user_info?.profile ?? "";
        response["notification_settings"] = user_info?.notification_settings ?? null;
        response["call_forwarding"] = user_info?.call_forwarding ?? null;
        response["settings"] = user_info?.settings ?? null;
        response["greetings"] = user_info?.greetings ?? null;
        response["socket_status"] = user_info?.socket_status ?? null;
        response["assigned_did"] = assigned_did.length > 0 ? assigned_did : null;
        response["company_info"].allow_country = response["company_info"].allow_country;
        response["device_token"] = current_device_uuid;

        // if (role === "ADMIN") {
        const fetchAvailableLicenses = await User.count({
            where: {
                company_uuid,
            },
        });
        response["purchased_licenses"] = fetchAvailableLicenses;

        const plan: any = await Plan.findOne({
            where: {
                uuid: model?.plan_uuid,
            },
            attributes: [
                "uuid",
                "plan_name",
                "licenses",
                "cost",
            ],
        });

        // Fetch Plan Requests separately
        const plan_requests = await RequestPlan.findOne({
            where: {
                company_uuid,
            },
            include: [
                {
                    model: Plan,
                    as: "plan",
                    // attributes: [
                    //   "uuid",
                    //   "plan_name",
                    // ], // Fetch plan details
                },
            ],
        });

        const plan_label = AuthController.getPlanLabel(
            Number(model?.plan_duration),
        );
        let plan_cost: any;
        for (let cost of plan?.cost) {
            if (plan_label == cost?.type) {
                plan_cost = await CommonHelper.getPlanCost(cost);
            }
        }

        response["plan_info"] = {
            ...plan,
            plan_cost: plan_cost,
            plan_requests: plan_requests ?? null, // Attach Plan Requests if available
        };
        response["upcoming_invoice_amount"] = Number(
            Number(plan_cost) * upcomingLicenseBilling,
        );
        response["revoked_licenses"] = revokedLicenses;

        const googleDetails = await CommonHelper.getGoogleDetails(company_uuid, website_uuid);
        response["google_client_id"] = googleDetails?.web?.client_id ?? null;

        // }

        return sendSuccess(res, "Success", response);
    }

    public async userInfoById(req: any, res: Response): Promise<any> {
        try {
            const { uuid } = req?.body;

            if (!uuid) {
                super.sendError(res, "User does not exist!");
            }
            const user: any = await User.findOne({
                where: {
                    uuid,
                },
                attributes: {
                    include: [
                        "uuid",
                        "company_uuid",
                        "site_uuid",
                        "role",
                        "role_uuid",
                        "custom_role_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "status",
                    ],
                },
                include: [
                    {
                        model: Company,
                        as: "company",
                        attributes: [
                            "amount",
                            "plan_uuid",
                            "db_name",
                            "plan_status",
                        ],
                        required: true,
                    },
                ],
            });

            let response: any = {
                ...user.toJSON(),
                ...(user.toJSON()?.company ?? {}),
            };
            const domain = response?.company.db_name
                .replace("mcm_", "")
                .concat(process.env.DOMAIN_SUFFIX ?? "")
                .replace("@", ".");
            response.domain = domain;
            delete response["company"];

            return sendSuccess(res, "Success", response);
        } catch (error: any) {
            super.sendError(res, `${error?.message}`);
        }
    }

    public async getUserByExtension(
        req: IRequest,
        res: Response,
    ): Promise<any> {
        const { extension } = req.body as any;

        const user = await User.findOne({
            where: { company_uuid: req?.auth?.company_uuid, extension, deleted_at: null },
        });

        if (!user) {
            return super.sendError(res, "User not found", 404);
        }

        return {
            data: {
                success: true,
                data: user,
            },
        };
    }

    //zappier routes
    public async me(req: IRequest, res: Response): Promise<object> {
        return sendSuccess(res, "Success", []);
    }
    public async sendMessage(req: IRequest, res: Response): Promise<object> {
        return sendSuccess(res, "Success", []);
    }
    public async getVirtualNumber(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        return sendSuccess(res, "Success", []);
    }
    public async addZapierContact(req: any, res: Response): Promise<any> {
        const { name, email } = req.body;

        if (!name || !email) {
            return res.status(422).json({
                error: "Name and Email are required",
            });
        }

        //try {
        const [result] = await sequelize.query(
            `INSERT INTO contacts (name, email, created_at, updated_at)
       VALUES (?, ?, NOW(), NOW())`,
            {
                replacements: [name, req.body],
                type: QueryTypes.INSERT,
            },
        );

        return res.status(201).json({
            success: true,
            contactId: result,
        });
        // } catch (err) {
        //   console.error('Insert Error:', err);
        //   return res.status(500).json({ success: false, error: 'Failed to save contact' });
        // }
    }

    public async getUserDetail(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params as {
            uuid: string;
        };
        const company_uuid = req.auth?.company_uuid;

        const getUserDetail = await User.findOne({
            where: {
                uuid: uuid,
                company_uuid,
            },
            attributes: ["first_name", "last_name", "extension"],
        });

        if (!getUserDetail) return super.sendError(res, "User does not exist!");

        return sendSuccess(res, "Success", getUserDetail.dataValues);
    }

    public async infoViaEmail(req: Request, res: Response): Promise<object> {
        const { email }: any = req.body;
        let user = (await User.findOne({
            where: {
                email,
            },
        })) as User;

        const model: any = await Company.findOne({
            attributes: [
                "uuid",
                "payment_status",
                "db_name",
                "plan_uuid",
                "amount",
                "plan_duration",
                "plan_start_date",
                "plan_expiration_date",
                "plan_status",
                "address",
                ["licenses", "total_licenses"],
            ],
            where: {
                uuid: user.company_uuid,
            },
            raw: true,
        });
        const response: any = {
            company_info: model,
        };
        const plan: any = await Plan.findOne({
            where: {
                uuid: model?.plan_uuid,
            },
        });

        // Fetch Plan Requests separately
        const plan_requests = await RequestPlan.findOne({
            where: {
                company_uuid: user.company_uuid,
            },
            include: [
                {
                    model: Plan,
                    as: "plan",
                    // attributes: [
                    //   "uuid",
                    //   "plan_name",
                    // ], // Fetch plan details
                },
            ],
        });

        const plan_label = AuthController.getPlanLabel(
            Number(model?.plan_duration),
        );
        let plan_cost: any;
        for (let cost of plan?.cost) {
            if (plan_label == cost?.type) {
                plan_cost = await CommonHelper.getPlanCost(cost);
            }
        }

        response["plan_info"] = {
            ...plan,
            plan_cost: plan_cost,
            plan_requests: plan_requests ?? null, // Attach Plan Requests if available
        };

        return sendSuccess(res, "Success", response);
    }

    public async list(req: IRequest, res: Response): Promise<object> {
        const { company_uuid, uuid, plan_uuid } = req.auth as IAuth;
        const {
            search = null,
            page = 1,
            limit = 50,
            filter = [],
            displayType = null,
        } = req.body as IRequestBody & { displayType?: string | null };

        const offset = (page - 1) * limit;
        const where: any = {
            company_uuid,
        };

        const includeSite = {
            model: Site,
            as: "site",
            attributes: ["name"],
            required: false,
        } as any;

        const includeRole = {
            model: Role,
            as: "role_data",
            required: false,
            include: [
                {
                    model: RoleFeature,
                    as: "plan_role_feature",
                    where: {
                        plan_uuid: plan_uuid,
                    },
                    attributes: ["permission"],
                    required: false,
                },
            ],
            attributes: ["name", "description"],
        } as any;

        const includeCustomRole = {
            model: CustomRole,
            as: "custom_role_data",
            attributes: ["name", "permission", "description"],
            required: false,
        } as any;

        const includeDid = {
            model: DIDNumber,
            as: "assigned_did",
            attributes: [
                "did_number",
                "did_country",
                "did_city",
                "did_state",
                "did_name",
                "buy_date",
                "renewal_date",
                "monthly_cost",
                "type",
                "did_type",
                "forward_call_actions",
            ],
            required: false,
            where: {
                company_uuid: company_uuid,
            },
        } as any;

        if (Array.isArray(filter) && filter.length) {
            filter.forEach((_value) => {
                const { key, value } = _value;
                if (key === "site_name") {
                    includeSite["where"] = {
                        name: {
                            [Op.like]: `${value}%`,
                        },
                    };
                } else if (key === "role") {
                    if (Array.isArray(value)) {
                        const roleValues = value.filter(
                            (item): item is string =>
                                typeof item === "string" &&
                                item.trim().length > 0,
                        ).map((item) => item.trim());

                        if (roleValues.length) {
                            where[key] = {
                                [Op.in]: roleValues,
                            };
                        }
                    } else if (typeof value === "string" && value.trim().length > 0) {
                        where[key] = value.trim();
                    }
                } else {
                    where[key] = {
                        [Op.like]: `%${value}%`,
                    };
                }
            });
        }

        if (search) {
            where[Op.or] = [
                {
                    email: {
                        [Op.like]: `${search}%`,
                    },
                },
                {
                    extension: {
                        [Op.like]: `${search}%`,
                    },
                },
                Sequelize.where(
                    fn("CONCAT", col("first_name"), " ", col("last_name")),
                    {
                        [Op.like]: `%${search}%`,
                    },
                ),
            ];
        }

        if (displayType === "dropdown") {
            const users = await User.findAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "site_uuid",
                    "role",
                    "role_uuid",
                    "custom_role_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "extension",
                    "profile",
                    "phone",
                    "caller_id",
                    // "job_title",
                    // "settings",
                    // "greetings",
                    // "call_forwarding",
                    // "role",
                    // "role_uuid",
                    // "custom_role_uuid",
                    // "permission",
                    // "socket_status",
                    "created_at",
                ],
                where,
                order: [["created_at", "DESC"]],
                offset,
                limit,
            });

            return sendSuccess(res, API_RESPONSE.SUCCESS, { rows: users });
        }

        const users = await User.findAndCountAll({
            attributes: [
                "uuid",
                "first_name",
                "last_name",
                "email",
                "extension",
                "profile",
                "phone",
                "site_uuid",
                "caller_id",
                "job_title",
                "settings",
                "greetings",
                "call_forwarding",
                "role",
                "role_uuid",
                "custom_role_uuid",
                "permission",
                "socket_status",
                "created_at",
            ],
            where,
            include: [includeSite, includeRole, includeCustomRole, includeDid],
            order: [["created_at", "DESC"]],
            offset,
            limit,
        });

        users.rows = await Promise.all(
            users.rows.map(async (user: any) => {
                const userData = user.toJSON();
                if (userData?.role_data?.plan_role_feature?.permission) {
                    userData.role_data.permission =
                        userData.role_data.plan_role_feature.permission;
                    delete userData.role_data.plan_role_feature;
                }
                const country_info = await super.getCountryInfo(userData.phone);
                return {
                    ...userData,
                    country_info,
                };
            }),
        );

        return sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, users, {
                limit,
                page,
            }),
        );
    }

    public async listChat(req: IRequest, res: Response): Promise<object> {
        try {
            const { company_uuid, agent_uuid, queue_uuid } = req.body;
            let queueId = queue_uuid;

            if (!queueId) {
                const userData: any = await User.findOne({
                    where: { company_uuid, role: "ADMIN" },
                    include: [
                        {
                            model: Company,
                            as: "company",
                            attributes: [
                                "amount",
                                "stripe_token",
                                "plan_uuid",
                                "db_name",
                                "plan_status",
                            ],
                            required: true,
                        },
                    ],
                    attributes: {
                        exclude: ["auto_recharge_setting", "low_balance_settings"],
                    },
                });

                const mongoAgent = await AiMongoService.findAgent(userData, "chat", {
                    uuid: agent_uuid,
                });

                queueId =
                    mongoAgent?.forward_call_actions?.call_handling?.business_hours
                        ?.value;

                if (!queueId) {
                    const tenantResponse = await TenantApiService.callTenantApi(
                        userData?.company?.db_name,
                        "ai/chat-agent/info", // Tenant API endpoint
                        "POST",
                        {
                            uuid: agent_uuid,
                        },
                        userData,
                    );

                    const tenantData = tenantResponse?.data?.data?.result;

                    queueId =
                        tenantData?.forward_call_actions?.call_handling?.business_hours
                            ?.value;
                }
            }

            if (!queueId) {
                return sendSuccess(res, API_RESPONSE.SUCCESS, { rows: [] });
            }

            const campaignResponse = await CampaignApiService.callCampaignApi(
                "queue/public-info",
                "POST",
                { queue_uuid: queueId },
            );
            const campaignData = campaignResponse?.data?.data?.result;

            const rows = campaignData?.queue?.members;

            return sendSuccess(res, API_RESPONSE.SUCCESS, { rows });
        } catch (error) {
            return sendSuccess(res, API_RESPONSE.SUCCESS, { rows: [] });
        }
    }

    public async delete(req: IRequest, res: Response): Promise<object> {
        const uuid = getString(req.params.uuid);
        if (!uuid) return super.sendError(res, "Invalid user uuid");
        const {
            uuid: user_uuid,
            company_uuid,
            db_name,
            first_name,
            last_name,
            extension: logged_user_extension,
        } = req.auth as IAuth;
        const body = req.body;

        const findUser = await User.findOne({
            where: {
                uuid,
                company_uuid,
            },
        });
        if (!findUser) {
            return super.sendError(res, `User not found`);
        }

        if (String(findUser.role ?? "").trim().toUpperCase() === "ADMIN") {
            return super.sendError(res, "ADMIN user cannot be deleted", null, 403);
        }

        let transaction: Transaction = await sequelize.transaction();
        try {
            // await User.update(
            //   { caller_id: "" }, // Set the field to an empty string
            //   { where: { uuid } } // Specify the record by UUID
            // );
            await User.destroy({
                where: {
                    uuid,
                    company_uuid,
                },
                transaction,
            });

            await DeviceSecurity.destroy({
                where: {
                    user_uuid: uuid,
                    company_uuid,
                },
                transaction,
            });

            await CompanyLicense.update(
                {
                    user_uuid: null,
                },
                {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                },
            );

            /* What was taken out of other people's routing, for the log. */
            const routingCleared: Array<{ kind: string; id: string; slots: string[] }> = [];

            const extension = findUser?.extension;
            if (extension) {
                /* Numbers that forwarded to this person: take out that one
                   target and keep the rest of the number's routing (hours,
                   holidays, greeting, hold music, voicemail, recording rules,
                   caller-id display) exactly as it was.

                   C7: this runs BEFORE ownership is cleared. It used to run
                   after a blanket update that had already set
                   forward_call_actions to NULL, so the numbers this SELECT
                   exists to protect no longer matched it -- the person's own
                   number, which is what a company makes its main number, got
                   the blunt path. See helpers/removalRouting.ts for what each
                   slot becomes. */
                const numbers: any[] = await sequelize.query(
                    `
                        SELECT uuid, did_number, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions LIKE :needle
                        `,
                    {
                        /* A broad text match (the extension may be stored as a
                           number or a string); the helper decides precisely. */
                        replacements: { needle: `%${String(extension)}%`, company_uuid },
                        type: QueryTypes.SELECT,
                        transaction,
                    },
                );

                for (const number of numbers) {
                    const result = stripExtensionFromNumberRouting(
                        number.forward_call_actions,
                        extension,
                    );
                    if (!result.changed) continue;
                    await DIDNumber.update(
                        { forward_call_actions: JSON.stringify(result.value) },
                        { where: { uuid: number.uuid, company_uuid }, transaction },
                    );
                    routingCleared.push({
                        kind: "number",
                        id: String(number.did_number ?? number.uuid),
                        slots: result.cleared,
                    });
                }

                /* Colleagues whose personal forwarding pointed at this person:
                   take out that one target. "No answer" and "closed hours" fall
                   back to the colleague's OWN voicemail; nothing is ever
                   repointed at the person doing the removing. */
                const users: any[] = await sequelize.query(
                    `
                        SELECT uuid, first_name, last_name, extension, call_forwarding
                        FROM users
                        WHERE company_uuid = :company_uuid
                            AND uuid <> :exclude_uuid
                            AND deleted_at IS NULL
                            AND CAST(call_forwarding AS CHAR) LIKE :needle
                        `,
                    {
                        replacements: {
                            needle: `%${String(extension)}%`,
                            company_uuid,
                            exclude_uuid: uuid,
                        },
                        type: QueryTypes.SELECT,
                        transaction,
                    },
                );

                for (const user of users) {
                    const result = stripExtensionFromPersonForwarding(
                        user.call_forwarding,
                        extension,
                        {
                            extension: user.extension,
                            first_name: user.first_name,
                            last_name: user.last_name,
                        },
                    );
                    if (!result.changed) continue;
                    await sequelize.query(
                        `
                            UPDATE users
                            SET call_forwarding = :call_forwarding
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                            `,
                        {
                            replacements: {
                                uuid: user.uuid,
                                company_uuid,
                                call_forwarding: JSON.stringify(result.value),
                            },
                            type: QueryTypes.UPDATE,
                            transaction,
                        },
                    );
                    routingCleared.push({
                        kind: "person",
                        id: String(user.uuid),
                        slots: result.cleared,
                    });
                }
            }

            if (routingCleared.length) {
                console.log(
                    `UserController.delete: removed ${uuid} (ext ${extension}) from routing:`,
                    JSON.stringify(routingCleared),
                );
            }

            /* C7: OWNERSHIP ONLY. `forward_call_actions` and `settings` are the
               NUMBER's routing record, not the person's, and are never cleared
               here. The number stays in the company's pool with its hours,
               holidays, greeting, hold music, voicemail and recording rules
               intact; only the slot that named this person was emptied above. */
            const heldNumbers: any[] = await sequelize.query(
                `
                    SELECT uuid, forward_call_actions
                    FROM did_numbers
                    WHERE company_uuid = :company_uuid AND user_uuid = :uuid
                    `,
                {
                    replacements: { company_uuid, uuid },
                    type: QueryTypes.SELECT,
                    transaction,
                },
            );

            await DIDNumber.update(
                {
                    user_uuid: null,
                    type: "P",
                },
                {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                },
            );

            /* The bulk hook can only see the update's own values, so it settles
               every one of them at "none". Re-derive each row from the routing
               it kept, the way models/DIDNumber.ts derives it on every write.

               Here that is a static import, so it either resolves when this is
               built or nothing builds at all. The COMPILED twin cannot rely on
               that -- it reaches the derivation across a file boundary in a
               running process, and a models/DIDNumber.js rolled back to one
               without it would throw inside this transaction and stop every
               removal in every company. So the dist block carries the same
               rule inline as a fallback. If this derivation changes, change
               that copy in the same commit. */
            for (const number of heldNumbers) {
                const owner = ownerFromRouting(number.forward_call_actions, null);
                await DIDNumber.update(owner, {
                    where: { uuid: number.uuid, company_uuid },
                    transaction,
                    hooks: false,
                });
            }

            await CommonHelper.cleanupDeletedUserReferences(uuid, transaction);

            void SocketApiService.callSocketApi(
                "account-delete",
                "POST",
                {
                    uuid,
                    company_uuid,
                    role: String(findUser.role ?? "").trim().toUpperCase(),
                },
            ).catch((error: any) => {
                console.error(
                    "UserController ~ delete ~ account-delete failed:",
                    error?.message || error,
                );
            });

            await transaction.commit();

            try {
                // Call the tenant API using the service
                const depTenantApiResponse =
                    await TenantApiService.callTenantApi(
                        db_name,
                        `department/delete-member-status/${uuid}`, // Tenant API endpoint
                        "POST",
                        {
                            ...body,
                            extension,
                            logged_user_uuid: user_uuid,
                            logged_user_name: `${first_name} ${last_name}`,
                            logged_user_extension: logged_user_extension,
                        }, // Data if it's a POST request
                        req?.auth,
                    );

                // Handle the response (pass it back to client)
                // return res.status(200).json(depTenantApiResponse.data);

                const ivrTenantApiResponse =
                    await TenantApiService.callTenantApi(
                        db_name,
                        `ivr/delete-member-status`, // Tenant API endpoint
                        "POST",
                        {
                            ...body,
                            extension,
                            logged_user_uuid: user_uuid,
                            logged_user_name: `${first_name} ${last_name}`,
                            logged_user_extension: logged_user_extension,
                        }, // Data if it's a POST request
                        req?.auth,
                    );
            } catch (error) {
                if (error instanceof TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error?.service,
                    });
                } else {
                    // Handle generic errors
                    return res.status(500).json({
                        message: "Something went wrong",
                    });
                }
            }
        } catch (error: any) {
            await transaction.rollback();
            return super.sendError(res, error?.message);
        }

        return super.sendSuccess(res, USER.DELETE);
    }

    public async roles(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const { page = 1, limit = 25 } = req.body as IRequestBody;
        const offset = (page - 1) * limit;

        const model = await Role.findAndCountAll({
            where: {
                company_uuid,
            },
            limit,
            offset,
            order: [["created_at", "DESC"]],
        });

        return sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, model, {
                limit,
                page,
            }),
        );
    }

    public async addMember(req: IRequest, res: Response): Promise<object> {
        const { company_uuid, email, uuid, domain, extension, caller_id } =
            req.auth as IAuth;
        const userData: any = req.auth;
        const {
            users,
            site_uuid,
            payment = null,
        } = req.body as {
            users: Array<{
                [key: string]: any;
            }>;
            payment: {
                [key: string]: any;
            } | null;
            site_uuid: string;
        };

        const errors: Array<{
            index: number;
            error: string;
        }> = [];

        const values: Array<any> = [];
        const extensions: Array<any> = [];
        const emails: Array<any> = [];

        let index: number = 0;
        /**
         * VALIDATE EACH USER IN LOOP
         */
        for (let user of users) {
            user.password = user?.password
                ? user?.password
                : generatePassword();
            const salt = await genSalt(10);
            let hashedPassword = await hash(
                !user?.password ? "Country@123" : user?.password,
                salt,
            );

            const { error, value } = createUserValidator.validate(user);
            if (error) {
                errors.push({
                    index,
                    error: error.details[0].message,
                });
            } else {
                if (await CommonHelper.isBreachedPassword(value.password)) {
                    errors.push({
                        index,
                        error: "This password has been found in a data breach. Please choose a different password.",
                    });
                    index++;
                    continue;
                }
                const emailCheck = await User.findOne({
                    where: {
                        [Op.or]: [
                            {
                                email: value.email,
                            }, // Check for the provided email
                            {
                                phone: CommonHelper.sanitizePhoneNumber(
                                    value.phone,
                                ),
                            }, // Check for the provided phone
                        ],
                    },
                });
                if (!emailCheck) {
                    const extensionCheck = await User.count({
                        where: {
                            extension: value.extension,
                            company_uuid,
                        },
                    });
                    let getCustomRole: any;
                    if (value.custom_role_uuid) {
                        getCustomRole = await CustomRole.findOne({
                            where: {
                                uuid: value.custom_role_uuid,
                            },
                            attributes: ["uuid", "role_uuid", "name"],
                        });
                        if (getCustomRole) {
                            const getParentRole = await Role.findOne({
                                where: {
                                    uuid: getCustomRole?.role_uuid,
                                },
                                attributes: ["uuid", "name"],
                            });
                            if (getParentRole) {
                                value.role_uuid = getParentRole?.uuid;
                            } else {
                                return super.sendError(
                                    res,
                                    "System role not assigned to custom role",
                                );
                            }
                        } else {
                            return super.sendError(
                                res,
                                "Custom role does not exist",
                            );
                        }
                    }

                    if (extensionCheck === 0) {
                        if (!extensions.includes(value.extension)) {
                            if (!emails.includes(value.email)) {
                                extensions.push(value.extension);
                                emails.push(value.email);
                                values.push({
                                    ...value,
                                    company_uuid,
                                    status: "ACTIVE",
                                    site_uuid,
                                    password: hashedPassword,
                                    call_forwarding:
                                        await CommonHelper.generateCallForwarding(
                                            value,
                                        ),
                                });
                            } else {
                                errors.push({
                                    index,
                                    error: `DUPLICATE EMAIL: ${value.email} in submitted form.`,
                                });
                            }
                        } else {
                            errors.push({
                                index,
                                error: `DUPLICATE EXTENSION: ${value.extension} in submitted form.`,
                            });
                        }
                    } else {
                        errors.push({
                            index,
                            error: `EXTENSION: ${value.extension} already exists.`,
                        });
                    }
                } else {
                    errors.push({
                        index,
                        error: (emailCheck.email === value.email
                            ? `EMAIL: ${value.email}`
                            : `PHONE: ${value.phone}`
                        ).concat(" already exists."),
                    });
                }
            }
            index++;
        }

        if (errors.length) {
            const message = errors.map((error) => String(error.error ?? "").trim()).filter(Boolean).join(" | ");
            return super.sendError(res, message);
        }

        /**
         * CHECK AVAILABILITY OF FREE USERS
         */

        let totalUsers = await User.count({
            where: {
                company_uuid,
            },
        });

        let provisioned: any = await Company.findOne({
            where: {
                uuid: company_uuid,
            },
            attributes: [
                "uuid",
                "licenses",
                "plan_uuid",
                "amount",
                "plan_duration",
                "stripe_token",
                "plan_expiration_date",
                "purchase_plan_detail",
                "plan_status",
                "address",
                "country",
                "state",
                "city",
                "postal_code",
            ],
        });

        let licenses = provisioned?.licenses ?? 1;

        let licenses_remaining = licenses - totalUsers;

        let users_applying = values.length;

        let total_cost: any;

        let responsePayload: any = {
            requires_action: false,
            client_secret: null,
        };
        /**
         * PAYMENT REQUIRED IF AVAILABILITY < USERS GIVEN
         */
        let planInfo: any = await Plan.findOne({
            where: {
                uuid: provisioned?.plan_uuid,
            },
        });
        let plan_duration = Number(provisioned?.plan_duration);
        let payable_users = 0;
        let placeOrder: any;
        let paymentResp: any;
        if (users_applying > licenses_remaining) {
            if (payment) {
                if (planInfo) {
                    /**
                     * TO DETECT THE GIVEN AMOUNT IS AUTHENTIC
                     */
                    payable_users = users_applying - licenses_remaining;

                    // Calculate Prorated cost
                    let { remainingDays, planDays } =
                        await CommonHelper.calculateRemainingAndPlanDays(
                            provisioned?.plan_expiration_date,
                            plan_duration,
                        );

                    let cost: any =
                        typeof provisioned?.purchase_plan_detail === "string"
                            ? JSON.parse(provisioned.purchase_plan_detail)
                            : provisioned?.purchase_plan_detail;

                    let plan_cost = await CommonHelper.getPlanCost(cost);

                    const payableCost = await CommonHelper.calculateDeductCost(
                        plan_cost,
                        planDays,
                        remainingDays,
                    );

                    // Calculate and add tax
                    let tax_calculation_id = String(
                        payment?.tax_calculation_id,
                    );
                    let { total_cost, taxResponse } =
                        await CommonHelper.getCalculatedTaxDetail(
                            tax_calculation_id,
                            payableCost,
                            payable_users,
                            provisioned?.uuid,
                        );
                    const chargeAmountInCents = Math.round(
                        Number(total_cost) * 100,
                    );

                    let saveCard: any = await CommonHelper.saveCard(
                        userData,
                        payment.payment_method_id,
                        payment?.save ?? false,
                    );

                    if (!payment.status) {
                        placeOrder = await createPaymentIntent(
                            chargeAmountInCents,
                            "usd",
                            saveCard?.customer_id ?? "",
                            payment.payment_method_id,
                            {
                                purpose: "Add Member",
                                triggered_by: "add_member",
                                actual_amount: payableCost,
                                user_uuid: uuid,
                                company_uuid: provisioned?.uuid,
                                tax_calculation_id:
                                    taxResponse?.tax_calculation_id,
                                total_license: payable_users,
                                plan_cost_obj: JSON.stringify(cost),
                                tax_amount: taxResponse?.tax_amount,
                                tax_percentage: taxResponse?.tax_percentage,
                                tax_detail: JSON.stringify(taxResponse),
                                notification_message: `${users_applying} new user has been added to your account.`,
                            },
                            provisioned?.uuid,
                        );

                        if (placeOrder.success) {
                            paymentResp = placeOrder.data;
                            if (paymentResp?.status === "succeeded") {
                            } else if (
                                paymentResp?.status === "requires_action"
                            ) {
                                responsePayload.requires_action = true;
                                responsePayload.client_secret =
                                    paymentResp?.client_secret;
                            } else {
                                return super.sendError(
                                    res,
                                    paymentResp?.last_payment_error?.message ??
                                    USER.PAYMENT_FAILURE,
                                );
                            }
                        } else {
                            return super.sendError(
                                res,
                                placeOrder.message ??
                                "Unable to create payment intent",
                            );
                        }
                    }
                } else {
                    return super.sendError(res, USER.PLAN_UNAVAILABLE);
                }
            } else {
                return super.sendError(res, USER.PAYMENT_REQUIRED);
            }
        }

        let transaction: Transaction = await sequelize.transaction();
        try {
            if (
                paymentResp?.status === "succeeded" ||
                (payment?.status == "confirmed" &&
                    users_applying > licenses_remaining) ||
                users_applying <= licenses_remaining
            ) {
                const createdUsers = await User.bulkCreate(values, {
                    validate: true,
                    individualHooks: true,
                    returning: true,
                });

                if (payable_users > 0) {
                    await Company.update(
                        {
                            licenses: licenses + payable_users,
                        },
                        {
                            where: {
                                uuid: company_uuid,
                            },
                        },
                    );
                }
                await transaction.commit();
                const getSiteInfo = await Site.findOne({
                    where: {
                        uuid: site_uuid,
                    },
                    attributes: ["country"],
                });
                const paidCompanyLicenseUuids: string[] = [];
                let remainingPaidLicenseTargets = payable_users;

                for (let user of createdUsers) {
                    try {
                        const emptyLicense = await CompanyLicense.findOne({
                            where: {
                                company_uuid: company_uuid,
                                user_uuid: null,
                            },
                            limit: 1,
                        });

                        if (emptyLicense) {
                            await emptyLicense.destroy();
                        }
                        const createdLicense: any = await CompanyLicense.create({
                            user_uuid: user?.uuid,
                            company_uuid: company_uuid,
                        });

                        if (!emptyLicense && remainingPaidLicenseTargets > 0) {
                            if (createdLicense?.uuid) {
                                paidCompanyLicenseUuids.push(createdLicense.uuid);
                            }
                            remainingPaidLicenseTargets--;
                        }

                        // await TempUser.destroy({ where: { email: user.email } });
                        let fullname = `${user?.first_name} ${user?.last_name}`;
                        let user_uuid = user?.uuid;
                        let extension = user?.extension.toString();
                        const countrySearchValue = String(getSiteInfo?.country ?? "").trim();
                        const getCountryInfo = await Country.findOne({
                            where: {
                                [Op.or]: [
                                    { countryname: countrySearchValue },
                                    { alpha2code: countrySearchValue.toUpperCase() },
                                ],
                            },
                        });

                        let defaultGeneralSetting =
                            await CommonHelper.generateDefaultGeneralSetting(
                                getCountryInfo,
                                fullname,
                                user_uuid,
                                extension,
                                user,
                            );
                        await User.update(
                            {
                                settings: defaultGeneralSetting,
                            },
                            {
                                where: {
                                    uuid: user?.uuid,
                                },
                            },
                        );
                    } catch (error) { }
                }

                const resolvedPaymentIntentId = String(
                    paymentResp?.id ??
                    payment?.payment_intent_id ??
                    payment?.payment_intent ??
                    payment?.client_secret ??
                    "",
                ).trim().split("_secret_")[0];

                if (resolvedPaymentIntentId && paidCompanyLicenseUuids.length > 0) {
                    const metadataPatch = buildMetadataListPatch(
                        "dispute_company_license_uuids",
                        paidCompanyLicenseUuids,
                    );

                    if (Object.keys(metadataPatch).length > 0) {
                        const metadataUpdate = await updatePaymentIntentMetadata(
                            resolvedPaymentIntentId,
                            metadataPatch,
                            company_uuid,
                        );

                        if (!metadataUpdate.success) {
                            console.error(
                                `Failed to save add-member dispute metadata for payment intent ${resolvedPaymentIntentId}:`,
                                metadataUpdate.message,
                            );
                        }
                    }

                    const existingBilling: any = await Billing.findOne({
                        where: { charge_token: resolvedPaymentIntentId },
                        order: [["created_at", "DESC"]],
                    });

                    if (existingBilling) {
                        let purchaseDetail: any = existingBilling.purchase_detail ?? {};

                        if (typeof purchaseDetail === "string") {
                            try {
                                purchaseDetail = JSON.parse(purchaseDetail);
                            } catch {
                                purchaseDetail = {};
                            }
                        }

                        if (purchaseDetail && !Array.isArray(purchaseDetail)) {
                            await existingBilling.update({
                                purchase_detail: {
                                    ...purchaseDetail,
                                    company_license_uuids: paidCompanyLicenseUuids,
                                },
                            });
                        }
                    }
                }

                const getWebsiteUrl = await CommonHelper.getWebsiteUrl(company_uuid);

                for (let user of users) {
                    let notificationPayloadData: any = {
                        type: "add_member",
                        email_notification: {
                            subject: "Your Account Details - Login Information",
                            body: "ADD_MEMBER_NOTIFICATION",
                            template: true,
                            data: {
                                name: `${user?.first_name} ${user?.last_name}`,
                                email: user?.email,
                                password: user?.password,
                                login_url: getWebsiteUrl,
                            },
                        },
                        socket_notification: null,
                        sms_notification: null,
                    };

                    await SmsController.sendNotification(
                        notificationPayloadData,
                        user?.email,
                        res,
                        req,
                        company_uuid ?? null,
                    );
                }

                let notificationPayloadData: any = {
                    type: "new_member",
                    email_notification: null,
                    socket_notification: {
                        data: {
                            domain: domain,
                            extension: extension,
                            type: "did_purchase",
                            from: "INTERNAL",
                            didNumber: CommonHelper.sanitizePhoneNumber(
                                caller_id,
                                false,
                            ),
                            time: new Date(),
                            description: `${users_applying} new user has been added to your account.`,
                        },
                    },
                    sms_notification: {
                        data: {
                            body: `${users_applying} new user has been added to your account.`,
                        },
                    },
                };

                await SmsController.sendNotification(
                    notificationPayloadData,
                    email,
                    res,
                    req,
                    company_uuid ?? null,
                ); // will set to payment webhook later

                responsePayload.createdUsers = createdUsers;
            }

            return super.sendSuccess(
                res,
                "Users added successfully",
                responsePayload,
            );
        } catch (error: any) {
            console.error("Transaction Error:", error.message, error); // Original error message
            await transaction.rollback();
            return super.sendError(res, error?.message);
        }
    }

    public async cardListing(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const companyInfo = await Company.findOne({
            where: {
                uuid: company_uuid,
            },
        });
        if (companyInfo) {
            const cards = await listSavedCards(
                companyInfo.stripe_token ?? "",
                company_uuid,
            );
            return super.sendSuccess(
                res,
                "Card list retrieved successfully",
                cards,
            );
        } else {
            return super.sendError(res, "Company does not exist");
        }
    }

    public async update(req: IRequest, res: Response) {
        // let { uuid } = req.params;
        let uuid = getString(req.params.uuid);
        let userData = req.auth as IAuth;
        if (!uuid) {
            uuid = userData.uuid;
        }
        let {
            first_name,
            last_name,
            profile,
            job_title,
            settings,
            greetings,
            caller_id,
            role_uuid = null,
            custom_role_uuid = null,
            call_forwarding,
        } = req.body as UpsertRequest;
        let obj: any = {};

        if (first_name) {
            obj["first_name"] = first_name;
            obj["last_name"] = last_name;
        }

        obj["profile"] = profile ?? null;

        if (job_title) {
            obj["job_title"] = job_title;
        }

        if (settings) {
            obj["settings"] = settings;
        }

        if (caller_id) {
            obj["caller_id"] = caller_id;
        }

        if (greetings) {
            obj["greetings"] = greetings;
        }

        if (call_forwarding) {
            obj["call_forwarding"] = call_forwarding;
        }

        let parsedSettings: any = {};

        if (typeof settings === "string") {
            try {
                parsedSettings = JSON.parse(settings);
            } catch {
                parsedSettings = {};
            }
        } else if (typeof settings === "object" && settings !== null) {
            parsedSettings = settings;
        }

        const roleFromSettings = parsedSettings?.role?.label;
        const isRoleUuidLike = typeof roleFromSettings === "string"
            && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roleFromSettings);

        if (roleFromSettings && !isRoleUuidLike) {
            obj["role"] = roleFromSettings;
        }

        const getUser = await User.findOne({
            where: {
                uuid: uuid,
                company_uuid: userData?.company_uuid,
            },
        });

        if (!getUser) {
            return super.sendError(res, "User not found");
        }

        if (String(getUser.role ?? "").trim().toUpperCase() === "ADMIN") {
            const isSameAdmin = String(userData.uuid) === String(getUser.uuid) && String(userData.role ?? "").trim().toUpperCase() === "ADMIN";
            if (!isSameAdmin) {
                return super.sendError(res, "Only the ADMIN user can modify this ADMIN account", null, 403);
            }
        }

        let getCustomRole: any;
        let resolvedRoleLabel: string | null = null;

        if (custom_role_uuid) {
            getCustomRole = await CustomRole.findOne({
                where: {
                    uuid: custom_role_uuid,
                },
                attributes: ["uuid", "role_uuid", "name"],
            });

            if (getCustomRole) {
                const getParentRole = await Role.findOne({
                    where: {
                        uuid: getCustomRole?.role_uuid,
                    },
                    attributes: ["uuid", "name"],
                });
                if (getParentRole) {
                    role_uuid = getParentRole?.uuid;
                    resolvedRoleLabel = getCustomRole?.name ?? null;
                } else {
                    return super.sendError(
                        res,
                        "System role not assigned to custom role",
                    );
                }
            } else {
                return super.sendError(res, "Custom role does not exist");
            }
        } else if (role_uuid) {
            const getSystemRole = await Role.findOne({
                where: { uuid: role_uuid },
                attributes: ["uuid", "name"],
            });

            if (getSystemRole) {
                custom_role_uuid = null;
                resolvedRoleLabel = getSystemRole?.name ?? null;
            } else {
                // Backward compatibility: if custom role UUID is passed in role_uuid.
                const customRoleFromRoleUuid = await CustomRole.findOne({
                    where: {
                        uuid: role_uuid,
                        company_uuid: userData?.company_uuid,
                    },
                    attributes: ["uuid", "role_uuid", "name"],
                });

                if (!customRoleFromRoleUuid) {
                    return super.sendError(res, "Role does not exist");
                }

                const getParentRole = await Role.findOne({
                    where: {
                        uuid: customRoleFromRoleUuid?.role_uuid,
                    },
                    attributes: ["uuid", "name"],
                });

                if (!getParentRole) {
                    return super.sendError(
                        res,
                        "System role not assigned to custom role",
                    );
                }

                custom_role_uuid = customRoleFromRoleUuid?.uuid;
                role_uuid = getParentRole?.uuid;
                resolvedRoleLabel = customRoleFromRoleUuid?.name ?? null;
            }
        }

        if (resolvedRoleLabel) {
            obj["role"] = resolvedRoleLabel;
        }

        let userRequestObj: any = {
            ...obj,
            notification_settings: getUser?.notification_settings,
        };

        if (role_uuid || custom_role_uuid) {
            userRequestObj.role_uuid = role_uuid;
            userRequestObj.custom_role_uuid = custom_role_uuid;

            /* socket hit on  main function */
            // if (custom_role_uuid !== getUser?.custom_role_uuid || role_uuid !== getUser?.role_uuid) {
            //     try {
            //         const socketApiResponse = await SocketApiService.callSocketApi(
            //             "role-changed", // Socket API endpoint
            //             "POST", // HTTP method
            //             [
            //                 {
            //                     user_uuid: getUser?.uuid,
            //                     extension: getUser?.extension,
            //                 },
            //             ],
            //         );
            //     } catch (error) {
            //         console.error("🚀 ~ UserController ~ update ~ error socketApiResponse:", error)
            //     }
            // }
        }

        await User.update(userRequestObj, {
            where: {
                uuid,
                company_uuid: userData?.company_uuid,
            },
        });

        await CommonHelper.profileAndRoleUpdates(req, uuid);
        return super.sendSuccess(res, "User details updated successfully");
    }

    public async upateNotificationSettings(req: IRequest, res: Response) {
        const { uuid } = req.auth as IAuth;
        const { error, value } = velidateNotificationSettings.validate(
            req.body,
        ) as {
            error: ValidationError;
            value: {
                forgot_password: object;
                missed: object;
                sms: object;
                voicemail: object;
            };
        };
        if (error) {
            return super.sendError(res, error.details[0].message, 422);
        }
        const { forgot_password, missed, sms, voicemail } =
            value as NotificationSetting;
        const settings = {
            ...(forgot_password && {
                forgot_password,
            }),
            ...(missed && {
                missed,
            }),
            ...(sms && {
                sms,
            }),
            ...(voicemail && {
                voicemail,
            }),
        };
        await User.update(
            {
                notification_settings: settings,
            },
            {
                where: {
                    uuid,
                },
            },
        );
        return super.sendSuccess(
            res,
            "Notification settings updated successfully ",
        );
    }

    public async rates(req: IRequest, res: Response) {
        const { plan_uuid } = req.auth as IAuth;
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "ASC",
            type = "outbound",
            destination,
        } = req.body as Record<string, string | undefined>;
        const limit = parseInt(length ?? "25") || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;

        const model = await Plan.findOne({
            where: {
                uuid: plan_uuid,
            },
            attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
        });

        if (model) {
            const ratecardInfo = await RateCard.findOne({
                where: {
                    uuid: type?.startsWith("out")
                        ? (model.outbound_ratecard_uuid ?? undefined)
                        : (model.inbound_ratecard_uuid ?? undefined),
                },
            });

            if (ratecardInfo) {
                const queryOptions: any = {
                    where: {
                        ratecard_uuid: type.startsWith("out")
                            ? model.outbound_ratecard_uuid
                            : model.inbound_ratecard_uuid,
                        status: "A",
                    },
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                    attributes: [
                        "dialprefix",
                        "destination",
                        "rate",
                        // "standard",
                        "billingblock",
                        "progressiveblock",
                        "description",
                        [
                            Sequelize.literal(`'${ratecardInfo.service}'`),
                            "service",
                        ],
                        [Sequelize.literal(`'${ratecardInfo.type}'`), "type"],
                    ],
                } as IQuery;

                if (search) {
                    const prefixValueArr =
                        await CommonHelper.advanceNumberFilter(search);
                    if (prefixValueArr.length > 0) {
                        queryOptions.where = {
                            ...queryOptions.where,
                            [Op.or]: [
                                {
                                    dialprefix: {
                                        [Op.in]: prefixValueArr,
                                    },
                                },
                            ],
                        };
                    }
                }
                if (destination) {
                    queryOptions.where = {
                        ...queryOptions.where,
                        destination: destination,
                    };
                }

                // Execute query
                const response = await CallRate.findAndCountAll(queryOptions);
                let responseObj = {
                    page: page,
                    limit: limit,
                    total: response.count,
                    call_rates: response.rows,
                    sms_rates: response.rows,
                };
                return sendSuccess(res, API_RESPONSE.SUCCESS, responseObj, 200);
            }
            return super.sendSuccess(res, "No ratecard found.", []);
        }
        return super.sendSuccess(res, "No plan found.", []);
    }

    // public async ratesV2Old(req: IRequest, res: Response) {
    //     const { plan_uuid } = req.auth as IAuth;
    //     const { filter, call_rate_type }: any = req.body as Record<string, string | undefined>;
    //     const type = call_rate_type ?? "outbound";

    //     const model = await Plan.findOne({
    //         where: {
    //             uuid: plan_uuid
    //         },
    //         attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
    //     });

    //     if (model) {
    //         const rateCardInfo = await RateCard.findOne({
    //             where: {
    //                 uuid: type?.startsWith("out") ? model.outbound_ratecard_uuid ?? undefined : model.inbound_ratecard_uuid ?? undefined,
    //             },
    //         });

    //         if (rateCardInfo) {
    //             const queryOptions: any = {
    //                 where: {
    //                     ratecard_uuid: type.startsWith("out") ?
    //                         model.outbound_ratecard_uuid : model.inbound_ratecard_uuid,
    //                     status: "A",
    //                 }
    //             } as IQuery;

    //             if (filter?.key === 'DIALPREFIX') {
    //                 const prefixValueArr = await CommonHelper.advanceNumberFilter(filter?.value)
    //                 if (prefixValueArr.length > 0) {
    //                     queryOptions.where = {
    //                         ...queryOptions.where,
    //                         [Op.or]: [{
    //                             "dialprefix": {
    //                                 [Op.in]: prefixValueArr
    //                             }
    //                         }]
    //                     }
    //                 }
    //             }
    //             if (filter?.key === 'COUNTRY') {
    //                 queryOptions.where = {
    //                     ...queryOptions.where,
    //                     destination: filter?.value
    //                 }
    //             }

    //             const callRate = await CallRate.findAll({
    //                 where: {
    //                     ...queryOptions.where,
    //                     type: {
    //                         [Op.in]: ["Landline", "Mobile"]
    //                     }
    //                 },
    //                 attributes: [
    //                     "dialprefix",
    //                     "destination",
    //                     "rate",
    //                     "type",
    //                     "alpha2code",
    //                     "billingblock",
    //                     "progressiveblock",
    //                     "description",
    //                 ],
    //                 limit: 2
    //             });

    //             const smsRate = await SmsRate.findAll({
    //                 where: {
    //                     ...queryOptions.where
    //                 },
    //                 attributes: [
    //                     "dialprefix",
    //                     "destination",
    //                     "rate",
    //                     "type",
    //                     "alpha2code",
    //                     "billingblock",
    //                     "progressiveblock",
    //                     "description",
    //                 ],
    //                 limit: 2
    //             });

    //             // Execute query
    //             const rateList = await CallRate.findOne(queryOptions);
    //             if (rateList) {
    //                 // const getCountryInfo = await Country.findOne({ where: { countryname: rateList?.destination } });
    //                 let responseObj: any = {
    //                     country: {
    //                         name: rateList?.destination,
    //                         iso: rateList?.alpha2code
    //                     },
    //                     call_rates: [...callRate],
    //                     sms_rates: [...smsRate],
    //                 }
    //                 return sendSuccess(
    //                     res,
    //                     API_RESPONSE.SUCCESS,
    //                     responseObj,
    //                     200
    //                 );
    //             } else {
    //                 return super.sendSuccess(res, "Rate not found.", []);
    //             }
    //         }
    //         return super.sendSuccess(res, "No ratecard found.", []);
    //     }
    //     return super.sendSuccess(res, "No plan found.", []);
    // }

    public async ratesV2(req: IRequest, res: Response) {
        const { plan_uuid } = req.auth as IAuth;
        const { filter }: any = req.body;

        const model = await Plan.findOne({
            where: { uuid: plan_uuid },
            attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
        });

        if (!model) {
            return super.sendSuccess(res, "No plan found.", []);
        }

        let baseFilter: any = {
            status: "A",
        };

        // FILTER LOGIC
        if (filter?.key === "DIALPREFIX") {
            const prefixValueArr = await CommonHelper.advanceNumberFilter(
                filter?.value,
            );

            if (prefixValueArr.length > 0) {
                baseFilter = {
                    ...baseFilter,
                    dialprefix: {
                        [Op.in]: prefixValueArr,
                    },
                };
            }
        }

        if (filter?.key === "COUNTRY") {
            baseFilter = {
                ...baseFilter,
                destination: filter?.value,
            };
        }

        const attributes = [
            "dialprefix",
            "destination",
            "rate",
            "type",
            "alpha2code",
            "billingblock",
            "progressiveblock",
            "description",
        ];

        const [outbound_call_rates, inbound_call_rates, sms_rates] =
            await Promise.all([
                CallRate.findAll({
                    where: {
                        ...baseFilter,
                        ratecard_uuid: model.outbound_ratecard_uuid,
                        // type: { [Op.in]: ["Landline", "Mobile"] },
                        type: "Mobile",
                    },
                    attributes,
                    limit: 1,
                }),

                CallRate.findAll({
                    where: {
                        ...baseFilter,
                        ratecard_uuid: model.inbound_ratecard_uuid,
                        // type: { [Op.in]: ["Landline", "Mobile"] }
                        type: "Mobile",
                    },
                    attributes,
                    limit: 1,
                }),

                SmsRate.findAll({
                    where: {
                        ...baseFilter,
                        ratecard_uuid: model.outbound_ratecard_uuid,
                    },
                    attributes,
                    limit: 1,
                }),
            ]);

        const country =
            outbound_call_rates[0] || inbound_call_rates[0] || sms_rates[0];

        const responseObj = {
            country: {
                name: country?.destination,
                iso: country?.alpha2code,
            },
            outbound_call_rates,
            inbound_call_rates,
            sms_rates,
        };

        return sendSuccess(res, API_RESPONSE.SUCCESS, responseObj, 200);
    }

    public async rateDetail(req: IRequest, res: Response) {
        try {
            const { dialprefix = null } = req.body;

            const queryOptions: any = {
                attributes: [
                    "dialprefix",
                    "destination",
                    "rate",
                    // "standard",
                    "billingblock",
                    "progressiveblock",
                    "description",
                ],
                where: {},
            };

            if (dialprefix) {
                const prefixValueArr =
                    await CommonHelper.advanceNumberFilter(dialprefix);
                if (prefixValueArr.length > 0) {
                    queryOptions.where = {
                        ...queryOptions.where,
                        dialprefix: {
                            [Op.in]: prefixValueArr,
                        },
                    };
                }
            }

            // Execute query

            const response = await CallRate.findOne(queryOptions);
            if (response) {
                return sendSuccess(res, API_RESPONSE.SUCCESS, response, 200);
            } else {
                return super.sendSuccess(res, "Call rate not found.", []);
            }
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async getCountryRateList(
        request: IRequest,
        response: Response,
    ): Promise<object> {
        try {
            const { page = 1, limit = 25 } = request.body;

            const { count, rows } = await Country.findAndCountAll({
                attributes: ["alpha2code", "countryprefix", "countryname"],
                limit,
                offset: (page - 1) * limit,
                distinct: true,
            });

            const totalPages = Math.ceil(count / limit);
            let responseObj = {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows,
            };
            return super.sendSuccess(response, "success.", responseObj);
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async tempUser(req: Request, res: Response) {
        //const { uuid } = req.params;
        const uuid = getString(req.params.uuid);

        /**
         * @FILE TempUsers data
         * @returns {Object}
         */

        const rawData = fs.readFileSync(`documents/temp_users.json`, "utf-8");
        const jsonData = JSON.parse(rawData);
        let response: any = {};
        let plan_uuid = null as string | null;

        /**
         * @filter uuid to find out the requested data
         */
        Object.values(jsonData).forEach((value: any): void => {
            if (value.uuid === uuid) {
                response = value;
                plan_uuid = value?.plan_uuid ?? null;
            }
        });

        if (plan_uuid) {
            const planData = fs.readFileSync(`documents/plans.json`, "utf-8");
            const jsonPlanData = JSON.parse(planData);

            Object.values(jsonPlanData).forEach((value: any): void => {
                if (value.uuid === plan_uuid) {
                    response["planInfo"] = value;
                }
            });

            return super.sendSuccess(res, "Success", response);
        }
        return super.sendError(res, "Plan not found");
    }

    public static async getSendVoicemailData(
        request: ISendVoicemailData,
    ): Promise<object | Array<any> | any> {
        try {
            const validExtensions = ["voicemailgroup", "voicemail"];
            if (!validExtensions.includes(request?.type)) {
                throw new Error(`Invalid Type`);
            }
            const extensions: Array<any> = request?.value
                .split(",")
                .map((item: string) => item.trim())
                .filter((item: string) => item.length > 0);

            const users: any = await User.findAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "role",
                    "role_uuid",
                    "profile",
                    "notification_settings",
                    "status",
                    "socket_status",
                    "holiday_start_date",
                    "holiday_end_date",
                    "created_at",
                ],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                    },
                ],
                where: {
                    extension: {
                        [Op.in]: extensions,
                    },
                    company_uuid: request?.accountcode,
                },
            });

            if (users) {
                for (let user of users) {
                    user.dataValues.name = `${user?.first_name} ${user?.last_name}`;
                    user.dataValues.db_name = request?.dbName;
                    user.dataValues.domain = request?.domain;
                    user.dataValues.settings = user?.notification_settings;
                }
            }

            return users;
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public static async getMissedCallNotificationData(
        request: ISendVoicemailData,
    ): Promise<object | Array<any> | any> {
        try {
            const validExtensions = ["missedcall"];
            if (!validExtensions.includes(request?.type)) {
                throw new Error(`Invalid Type`);
            }
            const extensions: Array<any> = request?.value
                .split(",")
                .map((item: string) => item.trim())
                .filter((item: string) => item.length > 0);

            const users: any = await User.findAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "role",
                    "role_uuid",
                    "profile",
                    "notification_settings",
                    "status",
                    "socket_status",
                    "holiday_start_date",
                    "holiday_end_date",
                    "created_at",
                ],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                    },
                    {
                        model: Company,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "website_uuid"],
                        include: [
                            {
                                model: WebsiteSettings,
                                as: "websiteSettings",
                                required: false,
                                attributes: [
                                    "uuid",
                                    "username",
                                    "password",
                                    "sender_email",
                                    "no_reply_email",
                                    "large_logo",
                                    "copyrights",
                                    "address",
                                    "regards",
                                ],
                            },
                        ],
                    },
                ],
                where: {
                    extension: {
                        [Op.in]: extensions,
                    },
                    company_uuid: request?.accountcode,
                },
            });

            if (users) {
                for (let user of users) {
                    user.dataValues.name = `${user?.first_name} ${user?.last_name}`;
                    user.dataValues.db_name = request?.dbName;
                    user.dataValues.domain = request?.domain;
                    user.dataValues.settings = user?.notification_settings;
                }
            }

            return users;
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async validateUser(req: IRequest, res: Response) {
        const { type, value } = req.body as any;
        const typeFieldMap: any = {
            email: "email",
            phone: "phone",
            extension: "extension",
        };

        if (typeFieldMap[type]) {
            const whereClause: any = {
                [typeFieldMap[type]]: value,
            };

            if (type === "extension") {
                whereClause.company_uuid = req.auth?.company_uuid;
            }

            if (type === "phone") {
                CommonHelper.sanitizePhoneNumber(value.phone);
            }

            const existingUser = await User.findOne({
                where: whereClause,
            });

            if (existingUser) {
                const errorMessage =
                    type === "email"
                        ? "Email already exists!"
                        : type === "phone"
                            ? "Phone number already exists!"
                            : "Extension already exists!";
                return super.sendError(res, errorMessage);
            }
        }
        return super.sendSuccess(res, "User validated successfully", {
            type,
        });
    }

    public async updateAutoRecharge(req: IRequest, res: Response) {
        const { uuid } = req.auth as IAuth;
        const auto_recharge_setting = req.body;
        await User.update(
            {
                auto_recharge_setting: auto_recharge_setting,
            },
            {
                where: {
                    uuid,
                },
            },
        );
        return super.sendSuccess(
            res,
            "Auto recharge settings updated successfully ",
        );
    }

    public async updateLowBalanceSettings(req: IRequest, res: Response) {
        const { uuid } = req.auth as IAuth;
        const low_balance_settings = {
            ...req.body,
            email_send: true,
        };
        await User.update(
            {
                low_balance_settings: low_balance_settings,
            },
            {
                where: {
                    uuid,
                },
            },
        );
        return super.sendSuccess(
            res,
            "Low balance settings updated successfully",
        );
    }

    public async assignBulkRoleToUser(req: IRequest, res: Response) {
        const userData = req.auth as IAuth;
        const { role_uuid, users } = req?.body;
        const userUuids = Array.isArray(users)
            ? Array.from(
                new Set(
                    users
                        .filter((u: any) => typeof u === "string" && u.trim())
                        .map((u: string) => u.trim()),
                ),
            )
            : [];

        if (!userUuids.length) {
            return super.sendError(res, "Users not found");
        }

        let roleLabel: string | null = null;
        let roleValue: string | null = null;
        let systemRoleUuid: string | null = null;
        let customRoleUuid: string | null = null;

        const systemRole = await Role.findOne({
            where: { uuid: role_uuid },
            attributes: ["uuid", "name"],
            raw: true,
        });

        if (systemRole) {
            roleLabel = systemRole.name;
            roleValue = systemRole.uuid;
            systemRoleUuid = systemRole.uuid;
            customRoleUuid = null;
        } else {
            const customRole = await CustomRole.findOne({
                where: {
                    uuid: role_uuid,
                    company_uuid: userData?.company_uuid,
                },
                attributes: ["uuid", "name", "role_uuid"],
                raw: true,
            });

            if (!customRole) {
                return super.sendError(res, "Role does not exist");
            }

            const parentRole = await Role.findOne({
                where: { uuid: customRole.role_uuid },
                attributes: ["uuid", "name"],
                raw: true,
            });

            if (!parentRole) {
                return super.sendError(
                    res,
                    "System role not assigned to custom role",
                );
            }

            roleLabel = customRole.name;
            roleValue = customRole.uuid;
            systemRoleUuid = parentRole.uuid;
            customRoleUuid = customRole.uuid;
        }

        const userRecords: any[] = await User.findAll({
            where: {
                uuid: { [Op.in]: userUuids },
                company_uuid: userData?.company_uuid,
            },
            attributes: ["uuid", "settings"],
            raw: true,
        });

        if (!userRecords.length) {
            return super.sendError(res, "Users not found");
        }

        for (const user of userRecords) {
            let parsedSettings: any = {};
            const rawSettings = user?.settings;

            if (typeof rawSettings === "string" && isValidJson(rawSettings)) {
                parsedSettings = JSON.parse(rawSettings);
            } else if (
                typeof rawSettings === "object" &&
                rawSettings !== null
            ) {
                parsedSettings = rawSettings;
            }

            if (!parsedSettings || typeof parsedSettings !== "object") {
                parsedSettings = {};
            }

            parsedSettings.role = {
                label: roleLabel,
                value: roleValue,
            };

            await User.update(
                {
                    role: roleLabel,
                    role_uuid: systemRoleUuid,
                    custom_role_uuid: customRoleUuid,
                    settings: parsedSettings,
                },
                {
                    where: {
                        uuid: user.uuid,
                        company_uuid: userData?.company_uuid,
                    },
                },
            );

            await CommonHelper.profileAndRoleUpdates(req, user.uuid);
        }

        return super.sendSuccess(res, "Role assigned successfully");
    }

    public async updateUserStatus(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const user = req?.auth;
            const requestData = req.body;

            const { socket_status } = requestData;

            const { error } = userStatus.validate(requestData);
            if (error) {
                return super.sendError(response, error.details[0].message);
            }

            const checkUserExist = await User.findOne({
                where: {
                    uuid: user?.uuid,
                },
            });

            if (!checkUserExist) {
                return super.sendError(response, "User does not exist");
            }

            let updated_call_forwarding: any = checkUserExist?.call_forwarding;
            updated_call_forwarding.status = socket_status;

            /* Presence drives queue availability, and it has to work in BOTH
               directions.
               *
               * Going offline set every one of this person's queue rows to
               * "On Break". Coming back online did nothing at all - there was
               * no else branch - so once somebody had been away even once,
               * they stayed On Break in every queue for ever and were never
               * offered another call. Creating a new queue did not help: the
               * new row inherits the same unavailable status and nothing
               * clears it either.
               *
               * That is why a brand new queue would never connect a call: not
               * the strategy, not the routing, just three agents none of whom
               * the queue was allowed to ring.
               *
               * The restore is deliberately narrow. It only lifts a person out
               * of the two states the system itself puts them in - "On Break"
               * (set above when they went away) and "Logged Out" (set on
               * sign-out). Anything else a person or an admin chose is left
               * exactly as it is. */
            const normalizedUserUuid = String(req?.auth?.uuid || "").trim();
            if (normalizedUserUuid) {
                const escapedUserUuid = normalizedUserUuid.replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&",
                );

                const agentMatch = {
                    $or: [
                        { "user_detail.user_uuid": normalizedUserUuid },
                        {
                            user_detail: {
                                $type: "string",
                                $regex: escapedUserUuid,
                            },
                        },
                    ],
                };

                if (socket_status !== "online") {
                    // Setting call queue status on Break
                    await QueueAgentModel.updateMany(agentMatch, {
                        $set: {
                            status: "On Break",
                            state: "Idle",
                        },
                    });
                } else {
                    await QueueAgentModel.updateMany(
                        {
                            ...agentMatch,
                            status: {
                                $in: [
                                    "On Break",
                                    "On break",
                                    "on break",
                                    "Logged Out",
                                    "Logged out",
                                    "logged out",
                                ],
                            },
                        },
                        {
                            $set: {
                                status: "Available",
                                state: "Waiting",
                            },
                        },
                    );
                }
            }

            await User.update(
                {
                    socket_status: socket_status,
                    call_forwarding: updated_call_forwarding,
                },
                {
                    where: {
                        uuid: user?.uuid,
                    },
                },
            );

            return super.sendSuccess(
                response,
                "User status updated successfully",
            );
        } catch (error: any) {
            if (!error?.HttpStatusCode) {
                return super.sendError(response, error.message);
            } else {
                return super.sendError(response, "Unexpected error occurred");
            }
        }
    }

    public async updateCallerId(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const user = req?.auth;
            const { caller_id } = req.body;

            let sanitizeNumber = CommonHelper.sanitizePhoneNumber(
                caller_id,
                false,
            );

            const getUser: any = await User.findOne({
                where: {
                    uuid: user?.uuid,
                },
                attributes: ["uuid", "call_forwarding"],
            });

            let updated_call_forwarding: any = getUser?.call_forwarding;
            updated_call_forwarding.outgoing_calls.default_caller_id =
                sanitizeNumber;
            await User.update(
                {
                    caller_id: sanitizeNumber,
                    call_forwarding: updated_call_forwarding,
                },
                {
                    where: {
                        uuid: getUser.uuid,
                    },
                },
            );

            return super.sendSuccess(
                response,
                "Caller ID updated successfully",
            );
        } catch (error: any) {
            if (!error?.HttpStatusCode) {
                return super.sendError(response, error.message);
            } else {
                return super.sendError(response, "Unexpected error occurred");
            }
        }
    }

    public static async getContactActivityUserData(
        request: ISendVoicemailData,
    ): Promise<any> {
        try {
            const validExtensions = [
                "EXTENSION",
                "VOICEMAIL",
                "VIOCEMAILGROUP",
                "DEPARTMENT",
                "GROUP",
                "IVR",
                "MESSAGE",
                "CAMPAIGN",
                "PHONE",
                "QUEUE",
                "AI",
            ];
            if (!validExtensions.includes(request?.type)) {
                throw new Error(`Invalid Type:- ${request?.type}`);
            }

            // const chkUser = await User.findOne({
            //   where: {
            //     company_uuid: request?.accountcode,
            //     domain: request?.domain
            //   }
            // });

            // const mainUserAndMembersRoleAr = [2, 3, 5];
            // const roleId = (!mainUserAndMembersRoleAr.includes(chkUser?.role_id)) ? 4 : 2;

            const users = await User.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "role",
                    "role_uuid",
                    "profile",
                    "settings",
                    "status",
                    "socket_status",
                    "holiday_start_date",
                    "holiday_end_date",
                ],
                where: {
                    company_uuid: request?.accountcode,
                    role: "ADMIN",
                },
            });

            return users;
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async forwardedAssignments(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "department/listing", // Tenant API endpoint
                "POST",
                {},
                req?.auth,
            );

            const queue = await QueueModel.find({
                user_uuid: req?.auth?.uuid,
                company_uuid: req?.auth?.company_uuid,
            }).lean();

            const campaignApiResponse =
                await CampaignApiService.callCampaignApi(
                    "user-campaign-list",
                    "POST",
                    {}, // Data if it's a POST request
                    req?.auth,
                );

            let response = {
                success: true,
                data: {
                    message: "Assignments retrieved successfully",
                    result: {
                        department: tenantApiResponse.data?.data?.result?.rows,
                        callQueue: queue,
                        campaign: campaignApiResponse?.data?.data?.result,
                    },
                },
            };

            // Handle the response (pass it back to client)
            return res.status(200).json(response);
        } catch (error) {
            if (error instanceof TenantApiError) {
                // Handle tenant API-specific errors
                return res.status(error.statusCode).json({
                    message: error.message,
                    service: error?.service,
                });
            } else {
                // Handle generic errors
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        }
    }

    public async buyCompanyLicense(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        const { uuid, company_uuid, first_name, plan_uuid } = req.auth as IAuth;
        const { licenses, payment } = req.body;

        // licenses multiplies the amount charged, so it has to be a whole
        // number greater than zero before it is used in any arithmetic.
        const licenseCount = Number(licenses);
        if (!Number.isInteger(licenseCount) || licenseCount < 1) {
            return super.sendError(res, "Invalid number of licenses!");
        }

        let payment_method: string;
        try {
            const getCompanyDetail: any = await Company.findOne({
                where: {
                    uuid: company_uuid,
                },
            });
            if (!getCompanyDetail) {
                return super.sendError(res, "Invalid company uuid!");
            }
            let customer_id: any = getCompanyDetail.stripe_token;
            if (payment?.type == "saved-card") {
                const cardDetail = await Card.findOne({
                    where: {
                        uuid: payment?.card_id,
                    },
                });
                if (!cardDetail) {
                    return super.sendError(res, "Invalid card!");
                }
                payment_method = cardDetail.payment_method_id;
            } else {
                payment_method = payment?.payment_method_id;
                await CommonHelper.saveCard(
                    {
                        company_uuid,
                        uuid,
                    },
                    payment.payment_method_id,
                    true,
                );
            }

            let { remainingDays, planDays } =
                await CommonHelper.calculateRemainingAndPlanDays(
                    getCompanyDetail?.plan_expiration_date,
                    getCompanyDetail?.plan_duration,
                );

            let cost: any =
                typeof getCompanyDetail?.purchase_plan_detail === "string"
                    ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                    : getCompanyDetail?.purchase_plan_detail;

            let plan_cost = await CommonHelper.getPlanCost(cost);

            // Calculate Prorated cost
            const payableCost = await CommonHelper.calculateDeductCost(
                plan_cost,
                planDays,
                remainingDays,
            );

            // Calculate and add tax
            let { total_cost, taxResponse } =
                await CommonHelper.getCalculatedTaxDetail(
                    payment.tax_calculation_id,
                    payableCost,
                    licenses,
                    company_uuid,
                );

            // Charge the figure this server worked out from the company's own
            // stored plan. It used to charge payment.charge_amount, which comes
            // from the request body, so a customer could set their own price.
            // addMember already does it this way.
            //
            // getCalculatedTaxDetail returns {} when no tax calculation was
            // supplied, and that id also comes from the request - so fall back
            // to the untaxed server figure rather than charging NaN.
            const serverCost = Number.isFinite(Number(total_cost))
                ? Number(total_cost)
                : Number(payableCost) * licenseCount;

            if (!Number.isFinite(serverCost) || serverCost <= 0) {
                return super.sendError(
                    res,
                    "Unable to calculate the amount due for this purchase!",
                );
            }

            const chargeAmountInCents = Math.round(serverCost * 100);

            let paymentRequest = await createPaymentIntent(
                chargeAmountInCents,
                "usd",
                customer_id,
                payment_method,
                {
                    user_id: uuid,
                    company_id: company_uuid,
                    plan_uuid: plan_uuid,
                    purpose: "buy_license",
                    actual_cost: payableCost,
                    totalAmount: total_cost,
                    tax_amount: taxResponse?.tax_amount,
                    tax_calculation_id: taxResponse?.tax_calculation_id,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    licenses: licenses,
                    plan_cost_obj: JSON.stringify(cost),
                    triggered_by: "buy_license",
                    notification_message: `Hi ${first_name}, your order for ${licenses} license${licenses > 1 ? "s" : ""} has been completed successfully.`,
                },
                company_uuid,
            );

            let responsePayload: any = {};
            let responseMessage: string = "";

            if (paymentRequest.success) {
                let paymentResponse =
                    paymentRequest.data as Stripe.PaymentIntent;

                if (paymentResponse.status === "requires_action") {
                    responsePayload.requires_action = true;
                    responsePayload.payment_intent =
                        paymentResponse.client_secret;
                    responsePayload.payment_verified = false;
                    responseMessage =
                        "Payment initiated. Please complete authentication to proceed.";
                } else if (paymentResponse.status === "succeeded") {
                    responsePayload.requires_action = false;
                    responsePayload.payment_intent =
                        paymentResponse.client_secret;
                    responsePayload.payment_verified = true;
                    responseMessage = "Payment completed successfully";
                }
            } else if (paymentRequest.success == false) {
                return super.sendError(res, String(paymentRequest?.message));
            }

            return super.sendSuccess(res, responseMessage, responsePayload);
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    public async getDeviceSecurities(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        const { uuid, company_uuid, role } = req.auth as IAuth;
        try {
            const { search = null, filter = [] } = req.body as IRequestBody;

            let whereCond: any = {
                company_uuid,
            };

            if (search) {
                whereCond[Op.or] = [
                    {
                        extension: {
                            [Op.like]: `${search}%`,
                        },
                    },
                    {
                        ip_address: {
                            [Op.like]: `${search}%`,
                        },
                    },
                    {
                        user_agent: {
                            [Op.like]: `${search}%`,
                        },
                    },

                    {
                        "$user_detail.email$": {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        "$user_detail.first_name$": {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        "$user_detail.last_name$": {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    where(
                        fn(
                            "CONCAT",
                            col("user_detail.first_name"),
                            " ",
                            col("user_detail.last_name"),
                        ),
                        {
                            [Op.like]: `%${search}%`,
                        },
                    ),
                ];
            }
            if (Array.isArray(filter) && filter.length > 0) {
                filter.forEach(({ key, value }: { key: string; value: string }): void => {
                    whereCond[key] = { [Op.like]: `%${value}%` };
                });
            }

            if (role !== "ADMIN") {
                whereCond.user_uuid = uuid;
            } //Showing own devices only for other roles

            const { rows, count }: any = await DeviceSecurity.findAndCountAll({
                where: whereCond,
                attributes: [
                    "uuid",
                    "company_uuid",
                    "user_uuid",
                    "ip_address",
                    "user_agent",
                    "version",
                    "device_type",
                    "created_at",
                ],
                include: [
                    {
                        model: User,
                        as: "user_detail",
                        attributes: [
                            "uuid",
                            "first_name",
                            "last_name",
                            "email",
                            "extension",
                            "profile",
                        ],
                        required: false,
                    },
                ],
                order: [["created_at", "DESC"]],
            });

            if (count === 0) {
                return super.sendError(res, "Device securities not found");
            }

            return super.sendSuccess(
                res,
                "Device securities retrieved successfully",
                rows,
            );
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    public async companyLicenseList(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        const { company_uuid, uuid } = req.auth as IAuth;
        const { page = 1, limit = 25 } = req.body as IRequestBody;
        const offset = (page - 1) * limit;
        try {
            const { Op, literal } = require("sequelize");

            const model = await CompanyLicense.findAndCountAll({
                where: {
                    company_uuid,
                },
                include: [
                    {
                        model: User,
                        as: "user",
                        attributes: [
                            "uuid",
                            "role",
                            "extension",
                            "first_name",
                            "last_name",
                            "email",
                            "phone",
                            "profile",
                        ],
                        include: [
                            {
                                model: Role,
                                as: "role_data",
                                required: false,
                                attributes: ["name", "description"],
                            },
                            {
                                model: CustomRole,
                                as: "custom_role_data",
                                required: false,
                                attributes: [
                                    "name",
                                    "permission",
                                    "description",
                                ],
                            },
                        ],
                    },
                ],
                limit,
                offset,
                order: [
                    [
                        sequelize.literal(
                            "CASE WHEN `user`.`uuid` IS NULL THEN 1 ELSE 0 END",
                        ),
                        "ASC",
                    ],
                    ["created_at", "DESC"],
                ],
            });

            return super.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(req, model, {
                    limit,
                    page,
                }),
            );
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    // public async revokeCompanyLicense(req: IRequest, res: Response): Promise<object> {
    //   const { company_uuid } = req.auth as IAuth;
    //   const { uuid, revoke = true }: { uuid: string, revoke: boolean } = req.body
    //   try {
    //     const checkCompanyLicenseExist = await CompanyLicense.findOne({ where: { uuid } });
    //     if (!checkCompanyLicenseExist) {
    //       return super.sendError(res, "Company license not found");
    //     }
    //     await CompanyLicense.update(
    //       {
    //         is_license_revoked: revoke
    //       },
    //       {
    //         where: {
    //           uuid: uuid
    //         }
    //       }
    //     );

    //     return super.sendSuccess(
    //       res,
    //       API_RESPONSE.SUCCESS,
    //     );
    //   } catch (err) {
    //     console.error(err);
    //     return res.status(500).json({ message: "Something went wrong" });
    //   }
    // }

    public async revokeCompanyLicense(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const {
            licenses,
            revoke = true,
        }: {
            licenses: {
                company_license_uuid: string;
                user_uuid?: string | null;
            }[];
            revoke?: boolean;
        } = req.body;

        try {
            if (!Array.isArray(licenses) || licenses.length === 0) {
                return super.sendError(res, "Invalid license payload");
            }

            const license_uuids = licenses.map((l) => l.company_license_uuid);

            // Check if licenses exist
            const existing_licenses = await CompanyLicense.findAll({
                where: {
                    uuid: {
                        [Op.in]: license_uuids,
                    },
                    company_uuid,
                },
            });

            if (!existing_licenses || existing_licenses.length === 0) {
                return super.sendError(res, "Company license(s) not found");
            }

            // Update licenses one by one (needed for conditional user_uuid update)
            for (const license of licenses) {
                const update_payload: any = {
                    is_license_revoked: revoke,
                };

                // Only update user_uuid if it is provided
                if (license.user_uuid !== undefined) {
                    update_payload.user_uuid = license.user_uuid;
                }

                await CompanyLicense.update(update_payload, {
                    where: {
                        uuid: license.company_license_uuid,
                        company_uuid,
                    },
                });
            }

            return super.sendSuccess(res, API_RESPONSE.SUCCESS);
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    public async userCurrentPlanDetail(
        req: IRequest,
        res: Response,
    ): Promise<object> {
        const { company_uuid, uuid } = req.auth as IAuth;
        try {
            const getCompanyDetail: any = await Company.findOne({
                where: {
                    uuid: company_uuid,
                },
                attributes: [
                    "plan_duration",
                    "licenses",
                    "purchase_plan_detail",
                    "is_trial",
                    "plan_status",
                    "call_duration_used",
                    "call_duration",
                    "credits",
                    "plan_expiration_date",
                    "plan_start_date",
                ],
            });

            if (!getCompanyDetail) {
                return super.sendError(res, "Company not found");
            }

            let purchased_plan: any =
                typeof getCompanyDetail?.purchase_plan_detail === "string"
                    ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                    : getCompanyDetail?.purchase_plan_detail;

            // Plan details (in case of anything updated after purchase)
            const getPlans: any = await Plan.findOne({
                where: {
                    uuid: purchased_plan?.plan_uuid,
                },
                attributes: ["plan_name", "cost", "licenses"],
            });

            // company license details
            const getCompanyLicenses = await CompanyLicense.findAll({
                where: {
                    company_uuid: company_uuid,
                },
            });

            let revoked_licenses: number = 0;
            let free_licenses: number = 0;
            let free_revoked_licenses: number = 0;
            let used_licenses: number = 0;

            for (let license of getCompanyLicenses) {
                if (license?.user_uuid && !license?.is_license_revoked)
                    used_licenses++;
                if (license?.is_license_revoked) revoked_licenses++;
                if (!license?.is_license_revoked && !license?.user_uuid)
                    free_licenses++;
                if (license?.is_license_revoked && !license?.user_uuid)
                    free_revoked_licenses++;
            }

            let payable_licenses = Number(
                Number(getCompanyDetail?.licenses) - Number(revoked_licenses),
            );

            // Check plan requested
            let getNextBillingPlan = getPlans;
            const requestedPlan: any = await RequestPlan.findOne({
                where: {
                    company_uuid,
                },
            });

            if (requestedPlan) {
                getNextBillingPlan = await Plan.findOne({
                    where: {
                        uuid: requestedPlan?.plan_uuid,
                    },
                    attributes: ["plan_name", "cost", "licenses"],
                });
            }

            // Next billing details
            let next_billing_details: any = {};
            for (let plan_cost of getNextBillingPlan?.cost) {
                if (plan_cost?.type === purchased_plan?.type) {
                    next_billing_details = plan_cost;
                }
            }
            let plan_cost =
                Boolean(next_billing_details?.discount_enabled) === true
                    ? next_billing_details?.discount_price
                    : next_billing_details?.original_price;

            //Billing details
            const lastBilling = await Billing.findOne({
                where: {
                    company_uuid,
                    type: {
                        [Op.in]: ["Plan Payment", "Trial Plan"],
                    },
                },
                order: [["created_at", "DESC"]],
                raw: true,
            });

            const response = {
                current_plan_details: {
                    ...purchased_plan,
                    is_trial: getCompanyDetail?.is_trial,
                    plan_status: getCompanyDetail?.plan_status,
                    plan_start_date: getCompanyDetail?.plan_start_date,
                    plan_expiration_date:
                        getCompanyDetail?.plan_expiration_date,
                    call_duration_used: getCompanyDetail?.call_duration_used,
                    call_duration: getCompanyDetail?.call_duration,
                    credits: getCompanyDetail?.credits,
                    plan_duration: getCompanyDetail?.plan_duration,
                    licenses_limit: getPlans?.licenses,
                },
                next_billing_details: {
                    original_price: requestedPlan
                        ? plan_cost
                        : next_billing_details?.original_price,
                    next_billing_amount: requestedPlan
                        ? Number(plan_cost * payable_licenses)
                        : Number(
                            next_billing_details?.original_price *
                            payable_licenses,
                        ),
                    next_billing_date: moment
                        .utc(
                            getCompanyDetail?.plan_expiration_date,
                            "YYYY-MM-DD",
                        )
                        .add(1, "day")
                        .format("YYYY-MM-DD"),
                },
                license_detail: {
                    total_licenses: getCompanyDetail?.licenses,
                    revoked_licenses,
                    free_licenses,
                    free_revoked_licenses,
                    used_licenses,
                    payable_licenses,
                },
                last_billing: lastBilling,
            };

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, response);
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    public async smsInfo(req: IRequest, res: Response): Promise<any> {
        const { company_uuid } = req.auth as IAuth;
        try {
            const { filter, type = "outbound" }: any = req.body as Record<
                string,
                string | undefined
            >;
            let response: any = {};

            const getSmsInfo: any = await Company.findOne({
                where: {
                    uuid: company_uuid,
                },
                attributes: ["allow_country", "allow_sms_countries", "credits", "plan_uuid"],
            });

            response = {
                ...getSmsInfo.dataValues,
            };

            const model = await Plan.findOne({
                where: {
                    uuid: getSmsInfo?.plan_uuid,
                },
                attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
            });

            if (model) {
                const ratecardInfo = await RateCard.findOne({
                    where: {
                        uuid: type?.startsWith("out")
                            ? (model.outbound_ratecard_uuid ?? undefined)
                            : (model.inbound_ratecard_uuid ?? undefined),
                    },
                });

                if (ratecardInfo) {
                    const queryOptions: any = {
                        where: {
                            ratecard_uuid: type.startsWith("out")
                                ? model.outbound_ratecard_uuid
                                : model.inbound_ratecard_uuid,
                            status: "A",
                        },
                    } as IQuery;

                    if (filter?.key === "DIALPREFIX") {
                        const prefixValueArr =
                            await CommonHelper.advanceNumberFilter(
                                filter?.value,
                            );
                        if (prefixValueArr.length > 0) {
                            queryOptions.where = {
                                ...queryOptions.where,
                                [Op.or]: [
                                    {
                                        dialprefix: {
                                            [Op.in]: prefixValueArr,
                                        },
                                    },
                                ],
                            };
                        }
                    }
                    if (filter?.key === "COUNTRY") {
                        queryOptions.where = {
                            ...queryOptions.where,
                            destination: filter?.value,
                        };
                    }

                    const rateDocs = await SmsRate.findOne({
                        where: {
                            ...queryOptions.where,
                            // type: {
                            //   [Op.in]: ["Landline", "Mobile"]
                            // }
                        },
                        attributes: [
                            "dialprefix",
                            "destination",
                            "rate",
                            "type",
                            "alpha2code",
                            "billingblock",
                            "progressiveblock",
                            "description",
                        ],
                    });
                    response = {
                        ...response,
                        sms_rates: rateDocs,
                    };
                }
            }

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, response);
        } catch (err) {
            console.error(err);
            return res.status(500).json({
                message: "Something went wrong",
            });
        }
    }

    // public async mainDashAgentData(requestData: any): Promise<any> {
    //     try {
    //         const where: any = {
    //             forward_call_actions: { [Op.ne]: "", [Op.not]: null }
    //         };

    //         const companyUuid = requestData?.company_uuid;
    //         if (companyUuid) {
    //             where.company_uuid = companyUuid;
    //         }

    //         const didNumbers = await DIDNumber.findAll({
    //             attributes: ["forward_call_actions"],
    //             where,
    //             raw: true,
    //         });

    //         const aiAgentIds: string[] = [];
    //         for (const did of didNumbers) {
    //             const forwardCallActions = did?.forward_call_actions;
    //             if (!forwardCallActions) { continue; }

    //             let parsedActions: any = forwardCallActions;
    //             if (typeof forwardCallActions === "string") {
    //                 if (!isValidJson(forwardCallActions)) { continue; }
    //                 parsedActions = JSON.parse(forwardCallActions);
    //             }

    //             const businessHours = parsedActions?.call_handling?.business_hours;
    //             if (businessHours?.type === "AI" && businessHours?.value) {
    //                 aiAgentIds.push(businessHours.value);
    //             }
    //         }

    //         const uniqueAiAgentIds = Array.from(new Set(aiAgentIds));
    //         let responseData = null;
    //         try {
    //             if (!requestData?.company_uuid) { return { message: 'Company UUID Missing' } }
    //             if (!requestData?.user_uuid) { return { message: 'User UUID Missing' } }
    //             const company: any = await Company.findOne({ where: { uuid: requestData?.company_uuid } });
    //             const user: any = await User.findOne({ where: { uuid: requestData?.user_uuid } });
    //             const tenantApiResponse = await TenantApiService.callTenantApi(
    //                 company?.db_name,
    //                 `ai/agent-data`, // Tenant API endpoint
    //                 "POST",
    //                 { ai_agent_ids: uniqueAiAgentIds, company_uuid: requestData?.company_uuid }, // Data if it's a POST request
    //                 user
    //             );

    //             responseData = tenantApiResponse?.data?.data?.result;

    //         } catch (error: any) {
    //             return { message: error?.message };
    //         }

    //         NatsController.publishEvent("socket.emitSocketId", {
    //             socketId: [requestData?.socketId],
    //             emitter: "dash-ai-agent-data-response",
    //             payload: {
    //                 success: true,
    //                 data: {
    //                     message: "Success",
    //                     result: responseData,
    //                 },
    //             },
    //         });

    //         return responseData;
    //     } catch (error: any) {
    //         console.error(`Main Error:`, error);
    //         return { message: `Main Error: ${error?.message}` };
    //     }
    // }
}
