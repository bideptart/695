import { Response, Request } from "express";
import User from "../models/User";
import { sendSuccess } from "../helpers/responseHelper";
import USER from "../responses/userResponse";
import BaseController from "./BaseController";
import { IRequest, IAuth } from "../interfaces/IRequest";
import Company from "@/models/Company";
import API_RESPONSE from "@/responses/globalResponse";
import { createUserValidator, velidateNotificationSettings } from "@/validators/UserValidator";
import Plan from "@/models/Plan";
import Role from "@/models/Role";
import { paginate } from "@/utils/paginate";
import { createPaymentIntent, listSavedCards } from "@/helpers/stripeHelper";
import { createCredentials } from "@/helpers/stunHelper";
import Site from "@/models/Site";
import { Op, fn, col, Sequelize, Transaction, literal, where } from "sequelize";
import { IRequestBody } from "@/interfaces/IRequestBody";
import { sequelize } from "../config/database";
import { sendEmail } from "@/helpers/emailHelper";
import DIDNumber from "@/models/DIDNumber";
import RateCard from "@/models/Admin/RateCard";
import CallRate from "@/models/Admin/CallRate";
import { IQuery } from "@/interfaces/IQuery";
import { isValidJson } from "@/utils";
import fs from "fs";
import { hash, genSalt } from "bcryptjs";
import TempUser from "@/models/TempUser";
import { ISendVoicemailData } from "@/interfaces/ISmsRequest";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import RequestPlan from "@/models/RequestPlan";
import CompanyLicense from "@/models/CompanyLicense";
import CommonHelper from "@/helpers/CommonHelper";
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
import QueryString from "qs";
import axios from "axios";
import { getString } from "@/utils/request";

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


export default class CRMController extends BaseController {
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

    public async getToken(req: IRequest, res: Response): Promise<object> {
        const code = req.params.code as string;
        if (!code) {
            return this.sendError(res, "Authorization code is required.", null, 422);
        }
        const tokenUrl = 'https://api.hubapi.com/oauth/v1/token';

        const data = QueryString.stringify({
            grant_type: 'authorization_code',
            client_id: '29388753-8c59-49f8-a0e6-ee95bd16b419',
            client_secret: 'YOUR_C0c2fab5c-cf80-4f65-bf96-a30ce608ce3aLIENT_SECRET',
            redirect_uri: 'http://localhost:4000/api/v1/get-token',
            code: code,
        });

        try {
            const response = await axios.post(tokenUrl, data, {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
            });

            return sendSuccess(res, "Success", response.data);
        } catch (error: any) {
            console.error('❌ Error getting access token:', error.response?.data || error.message);
            throw error;
        }


    }

    public async getUserDetail(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params as { uuid: string };

        const getUserDetail = await User.findOne({
            where: { uuid: uuid },
            attributes: ['first_name', 'last_name', 'extension']
        });

        if (!getUserDetail) return super.sendError(res, 'User does not exist!');

        return sendSuccess(res, "Success", getUserDetail.dataValues);
    }

