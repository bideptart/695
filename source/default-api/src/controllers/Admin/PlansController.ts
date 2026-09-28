import { FeatureFlags, FeatureFlagsOLD, ICountryDetail, IPlan, PlanCreationAttributes } from "@/interfaces/IPlan";
import { IQuery } from "@/interfaces/IQuery";
import { IRequest, IRequestAdmin } from "@/interfaces/IRequest";
import Plan from "@/models/Plan";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import BaseController from "@controllers/BaseController";
import { Response } from "express";
import Joi, { ValidationError } from "joi";
import { col, fn, Includeable, literal, Model, Op, QueryTypes, WhereOptions } from "sequelize";
import { applyCommonFilter } from "@/helpers/filterHelper";
import fs from "fs";
import Country from "@/models/Country";
import { Console, log } from "console";
import path from "path";
import CommonHelper from "@/helpers/CommonHelper";
import PlanRequest, { IPlanRequest } from "@/models/PlanRequest";
import nodemailer from 'nodemailer';
import PlanRequestAdminReply from "@/models/PlanRequestAdminReply";
import Role from "@/models/Role";
import RoleFeature from "@/models/RoleFeature";
import sequelize from "sequelize";
import CallRate from "@/models/Admin/CallRate";
import SmsRate from "@/models/Admin/SmsRate";
import { getString } from "@/utils/request";
import { SmsController } from "../SmsController";

