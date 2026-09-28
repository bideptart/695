import { Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "@/interfaces/IRequest";
import DIDNumber from "@/models/DIDNumber";
import { IRequestBody } from "@/interfaces/IRequestBody";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import {
    Op,
    Transaction,
    Sequelize,
    col,
    where as sequelizeWhere,
} from "sequelize";
import { sequelize } from "@/config/database";
import {
    addTrunkWholesale,
    buildDidPayload,
    findDID,
    placeDidOrder, bindPurchasedDidToTrunk } from "@/helpers/didHelper";
import { addDays, formatDate, isValidJson, sanitizeNumber } from "@/utils";
import {
    assignValidator,
    forwardingValidator,
} from "@/validators/DIDValidator";
import User from "@/models/User";
import Site from "@/models/Site";
import CommonHelper from "@/helpers/CommonHelper";
import DidwwController from "./DidwwController";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import { generateToken } from "@/helpers/authHelper";
import Role from "@/models/Role";
import { createCredentials } from "@/helpers/stunHelper";
import Billing from "@/models/Billing";
import AuthController from "../AuthController";
import Country from "@/models/Country";
import { SmsController } from "../SmsController";
import DidwwControllerOwn from "./DidwwControllerOwn";
import OmaniChannel from "@/models/OmniChannel";
import { info } from "console";
import DidCountryPackageCostModel from "@/models/Admin/DidCountryModel";
import { callDidwwRequestWholeSaleApi } from "@/helpers/DidwwHelper";
import { TenantApiService } from "@/services/TenantApiService";
import DeletedDIDNumber from "@/models/DeletedDIDNumber";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import { hasHtmlMarkup } from "@/utils/inputSecurity";

// User.hasMany(DIDNumber, { foreignKey: 'user_uuid', sourceKey: 'uuid' });

interface UpsertRequest {
    uuid: string;
    did_name: string;
}

/* Audit rows 1.2 / 1.12 (14 Sep 2026). */
const MAX_NUMBERS_PER_PERSON = 30;
const RELEASE_COOLING_OFF_DAYS = 30;

const findCountryInfo = async (countryValue: unknown): Promise<any> => {
    const normalizedCountry = String(countryValue ?? "").trim();

    if (!normalizedCountry) {
        return null;
    }

    return Country.findOne({
        where: {
            [Op.or]: [
                { countryname: normalizedCountry },
                { alpha2code: normalizedCountry.toUpperCase() },
            ],
        },
        attributes: ["countryname", "alpha2code", "countryprefix"],
    });
};

const getCountryRegionalSettings = async (
    countryInfo: any,
    user: any,
    userUuid: string,
    fallbackRegionalSettings: any,
): Promise<any> => {
    if (!countryInfo) {
        return {
            ...fallbackRegionalSettings,
            time_format: "24",
        };
    }

    const settings = await CommonHelper.generateDefaultGeneralSetting(
        countryInfo,
        `${user.first_name} ${user.last_name}`,
        userUuid,
        user.extension.toString(),
        user,
    );

    return {
        ...settings.operational_hours.regional,
        time_format: "24",
    };
};

const unassignDidNumber = async (did_number: string) => {
    const sanitizeNumber = CommonHelper.sanitizePhoneNumber(did_number, false);

    const findUser = await User.findOne({
        where: {
            caller_id: sanitizeNumber,
        },
    });

    const findDid = await DIDNumber.findOne({
        where: {
            did_number: sanitizeNumber,
        },
    });

    if (!findDid) {
        return { ok: false, message: "DID Number does not found." };
    }

    if (findUser) {
        const findOtherDid = await DIDNumber.findOne({
            where: {
                user_uuid: findUser?.uuid,
                did_number: {
                    [Op.not]: sanitizeNumber,
                },
            },
        });
        let userCond: any = {
            caller_id: null,
        };
        let updated_call_forwarding: any = findUser?.call_forwarding && typeof findUser.call_forwarding === "object" ? findUser.call_forwarding : {};
        updated_call_forwarding.outgoing_calls = {
            ...(updated_call_forwarding.outgoing_calls ?? {}),
        };
        if (findOtherDid) {
            updated_call_forwarding.outgoing_calls.default_caller_id = findOtherDid?.did_number;
            userCond.caller_id = findOtherDid?.did_number;
        } else {
            updated_call_forwarding.outgoing_calls.default_caller_id = null;
        }
        userCond.call_forwarding = updated_call_forwarding;
        await User.update(userCond, {
            where: {
                uuid: findUser.uuid,
            },
        });
    }

    /* Only the owner changes. `forward_call_actions` is where an INCOMING call
       to this number goes and is a different thing from whose caller ID it is;
       clearing it here silently deleted routing someone configured (the number
       then fell through to "no forward_call_actions for DID" on the switch).
       Ported from patch_keep_forwarding_on_unassign.py, 14 Sep 2026. */
    await DIDNumber.update(
        {
            user_uuid: null,
        },
        {
            where: {
                uuid: findDid.uuid,
            },
        },
    );

    return { ok: true, message: "DID Unassigned Successfully." };
};

export default class DidController extends BaseController {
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
        const { company_uuid, role, uuid } = req.auth as IAuth;
        let {
            type = "",
            search = null,
            filter = [],
            limit = 25,
            page = 1,
        } = req.body as IRequestBody;

        const where = { company_uuid } as any;

        if (role === "AGENT") {
            where["user_uuid"] = uuid;
        }

        if (Array.isArray(filter) && filter.length) {
            filter.forEach((_value) => {
                const { key, value } = _value;
                where[key] = { [Op.like]: `${value}%` };
            });
        }

        if (search) {
            search = search.replace(/\s/g, "");
            where[Op.or] = [
                { did_number: { [Op.like]: `%${search.trim()}%` } },
                { did_name: { [Op.like]: `%${search.trim()}%` } },
            ];
        }

        if (type === "in_use") {
            where[Op.or] = [
                {
                    user_uuid: { [Op.ne]: "", [Op.not]: null }, // user_uuid has a value
                },
                {
                    forward_call_actions: { [Op.ne]: "", [Op.not]: null }, // forward_call_actions has a value
                },
            ];
        } else if (type === "inventory") {
            where[Op.and] = [
                { user_uuid: { [Op.or]: ["", null] } }, // user_uuid is either empty or NULL
                { forward_call_actions: { [Op.or]: ["", null] } }, // forward_call_actions is either empty, NULL
            ];
        } else if (type == "P") {
            where["type"] = "P";
        } else if (type == "F") {
            where["type"] = "F";
        }

        where["did_name"] = {
            [Op.notIn]: ["Whats App", "Facebook", "instagram"],
        };

        const offset = (page - 1) * limit;

        const model = await DIDNumber.findAndCountAll({
            where,
            attributes: [
                "did_number",
                "did_name",
                "did_type",
                "is_fax_enabled",
                "type",
                "did_country",
                "did_state",
                "did_city",
                "uuid",
                "buy_date",
                "renewal_date",
                "monthly_cost",
                "forward_call_actions",
                "outgoing_call_recording",
                "user_uuid",
                "site_uuid",
                "owner_type",
                "owner_uuid",
                "features",
                "did_status_response",
            ],
            include: [
                {
                    model: User, // The User model
                    attributes: ["first_name", "last_name", "email", "extension"], // Specify the attributes you need from the User table
                    required: false, // This makes it a LEFT JOIN
                },
                {
                    model: Site, // The User model
                    attributes: ["name"], // Specify the attributes you need from the User table
                    required: false, // This makes it a LEFT JOIN
                },
                // {
                //   model: DidCountryPackageCostModel,
                //   attributes: ["packages_cost"],
                //   required: false, // This makes it a LEFT JOIN
                // },
                {
                    model: DidCountryPackageCostModel,
                    attributes: ["packages_cost"],
                    required: false,

                    // ⭐ CUSTOM JOIN CONDITION
                    on: {
                        [Op.or]: [
                            sequelizeWhere(
                                col("DIDNumber.did_country"),
                                "=",
                                col("DidCountryPackageCostModel.country_code_iso2"),
                            ),
                            sequelizeWhere(
                                col("DIDNumber.did_country"),
                                "=",
                                col("DidCountryPackageCostModel.country_name"),
                            ),
                        ],
                    },
                },
            ],
            order: [["created_at", "DESC"]],
            offset,
            limit,
        });

        return super.sendSuccess(
            res,
            "DID list retrieved successfully",
            await paginate(req, model, { limit, page }),
        );
    }

    /* Numbers in their 30-day cooling-off after Release (audit row 1.12):
       soft-deleted, still ours at the carrier, restorable. Company-scoped. */
    public async pendingRelease(req: IRequest, res: Response) {
        const { company_uuid } = req.auth as IAuth;
        const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);
        const rows: any[] = await DIDNumber.findAll({
            where: { company_uuid, deleted_at: { [Op.not]: null, [Op.gt]: cutoff } } as any,
            attributes: ["uuid", "did_number", "did_name", "did_type", "did_country", "deleted_at"],
            order: [["deleted_at", "DESC"]],
            paranoid: false,
        });
        const result = rows.map((row: any) => {
            const deletedAt = new Date(row.deleted_at);
            const releaseOn = new Date(deletedAt.getTime() + RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);
            return {
                uuid: row.uuid,
                did_number: row.did_number,
                did_name: row.did_name,
                did_type: row.did_type,
                did_country: row.did_country,
                released_at: deletedAt.toISOString(),
                release_on: releaseOn.toISOString(),
                days_left: Math.max(0, Math.ceil((releaseOn.getTime() - Date.now()) / (24 * 60 * 60 * 1000))),
            };
        });
        return super.sendSuccess(res, "Success", { rows: result, cooling_off_days: RELEASE_COOLING_OFF_DAYS });
    }

    /* Bring a number back inside its cooling-off. It returns to the account
       unassigned and unrouted (Numbers > Unused); routing is not put back,
       because whatever it pointed at may have changed in the meantime. */
    public async undoRelease(req: IRequest, res: Response) {
        const { company_uuid } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };
        const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);
        const row: any = await DIDNumber.findOne({
            where: { uuid, company_uuid, deleted_at: { [Op.not]: null, [Op.gt]: cutoff } } as any,
            paranoid: false,
        });
        if (!row) {
            return super.sendError(res, "That number is not waiting to be released, or its 30 days are over and it has gone back to the carrier.", null, 404);
        }
        await DIDNumber.update({ deleted_at: null } as any, { where: { uuid, company_uuid }, paranoid: false });
        return super.sendSuccess(res, `${row.did_number} is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.`);
    }

    public async update(req: IRequest, res: Response) {
        // The number's own uuid comes from the path (PATCH /api/did/:uuid); the
        // body carries only the new label. Reading the id from the path is what
        // lets this be a real REST update and keeps a caller from relabelling a
        // number by putting someone else's uuid in a body field.
        const uuid = String(req.params?.uuid || (req.body as UpsertRequest)?.uuid || "").trim();
        const { company_uuid } = req.auth as IAuth;
        let { did_name } = req.body as UpsertRequest;

        if (!uuid) {
            return super.sendError(res, "A number id is required.");
        }
        if (hasHtmlMarkup(did_name)) {
            return super.sendError(res, "DID name cannot contain HTML markup.");
        }
        // did_numbers.did_name is VARCHAR(30); collapse whitespace and clip so a
        // longer label is stored predictably rather than truncated by the driver.
        did_name = String(did_name ?? "").replace(/\s+/g, " ").trim().slice(0, 30);

        // Scope the write to the caller's own company so a known uuid from
        // another tenant cannot be relabelled. A uuid that is not this
        // company's matches no row and reports "not found" rather than success.
        const [affected] = await DIDNumber.update(
            { did_name },
            { where: { uuid, company_uuid } },
        );

        if (!affected) {
            return super.sendError(res, "Number not found.");
        }

        return super.sendSuccess(res, "DID updated successfully", { did_name });
    }

    public async release(req: IRequest, res: Response) {
        const { uuid } = req.params;
        let transaction: Transaction = await sequelize.transaction();
        try {
            await DIDNumber.update(
                { forward_call_actions: null },
                { where: { uuid } },
            );
            await transaction.commit();
        } catch (error: any) {
            await transaction.rollback();
            return super.sendError(res, error);
        }
        return super.sendSuccess(res, "DID released successfully");
    }

    public async areaList(req: IRequest, res: Response) {
        const { uuid, did_name } = req.body;
    }

    public async assignNumbersOLD(req: any, res: Response) {
        let errorMessage: string = "";
        let errorCount: number = 0;
        let successCount: number = 0;
        const { users } = req.body;
        const { company_uuid, uuid: user_uuid, site_uuid } = req.auth as IAuth;

        if (Array.isArray(users) && users.length > 0) {
            for (let currentInfo of users) {
                const { error, value: currentDid } =
                    assignValidator.validate(currentInfo);
                if (error) {
                    errorCount++;
                    errorMessage += `\n${error.details[0].message}`;
                    continue;
                }
                try {
                    const didw = new DidwwControllerOwn();
                    // try {
                    const information = await didw.createOrderInternal(
                        [currentDid.id],
                        req.auth,
                        req.body,
                    );
                    if (
                        !information ||
                        information.status !== 200 ||
                        !information.data?.length
                    ) {
                        errorCount++;
                        errorMessage += `\nUnable to process DID for user ${currentDid.user_uuid}`;
                        continue;
                    }
                    // await CommonHelper.addDidNumber(information.data, req.body, req.auth);
                    // } catch (err: any) {
                    //   return super.sendError(res, "Unable to process DID at the moment. Please try again.")
                    // }

                    for (const data of information.data) {
                        let _didNumber = {
                            company_uuid,
                            user_uuid: currentDid.user_uuid,
                            created_by: user_uuid,
                            site_uuid: site_uuid,
                            did_name: currentDid.id,
                            //  did_number: CommonHelper.sanitizePhoneNumber(currentDid.id, false),
                            did_number:
                                data?.didNumber ||
                                CommonHelper.sanitizePhoneNumber(currentDid.id, false),
                            did_country: "United States",
                            did_city: data?.city ?? "",
                            did_state: data?.state ?? "",
                            buy_date: formatDate(),
                            renewal_date: addDays(formatDate(), 30),
                            did_type: "L",
                            type: "F",
                            did_order_id: data?.order_id,
                            forward_call_actions: JSON.stringify({
                                condition: {
                                    operational_hours: {
                                        regional: {
                                            timezone: {
                                                label: "America/Adak",
                                                value: "America/Adak",
                                            },
                                            time_format: "24",
                                            country_code: {
                                                label: "United States (+1)",
                                                value: "US",
                                                name: "United States",
                                            },
                                            country: {
                                                label: "United States",
                                                value: "United States",
                                                name: "United States",
                                            },
                                        },
                                        type: "24_hours",
                                        value: {
                                            monday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            tuesday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            wednesday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            thursday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            friday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            saturday: {
                                                open: false,
                                                start: "",
                                                end: "",
                                                is_checked: false,
                                            },
                                            sunday: {
                                                open: false,
                                                start: "",
                                                end: "",
                                                is_checked: false,
                                            },
                                        },
                                        holidays: [],
                                    },
                                    recording: {
                                        on_demand: {
                                            enabled: true,
                                            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                                            recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                                        },
                                        automatic: {
                                            enabled: true,
                                            value: "all",
                                            label: "All",
                                            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                                        },
                                    },
                                    display_number: {
                                        incoming: {
                                            label: "Yes",
                                            value: true,
                                        },
                                        masking: {
                                            type: "N",
                                            label: "None",
                                            value: "",
                                        },
                                    },
                                    caller_id: [""],
                                },
                                call_handling: {
                                    business_hours: {
                                        type: "EXTENSION",
                                        value: currentDid.extension,
                                        label: currentDid.name,
                                    },
                                },
                                media: {
                                    welcome: { enabled: false, value: "" },
                                    hold: { enabled: false, value: "" },
                                    voicemail: { enabled: true, value: "" },
                                },
                            }),
                        };
                        const transaction = await sequelize.transaction();
                        try {
                            const createdDid = await DIDNumber.create(_didNumber, {
                                transaction,
                            });

                            await User.update(
                                { caller_id: createdDid.did_number ?? "" },
                                { where: { uuid: currentDid.user_uuid }, transaction },
                            );

                            await transaction.commit();
                        } catch (err) {
                            await transaction.rollback();
                            throw err;
                        }

                        //add trunk
                        const orderstatus = await callDidwwRequestWholeSaleApi(
                            `did/order/status`,
                            { order_id: data?.order_id },
                        );
                        if (orderstatus.status == 200) {
                            //add trunk
                            const didUniqueId = orderstatus?.data?.uuid; //uuid of did number table
                            if (didUniqueId) {
                                await addTrunkWholesale(didUniqueId);
                            }
                        }
                    }
                    successCount++;
                } catch (error: any) {
                    errorCount++;
                    errorMessage += `\n${error?.message || error}`;
                    console.error("ERROR===========>", error);
                }
            }

            if (successCount > 0 && errorCount === 0) {
                return super.sendSuccess(res, "Number assigned successfully");
            } else if (errorCount > 0) {
                if (successCount > 0) {
                    return super.sendSuccess(res, "Number assigned successfully", {
                        errorCount,
                        errorMessage,
                        successCount,
                    });
                } else {
                    return super.sendError(res, "Unable to assign number.", {
                        errorMessage,
                        successCount,
                    });
                }
            }
        }
        return super.sendError(res, "Please select at least one user to proceed.");
    }

    public async assignNumbers(req: any, res: Response) {
        const { users } = req.body;
        const { company_uuid, uuid: auth_user_uuid, site_uuid } = req.auth as IAuth;

        if (!Array.isArray(users) || users.length === 0) {
            return super.sendError(
                res,
                "Please select at least one user to proceed.",
            );
        }

        let successCount = 0;
        let errorCount = 0;
        let errorMessages: string[] = [];

        for (const currentInfo of users) {
            const { error, value: currentDid } =
                assignValidator.validate(currentInfo);

            if (error) {
                errorCount++;
                errorMessages.push(error.details[0].message);
                continue;
            }

            const transaction = await sequelize.transaction();

            try {
                const targetUser: any = await User.findOne({
                    where: {
                        uuid: currentDid.user_uuid,
                        company_uuid,
                    },
                    attributes: ["uuid", "first_name", "last_name", "extension"],
                    transaction,
                });

                if (!targetUser) {
                    throw new Error(`User ${currentDid.user_uuid} not found or deleted`);
                }

                const currentDidWithUser = {
                    ...currentDid,
                    extension: targetUser.extension,
                    name: `${targetUser.first_name} ${targetUser.last_name}`.trim(),
                };

                const didw = new DidwwControllerOwn();

                /** Order DID */
                const orderResponse = await didw.createOrderInternal(
                    [currentDid.id],
                    req.auth,
                    req.body,
                );

                if (
                    !orderResponse ||
                    orderResponse.status !== 200 ||
                    !orderResponse.data?.length
                ) {
                    throw new Error("Unable to process DID order");
                }

                /** Save DID(s) */
                for (const data of orderResponse.data) {
                    const didNumber =
                        data?.didNumber ||
                        CommonHelper.sanitizePhoneNumber(currentDid.id, false);

                    const didPayload = buildDidPayload({
                        company_uuid,
                        site_uuid,
                        auth_user_uuid,
                        currentDid: currentDidWithUser,
                        data,
                        didNumber,
                    });

                    const createdDid = await DIDNumber.create(didPayload, {
                        transaction,
                    });

                    /**  Update user caller ID */
                    await User.update(
                        { caller_id: createdDid.did_number },
                        { where: { uuid: targetUser.uuid }, transaction },
                    );

                    /** Add trunk */
                    const orderStatus = await callDidwwRequestWholeSaleApi(
                        `did/order/status`,
                        { order_id: data?.order_id },
                    );

                    if (orderStatus?.status === 200 && orderStatus?.data?.uuid) {
                        await addTrunkWholesale(orderStatus.data.uuid);
                    }
                }

                await transaction.commit();
                successCount++;
            } catch (err: any) {
                await transaction.rollback();
                errorCount++;
                errorMessages.push(err?.message || "Unknown error while assigning DID");
                console.error("assignNumbers error:", err);
            }
        }

        /** FINAL RESPONSE */
        if (successCount > 0 && errorCount === 0) {
            return super.sendSuccess(res, "Number assigned successfully");
        }

        if (successCount > 0 && errorCount > 0) {
            return super.sendSuccess(res, "Partial success while assigning numbers", {
                successCount,
                errorCount,
                errors: errorMessages,
            });
        }

        return super.sendError(res, "Unable to assign number(s).", {
            successCount,
            errorCount,
            errors: errorMessages,
        });
    }

    public async callForwarding(req: IRequest, res: Response) {
        const { error, value } = forwardingValidator.validate(req.body);
        const userData = req.auth as IAuth;
        if (error) {
            return super.sendError(res, error.details[0].message);
        }
        const { uuid, forward_call_actions } = value;

        const oldRecord: any = await DIDNumber.findOne({
            where: { uuid },
            raw: true, // optional (plain object)
        });

        if (oldRecord) {
            const response = await DIDNumber.update(
                {
                    forward_call_actions: JSON.stringify(forward_call_actions),
                    site_uuid: forward_call_actions?.did_info?.site,
                },
                {
                    where: { uuid }, // Condition to match the record
                },
            );

            const oldDidNumber = String(oldRecord?.did_number ?? "").trim();
            const didDigitsOnly = oldDidNumber.replace(/\D/g, "");
            const callerIdCandidates = Array.from(
                new Set(
                    [oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean),
                ),
            );
            if (callerIdCandidates.length > 0) {
                await User.update(
                    { caller_id: null },
                    {
                        where: {
                            caller_id: {
                                [Op.in]: callerIdCandidates,
                            },
                        },
                    },
                );
            }

            // if (forward_call_actions?.call_handling?.business_hours?.type == "AI") {
            //   TenantApiService.callTenantApi(
            //     userData?.db_name,
            //     "ai/agent/add-did", // Tenant API endpoint
            //     "POST",
            //     {
            //       agent_uuid:
            //         forward_call_actions?.call_handling?.business_hours?.value,
            //       did_uuid: uuid,
            //     }, // Data if it's a POST request
            //     userData,
            //   );
            // }
            const oldCallForwaringActions = JSON.parse(oldRecord?.forward_call_actions);



            const oldBH = oldCallForwaringActions?.call_handling?.business_hours;

            const newBH = forward_call_actions?.call_handling?.business_hours;



            const oldType = oldBH?.type;

            const newType = newBH?.type;

            if (newType === "AI") {
                const agent_uuid = newBH?.value;
                const tenantApiPayload = {
                    agent_uuid,
                    did_uuid: uuid,
                };

                TenantApiService.callTenantApi(
                    userData?.db_name,
                    "ai/agent/add-did", // Tenant API endpoint
                    "POST",
                    tenantApiPayload, // Data if it's a POST request
                    userData,
                );
            }
            if (oldType === "AI") {
                const tenantApiPayload = {
                    agent_uuid: oldBH?.value,
                    did_uuid: uuid,
                };

                TenantApiService.callTenantApi(
                    userData?.db_name,
                    "ai/agent/remove-did", // Tenant API endpoint
                    "POST",
                    tenantApiPayload, // Data if it's a POST request
                    userData,
                );
            }

            return super.sendSuccess(
                res,
                "Call forwarding updated successfully",
                response,
            );
        } else {
            return super.sendError(res, "DID number not found.");
        }
    }

    public async assignDid(req: IRequest, res: Response) {
        const { company_uuid } = req.auth as IAuth;
        const { uuid } = req.params as { uuid: string };
        const { did_number, type = null } = req.body as {
            did_number: string;
            type?: "re-assign" | null;
        };
        let sanitizeNumber = CommonHelper.sanitizePhoneNumber(did_number, false);


        /**
         * Fetch the user, if it is linked with the api executer.
         *
         * @query {string} uuid - The unique identifier for the user.
         * @returns {Promise<Object>} - A promise resolving to the user data.
         * @throws {Error} - If the user is not found or a error occurs.
         */
        const findUser = await User.findOne({
            where: { uuid, company_uuid },
        });

        if (findUser) {
            /* A person may hold at most 30 numbers (audit row 1.2 - the
               reference cap). Counted before anything is changed so a refused
               assignment leaves both numbers as they were. */
            const heldCount = await DIDNumber.count({ where: { user_uuid: uuid, company_uuid } });
            if (heldCount >= MAX_NUMBERS_PER_PERSON) {
                return super.sendError(res, `${findUser.first_name || "This person"} already has ${MAX_NUMBERS_PER_PERSON} numbers, which is the most one person can hold. Take one away first.`);
            }
            if (type == "re-assign") {
                const unassignResult = await unassignDidNumber(did_number);
                if (!unassignResult.ok) {
                    return super.sendError(res, unassignResult.message);
                }
            }

            /**
             * Fetch the did_number, if it is not linked with anyone.
             *
             * @query {string} did_number - The unique identifier for the user.
             * @returns {Promise<Object>} - A promise resolving to the did_number data.
             * @throws {Error} - If the did_number is not found or a error occurs.
             */
            const findDid = await DIDNumber.findOne({
                where: {
                    did_number: {
                        [Op.or]: [
                            { [Op.eq]: did_number }, // NULL values
                            { [Op.eq]: sanitizeNumber }, // Empty string values
                        ],
                    },
                    user_uuid: {
                        [Op.or]: [
                            { [Op.eq]: null }, // NULL values
                            { [Op.eq]: "" }, // Empty string values
                        ],
                    },
                    forward_call_actions: {
                        [Op.or]: [
                            { [Op.eq]: null }, // NULL values
                            { [Op.eq]: "" }, // Empty string values
                        ],
                    },
                },
            });

            if (findDid) {
                await DIDNumber.update(
                    {
                        user_uuid: uuid,
                        site_uuid: findUser?.site_uuid,
                        forward_call_actions: JSON.stringify({
                            condition: {
                                operational_hours: {
                                    regional: {
                                        timezone: {
                                            label: "America/Adak",
                                            value: "America/Adak",
                                        },
                                        time_format: "24",
                                        country_code: {
                                            label: "United States (+1)",
                                            value: "US",
                                            name: "United States",
                                        },
                                        country: {
                                            label: "United States",
                                            value: "United States",
                                            name: "United States",
                                        },
                                    },
                                    type: "24_hours",
                                    value: {
                                        monday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        tuesday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        wednesday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        thursday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        friday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        saturday: {
                                            open: false,
                                            start: "",
                                            end: "",
                                            is_checked: false,
                                        },
                                        sunday: {
                                            open: false,
                                            start: "",
                                            end: "",
                                            is_checked: false,
                                        },
                                    },
                                    holidays: [],
                                },
                                recording: {
                                    on_demand: {
                                        enabled: false,
                                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                                        recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                                    },
                                    automatic: {
                                        enabled: false,
                                        value: "all",
                                        label: "All",
                                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                                    },
                                },
                                display_number: {
                                    incoming: {
                                        label: "Yes",
                                        value: true,
                                    },
                                    masking: {
                                        type: "N",
                                        label: "None",
                                        value: "",
                                    },
                                },
                                caller_id: [""],
                            },
                            call_handling: {
                                business_hours: {
                                    type: "EXTENSION",
                                    value: findUser.extension,
                                    label: `${findUser.first_name} ${findUser.last_name}`,
                                },
                            },
                            media: {
                                welcome: { enabled: false, value: "" },
                                hold: { enabled: false, value: "" },
                                voicemail: { enabled: true, value: "" },
                            },
                        }),
                        type: "F",
                    },
                    {
                        where: {
                            uuid: findDid.uuid,
                        },
                    },
                );

                if (findUser?.caller_id == null || findUser?.caller_id == "" || type == "re-assign") {
                    let updated_call_forwarding: any =
                        findUser?.call_forwarding &&
                            typeof findUser.call_forwarding === "object"
                            ? findUser.call_forwarding
                            : {};
                    updated_call_forwarding.outgoing_calls = {
                        ...(updated_call_forwarding.outgoing_calls ?? {}),
                        default_caller_id: sanitizeNumber,
                    };
                    await User.update(
                        {
                            caller_id: sanitizeNumber,
                            call_forwarding: updated_call_forwarding,
                        },
                        {
                            where: {
                                uuid: findUser.uuid,
                            },
                        },
                    );
                }

                return super.sendSuccess(res, "DID assigned successfully.");
            }
            return super.sendError(res, "DID number is already assigned.");
        }
        return super.sendError(res, "User not found.");
    }

    public async removeAssignedDid(req: IRequest, res: Response) {
        const { company_uuid } = req.auth as IAuth;
        const { did_number } = req.body as { did_number: string };
        const result = await unassignDidNumber(did_number);
        if (result.ok) {
            return super.sendSuccess(res, result.message);
        }
        return super.sendError(res, result.message);
    }

    public async removeForwardCallAction(req: IRequest, res: Response) {
        try {
            const userData = req.auth as IAuth;
            const { uuid } = req.body as { uuid: string };

            const findDid = await DIDNumber.findOne({
                where: {
                    uuid: uuid,
                },
            });

            if (!findDid) {
                return super.sendError(res, "DID number not found.");
            }

            const forward_call_actions: any = JSON.parse(
                findDid?.forward_call_actions!,
            );

            if (forward_call_actions?.call_handling?.business_hours?.type == "AI") {
                try {
                    await TenantApiService.callTenantApi(
                        userData?.db_name,
                        "ai/agent/remove-did", // Tenant API endpoint
                        "POST",
                        {
                            agent_uuid:
                                forward_call_actions?.call_handling?.business_hours?.value,
                            did_uuid: uuid,
                        }, // Data if it's a POST request
                        userData,
                    );
                } catch (err) {
                    console.error("Error while calling tenant API to remove DID from agent:", err);
                }
            }
            findDid.forward_call_actions = null;
            await findDid.save();

            const didNumber = String(findDid?.did_number ?? "").trim();
            const didDigitsOnly = didNumber.replace(/\D/g, "");
            const callerIdCandidates = Array.from(
                new Set(
                    [didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean),
                ),
            );
            if (callerIdCandidates.length > 0) {
                await User.update(
                    { caller_id: null },
                    {
                        where: {
                            caller_id: {
                                [Op.in]: callerIdCandidates,
                            },
                        },
                    },
                );
            }

            return super.sendSuccess(
                res,
                "Call forwarding action removed Successfully.",
            );
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }

    public async setDefaultDid(req: IRequest, res: Response) {
        try {
            const { uuid } = req.auth as IAuth;
            const { did_number } = req.body as { did_number: string };

            const findDid = await DIDNumber.findOne({
                where: {
                    did_number: CommonHelper.sanitizePhoneNumber(did_number, false),
                    user_uuid: uuid,
                },
            });

            if (!findDid) {
                return super.sendError(res, "DID number not found.");
            }

            await User.update(
                {
                    caller_id: sanitizeNumber(did_number),
                },
                {
                    where: { uuid: uuid },
                },
            );

            return super.sendSuccess(res, "DID successfully set to default.");
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }

    public async assignToIvr(req: IRequest, res: Response) {
        const { company_uuid, db_name } = req.auth as IAuth;
        const { ivr_value, ivr_name, did_number } = req.body as {
            ivr_value: string;
            ivr_name: string;
            did_number: string;
        };

        /**
         * Fetch the did_number, if it is not linked with anyone.
         *
         * @query {string} did_number - The unique identifier for the user.
         * @returns {Promise<Object>} - A promise resolving to the did_number data.
         * @throws {Error} - If the did_number is not found or a error occurs.
         */

        const findDid = await DIDNumber.findOne({
            where: {
                company_uuid,
                did_number: CommonHelper.sanitizePhoneNumber(did_number, false),
                did_type: "L",
                user_uuid: {
                    [Op.or]: [
                        { [Op.eq]: null }, // NULL values
                        { [Op.eq]: "" }, // Empty string values
                    ],
                },
            },
        });

        if (findDid) {
            let transaction: Transaction = await sequelize.transaction();
            try {
                await DIDNumber.update(
                    {
                        forward_call_actions: JSON.stringify({
                            condition: {
                                operational_hours: {
                                    regional: {
                                        timezone: {
                                            label: "America/Adak",
                                            value: "America/Adak",
                                        },
                                        time_format: "24",
                                        country_code: {
                                            label: "United States (+1)",
                                            value: "US",
                                            name: "United States",
                                        },
                                        country: {
                                            label: "United States",
                                            value: "United States",
                                            name: "United States",
                                        },
                                    },
                                    type: "24_hours",
                                    value: {
                                        monday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        tuesday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        wednesday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        thursday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        friday: {
                                            open: true,
                                            start: "10:00",
                                            end: "23:00",
                                            is_checked: false,
                                        },
                                        saturday: {
                                            open: false,
                                            start: "",
                                            end: "",
                                            is_checked: false,
                                        },
                                        sunday: {
                                            open: false,
                                            start: "",
                                            end: "",
                                            is_checked: false,
                                        },
                                    },
                                    holidays: [],
                                },
                                recording: {
                                    on_demand: {
                                        enabled: true,
                                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                                        recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                                    },
                                    automatic: {
                                        enabled: true,
                                        value: "all",
                                        label: "All",
                                        recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                                    },
                                },
                                display_number: {
                                    incoming: {
                                        label: "Yes",
                                        value: true,
                                    },
                                    masking: {
                                        type: "N",
                                        label: "None",
                                        value: "",
                                    },
                                },
                                caller_id: [""],
                            },
                            call_handling: {
                                business_hours: {
                                    type: "IVR",
                                    value: ivr_value,
                                    label: `${ivr_name} (${ivr_name})`,
                                },
                            },
                            media: {
                                welcome: { enabled: false, value: "" },
                                hold: { enabled: false, value: "" },
                                voicemail: { enabled: true, value: "" },
                            },
                        }),
                    },
                    {
                        where: {
                            uuid: findDid.uuid,
                        },
                    },
                );

                /**
                 * @QUERY UPDATE DID NUMBER IN TENANT IVR TABLE
                 */

                await sequelize.query(
                    `UPDATE ${db_name}.ivrs SET did_number = :did_number WHERE extension = :ivr_value`,
                    {
                        replacements: { did_number, ivr_value },
                    },
                );
                await transaction.commit();
                return super.sendSuccess(res, "DID Assigned Successfully.");
            } catch (error: any) {
                await transaction.rollback();
                return super.sendError(
                    res,
                    error.message ?? "An unexpected error occurred",
                );
            }
        }
        return super.sendError(res, "DID Number is already assigned.");
    }

    public async releaseDid(req: IRequest, res: Response): Promise<Object> {
        const { db_name } = req.auth as IAuth;
        const { did_number } = req.params as { did_number: string };
        try {
            const response: any = await CommonHelper.releaseDidForwarding(
                db_name,
                did_number,
            );
            if (response) {
                return super.sendSuccess(res, "DID Released Successfully.");
            } else {
                return super.sendError(res, "Unable to release DID number.");
            }
        } catch (error: any) {
            return super.sendError(res, error.message ?? "An unexpected error occurred");
        }
    }

    public async releasedNumberListing(req: IRequest, res: Response): Promise<any> {
        const { company_uuid: authCompanyUuid } = req.auth as IAuth;
        const {
            company_uuid = "",
            limit = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
        } = req.query as Record<string, string | null>;

        if (authCompanyUuid && company_uuid !== authCompanyUuid) {
            return super.sendError(res, "Invalid company_uuid.");
        }

        const parsedLimit = parseInt(limit ?? "25") || 25;
        const pageNumber = parseInt(page ?? "1") || 1;
        const offset = (pageNumber - 1) * parsedLimit;
        const where: any = { company_uuid };
        const sortColumn = sort_col || "id";
        const sortDirection = (sort_dir || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";

        if (search) {
            where[Op.or] = [
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("DeletedDIDNumber.did_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("DeletedDIDNumber.did_number")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("user_details.first_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("user_details.last_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
            ];
        }

        const releasedDidList = await DeletedDIDNumber.findAndCountAll({
            where,
            limit: parsedLimit,
            offset,
            order: [[sortColumn, sortDirection]],
            attributes: [
                "did_number",
                "uuid",
                "company_uuid",
                "site_uuid",
                "user_uuid",
                "created_by",
                "buy_date",
                "renewal_date",
                "did_name",
                "did_country",
                "did_type",
                "did_state",
                "monthly_cost",
            ],
            include: [
                {
                    model: Site,
                    as: "site_data",
                    attributes: ["name"],
                    required: false,
                },
                {
                    model: Company,
                    as: "company_details",
                    attributes: ["name"],
                    required: false,
                },
                {
                    model: User,
                    as: "user_details",
                    attributes: ["first_name", "last_name"],
                    required: false,
                },
            ],
            distinct: true,
        });

        return super.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, releasedDidList, {
                limit: parsedLimit,
                page: pageNumber,
            }),
            200,
        );
    }

    public async getUserAssignedDid(req: IRequest, res: Response): Promise<any> {
        const { company_uuid, uuid } = req.auth as IAuth;
        const {
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            user_uuid = null,
        } = req.body as Record<string, string | undefined>;
        try {
            const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page ?? "1") - 1) * limit;
            const whereCond = {
                company_uuid: company_uuid,
                user_uuid: user_uuid ?? uuid,
            } as any;

            const userAssignedDid = await DIDNumber.findAndCountAll({
                where: whereCond,
                attributes: ["uuid", "did_number", "did_country"],
                order: [["created_at", "DESC"]],
                offset,
                limit,
            });

            return super.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                {
                    ...(await paginate(req, userAssignedDid, {
                        limit,
                        page: parseInt(page ?? "1"),
                    })),
                },
                200,
            );
        } catch (error: any) {
            return super.sendError(
                res,
                error.message ?? "An unexpected error occurred",
            );
        }
    }

    public static async getToNumberData(number: string): Promise<object> {
        const getDidDetails = await DIDNumber.findOne({
            where: { did_number: CommonHelper.sanitizePhoneNumber(number, false) },
        });

        if (!getDidDetails) {
            return {
                tenant_uuid: "",
                user_uuid: "",
                user_name: "",
                user_profile: "",
            };
        }

        // const getAssignedDetails = await AssignedCallerId.findOne({
        //     where: { caller_id: number },
        // });

        if (getDidDetails?.user_uuid) {
            let getUserDetails = await User.findOne({
                where: { uuid: getDidDetails?.user_uuid },
            });
            // if (getAssignedDetails && getAssignedDetails?.assigned_to_user_uuid) {
            //     getUserDetails = await User.findOne({
            //         where: { uuid: getAssignedDetails?.assigned_to_user_uuid },
            //     });
            // }

            return {
                tenant_uuid: getUserDetails?.company_uuid,
                user_uuid: getUserDetails?.uuid,
                user_name: `${getUserDetails?.first_name} ${getUserDetails?.last_name}`,
                user_profile: getUserDetails?.profile,
            };
        }

        return { tenant_uuid: "", user_uuid: "" };
    }

    public static async getOmniToNumberData(number: string): Promise<object> {
        let whereCond: any = { omni_number: number };

        const getOmniChannelDetails = await OmaniChannel.findOne({
            where: whereCond,
        });

        if (!getOmniChannelDetails) {
            return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
        }

        // const getAssignedDetails = await AssignedCallerId.findOne({
        //     where: { caller_id: number },
        // });

        if (getOmniChannelDetails?.user_uuid) {
            let getUserDetails = await User.findOne({
                where: { uuid: getOmniChannelDetails?.user_uuid },
            });
            // if (getAssignedDetails && getAssignedDetails?.assigned_to_user_uuid) {
            //     getUserDetails = await User.findOne({
            //         where: { uuid: getAssignedDetails?.assigned_to_user_uuid },
            //     });
            // }

            return {
                tenant_uuid: getUserDetails?.company_uuid,
                user_uuid: getUserDetails?.uuid,
                user_name: `${getUserDetails?.first_name} ${getUserDetails?.last_name}`,
                user_profile: getUserDetails?.profile,
                token: getOmniChannelDetails?.token,
                number_app_id: (getOmniChannelDetails?.type === "whatsapp") ? getOmniChannelDetails?.phone_number_id : getOmniChannelDetails?.page_id,
            };
        }

        return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
    }

    public async getDidCount(req: IRequest, res: Response): Promise<number> {
        const { company_uuid, role, uuid } = req.auth as IAuth;
        const where = { company_uuid } as any;
        if (role === "AGENT") {
            where["user_uuid"] = uuid;
        }

        return await DIDNumber.count({ where });
    }

    public async buyVirtualDidOLD(req: IRequest, res: Response) {

        try {
            const { did_id, caller_id, company_uuid, site_uuid, uuid, type } =
                req.body;


            /** ---------------- Company Validation ---------------- */
            const companyDetail = await Company.findOne({
                where: { uuid: company_uuid },
            });
            if (!companyDetail) {
                console.warn("[buyVirtualDidOLD] Company not found:", company_uuid);
                return super.sendError(res, "Company does not exist.");
            }


            /** ---------------- DID Existence Check ---------------- */
            const checkDidExist = await DIDNumber.findOne({
                where: { company_uuid },
            });
            if (checkDidExist) {
                console.warn(
                    "[buyVirtualDidOLD] DID already exists for company:",
                    company_uuid,
                );
                return super.sendError(
                    res,
                    "DID already in use. Please purchase from the DID Number tab after logging in.",
                );
            }

            /** ---------------- User & Plan ---------------- */
            const userDetail: any = await User.findOne({ where: { uuid } });

            const planInfo: any = await Plan.findOne({
                where: { uuid: companyDetail?.plan_uuid },
            });


            /** ---------------- DID Order ---------------- */
            const didw = new DidwwControllerOwn();

            const information: any = await didw.createOrderInternal(
                did_id,
                userDetail,
                req.body,
            );

            if (
                !information ||
                information.status !== 200 ||
                !information.data ||
                information.data.length === 0
            ) {
                console.error("[buyVirtualDidOLD] DID order failed:", information);
                return super.sendError(
                    res,
                    "Unable to process DID at the moment. Please try again.",
                );
            }


            /** ---------------- DID Creation Loop ---------------- */
            for (const data of information.data) {

                try {
                    await DIDNumber.create(
                        {
                            company_uuid,
                            site_uuid: userDetail?.site_uuid,
                            created_by: uuid,
                            user_uuid: uuid,
                            did_number: data.didNumber,
                            did_country: data?.country,
                            did_state: data?.state,
                            did_name: "Main DID",
                            buy_date: companyDetail?.plan_start_date,
                            renewal_date: companyDetail?.plan_start_date
                                ? addDays(companyDetail?.plan_start_date, 30)
                                : companyDetail?.plan_start_date,
                            monthly_cost: 0.0,
                            setup_cost: 0.0,
                            did_type: "L",
                            did_order_id: data?.order_id,
                            forward_call_actions: JSON.stringify({
                                condition: {
                                    operational_hours: {
                                        regional: {
                                            timezone: {
                                                label: "America/Adak",
                                                value: "America/Adak",
                                            },
                                            time_format: "24",
                                            country_code: {
                                                label: "United States (+1)",
                                                value: "US",
                                                name: "United States",
                                            },
                                            country: {
                                                label: "United States",
                                                value: "United States",
                                                name: "United States",
                                            },
                                        },
                                        type: "24_hours",
                                        value: {
                                            monday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            tuesday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            wednesday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            thursday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            friday: {
                                                open: true,
                                                start: "10:00",
                                                end: "23:00",
                                                is_checked: false,
                                            },
                                            saturday: {
                                                open: false,
                                                start: "",
                                                end: "",
                                                is_checked: false,
                                            },
                                            sunday: {
                                                open: false,
                                                start: "",
                                                end: "",
                                                is_checked: false,
                                            },
                                        },
                                        holidays: [],
                                    },
                                    recording: {
                                        on_demand: {
                                            enabled: false,
                                            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                                            recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                                        },
                                        automatic: {
                                            enabled: false,
                                            value: "all",
                                            label: "All",
                                            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                                        },
                                    },
                                    display_number: {
                                        incoming: {
                                            label: "Yes",
                                            value: true,
                                        },
                                        masking: {
                                            type: "N",
                                            label: "None",
                                            value: "",
                                        },
                                    },
                                    caller_id: [""],
                                },
                                call_handling: {
                                    business_hours: {
                                        type: "EXTENSION",
                                        value: userDetail.extension,
                                        label: `${userDetail.first_name} ${userDetail.last_name}`,
                                    },
                                },
                                media: {
                                    voicemail: { enabled: true, value: "" },
                                },
                            }),
                        },
                        { returning: true },
                    );

                } catch (err: any) {
                    console.error("[buyVirtualDidOLD] DID DB insert failed:", err);
                    return super.sendError(res, `Unable to create DID ${err.message}`);
                }

                /** ---------------- Trunk Creation ---------------- */
                const orderstatus = await callDidwwRequestWholeSaleApi(
                    `did/order/status`,
                    { order_id: data?.order_id },
                );

                if (orderstatus?.status === 200) {
                    const didUniqueId = orderstatus?.data?.uuid;
                    if (didUniqueId) {
                        await addTrunkWholesale(didUniqueId);
                    }
                }
            }

            /** ---------------- User & Company Updates ---------------- */

            await Company.update(
                { free_did: true },
                { where: { uuid: company_uuid } },
            );

            await User.update(
                {
                    caller_id: CommonHelper.sanitizePhoneNumber(caller_id, false),
                },
                { where: { uuid } },
            );

            /** ---------------- DB Provisioning ---------------- */
            await AuthController.databaseHandle();

            /** ---------------- Billing ---------------- */
            await Billing.create({
                bill_no: await CommonHelper.generateUniqueTimeString(),
                user_uuid: uuid,
                company_uuid,
                plan_uuid: companyDetail?.plan_uuid,
                type: "DID Charges",
                mode: "Credit Card",
                desc: "DID Purchase",
                amount: 0.0,
                total_amount: 0.0,
                total_license: companyDetail?.licenses,
                paid_date: new Date(),
                status: "completed",
                ip_address: await CommonHelper.getClientIp(req),
                user_agent: req?.headers["user-agent"] || "Unknown",
            });


            return super.sendSuccess(res, "DID purchased Successfully.");
        } catch (error: any) {
            console.error("[buyVirtualDidOLD] Fatal error:", error);
            return super.sendError(res, error);
        }
    }

    public async buyVirtualDid(req: IRequest, res: Response) {
        let transaction: Transaction | null = null;

        try {
            const {
                did_id,
                caller_id,
                company_uuid,
                uuid,
                type,
                device_id = null,
                device_token = null,
                device_token_voip = null,
                device_type = "W",
                version = null,
            } = req.body;

            /* ---------------- PARALLEL VALIDATIONS ---------------- */

            const [companyDetail, existingDid, userDetail] = await Promise.all([
                Company.findOne({ where: { uuid: company_uuid } }),
                DIDNumber.findOne({ where: { company_uuid } }),
                User.findOne({ where: { uuid } }),
            ]);

            if (!companyDetail) {
                return super.sendError(res, "Company does not exist.");
            }

            if (!userDetail) {
                return super.sendError(res, "User not found.");
            }

            if (existingDid) {
                return super.sendError(
                    res,
                    "DID already in use. Please purchase from the DID Number tab after logging in.",
                );
            }

            // const planInfo = await Plan.findOne({
            //   where: { uuid: companyDetail.plan_uuid },
            // });

            /* ---------------- EXTERNAL API ---------------- */

            const didw = new DidwwControllerOwn();
            let information: any;

            try {
                console.time("[createOrderInternal] execution time");
                information = await didw.createOrderInternal(
                    Array.isArray(did_id) ? did_id : [did_id],
                    userDetail,
                    req.body,
                );
                console.timeEnd("[createOrderInternal] execution time");
            } catch (didOrderErr: any) {
                // Was a bare `catch`: the error was discarded and every failure
                // was relabelled "DID provider timeout" even though nothing timed
                // out - observed failures returned in 180-394 ms. Log the real
                // reason; give the caller a truthful message and a reference that
                // ties their toast to this log line. The provider detail stays
                // server-side. (Ported from patch_did_error_unmask.py, 14 Sep 2026.)
                const ref = `DID-${Date.now().toString(36)}`;
                const detail = (didOrderErr && didOrderErr.message) ? String(didOrderErr.message) : String(didOrderErr);
                const errName = (didOrderErr && didOrderErr.name) ? didOrderErr.name : typeof didOrderErr;
                const errStatus = (didOrderErr && didOrderErr.didwwStatus !== undefined) ? didOrderErr.didwwStatus : "n/a";
                console.error(`[buyVirtualDid] order failed ref=${ref} did_id=${JSON.stringify(did_id)} name=${errName} status=${errStatus} detail=${detail}`);
                if (didOrderErr && didOrderErr.stack) {
                    console.error(`[buyVirtualDid] stack ref=${ref}\n${didOrderErr.stack}`);
                }
                return super.sendError(res, `We could not complete this number purchase (ref ${ref}). Please try again or choose another number.`);
            }

            if (
                !information ||
                information.status !== 200 ||
                !information.data?.length
            ) {
                return super.sendError(
                    res,
                    "Unable to process DID at the moment. Please try again.",
                );
            }

            /* ---------------- PRE-COMPUTE (OUTSIDE TRANSACTION) ---------------- */

            const sanitizedCallerId = CommonHelper.sanitizePhoneNumber(
                caller_id,
                false,
            );

            const countryInfo = await findCountryInfo(companyDetail.country);

            const [settings, callForwarding, billNo, ipAddress] = await Promise.all([
                CommonHelper.generateDefaultGeneralSetting(
                    countryInfo,
                    `${userDetail.first_name} ${userDetail.last_name}`,
                    uuid,
                    userDetail.extension.toString(),
                    userDetail,
                ),
                CommonHelper.generateCallForwarding({
                    first_name: userDetail.first_name,
                    last_name: userDetail.last_name,
                    extension: userDetail.extension.toString(),
                    phone: sanitizedCallerId,
                }),
                CommonHelper.generateUniqueTimeString(),
                CommonHelper.getClientIp(req),
            ]);

            const didRegionalSettings = await Promise.all(
                information.data.map(async (data: any) =>
                    getCountryRegionalSettings(
                        await findCountryInfo(data.country ?? data.country_iso),
                        userDetail,
                        uuid,
                        settings.operational_hours.regional,
                    ),
                ),
            );

            /* ---------------- TRANSACTION (SHORT & FAST) ---------------- */

            transaction = await sequelize.transaction();
            
            // Bulk DID insert
            const didPayload = information.data.map((data: any, index: number) => {
                const rawDidNumber = data.didNumber ?? data.did_number;
                const didNumber = CommonHelper.normalizePurchasedDidNumber(rawDidNumber);
                const didCountry = String(data.country ?? data.country_iso ?? "").trim() || null;

                return {
                    company_uuid,
                    site_uuid: userDetail.site_uuid,
                    created_by: uuid,
                    user_uuid: uuid,
                    did_number: didNumber,
                    did_country: didCountry,
                    did_state: data.state ?? null,
                    did_name: "Main DID",
                    buy_date: companyDetail.plan_start_date,
                    renewal_date: companyDetail.plan_start_date ? addDays(companyDetail.plan_start_date, 30) : null,
                    monthly_cost: 0,
                    setup_cost: 0,
                    did_type: "L",
                    did_order_id: data.order_id,
                    forward_call_actions: JSON.stringify({
                        condition: {
                            operational_hours: {
                                regional: didRegionalSettings[index],
                                type: "24_hours",
                                value: {
                                    monday: {
                                        open: true,
                                        start: "10:00",
                                        end: "23:00",
                                        is_checked: false,
                                    },
                                    tuesday: {
                                        open: true,
                                        start: "10:00",
                                        end: "23:00",
                                        is_checked: false,
                                    },
                                    wednesday: {
                                        open: true,
                                        start: "10:00",
                                        end: "23:00",
                                        is_checked: false,
                                    },
                                    thursday: {
                                        open: true,
                                        start: "10:00",
                                        end: "23:00",
                                        is_checked: false,
                                    },
                                    friday: {
                                        open: true,
                                        start: "10:00",
                                        end: "23:00",
                                        is_checked: false,
                                    },
                                    saturday: {
                                        open: false,
                                        start: "",
                                        end: "",
                                        is_checked: false,
                                    },
                                    sunday: {
                                        open: false,
                                        start: "",
                                        end: "",
                                        is_checked: false,
                                    },
                                },
                                holidays: [],
                            },
                            recording: {
                                on_demand: {
                                    enabled: false,
                                    recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
                                    recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3",
                                },
                                automatic: {
                                    enabled: false,
                                    value: "all",
                                    label: "All",
                                    recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3",
                                },
                            },
                            display_number: {
                                incoming: {
                                    label: "Yes",
                                    value: true,
                                },
                                masking: {
                                    type: "N",
                                    label: "None",
                                    value: "",
                                },
                            },
                            caller_id: [""],
                        },
                        call_handling: {
                            business_hours: {
                                type: "EXTENSION",
                                value: userDetail.extension,
                                label: `${userDetail.first_name} ${userDetail.last_name}`,
                            },
                        },
                        media: {
                            voicemail: { enabled: true, value: "" },
                        },
                    }),
                };
            });

            console.time("[Transaction] bulk insert & updates");

            await Promise.all([
                DIDNumber.bulkCreate(didPayload, { transaction }),
                Company.update(
                    { free_did: true },
                    { where: { uuid: company_uuid }, transaction },
                ),

                User.update(
                    {
                        caller_id: sanitizedCallerId,
                        settings,
                        call_forwarding: callForwarding,
                    },
                    { where: { uuid }, transaction },
                ),

                Billing.create(
                    {
                        bill_no: billNo,
                        user_uuid: uuid,
                        company_uuid,
                        plan_uuid: companyDetail.plan_uuid,
                        type: "DID Charges",
                        mode: "Credit Card",
                        desc: "DID Purchase",
                        amount: 0,
                        total_amount: 0,
                        total_license: companyDetail.licenses,
                        paid_date: new Date(),
                        status: "completed",
                        ip_address: ipAddress,
                        user_agent: req.headers["user-agent"] || "Unknown",
                    },
                    { transaction },
                ),
            ]);

            await transaction.commit();
            console.timeEnd("[Transaction] bulk insert & updates");
            /* ---------------- POST-COMMIT (NON-BLOCKING) ---------------- */

            setImmediate(() => AuthController.databaseHandle());
            // Parallel background trunk assignment.
            //
            // Bind each purchased DID to our own inbound trunk. This used to ask
            // the in-house wholesale API for the order status and then call
            // addTrunkWholesale. On 2026-09-07 that failed twice over - data.order_id
            // was undefined (a return-shape bug, since fixed) and the wholesale API
            // answered 401 rejecting api2's own IP - so the DID was left on DIDWW's
            // default trunk ("46lab Termination") and inbound calls never reached us.
            // Go straight to DIDWW v3, the system of record for this binding. Each
            // number is handled independently so one failure cannot take the others
            // down with it. (Ported from patch_did_bind_trunk_v3.py, 14 Sep 2026.)
            setImmediate(async () => {
                try {
                    await Promise.all(
                        information.data.map(async (data: any) => {
                            const purchasedNumber = (data && (data.didNumber || data.did_number)) || "";
                            await bindPurchasedDidToTrunk(purchasedNumber);
                        }),
                    );
                } catch (e) {
                    console.error("Post-DID background task failed:", e);
                }
            });

            /* ---------------- RESPONSE ---------------- */

            const domain =
                (companyDetail.db_name ?? "").replace("mcm_", "") +
                ".mycountrymobile.com";

            const responseObject: any = {
                auth: {
                    ...userDetail.dataValues,
                    company_uuid,
                    plan_uuid: companyDetail.plan_uuid,
                    company_name: companyDetail.name,
                    free_did: true,
                },
            };

            if (type === "login") {
                const findRole = await Role.findOne({
                    where: { name: userDetail.role },
                    attributes: ["permission"],
                });

                let sip_credentials: any = createCredentials(userDetail.extension ?? 0);

                sip_credentials = {
                    ...sip_credentials,
                    extension: userDetail.extension,
                    password: userDetail.password,
                    domain,
                    caller_id: userDetail.caller_id,
                };

                responseObject.auth.rbac = findRole?.permission ?? {};
                responseObject.sip_credentials = sip_credentials;
                const loginToken = generateToken({ uuid });
                responseObject.token = loginToken;

                const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type ?? "").trim().toUpperCase())
                    ? String(device_type ?? "").trim().toUpperCase()
                    : "W") as "A" | "I" | "W" | "D";
                await DeviceSecurity.create({
                    company_uuid,
                    user_uuid: uuid,
                    extension: userDetail?.extension ?? null,
                    ip_address: ipAddress,
                    user_agent: String(req.headers["user-agent"] ?? "Unknown"),
                    version: version,
                    token: await CommonHelper.encrypt(loginToken),
                    device_id: device_id,
                    device_token: device_token,
                    device_type: normalizedDeviceType,
                    device_token_voip: device_token_voip,
                });
            }

            /* ---------------- NOTIFICATIONS (NON-BLOCKING) ---------------- */
            const notificationDidData = didPayload[0];
            const notificationBuyDate = notificationDidData?.buy_date
                ? formatDate(new Date(notificationDidData.buy_date))
                : formatDate();
            const notificationAmount = Number(0).toFixed(2);

            setImmediate(async () => {
                try {
                    await SmsController.sendNotification(
                        {
                            type: "did_purchase",
                            email_notification: {
                                subject: "Your main number is ready",
                                body: "BUY_DID_NOTIFICATION",
                                template: true,
                                data: {
                                    name: `${userDetail.first_name} ${userDetail.last_name}`,
                                    did_number: caller_id,
                                    did_country: notificationDidData?.did_country ?? "",
                                    did_state: notificationDidData?.did_state ?? "",
                                    did_type: notificationDidData?.did_type ?? "",
                                    buy_date: notificationBuyDate,
                                    amount: notificationAmount,
                                },
                            },
                            socket_notification: {
                                data: {
                                    domain,
                                    extension: userDetail.extension,
                                    type: "did_purchase",
                                    from: "INTERNAL",
                                    didNumber: caller_id,
                                    time: new Date(),
                                    description: `You've successfully purchased DID ${caller_id}. You're all set!`,
                                },
                            },
                            sms_notification: {
                                data: {
                                    body: `You've successfully purchased DID ${caller_id}. You're all set!`,
                                },
                            },
                        },
                        userDetail.email,
                        null,
                        req,
                        company_uuid ?? null,
                    );
                } catch (err) {
                    console.error("Notification failed:", err);
                }
            });

            return super.sendSuccess(
                res,
                "DID purchased successfully.",
                responseObject,
            );
        } catch (error: any) {
            if (transaction) await transaction.rollback();
            return super.sendError(res, error.message || "Failed to purchase DID.");
        }
    }

    public async completeDidProcess(req: IRequest, res: Response): Promise<any> {
        const { did_process, did_ids } = req.body;
        try {
            let responseMessage: string = "";
            if (did_process.payment_succeeded === true) {
                await CommonHelper.buyDidProcess(did_ids, did_process);
                responseMessage = "DID number purchased successfully.";
            } else {
                responseMessage = "Unable to purchase DID number!";
            }
            return super.sendSuccess(res, responseMessage, true);
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }

    public async getDidNumbersCount(req: IRequest, res: Response): Promise<any> {
        try {
            const { company_uuid, role, uuid } = req.auth as IAuth;
            const result = await DIDNumber.findAndCountAll({
                where: { company_uuid },
                attributes: ["type"],
                group: ["type"],
            });

            const typeMap: any = {
                F: "free",
                P: "paid",
                A: "assigned",
            };

            const counts: any = {
                assigned: 0,
            };

            result.count.forEach((item: any) => {
                const key = typeMap[item.type];
                counts[key] = item.count;
            });

            return super.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                {
                    counts,
                },
                200,
            );
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }

    public async didCountryV2(request: any, res: Response) {
        try {
            const {
                limit = 25,
                page = 1,
                search = null,
                sort_col = "id",
                sort_dir = "ASC",
                filter = [],
            } = request.body;

            const parsedLimit = Math.max(parseInt(limit), 1) || 25;
            const pageNumber = Math.max(parseInt(page), 1) || 1;
            const offset = (pageNumber - 1) * parsedLimit;

            let queryOptions: any = {
                attributes: [
                    "uuid",
                    "country_code_iso3",
                    "country_code_iso2",
                    "country_name",
                    "dial_code",
                    "packages_cost",
                    "region",
                    "status",
                    "created_at",
                ],
                offset,
                limit: parsedLimit,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                where: {},
            };

            if (filter.length > 0) {
                filter.forEach(
                    ({ key, value }: { key: string; value: string }): void => {
                        queryOptions.where[key] = { [Op.like]: `%${value}%` };
                    },
                );
            }

            if (search) {
                queryOptions.where[Op.or] = [
                    { country_name: { [Op.like]: `${search}%` } },
                    { dial_code: { [Op.like]: `${search}%` } },
                    { country_code_iso2: { [Op.like]: `${search}%` } },
                ];
            }

            const getDidCountryList =
                await DidCountryPackageCostModel.findAndCountAll(queryOptions);
            return super.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(request, getDidCountryList, {
                    limit,
                    page: parseInt(page ?? "1"),
                }),
                200,
            );
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }
}