    public async infoViaEmail(req: Request, res: Response): Promise<object> {
        const { email }: any = req.body;
        let user = await User.findOne({ where: { email } }) as User;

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
            where: { uuid: user.company_uuid },
            raw: true,
        });
        const response: any = {

            company_info: model,

        };
        const plan: any = await Plan.findOne({
            where: { uuid: model?.plan_uuid },
        });

        // Fetch Plan Requests separately
        const plan_requests = await RequestPlan.findOne({
            where: { company_uuid: user.company_uuid },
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


        const plan_label = AuthController.getPlanLabel(Number(model?.plan_duration));
        let plan_cost: any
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
            limit = 25,
            filter = [],
        } = req.body as IRequestBody;

        const offset = (page - 1) * limit;
        const where: any = { company_uuid };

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
                    where: { plan_uuid: plan_uuid },
                    attributes: ["permission"],
                    required: false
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
            attributes: ['did_number', 'did_country', 'did_city', 'did_state', 'did_name', 'buy_date', 'renewal_date', 'monthly_cost', 'type', 'did_type', 'forward_call_actions'],
            required: false,
            where: {
                company_uuid: company_uuid,
            },
        } as any;

        if (Array.isArray(filter) && filter.length) {
            filter.forEach((_value) => {
                const { key, value } = _value;
                if (key === "site_name") {
                    includeSite["where"] = { name: { [Op.like]: `${value}%` } };
                } else {
                    where[key] = { [Op.like]: `%${value}%` };
                }
            });
        }

        if (search) {
            where[Op.or] = [
                { email: { [Op.like]: `${search}%` } },
                { extension: { [Op.like]: `${search}%` } },
                Sequelize.where(
                    fn("CONCAT", col("first_name"), " ", col("last_name")),
                    { [Op.like]: `%${search}%` }
                ),
            ];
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
                    userData.role_data.permission = userData.role_data.plan_role_feature.permission;
                    delete userData.role_data.plan_role_feature;
                }
                const country_info = await super.getCountryInfo(userData.phone);
                return {
                    ...userData,
                    country_info,
                };
            })
        );
        return sendSuccess(
            res,
            API_RESPONSE.SUCCESS,

            await paginate(req, users, { limit, page })
        );
    }

    public async delete(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params;
        const { uuid: user_uuid, db_name } = req.auth as IAuth;
        const body = req.body;
        let transaction: Transaction = await sequelize.transaction();
        try {
            await User.update(
                { caller_id: "" }, // Set the field to an empty string
                { where: { uuid } } // Specify the record by UUID
            );
            await User.destroy({
                where: { uuid },
            });
            await DIDNumber.update(
                {
                    user_uuid: null,
                    type: "P",
                    forward_call_actions: null,
                    settings: null,
                },
                { where: { user_uuid: uuid } }
            );

            await transaction.commit();

            try {
                // Call the tenant API using the service
                const tenantApiResponse = await TenantApiService.callTenantApi(
                    db_name,
                    `department/delete-member-status/${uuid}`, // Tenant API endpoint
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
            await paginate(req, model, { limit, page })
        );
    }

    public async cardListing(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const companyInfo = await Company.findOne({
            where: { uuid: company_uuid },
        });
        if (companyInfo) {
            const cards = await listSavedCards(
                companyInfo.stripe_token ?? "",
                company_uuid,
            );
            return super.sendSuccess(res, 'Card list retrieved successfully', cards);
        } else {
            return super.sendError(res, "Company does not exist");
        }
    }

    public async update(req: IRequest, res: Response) {
        // let { uuid } = req.params;
        let uuid = getString(req.params.uuid);
        let requestUser = req.auth as IAuth
        if (!uuid) { uuid = requestUser.uuid }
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
            site_uuid,
            call_forwarding,
        } = req.body as UpsertRequest;
        let obj: any = {};

        if (first_name) {
            obj["first_name"] = first_name;
            obj["last_name"] = last_name;
        }

        if (profile) {
            obj["profile"] = profile;
        }

        if (job_title) {
            obj["job_title"] = job_title;
        }

        if (site_uuid) {
            obj["site_uuid"] = site_uuid;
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

        if (isValidJson(settings)) {
            let role = JSON.parse(settings)?.role?.value ?? "AGENT";
            obj["role"] = role;
        } else if (isValidJson(settings ?? "")) {
            obj["role"] = settings?.role?.value;
        }

        const getUser = await User.findOne({ where: { uuid: uuid } });
        let getCustomRole: any;
        if (custom_role_uuid) {
            getCustomRole = await CustomRole.findOne({ where: { uuid: custom_role_uuid }, attributes: ['uuid', 'role_uuid', 'name'] });
            if (getCustomRole) {
                const getParentRole = await Role.findOne({ where: { uuid: getCustomRole?.role_uuid }, attributes: ['uuid', 'name'] });
                if (getParentRole) {
                    role_uuid = getParentRole?.uuid
                } else {
                    return super.sendError(res, "System role not assigned to custom role");
                }
            }
        }

        let userRequestObj: any = {
            ...obj,
            notification_settings: getUser?.notification_settings
        }

        if (role_uuid || custom_role_uuid) {
            userRequestObj.role_uuid = role_uuid;
            userRequestObj.custom_role_uuid = custom_role_uuid;
        }

        await User.update(userRequestObj, {
            where: {
                uuid,
            },
        });
        await CommonHelper.profileAndRoleUpdates(req, uuid)
        return super.sendSuccess(res, 'User details updated successfully');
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
            where: { uuid: plan_uuid },
            attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
        });

        if (model) {
            const ratecardInfo = await RateCard.findOne({
                where: {
                    uuid: type?.startsWith("out")
                        ? model.outbound_ratecard_uuid ?? undefined
                        : model.inbound_ratecard_uuid ?? undefined,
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
                        [Sequelize.literal(`'${ratecardInfo.service}'`), "service"],
                        [Sequelize.literal(`'${ratecardInfo.type}'`), "type"],
                    ],
                } as IQuery;

                if (search) {
                    const prefixValueArr = await CommonHelper.advanceNumberFilter(search)
                    if (prefixValueArr.length > 0) {
                        queryOptions.where = {
                            ...queryOptions.where,
                            [Op.or]: [
                                { "dialprefix": { [Op.in]: prefixValueArr } }
                            ]
                        }
                    }
                }
                if (destination) {
                    queryOptions.where = {
                        ...queryOptions.where,
                        destination: destination
                    }
                }

                // Execute query
                const response = await CallRate.findAndCountAll(queryOptions);
                return sendSuccess(
                    res,
                    API_RESPONSE.SUCCESS,
                    await paginate(req, response, { limit, page: parseInt(page) }),
                    200
                );
            }
            return super.sendSuccess(res, "No ratecard found.", []);
        }
        return super.sendSuccess(res, "No plan found.", []);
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
                where: {
                }
            }

            if (dialprefix) {
                const prefixValueArr = await CommonHelper.advanceNumberFilter(dialprefix)
                if (prefixValueArr.length > 0) {
                    queryOptions.where = {
                        ...queryOptions.where,
                        "dialprefix": { [Op.in]: prefixValueArr }

                    }
                }
            }

            const response = await CallRate.findOne(queryOptions);
            if (response) {
                return sendSuccess(
                    res,
                    API_RESPONSE.SUCCESS,
                    response,
                    200
                );
            } else {
                return super.sendSuccess(res, "Call rate not found.", []);
            }
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async getCountryRateList(request: IRequest, response: Response): Promise<object> {
        try {
            const { page = 1, limit = 25 } = request.body

            const { count, rows } = await Country.findAndCountAll({
                attributes: [
                    "alpha2code",
                    "countryprefix",
                    "countryname",
                ],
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
        const { uuid } = req.params;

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
        request: ISendVoicemailData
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
                    extension: { [Op.in]: extensions },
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
        request: ISendVoicemailData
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
                ],
                where: {
                    extension: { [Op.in]: extensions },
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
            email: 'email',
            phone: 'phone',
            extension: 'extension',
        };

        if (typeFieldMap[type]) {
            const whereClause: any = { [typeFieldMap[type]]: value };

            if (type === 'extension') {
                whereClause.company_uuid = req.auth?.company_uuid;
            }

            const existingUser = await User.findOne({ where: whereClause });

            if (existingUser) {
                const errorMessage = type === 'email'
                    ? 'Email already exists!'
                    : type === 'phone'
                        ? 'Phone number already exists!'
                        : 'Extension already exists!';
                return super.sendError(res, errorMessage);
            }
        }
        return super.sendSuccess(res, "User validated successfully", { type });
    }


    public async updateAutoRecharge(req: IRequest, res: Response) {
        const { uuid } = req.auth as IAuth;
        const auto_recharge_setting = req.body;
        await User.update({ auto_recharge_setting: auto_recharge_setting }, {
            where: {
                uuid,
            },
        })
        return super.sendSuccess(res, "Auto recharge settings updated successfully ");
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
                where: { uuid: user?.uuid }
            });

            if (!checkUserExist) { return super.sendError(response, "User does not exist") }

            let updated_call_forwarding: any = checkUserExist?.call_forwarding;
            updated_call_forwarding.dnd = (socket_status === 'dnd') ? true : false;

            await User.update(
                {
                    socket_status: socket_status,
                    call_forwarding: updated_call_forwarding
                },
                {
                    where: { uuid: user?.uuid }
                }
            );

            return super.sendSuccess(response, "User status updated successfully");
        } catch (error: any) {
            if (!error?.HttpStatusCode) {
                return super.sendError(response, error.message);
            } else {
                return super.sendError(response, "Unexpected error occurred");
            }
        }
    }
}