export default class PlansController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.info = this.info.bind(this);
        this.changeStatus = this.changeStatus.bind(this);
    }

    /* A price row that cannot be right never reaches the pricing page: a
       "discount" above the list price, or a longer cycle cheaper than a
       shorter one (a year cheaper than a month). The page would otherwise
       print "Let's talk" for the plan and the admin would not know why. */
    private priceRowsFault(cost: any, billingModel?: string, poolSize?: any): string | null {
        const model = billingModel || "PER_SEAT";

        /* A quote plan never shows a price, so there is nothing to check. */
        if (model === "QUOTE") return null;

        if (!Array.isArray(cost)) {
            if (model === "POOL") return "A pool plan needs a monthly price for the pool, and this plan has no prices at all.";
            return null;
        }
        const months: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 };
        const rows: { type: string; list: number; charged: number }[] = [];
        for (const row of cost) {
            const list = Number(row?.original_price ?? 0);
            const disc = Number(row?.discount_price ?? 0);
            if (!(row?.type in months)) continue;
            if (list < 0 || disc < 0) return `${row.type}: a price cannot be negative.`;
            if (row?.discount_enabled && disc > list) return `${row.type}: the discounted price ($${disc}) is above the list price ($${list}).`;
            rows.push({ type: row.type, list, charged: row?.discount_enabled && disc > 0 ? disc : list });
        }
        const monthly = rows.find((r) => r.type === "MONTHLY");

        /* A pool is sold as one block, not per user: it must carry a monthly
           price for the block and say how many conversations the block holds.
           The per-seat cycle comparison does not apply to it. */
        if (model === "POOL") {
            if (!monthly || monthly.list <= 0) return "A pool plan needs a MONTHLY price above zero for the whole pool, and this one has none.";
            const size = Number(poolSize ?? 0);
            if (!(size > 0)) return "A pool plan needs a pool size above zero, so the card can say how many conversations are included.";
            return null;
        }

        if (!monthly || monthly.list <= 0) return null;
        for (const r of rows) {
            if (r.type === "MONTHLY" || r.list <= 0) continue;
            if (r.list < monthly.list) return `${r.type}: $${r.list} for ${months[r.type]} months is cheaper than one month ($${monthly.list}).`;
        }
        return null;
    }

    public async listOLD(req: IRequestAdmin, res: Response) {
        const { length = '25', page = '1', search = null, sort_col = "id", sort_dir = "DESC", filter = [] } = req.body as Record<string, any>;

        const limit = parseInt(length ?? '25') || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;
        const where = {} as Record<string, string | object>

        if (search) {
            where.plan_name = { [Op.like]: `%${search}%` }
        }

        if (filter.length) {
            filter.forEach(({ key, value }: { key: string, value: string }): void => {
                where[key] = value
            })
        }


        // Build query options
        const queryOptions = {
            where,
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ['id'], // Exclude company_uuid from the result
            },
        } as IQuery;

        // Execute query

        const sites = await Plan.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(res, API_RESPONSE.SUCCESS, await paginate(req, sites, { limit, page: parseInt(page ?? "1") }), 200);
    }

    public async list(req: IRequestAdmin, res: Response) {
        try {
            const {
                limit = 25,
                page = '1',
                search = null,
                sort_col = 'created_at',
                sort_dir = 'DESC',
                filter = [],
            } = req.body as Record<string, any>;

            const pageNo = Number(page) || 1;
            const offset = (pageNo - 1) * limit;

            const where: WhereOptions = {};
            const include: Includeable[] = [
                {
                    model: RoleFeature,
                    as: "role_features",
                    required: false,
                    attributes: ["plan_uuid", "permission", "role_uuid", "description"],
                    include: [
                        {
                            model: Role,
                            as: "role",
                            required: false,
                            attributes: ["uuid", "name"],
                        },
                    ],
                }
            ];

            /* 🔍 simple global search */
            if (search) {
                where[Op.or as any] = [
                    { plan_name: { [Op.like]: `%${search}%` } },
                    { licenses: { [Op.like]: `%${search}%` } },
                ];
            }

            /* 🗂  advanced filters (PHP common_filter port) */
            if (Array.isArray(filter) && filter.length) {
                applyCommonFilter(where, include, filter);
            }

            /* 📦  final query options */
            const queryOptions = {
                where,
                include,
                limit,
                offset,
                distinct: true,              // ✅ IMPORTANT
                // col: 'Plan.uuid',             // ✅ count unique plans
                order: sort_col ? [[sort_col, sort_dir]] : undefined,
                attributes: { exclude: ['id'] },
            };

            /* 🚀  run query & paginate */
            const plans = await Plan.findAndCountAll(queryOptions as any);

            return this.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(req, plans, { limit, page: pageNo }),
                200,
            );
        } catch (err) {
            console.error(err);
            return this.sendError(res, 'Unable to fetch plans', 500);
        }
    }

    public async upsert(req: IRequestAdmin, res: Response) {
        const data = req.body as IPlan;

        const planSchema = Joi.object({
            uuid: Joi.string().optional(),
            plan_name: Joi.string().required().min(3).max(255),
            licenses: Joi.number().allow(null).required(),
            trial_period: Joi.number().strict().allow(null).optional(),
            number_of_agents: Joi.number().integer().min(0).optional(),
            ai_message_free_reply: Joi.number().integer().min(0).optional(),
            ai_call_free_minutes: Joi.number().integer().min(0).optional(),
            sms_rate_card_uuid: Joi.string().uuid().allow(null, "").optional(),
            mms_rate_card_uuid: Joi.string().uuid().allow(null, "").optional(),
            fax_rate_card_uuid: Joi.string().uuid().allow(null, "").optional(),
            did_countries: Joi.array().items(Joi.string()).optional(),
            did_number_type: Joi.array().items(
                Joi.string().valid("Local", "Mobile", "Toll Free")
            ).unique().allow(null).optional(),
            credits: Joi.number().min(0).optional(),
            status: Joi.string().valid("A", "D").optional(),
            /* Pricing-page controls. */
            show_on_pricing: Joi.number().valid(0, 1).optional(),
            sort_order: Joi.number().integer().min(0).max(999).optional(),
            is_popular: Joi.number().valid(0, 1).optional(),
            trial_requires_card: Joi.string().valid("Y", "N").optional(),
            pricing_bullets: Joi.array().items(Joi.string().trim().max(120)).max(8).allow(null).optional(),
            /* Product lines. */
            product_line: Joi.string().valid("BUSINESS", "SUPPORT", "SELL", "AI").optional(),
            tier: Joi.string().trim().max(40).allow("", null).optional(),
            tier_rank: Joi.number().integer().min(0).max(99).optional(),
            min_seats: Joi.number().integer().min(1).max(9999).optional(),
            billing_model: Joi.string().valid("PER_SEAT", "POOL", "QUOTE").optional(),
            pool_size: Joi.number().integer().min(1).max(10000000).allow(null).optional(),
        }).unknown(true); // <-- allow extra fields

        const { error } = planSchema.validate(data, { abortEarly: false });
        if (error) {
            return this.sendError(res, error.details.map(d => d.message).join(', '));
        }
        const priceFault = this.priceRowsFault(data.cost, data.billing_model, data.pool_size);
        if (priceFault) {
            return this.sendError(res, priceFault);
        }

        const existingPlan = await Plan.findOne({
            where: {
                plan_name: data.plan_name,
                ...(data.uuid ? { uuid: { [Op.ne]: data.uuid } } : {})
            }
        });

        if (existingPlan) {
            return this.sendError(res, 'Plan name must be unique');
        }

        /* Two plans on the same rung of the same product ladder would sit on
           top of each other on the pricing page, so say which one clashes. */
        if (Number(data.show_on_pricing ?? 0) === 1 && (data.status ?? 'A') === 'A') {
            const clash = await Plan.findOne({
                where: {
                    product_line: data.product_line ?? 'BUSINESS',
                    tier_rank: Number(data.tier_rank ?? 0),
                    status: 'A',
                    show_on_pricing: 1,
                    ...(data.uuid ? { uuid: { [Op.ne]: data.uuid } } : {})
                }
            });
            if (clash) {
                return this.sendError(res, `"${clash.plan_name}" is already at position ${Number(data.tier_rank ?? 0)} in the ${data.product_line ?? 'BUSINESS'} line. Give this plan a different tier rank.`);
            }
        }

        if (data.call_countries) {
            data.call_countries = await this.getCountryDetail(data?.call_countries) as Array<ICountryDetail>;
        }
        if (data.sms_countries) {
            data.sms_countries = await this.getCountryDetail(data?.sms_countries);
        }
        if (data.did_countries) {
            data.did_countries = await this.getCountryDetail(data.did_countries);
        }
        if (data.fax_countries) {
            data.fax_countries = await this.getCountryDetail(data?.fax_countries);
        }
        // /* ---------- 2. Defaults for features ----------------------- */
        // if (!data.features) {
        //     data.features = this.defaultTrialFeatures();
        // }

        /* ---------- 3. insert or update (upsert) ------------------ */
        let plan;
        let message;

        if (data.uuid) {
            // Update flow
            await Plan.update(data, {
                where: { uuid: data.uuid },
                individualHooks: true
            });
            plan = await Plan.findOne({ where: { uuid: data.uuid } });
            await this.autoAssignRolePermissionsUpdate(data.uuid, data.features, plan?.plan_name);
            message = 'Plan updated successfully';
        } else {
            // Create flow
            plan = await Plan.create(data);

            //auto assign role
            await this.autoAssignRolePermissions(plan.uuid, data.features, plan?.plan_name);
            message = 'Plan created successfully';
        }

        const include: Includeable[] = [
            {
                model: RoleFeature,
                as: "role_features",
                required: false,
                attributes: ["plan_uuid", "permission", "role_uuid", "description"],
                include: [
                    {
                        model: Role,
                        as: "role",
                        attributes: ["uuid", "name"],
                        required: false,
                    },
                ],
            },
        ];

        const planData = await Plan.findOne({ where: { uuid: plan?.uuid }, include });

        return this.sendSuccess(res, message, planData, 200);
    }

    public async autoAssignRolePermissions(plan_uuid: string, features: FeatureFlags, plan_name: any) {
        const roles = ["AGENT", "SUB-ADMIN", "MANAGER", "SUPERVISOR"];
        // 3️⃣ Fetch role UUIDs
        const roleRecords = await Role.findAll({
            where: { name: roles },
            attributes: ["uuid", "name"],
            // transaction,
        });

        // 4️⃣ Prepare RoleFeature rows
        const roleFeaturesData: Array<any> = roleRecords.map((role) => ({
            plan_uuid: plan_uuid,
            role_uuid: role.uuid,
            permission: features, // JSON
            description: `Default features for ${role.name} (${plan_name})`,
        }));

        // 5️⃣ Insert role features
        // await RoleFeature.bulkCreate(roleFeaturesData);

        // 🔥 UPSERT (INSERT or UPDATE)
        await RoleFeature.bulkCreate(roleFeaturesData, {
            updateOnDuplicate: ["permission", "description"],
        });
    }
    public async autoAssignRolePermissionsUpdate(
        plan_uuid: string,
        /* Nullable on the plan record: the Basic plan carries no feature set. */
        features: FeatureFlags | null | undefined,
        plan_name: any
    ) {
        const roles = ["AGENT", "SUB-ADMIN", "MANAGER", "SUPERVISOR"];

        const roleRecords = await Role.findAll({
            where: { name: roles },
            attributes: ["uuid", "name"],
        });

        const partialPermission = {
            plan_features: Object.fromEntries(
                Object.entries(features?.plan_features || {}).map(([key, value]: any) => [
                    key,
                    {
                        access: value.access,
                        IS_SHOW: value.IS_SHOW,
                    },
                ])
            ),
        };

        for (const role of roleRecords) {
            await RoleFeature.update(
                {
                    description: `Default features for ${role.name} (${plan_name})`,
                    permission: sequelize.literal(`
                        JSON_MERGE_PATCH(
                            permission,
                            '${JSON.stringify(partialPermission)}'
                        )
                        `),
                },
                {
                    where: {
                        plan_uuid,
                        role_uuid: role.uuid,
                    },
                }
            );
        }
    }


    public async getCountryDetail(prefixes: Array<any>): Promise<any> {
        const cleanPrefixes = prefixes.map(p => p.replace(/^\+/, '')); // strip leading '+'
        const records = await Country.findAll({
            where: { countryprefix: { [Op.in]: cleanPrefixes } },
            attributes: [
                ['countryname', 'country_name'],
                ['countryprefix', 'country_prefix'],
                ['countrycode', 'country_code_iso3'],
                ['alpha2code', 'country_code_iso2'],
            ],
            raw: true,
        });
        return records;
    }

    // private defaultTrialFeaturesOLD(): FeatureFlagsOLD {
    //     return {
    //         plan_features: {
    //             phone_system: {
    //                 EXTENSION: true,
    //                 DEPARTMENT: false,
    //                 IVR: false,
    //                 MULTIIVR: false,
    //                 VOICEMAIL: true,
    //                 VOICEMAILGROUP: false,
    //                 PHONE: true,
    //                 QUEUE: false,
    //                 AUTODIALER: false,
    //                 CAMPAIGN: false,
    //                 ANNOUNCEMENT: true
    //             },
    //             messages: {
    //                 IS_SHOW: true,
    //                 SMS: true,
    //                 FAX: false,
    //                 MMS: false
    //             },
    //             chat: {
    //                 IS_SHOW: true,
    //                 DIRECT_MESSAGE: true,
    //                 TEAM_MESSAGE: true
    //             },
    //             omni_channel: {
    //                 IS_SHOW: false,
    //                 FACEBOOK: false,
    //                 INSTAGRAM: false,
    //                 WHATSAPP: false
    //             },
    //             video: {
    //                 IS_SHOW: false,
    //                 RECORDIND: false,
    //                 TRANSCRIPTION: false,
    //                 SCREEN_SHARING: false,
    //                 RAISE_HAND: false,
    //                 CONFERENCING: false,
    //                 GRID_VIEW: false,
    //                 CHAT: false,
    //                 MULTI_INVITE: false,
    //                 TEAM_INVITE: false
    //             },
    //             integration: {
    //                 IS_SHOW: false,
    //                 ZAIPER: false,
    //                 ZOHO: false,
    //                 CRM: false
    //             },
    //             advanced_Call_management: {
    //                 RECORDING: false,
    //                 TRANSFER: true,
    //                 CONFERENCE: false,
    //                 TRANSCRIPTION: false,
    //                 REALTIME: false
    //             },
    //             calling_rates: {
    //                 IS_SHOW: false,
    //                 OUTBOUND_RATES: true,
    //                 INBOUND_RATES: true
    //             },
    //             billing: {
    //                 IS_SHOW: true,
    //                 PLAN: true,
    //                 PURCHASE: true,
    //                 INVOICE: true
    //             },
    //             reports: {
    //                 IS_SHOW: true,
    //                 CALL_LOG: true,
    //                 SMS_LOG: true
    //             },
    //             settings: {
    //                 GENERAL: false,
    //                 VIDEO: false,
    //                 PHONE: false,
    //                 NOTIFICATION: true,
    //                 GREETING: true,
    //                 AUTO_RECHARGE: false
    //             },
    //             virtual_numbers: {
    //                 IS_SHOW: true,
    //                 BUY_VIRTUAL_NUMBER: true,
    //                 LOCAL: true,
    //                 TOLL_FREE: true
    //             },
    //             trail_plan_settings: {
    //                 ADD_USER: true
    //             }
    //         }
    //     } as FeatureFlagsOLD;
    // }

    // private defaultTrialFeatures(): FeatureFlags {
    //     return {
    //         plan_features: {
    //             chat: {
    //                 IS_SHOW: true,
    //                 access: {
    //                     TEAM_MESSAGE: true,
    //                     DIRECT_MESSAGE: true
    //                 },
    //                 action: {
    //                     add: false,
    //                     edit: false,
    //                     delete: false,
    //                     reply: false,
    //                     reaction: false,
    //                     upload_files: false
    //                 }
    //             },
    //             omni_channel: {
    //                 access: {
    //                     FACEBOOK: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     },
    //                     WHATSAPP: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     },
    //                     INSTAGRAM: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     }
    //                 }
    //             },
    //             messages: {
    //                 IS_SHOW: true,
    //                 access: {
    //                     FAX: false,
    //                     MMS: false,
    //                     SMS: true
    //                 }
    //             },
    //             video: {
    //                 IS_SHOW: false,
    //                 access: {
    //                     CHAT: false,
    //                     GRID_VIEW: false,
    //                     RECORDIND: false,
    //                     RAISE_HAND: false,
    //                     TEAM_INVITE: false,
    //                     CONFERENCING: false,
    //                     MULTI_INVITE: false,
    //                     TRANSCRIPTION: false,
    //                     SCREEN_SHARING: false
    //                 }
    //             },
    //             account_setting: {
    //                 access: {
    //                     USER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             assign_number: false,
    //                             is_call: false,
    //                             is_chat: false
    //                         }
    //                     },
    //                     SITE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     PROFILE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             edit: false
    //                         }
    //                     }
    //                 }
    //             },
    //             billing: {
    //                 access: {
    //                     PLAN: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             change_plan: false,
    //                             request_plan: false
    //                         }
    //                     },
    //                     INVOICE: { IS_SHOW: true },
    //                     PURCHASE: { IS_SHOW: true },
    //                     AUTO_RECHARGE: { IS_SHOW: false }
    //                 }
    //             },
    //             reports: {
    //                 access: {
    //                     CALL_LOG: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             call: false,
    //                             sms: false,
    //                             call_recording_listen: false
    //                         },
    //                         call_report_permission: {
    //                             all: false,
    //                             himself: false,
    //                             team: false
    //                         }
    //                     },
    //                     SMS_LOG: {
    //                         IS_SHOW: true,
    //                         sms_report_permission: {
    //                             all: false
    //                         }
    //                     }
    //                 }
    //             },
    //             settings: {
    //                 access: {
    //                     GENERAL: false,
    //                     VIDEO: false,
    //                     PHONE: false,
    //                     GREETING: true,
    //                     NOTIFICATION: true,
    //                     AUTO_RECHARGE: false
    //                 }
    //             },
    //             integration: {
    //                 access: {
    //                     CRM: false,
    //                     ZOHO: false,
    //                     ZAIPER: false,
    //                     IS_SHOW: false
    //                 }
    //             },
    //             phone_system_services: {
    //                 access: {
    //                     IVR: false,
    //                     PHONE: true,
    //                     QUEUE: false,
    //                     CAMPAIGN: false,
    //                     AUTODIALER: false,
    //                     DEPARTMENT: false
    //                 }
    //             },
    //             phone_system_action: {
    //                 access: {
    //                     IVR: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     QUEUE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     DEPARTMENT: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     }
    //                 }
    //             },
    //             auto_dialer: {
    //                 access: {
    //                     POWER_DIALER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             pause: false,
    //                             summery: false
    //                         }
    //                     },
    //                     PREDICTIVE_DIALER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             pause: false,
    //                             summery: false
    //                         }
    //                     }
    //                 }
    //             },
    //             calling_rates: {
    //                 IS_SHOW: false,
    //                 access: {
    //                     INBOUND_RATES: true,
    //                     OUTBOUND_RATES: true
    //                 }
    //             },
    //             virtual_numbers: {
    //                 access: {
    //                     VIRTUAL_NUMBER: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             buy: true,
    //                             assign_number: false,
    //                             set_forwarding: false,
    //                             update_forwarding: false,
    //                             remove_forwarding: false
    //                         },
    //                         LOCAL: true,
    //                         TOLL_FREE: true
    //                     }
    //                 }
    //             },
    //             advance_call_management: {
    //                 access: {
    //                     REALTIME: false,
    //                     TRANSFER: true,
    //                     RECORDING: false,
    //                     CONFERENCE: false,
    //                     TRANSCRIPTION: false,
    //                     CALL_DIALER: false
    //                 }
    //             },
    //             // monitoring: {
    //             //     access: {
    //             //         ALL_CALLS: false,
    //             //         DEPARTMENT: false,
    //             //         CALL_QUEUE: false
    //             //     },
    //             //     action: {
    //             //         barge: false,
    //             //         wishper: false,
    //             //         listen: false,
    //             //         hangup: false
    //             //     }
    //             // },
    //             // contact: {
    //             //     IS_SHOW: false,
    //             //     action: {
    //             //         add: false,
    //             //         edit: false,
    //             //         delete: false
    //             //     }
    //             // }
    //         }
    //     } as FeatureFlags;
    // }




    // public async upsert(req: IRequestAdmin, res: Response) {
    //     const { uuid = null } = req.params as { uuid?: string };
    //     const validator = Joi.object({
    //         plan_name: Joi.string().required().min(3).max(40),
    //         inbound_ratecard_uuid: Joi.string().max(36).allow(null),
    //         outbound_ratecard_uuid: Joi.string().max(36).allow(null),
    //         free_calls: Joi.number().min(0).default(0),
    //         free_sms: Joi.number().min(0).default(0),
    //         call_countries: Joi.string().allow(null),
    //         description: Joi.string().allow(null),
    //         status: Joi.string().valid("A", "D").default("A"),
    //         custom_plan: Joi.string().valid("Yes", "No").default("Yes"),
    //     });
    //     const { error, value } = validator.validate(req.body) as {
    //         error: ValidationError;
    //         value: Record<string, any>;
    //     };

    //     if (error) {
    //         return this.sendError(res, error.details[0].message)
    //     }

    //     const planData: PlanCreationAttributes = {
    //         plan_name: value.plan_name ?? "Default Plan", // Provide a default
    //         inbound_ratecard_uuid: value.inbound_ratecard_uuid ?? null,
    //         outbound_ratecard_uuid: value.outbound_ratecard_uuid ?? null,
    //         free_calls: value.free_calls ?? 0,
    //         free_sms: value.free_sms ?? 0,
    //         call_countries: value.call_countries ?? null,
    //         description: value.description ?? null,
    //         status: value.status ?? "A",
    //         deleted_at: value.deleted_at ?? null,
    //         custom_plan: value.custom_plan ?? "No",
    //     };
    //     if (uuid) {
    //         await Plan.update(planData, { where: { uuid } })
    //     } else {
    //         await Plan.create(planData);
    //     }

    //     if (value.custom_plan === "No") {
    //         const data = await Plan.findAll({ where: { custom_plan: "No" } })
    //         const jsonData = JSON.stringify(data, null, 2);

    //         if (!fs.existsSync('documents')) {
    //             fs.mkdirSync('documents', { recursive: true }); // Create the folder if not exists
    //         }

    //         fs.writeFileSync("documents/plans.json", jsonData, "utf-8");
    //     }

    //     return this.sendSuccess(res, `Record ${uuid ? "updated" : "inserted"} successfully.`);
    // }

    public async remove(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        const plan = await Plan.findOne({ where: { uuid } });
        if (plan) {
            await plan.destroy(); // ✅ Triggers afterDestroy
        }
        return this.sendSuccess(res, "Record deleted successfully.");
    }

    public async info(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        const model = await Plan.findOne({ where: { uuid }, attributes: { exclude: ['id'] } });
        if (!model) return this.sendError(res, "Record not found", null, 404)

        return this.sendSuccess(res, "Success", model);
    }

    public async changeStatus(req: IRequestAdmin, res: Response) {
        const { uuid, status } = req.params;

        // Validate incoming status
        if (!["A", "D"].includes(getString(status))) {
            return this.sendError(res, "Invalid status value. Must be 'A' or 'D'.");
        }

        // Find the plan
        const model = await Plan.findOne({
            where: { uuid },
            attributes: { exclude: ['id'] }
        });

        if (!model) {
            return this.sendError(res, "Plan not found", null, 404);
        }

        /* No cap on active plans: the pricing page decides what is shown and in
           what order (show_on_pricing / sort_order), and lays out any number of
           cards. The old cap of four only blocked the admin. */
        // Update status
        model.status = status as "A" | "D";
        await model.save();

        const action = status === "A" ? "activated" : "deactivated";
        return this.sendSuccess(res, `Plan ${action} successfully`);
    }

    public async calculatePlanTax(request: any, response: Response) {
        try {
            const headerOrgId = request.headers?.["x-org-id"];
            const resolvedHeaderOrgId =
                typeof headerOrgId === "string" ? headerOrgId.trim() : "";

            let {
                plan_uuid,
                company_uuid,
                website_uuid,
                org_id,
                licenses,
                plan_duration,
                line1,
                country,
                city,
                state,
                postal_code,
                type
            } = request.body;

            const resolvedCompanyUuid =
                String(company_uuid ?? request?.auth?.company_uuid ?? "").trim() || null;
            const resolvedWebsiteUuid =
                String(website_uuid ?? org_id ?? request?.auth?.org_id ?? resolvedHeaderOrgId).trim() || null;

            let taxResponse: any = await CommonHelper.calculatePlanTax(
                plan_uuid,
                resolvedCompanyUuid,
                licenses,
                plan_duration,
                line1,
                country,
                city,
                state,
                postal_code,
                null,
                type,
                resolvedWebsiteUuid,
            );

            return super.sendSuccess(response, "Tax details retrieved successfully", taxResponse);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }

    public async customizePlan(request: any, response: Response) {
        try {

            const {
                limit = 25,
                page = 1,
                search = null,
                sort_col = 'created_at',
                sort_dir = 'DESC',
                filter = [],
            } = request.body;

            const pageNo = Number(page) || 1;
            const offset = (pageNo - 1) * limit;

            const where: WhereOptions = {};
            const include: Includeable[] = [
                {
                    model: PlanRequestAdminReply,
                    as: "admin_replies",
                    attributes: [
                        "uuid",
                        "plan_request_uuid",
                        "reply",
                        "created_at",
                        "updated_at"
                    ],
                    required: false
                }
            ];

            if (search) {
                where[Op.or as any] = [
                    { email: { [Op.like]: `%${search}%` } },
                    { contact: { [Op.like]: `%${search}%` } },
                    { full_name: { [Op.like]: `%${search}%` } },
                ];
            }

            if (Array.isArray(filter) && filter.length) {
                applyCommonFilter(where, include, filter);
            }

            const plans = await PlanRequest.findAll({
                where,
                include,
                order: [[sort_col, sort_dir]],
                attributes: [
                    "uuid",
                    "website_uuid",
                    "full_name",
                    "email",
                    "contact",
                    "message",
                    "created_at",
                    "updated_at"
                ]
            });

            // -------- Mongo Style Grouping --------

            const grouped: Record<string, any> = {};
            const toTime = (value: any) => {
                const time = new Date(value as any).getTime();
                return Number.isFinite(time) ? time : 0;
            };
            type PlanRequestWithReplies = IPlanRequest & {
                admin_replies?: Array<Record<string, any>>;
            };

            for (const item of plans) {

                const data = item.toJSON() as PlanRequestWithReplies;
                const email = data.email;

                if (!grouped[email]) {
                    grouped[email] = {
                        _id: email,
                        id: data.uuid,
                        email: data.email,
                        website_uuid: data.website_uuid ?? null,
                        name: data.full_name,
                        contact_no: data.contact,
                        created_at: data.created_at,
                        updated_at: data.updated_at,
                        _latest_created_at: toTime(data.created_at),
                        _latest_updated_at: toTime(data.updated_at),
                        requests: []
                    };
                } else {
                    const candidateCreatedAt = toTime(data.created_at);
                    const candidateUpdatedAt = toTime(data.updated_at);
                    const currentCreatedAt = grouped[email]._latest_created_at ?? 0;
                    const currentUpdatedAt = grouped[email]._latest_updated_at ?? 0;

                    if (
                        candidateCreatedAt > currentCreatedAt ||
                        (candidateCreatedAt === currentCreatedAt && candidateUpdatedAt > currentUpdatedAt)
                    ) {
                        grouped[email].id = data.uuid;
                        grouped[email].website_uuid = data.website_uuid ?? null;
                        grouped[email].name = data.full_name;
                        grouped[email].contact_no = data.contact;
                        grouped[email].created_at = data.created_at;
                        grouped[email].updated_at = data.updated_at;
                        grouped[email]._latest_created_at = candidateCreatedAt;
                        grouped[email]._latest_updated_at = candidateUpdatedAt;
                    }
                }

                grouped[email].requests.push({
                    _id: data.uuid,
                    website_uuid: data.website_uuid ?? null,
                    name: data.full_name,
                    contact_no: data.contact,
                    message: data.message,
                    reply: data.admin_replies || [],
                    created_at: data.created_at,
                    updated_at: data.updated_at
                });
            }

            const rows = Object.values(grouped).map((row: any) => {
                delete row._latest_created_at;
                delete row._latest_updated_at;
                return row;
            });
            const paginatedRows = rows.slice(offset, offset + limit);

            return super.sendSuccess(
                response,
                API_RESPONSE.SUCCESS,
                {
                    total: rows.length,
                    page: pageNo,
                    limit,
                    totalPages: Math.ceil(rows.length / limit),
                    rows: paginatedRows
                },
                200
            );

        } catch (err) {
            console.error(err);
            return super.sendError(response, 'Unable to fetch plans', 500);
        }
    }

    public async customizePlanReply(request: any, response: Response) {
        try {
            const req = request as IRequestAdmin;

            const schema = Joi.object({
                uuid: Joi.string().uuid().required(),
                reply_message: Joi.string().trim().min(1).required(),
            });

            const { error, value } = schema.validate(req.body);
            if (error) {
                return super.sendError(response, error.details[0].message, 422);
            }

            const { uuid, reply_message } = value;
            const planRequest = await PlanRequest.findOne({ where: { uuid } });
            if (!planRequest) {
                return super.sendError(response, "Plan request not found", null, 404);
            }

            const planRequestWebsiteUuid = String(planRequest.website_uuid ?? "").trim();
            if (!planRequestWebsiteUuid) {
                return super.sendError(response, "website_uuid not found for plan request", null, 422);
            }

            const planRequestAdminReply = await PlanRequestAdminReply.create({
                plan_request_uuid: planRequest.uuid,
                reply: reply_message,
            });

            let notificationPayloadData: any = {
                type: 'customize_plan_reply',
                email_notification: {
                    subject: `Regarding Your Custom Plan Request`,
                    body: 'CUSTOM_PLAN_REPLY_NOTIFICATION',
                    template: true,
                    data: {
                        name: planRequest.full_name,
                        reply_message: typeof reply_message === "string" ? reply_message : JSON.stringify(reply_message, null, 2),
                        year: new Date().getFullYear()
                    }
                },
                // socket_notification: {
                //   data: {
                //     name: `${userData.first_name} ${userData.last_name}`,
                //     current_date: moment().format("YYYY-MM-DD"),
                //   }
                // },
                sms_notification: null
            };

            SmsController.sendNotificationByWebsiteUuid(
                notificationPayloadData,
                planRequest.email,
                planRequestWebsiteUuid,
                null,
                request
            ).catch(err => {
            });

            return super.sendSuccess(response, "Reply sent successfully", planRequestAdminReply, 200);

        } catch (error: any) {
            console.error("CustomizePlanReply Error:", error);
            return super.sendError(response, error.message || "Something went wrong", 500);
        }
    }

    public async customizePlanView(request: any, response: Response) {
        try {
            const { uuid } = request.body;
            const planRequest = await PlanRequest.findOne({ where: { uuid }, attributes: ['uuid', 'website_uuid', 'full_name', 'email', 'contact', 'message'] });
            return super.sendSuccess(response, "Success", planRequest);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }
    public async addRoleBasedFeatures(request: any, response: Response) {
        try {
            const { role, features, plan_uuid } = request.body;
            const validRoles = ["SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
            if (!validRoles.includes(role.toUpperCase())) {
                return super.sendError(response, "Invalid role provided", null, 422);
            }

            const roledata = await Role.findOne({ where: { name: role.toUpperCase() }, attributes: ['uuid'] });
            if (!roledata) {
                return super.sendError(response, "Role not found", null, 422);
            }

            const plan = await Plan.findOne({ where: { uuid: plan_uuid }, attributes: ['uuid', 'plan_name'] });
            if (!plan) {
                return super.sendError(response, "Plan not found", null, 422);
            }

            const existing = await RoleFeature.findOne({
                where: {
                    plan_uuid,
                    role_uuid: roledata.uuid,
                },
            });

            if (existing) {
                await existing.update({
                    permission: features,
                    description: `For ${role} (${plan.plan_name})`,
                });
            } else {
                await RoleFeature.create({
                    plan_uuid,
                    role_uuid: roledata.uuid,
                    permission: features,
                    description: `For ${role} (${plan.plan_name})`,
                });
            }
            const roleFeature = await RoleFeature.findOne({
                where: {
                    plan_uuid,
                    role_uuid: roledata.uuid,
                },
            });
            return super.sendSuccess(response, "Success", roleFeature);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }

    public async getRoleBasedFeatures(request: any, response: Response) {
        try {
            const { role, plan_uuid } = request.query;
            const validRoles = ["SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
            if (!validRoles.includes((role as string).toUpperCase())) {
                return super.sendError(response, "Invalid role provided", null, 422);
            }
            const roledata = await Role.findOne({ where: { name: (role as string).toUpperCase() }, attributes: ['uuid'] });
            if (!roledata) {
                return super.sendError(response, "Role not found", null, 404);
            }
            const roleFeature = await RoleFeature.findOne({
                where: {
                    plan_uuid: plan_uuid as string,
                    role_uuid: roledata.uuid,
                },
            });
            return super.sendSuccess(response, "Success", roleFeature);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }

    public async getCountryMinutesRate(req: IRequestAdmin, res: Response) {
        try {
            const { price, alpha2code, ratecard_uuid, type } = req.body;


            const usesSmsRates = type === "sms" || type === "fax" || type === "mms";
            const model: any = usesSmsRates ? SmsRate : CallRate;
            const perUnitAlias = type === "sms"
                ? "sms_per_unit"
                : type === "fax"
                    ? "fax_per_unit"
                    : type === "mms"
                        ? "mms_per_unit"
                        : "minutes_per_unit";

            const rateDetails = await model.findAll({
                attributes: [
                    "ratecard_uuid",
                    "alpha2code",
                    "country_name",
                    "type",
                    [fn("MIN", col("country_prefix")), "country_prefix"],
                    [literal(`CEIL(${Number(price)} / NULLIF(MAX(rate), 0))`), perUnitAlias],
                    [fn("MAX", col("rate")), "rate"]
                ],
                where: {
                    ratecard_uuid,
                    ...(usesSmsRates && { service: String(type).toUpperCase() }),
                    alpha2code: {
                        [Op.in]: alpha2code
                    }
                },
                group: ["type", "country_name", "alpha2code", "ratecard_uuid"],
                order: [["country_name", "ASC"]],
                raw: true
            });

            return super.sendSuccess(res, "Success", rateDetails);
        }
        catch (error: any) {
            return super.sendError(res, error.message);
        }
    }
}
