"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const didHelper_1 = require("../../helpers/didHelper");
const utils_1 = require("../../utils");
const DIDValidator_1 = require("../../validators/DIDValidator");
const User_1 = __importDefault(require("../../models/User"));
const Site_1 = __importDefault(require("../../models/Site"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const Company_1 = __importDefault(require("../../models/Company"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const authHelper_1 = require("../../helpers/authHelper");
const Role_1 = __importDefault(require("../../models/Role"));
const stunHelper_1 = require("../../helpers/stunHelper");
const Billing_1 = __importDefault(require("../../models/Billing"));
const AuthController_1 = __importDefault(require("../AuthController"));
const Country_1 = __importDefault(require("../../models/Country"));
const SmsController_1 = require("../SmsController");
const DidwwControllerOwn_1 = __importDefault(require("./DidwwControllerOwn"));
const OmniChannel_1 = __importDefault(require("../../models/OmniChannel"));
const DidCountryModel_1 = __importDefault(require("../../models/Admin/DidCountryModel"));
const DidwwHelper_1 = require("../../helpers/DidwwHelper");
const TenantApiService_1 = require("../../services/TenantApiService");
const DeletedDIDNumber_1 = __importDefault(require("../../models/DeletedDIDNumber"));
const DeviceSecurityModel_1 = __importDefault(require("../../models/DeviceSecurityModel"));
const inputSecurity_1 = require("../../utils/inputSecurity");
/*MCM_FAX_LICENCE_V1*/
const faxLicence = require("../../helpers/faxLicence");
/*MCM_NUMBERS_ROUND3_V1*/
const numbersRound3 = require("../../helpers/numbersRound3");
const numbersRound3Store = require("../../helpers/numbersRound3Store");
/* Audit rows 1.2 / 1.12 (14 Sep 2026). */
const MAX_NUMBERS_PER_PERSON = 30;
const RELEASE_COOLING_OFF_DAYS = 30;
const findCountryInfo = (countryValue) => __awaiter(void 0, void 0, void 0, function* () {
    const normalizedCountry = String(countryValue !== null && countryValue !== void 0 ? countryValue : "").trim();
    if (!normalizedCountry) {
        return null;
    }
    return Country_1.default.findOne({
        where: {
            [sequelize_1.Op.or]: [
                { countryname: normalizedCountry },
                { alpha2code: normalizedCountry.toUpperCase() },
            ],
        },
        attributes: ["countryname", "alpha2code", "countryprefix"],
    });
});
const getCountryRegionalSettings = (countryInfo, user, userUuid, fallbackRegionalSettings) => __awaiter(void 0, void 0, void 0, function* () {
    if (!countryInfo) {
        return Object.assign(Object.assign({}, fallbackRegionalSettings), { time_format: "24" });
    }
    const settings = yield CommonHelper_1.default.generateDefaultGeneralSetting(countryInfo, `${user.first_name} ${user.last_name}`, userUuid, user.extension.toString(), user);
    return Object.assign(Object.assign({}, settings.operational_hours.regional), { time_format: "24" });
});
/*MCM_NUMBERS_ROUND3_V1*/
/* Whose number is it? This looked the number, and whoever has it as their
   caller ID, up by the number alone. Both callers now say which company is
   asking, and both lookups stay inside it: a number that is another company's
   is answered exactly as a number that is not there, and nothing of theirs is
   read or changed. What happens to the company's own number is as it was. */
const unassignDidNumber = (did_number, companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
    const ownCompany = { company_uuid: String(companyUuid || "") };
    const findUser = yield User_1.default.findOne({
        where: Object.assign({
            caller_id: sanitizeNumber,
        }, ownCompany),
    });
    const findDid = yield DIDNumber_1.default.findOne({
        where: Object.assign({
            did_number: sanitizeNumber,
        }, ownCompany),
    });
    if (!findDid) {
        return { ok: false, message: "DID Number does not found." };
    }
    if (findUser) {
        const findOtherDid = yield DIDNumber_1.default.findOne({
            where: {
                user_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.uuid,
                did_number: {
                    [sequelize_1.Op.not]: sanitizeNumber,
                },
            },
        });
        let userCond = {
            caller_id: null,
        };
        let updated_call_forwarding = (findUser === null || findUser === void 0 ? void 0 : findUser.call_forwarding) && typeof findUser.call_forwarding === "object" ? findUser.call_forwarding : {};
        updated_call_forwarding.outgoing_calls = Object.assign({}, ((_a = updated_call_forwarding.outgoing_calls) !== null && _a !== void 0 ? _a : {}));
        if (findOtherDid) {
            updated_call_forwarding.outgoing_calls.default_caller_id = findOtherDid === null || findOtherDid === void 0 ? void 0 : findOtherDid.did_number;
            userCond.caller_id = findOtherDid === null || findOtherDid === void 0 ? void 0 : findOtherDid.did_number;
        }
        else {
            updated_call_forwarding.outgoing_calls.default_caller_id = null;
        }
        userCond.call_forwarding = updated_call_forwarding;
        yield User_1.default.update(userCond, {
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
    yield DIDNumber_1.default.update({
        user_uuid: null,
    }, {
        where: {
            uuid: findDid.uuid,
        },
    });
    return { ok: true, message: "DID Unassigned Successfully." };
});
class DidController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, role, uuid } = req.auth;
            let { type = "", search = null, filter = [], limit = 25, page = 1, } = req.body;
            const where = { company_uuid };
            if (role === "AGENT") {
                where["user_uuid"] = uuid;
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The filter names the column to narrow by, and was taken at its
               word AFTER the company had been set: { key: "company_uuid",
               value: "" } answered every company's numbers, and "user_uuid"
               let somebody who sees only their own see everybody's. It may
               name only a column this list shows (helpers/exposure:
               listFilter, NUMBER_LIST_COLUMNS); any other pair is dropped. */
            if (Array.isArray(filter) && filter.length) {
                require("../../helpers/exposure").listFilter(filter, require("../../helpers/exposure").NUMBER_LIST_COLUMNS).forEach((_value) => {
                    const { key, value } = _value;
                    where[key] = { [sequelize_1.Op.like]: `${value}%` };
                });
            }
            if (search) {
                search = search.replace(/\s/g, "");
                where[sequelize_1.Op.or] = [
                    { did_number: { [sequelize_1.Op.like]: `%${search.trim()}%` } },
                    { did_name: { [sequelize_1.Op.like]: `%${search.trim()}%` } },
                ];
            }
            if (type === "in_use") {
                where[sequelize_1.Op.or] = [
                    {
                        user_uuid: { [sequelize_1.Op.ne]: "", [sequelize_1.Op.not]: null }, // user_uuid has a value
                    },
                    {
                        forward_call_actions: { [sequelize_1.Op.ne]: "", [sequelize_1.Op.not]: null }, // forward_call_actions has a value
                    },
                ];
            }
            else if (type === "inventory") {
                where[sequelize_1.Op.and] = [
                    { user_uuid: { [sequelize_1.Op.or]: ["", null] } }, // user_uuid is either empty or NULL
                    { forward_call_actions: { [sequelize_1.Op.or]: ["", null] } }, // forward_call_actions is either empty, NULL
                ];
            }
            else if (type == "P") {
                where["type"] = "P";
            }
            else if (type == "F") {
                where["type"] = "F";
            }
            where["did_name"] = {
                [sequelize_1.Op.notIn]: ["Whats App", "Facebook", "instagram"],
            };
            const offset = (page - 1) * limit;
            const model = yield DIDNumber_1.default.findAndCountAll({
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
                        model: User_1.default, // The User model
                        attributes: ["first_name", "last_name", "email", "extension"], // Specify the attributes you need from the User table
                        required: false, // This makes it a LEFT JOIN
                    },
                    {
                        model: Site_1.default, // The User model
                        attributes: ["name"], // Specify the attributes you need from the User table
                        required: false, // This makes it a LEFT JOIN
                    },
                    // {
                    //   model: DidCountryPackageCostModel,
                    //   attributes: ["packages_cost"],
                    //   required: false, // This makes it a LEFT JOIN
                    // },
                    {
                        model: DidCountryModel_1.default,
                        attributes: ["packages_cost"],
                        required: false,
                        // ⭐ CUSTOM JOIN CONDITION
                        on: {
                            [sequelize_1.Op.or]: [
                                (0, sequelize_1.where)((0, sequelize_1.col)("DIDNumber.did_country"), "=", (0, sequelize_1.col)("DidCountryPackageCostModel.country_code_iso2")),
                                (0, sequelize_1.where)((0, sequelize_1.col)("DIDNumber.did_country"), "=", (0, sequelize_1.col)("DidCountryPackageCostModel.country_name")),
                            ],
                        },
                    },
                ],
                order: [["created_at", "DESC"]],
                offset,
                limit,
            });
            return _super.sendSuccess.call(this, res, "DID list retrieved successfully", yield (0, paginate_1.paginate)(req, model, { limit, page }));
        });
    }
    /* Numbers in their 30-day cooling-off after Release (audit row 1.12):
       soft-deleted, still ours at the carrier, restorable. Company-scoped. */
    pendingRelease(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);
            const rows = yield DIDNumber_1.default.findAll({
                where: { company_uuid, deleted_at: { [sequelize_1.Op.not]: null, [sequelize_1.Op.gt]: cutoff } },
                attributes: ["uuid", "did_number", "did_name", "did_type", "did_country", "deleted_at"],
                order: [["deleted_at", "DESC"]],
                paranoid: false,
            });
            const result = rows.map((row) => {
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
            return _super.sendSuccess.call(this, res, "Success", { rows: result, cooling_off_days: RELEASE_COOLING_OFF_DAYS });
        });
    }
    /* Bring a number back inside its cooling-off. It returns to the account
       unassigned and unrouted (Numbers > Unused); routing is not put back,
       because whatever it pointed at may have changed in the meantime. */
    undoRelease(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { uuid } = req.params;
            const cutoff = new Date(Date.now() - RELEASE_COOLING_OFF_DAYS * 24 * 60 * 60 * 1000);
            const row = yield DIDNumber_1.default.findOne({
                where: { uuid, company_uuid, deleted_at: { [sequelize_1.Op.not]: null, [sequelize_1.Op.gt]: cutoff } },
                paranoid: false,
            });
            if (!row) {
                /*MCM_NUMBERS_ROUND3_V1*/
                /* Said without a word about the carrier: a call number past
                   its 30 days may or may not have been given back. */
                return _super.sendError.call(this, res, numbersRound3.UNDO_NOT_WAITING, null, 404);
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            /* A number comes back only if it is still this company's to have
               (helpers/numbersRound3Store: bringBack):

                 not one that has been given out again, or put back in the
                 platform's stock, since - a number this company itself bought
                 off that stock is its own, and comes back;
                 only if its carrier still has it. The carrier is asked now (a
                 read). One it no longer lists, or has been told to let go, is
                 not brought back - the row would show a number that does not
                 ring, and bill for it. If the carrier cannot be asked, nothing
                 is changed and the person is told to try again;
                 and a fax line only if a fax licence is spare for it - the
                 one it had may have gone to another line since, or been
                 stopped. Counted and written under the lock that adding a
                 line takes, so two cannot pass on one licence. */
            const undone = yield numbersRound3Store.bringBack(row, company_uuid);
            if (!undone.ok) {
                return _super.sendError.call(this, res, undone.message, null, undone.status);
            }
            return _super.sendSuccess.call(this, res, `${row.did_number} is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.`);
        });
    }
    update(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            // The number's own uuid comes from the path (PATCH /api/did/:uuid); the
            // body carries only the new label. Reading the id from the path is what
            // lets this be a real REST update and keeps a caller from relabelling a
            // number by putting someone else's uuid in a body field.
            const uuid = String(((_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.uuid) || "").trim();
            const { company_uuid } = req.auth;
            let { did_name } = req.body;
            if (!uuid) {
                return _super.sendError.call(this, res, "A number id is required.");
            }
            if ((0, inputSecurity_1.hasHtmlMarkup)(did_name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            // did_numbers.did_name is VARCHAR(30); collapse whitespace and clip so a
            // longer label is stored predictably rather than truncated by the driver.
            did_name = String(did_name !== null && did_name !== void 0 ? did_name : "").replace(/\s+/g, " ").trim().slice(0, 30);
            // Scope the write to the caller's own company so a known uuid from
            // another tenant cannot be relabelled. A uuid that is not this
            // company's matches no row and reports "not found" rather than success.
            const [affected] = yield DIDNumber_1.default.update({ did_name }, { where: { uuid, company_uuid } });
            if (!affected) {
                return _super.sendError.call(this, res, "Number not found.");
            }
            return _super.sendSuccess.call(this, res, "DID updated successfully", { did_name });
        });
    }
    release(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            let transaction = yield database_1.sequelize.transaction();
            try {
                /*MCM_NUMBERS_ROUND3_V1*/
                /* (No route reaches this any more - routers/numberRoute.) The
                   number is matched by its uuid AND the caller's company; it
                   was matched by its uuid alone. */
                yield DIDNumber_1.default.update({ forward_call_actions: null }, { where: { uuid, company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
                yield transaction.commit();
            }
            catch (error) {
                yield transaction.rollback();
                return _super.sendError.call(this, res, error);
            }
            return _super.sendSuccess.call(this, res, "DID released successfully");
        });
    }
    areaList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, did_name } = req.body;
        });
    }
    assignNumbersOLD(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            let errorMessage = "";
            let errorCount = 0;
            let successCount = 0;
            const { users } = req.body;
            const { company_uuid, uuid: user_uuid, site_uuid } = req.auth;
            if (Array.isArray(users) && users.length > 0) {
                for (let currentInfo of users) {
                    const { error, value: currentDid } = DIDValidator_1.assignValidator.validate(currentInfo);
                    if (error) {
                        errorCount++;
                        errorMessage += `\n${error.details[0].message}`;
                        continue;
                    }
                    try {
                        const didw = new DidwwControllerOwn_1.default();
                        // try {
                        const information = yield didw.createOrderInternal([currentDid.id], req.auth, req.body);
                        if (!information ||
                            information.status !== 200 ||
                            !((_a = information.data) === null || _a === void 0 ? void 0 : _a.length)) {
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
                                did_number: (data === null || data === void 0 ? void 0 : data.didNumber) ||
                                    CommonHelper_1.default.sanitizePhoneNumber(currentDid.id, false),
                                did_country: "United States",
                                did_city: (_b = data === null || data === void 0 ? void 0 : data.city) !== null && _b !== void 0 ? _b : "",
                                did_state: (_c = data === null || data === void 0 ? void 0 : data.state) !== null && _c !== void 0 ? _c : "",
                                buy_date: (0, utils_1.formatDate)(),
                                renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                                did_type: "L",
                                type: "F",
                                did_order_id: data === null || data === void 0 ? void 0 : data.order_id,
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
                            const transaction = yield database_1.sequelize.transaction();
                            try {
                                const createdDid = yield DIDNumber_1.default.create(_didNumber, {
                                    transaction,
                                });
                                yield User_1.default.update({ caller_id: (_d = createdDid.did_number) !== null && _d !== void 0 ? _d : "" }, { where: { uuid: currentDid.user_uuid }, transaction });
                                yield transaction.commit();
                            }
                            catch (err) {
                                yield transaction.rollback();
                                throw err;
                            }
                            //add trunk
                            const orderstatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/order/status`, { order_id: data === null || data === void 0 ? void 0 : data.order_id });
                            if (orderstatus.status == 200) {
                                //add trunk
                                const didUniqueId = (_e = orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.data) === null || _e === void 0 ? void 0 : _e.uuid; //uuid of did number table
                                if (didUniqueId) {
                                    yield (0, didHelper_1.addTrunkWholesale)(didUniqueId);
                                }
                            }
                        }
                        successCount++;
                    }
                    catch (error) {
                        errorCount++;
                        errorMessage += `\n${(error === null || error === void 0 ? void 0 : error.message) || error}`;
                        console.error("ERROR===========>", error);
                    }
                }
                if (successCount > 0 && errorCount === 0) {
                    return _super.sendSuccess.call(this, res, "Number assigned successfully");
                }
                else if (errorCount > 0) {
                    if (successCount > 0) {
                        return _super.sendSuccess.call(this, res, "Number assigned successfully", {
                            errorCount,
                            errorMessage,
                            successCount,
                        });
                    }
                    else {
                        return _super.sendError.call(this, res, "Unable to assign number.", {
                            errorMessage,
                            successCount,
                        });
                    }
                }
            }
            return _super.sendError.call(this, res, "Please select at least one user to proceed.");
        });
    }
    assignNumbers(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { users } = req.body;
            const { company_uuid, uuid: auth_user_uuid, site_uuid } = req.auth;
            if (!Array.isArray(users) || users.length === 0) {
                return _super.sendError.call(this, res, "Please select at least one user to proceed.");
            }
            let successCount = 0;
            let errorCount = 0;
            let errorMessages = [];
            for (const currentInfo of users) {
                const { error, value: currentDid } = DIDValidator_1.assignValidator.validate(currentInfo);
                if (error) {
                    errorCount++;
                    errorMessages.push(error.details[0].message);
                    continue;
                }
                const transaction = yield database_1.sequelize.transaction();
                try {
                    const targetUser = yield User_1.default.findOne({
                        where: {
                            uuid: currentDid.user_uuid,
                            company_uuid,
                        },
                        attributes: ["uuid", "first_name", "last_name", "extension", "did_entitlement_total", "did_entitlement_used"],
                        transaction,
                        lock: transaction.LOCK.UPDATE,
                    });
                    if (!targetUser) {
                        throw new Error(`User ${currentDid.user_uuid} not found or deleted`);
                    }
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* THIS ROUTE ORDERS A NUMBER AT THE CARRIER AND TAKES NO
                       PAYMENT. That is right for one thing: the number a seat
                       includes. It never looked whether the seat had one left,
                       so anybody who could assign numbers could order as many
                       as they liked, free. The seat is read under a lock, must
                       have an included number left (helpers/exposure:
                       includedNumberLeft - the count POST /api/didw/claim-included
                       keeps), and that number is counted as used below, in the
                       same transaction as the row.
                       THE WAY OUT: INCLUDED_NUMBER_MODE=report in .env turns
                       the refusal back into a log line (INCLUDED_NUMBER_REPORT)
                       - the number is ordered with no payment, as before -
                       until it is decided what such a seat should be offered. */
                    const includedNumber = require("../../helpers/exposure").includedNumberFor(targetUser, process.env.INCLUDED_NUMBER_MODE);
                    if (includedNumber.line) {
                        console.warn(includedNumber.line);
                    }
                    if (!includedNumber.ok) {
                        throw new Error(includedNumber.message);
                    }
                    const currentDidWithUser = Object.assign(Object.assign({}, currentDid), { extension: targetUser.extension, name: `${targetUser.first_name} ${targetUser.last_name}`.trim() });
                    const didw = new DidwwControllerOwn_1.default();
                    /** Order DID */
                    const orderResponse = yield didw.createOrderInternal([currentDid.id], req.auth, req.body);
                    if (!orderResponse ||
                        orderResponse.status !== 200 ||
                        !((_a = orderResponse.data) === null || _a === void 0 ? void 0 : _a.length)) {
                        throw new Error("Unable to process DID order");
                    }
                    /** Save DID(s) */
                    for (const data of orderResponse.data) {
                        const didNumber = (data === null || data === void 0 ? void 0 : data.didNumber) ||
                            CommonHelper_1.default.sanitizePhoneNumber(currentDid.id, false);
                        const didPayload = (0, didHelper_1.buildDidPayload)({
                            company_uuid,
                            site_uuid,
                            auth_user_uuid,
                            currentDid: currentDidWithUser,
                            data,
                            didNumber,
                        });
                        const createdDid = yield DIDNumber_1.default.create(didPayload, {
                            transaction,
                        });
                        /**  Update user caller ID */
                        yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: targetUser.uuid }, transaction });
                        /** Add trunk */
                        const orderStatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/order/status`, { order_id: data === null || data === void 0 ? void 0 : data.order_id });
                        if ((orderStatus === null || orderStatus === void 0 ? void 0 : orderStatus.status) === 200 && ((_b = orderStatus === null || orderStatus === void 0 ? void 0 : orderStatus.data) === null || _b === void 0 ? void 0 : _b.uuid)) {
                            yield (0, didHelper_1.addTrunkWholesale)(orderStatus.data.uuid);
                        }
                    }
                    /*MCM_NUMBERS_ROUND3_V1*/
                    if (includedNumber.count) {
                        yield User_1.default.update({ did_entitlement_used: includedNumber.used + 1 }, { where: { uuid: targetUser.uuid, company_uuid }, transaction });
                    }
                    yield transaction.commit();
                    successCount++;
                }
                catch (err) {
                    yield transaction.rollback();
                    errorCount++;
                    errorMessages.push((err === null || err === void 0 ? void 0 : err.message) || "Unknown error while assigning DID");
                    console.error("assignNumbers error:", err);
                }
            }
            /** FINAL RESPONSE */
            if (successCount > 0 && errorCount === 0) {
                return _super.sendSuccess.call(this, res, "Number assigned successfully");
            }
            if (successCount > 0 && errorCount > 0) {
                return _super.sendSuccess.call(this, res, "Partial success while assigning numbers", {
                    successCount,
                    errorCount,
                    errors: errorMessages,
                });
            }
            /*MCM_NUMBERS_ROUND3_V1*/ /* the portal shows this sentence and nothing else: say why, when the why is one thing */
            return _super.sendError.call(this, res, require("../../helpers/exposure").assignRefusalMessage(errorMessages), {
                successCount,
                errorCount,
                errors: errorMessages,
            });
        });
    }
    callForwarding(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { error, value } = DIDValidator_1.forwardingValidator.validate(req.body);
            const userData = req.auth;
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message);
            }
            const { uuid, forward_call_actions } = value;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The caller's own company's number, or none: this set the call
               handling of any company's number whose id was named. The write
               below is held to the same company. */
            const forwardingCompany = String((userData && userData.company_uuid) || "");
            const oldRecord = yield DIDNumber_1.default.findOne({
                where: { uuid, company_uuid: forwardingCompany },
                raw: true, // optional (plain object)
            });
            if (oldRecord) {
                const response = yield DIDNumber_1.default.update({
                    forward_call_actions: JSON.stringify(forward_call_actions),
                    site_uuid: (_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.did_info) === null || _a === void 0 ? void 0 : _a.site,
                }, {
                    where: { uuid, company_uuid: forwardingCompany }, // Condition to match the record
                });
                const oldDidNumber = String((_b = oldRecord === null || oldRecord === void 0 ? void 0 : oldRecord.did_number) !== null && _b !== void 0 ? _b : "").trim();
                const didDigitsOnly = oldDidNumber.replace(/\D/g, "");
                const callerIdCandidates = Array.from(new Set([oldDidNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* Only this company's people: the number is this company's. */
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            company_uuid: String((userData && userData.company_uuid) || ""),
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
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
                const oldCallForwaringActions = JSON.parse(oldRecord === null || oldRecord === void 0 ? void 0 : oldRecord.forward_call_actions);
                const oldBH = (_c = oldCallForwaringActions === null || oldCallForwaringActions === void 0 ? void 0 : oldCallForwaringActions.call_handling) === null || _c === void 0 ? void 0 : _c.business_hours;
                const newBH = (_d = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.call_handling) === null || _d === void 0 ? void 0 : _d.business_hours;
                const oldType = oldBH === null || oldBH === void 0 ? void 0 : oldBH.type;
                const newType = newBH === null || newBH === void 0 ? void 0 : newBH.type;
                if (newType === "AI") {
                    const agent_uuid = newBH === null || newBH === void 0 ? void 0 : newBH.value;
                    const tenantApiPayload = {
                        agent_uuid,
                        did_uuid: uuid,
                    };
                    TenantApiService_1.TenantApiService.callTenantApi(userData === null || userData === void 0 ? void 0 : userData.db_name, "ai/agent/add-did", // Tenant API endpoint
                    "POST", tenantApiPayload, // Data if it's a POST request
                    userData);
                }
                if (oldType === "AI") {
                    const tenantApiPayload = {
                        agent_uuid: oldBH === null || oldBH === void 0 ? void 0 : oldBH.value,
                        did_uuid: uuid,
                    };
                    TenantApiService_1.TenantApiService.callTenantApi(userData === null || userData === void 0 ? void 0 : userData.db_name, "ai/agent/remove-did", // Tenant API endpoint
                    "POST", tenantApiPayload, // Data if it's a POST request
                    userData);
                }
                return _super.sendSuccess.call(this, res, "Call forwarding updated successfully", response);
            }
            else {
                return _super.sendError.call(this, res, "DID number not found.");
            }
        });
    }
    assignDid(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const { uuid } = req.params;
            const { did_number, type = null } = req.body;
            let sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
            /**
             * Fetch the user, if it is linked with the api executer.
             *
             * @query {string} uuid - The unique identifier for the user.
             * @returns {Promise<Object>} - A promise resolving to the user data.
             * @throws {Error} - If the user is not found or a error occurs.
             */
            const findUser = yield User_1.default.findOne({
                where: { uuid, company_uuid },
            });
            if (findUser) {
                /* A person may hold at most 30 numbers (audit row 1.2 - the
                   reference cap). Counted before anything is changed so a refused
                   assignment leaves both numbers as they were. */
                const heldCount = yield DIDNumber_1.default.count({ where: { user_uuid: uuid, company_uuid } });
                if (heldCount >= MAX_NUMBERS_PER_PERSON) {
                    return _super.sendError.call(this, res, `${findUser.first_name || "This person"} already has ${MAX_NUMBERS_PER_PERSON} numbers, which is the most one person can hold. Take one away first.`);
                }
                /*MCM_FAX_LICENCE_V1*/
                /* A fax line is not a call number. What follows would give it
                   call handling that rings this person's extension, mark it
                   as included with the plan (type F), and perhaps make it
                   their outgoing caller ID - and with "re-assign" would first
                   take it from whoever has it. So a fax line stops here,
                   before anything is changed; it is given to somebody with
                   POST /api/fax/reassign-line. Another company's fax line is
                   answered as a number that is not there, and is not touched
                   (helpers/faxLicence: callNumberRefusal). */
                const faxLineRow = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: did_number },
                                { [sequelize_1.Op.eq]: sanitizeNumber },
                            ],
                        },
                        is_fax_enabled: true,
                    },
                    attributes: ["uuid", "company_uuid"],
                });
                const faxLineRefusal = faxLicence.callNumberRefusal(faxLineRow, company_uuid, type);
                if (faxLineRefusal) {
                    return _super.sendError.call(this, res, faxLineRefusal.message, null, faxLineRefusal.status);
                }
                if (type == "re-assign") {
                    const unassignResult = yield unassignDidNumber(did_number, company_uuid);
                    if (!unassignResult.ok) {
                        return _super.sendError.call(this, res, unassignResult.message);
                    }
                }
                /**
                 * Fetch the did_number, if it is not linked with anyone.
                 *
                 * @query {string} did_number - The unique identifier for the user.
                 * @returns {Promise<Object>} - A promise resolving to the did_number data.
                 * @throws {Error} - If the did_number is not found or a error occurs.
                 */
                /*MCM_NUMBERS_ROUND3_V1*/
                /* Only a number on the caller's own account can be given to
                   one of its people. This found ANY company's number that
                   happened to be unassigned and unrouted, and pointed it at
                   this person's extension. Another company's number now finds
                   nothing here, and is answered below as a number that is
                   already assigned - what a number that does not exist has
                   always been answered. */
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        company_uuid,
                        did_number: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: did_number }, // NULL values
                                { [sequelize_1.Op.eq]: sanitizeNumber }, // Empty string values
                            ],
                        },
                        user_uuid: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: null }, // NULL values
                                { [sequelize_1.Op.eq]: "" }, // Empty string values
                            ],
                        },
                        forward_call_actions: {
                            [sequelize_1.Op.or]: [
                                { [sequelize_1.Op.eq]: null }, // NULL values
                                { [sequelize_1.Op.eq]: "" }, // Empty string values
                            ],
                        },
                    },
                });
                if (findDid) {
                    yield DIDNumber_1.default.update({
                        user_uuid: uuid,
                        site_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.site_uuid,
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
                    }, {
                        where: {
                            uuid: findDid.uuid,
                        },
                    });
                    if ((findUser === null || findUser === void 0 ? void 0 : findUser.caller_id) == null || (findUser === null || findUser === void 0 ? void 0 : findUser.caller_id) == "" || type == "re-assign") {
                        let updated_call_forwarding = (findUser === null || findUser === void 0 ? void 0 : findUser.call_forwarding) &&
                            typeof findUser.call_forwarding === "object"
                            ? findUser.call_forwarding
                            : {};
                        updated_call_forwarding.outgoing_calls = Object.assign(Object.assign({}, ((_a = updated_call_forwarding.outgoing_calls) !== null && _a !== void 0 ? _a : {})), { default_caller_id: sanitizeNumber });
                        yield User_1.default.update({
                            caller_id: sanitizeNumber,
                            call_forwarding: updated_call_forwarding,
                        }, {
                            where: {
                                uuid: findUser.uuid,
                            },
                        });
                    }
                    return _super.sendSuccess.call(this, res, "DID assigned successfully.");
                }
                return _super.sendError.call(this, res, "DID number is already assigned.");
            }
            return _super.sendError.call(this, res, "User not found.");
        });
    }
    removeAssignedDid(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { did_number } = req.body;
            /*MCM_UNASSIGN_TENANT_SCOPE_V1
              `company_uuid` was read from the session and then never used, and
              unassignDidNumber matches on the number alone - so any signed-in
              user of any tenant could unassign ANY company's number by knowing
              it, clearing the owner's caller ID with it. The refusal below
              reuses the not-found wording on purpose, so this cannot be used to
              probe which numbers exist on other tenants. */
            const scopedNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
            const ownedByCaller = yield DIDNumber_1.default.findOne({
                where: {
                    company_uuid,
                    did_number: {
                        [sequelize_1.Op.or]: [
                            { [sequelize_1.Op.eq]: did_number },
                            { [sequelize_1.Op.eq]: scopedNumber },
                        ],
                    },
                },
                attributes: ["uuid"],
            });
            if (!ownedByCaller) {
                return _super.sendError.call(this, res, "DID Number does not found.");
            }
            const result = yield unassignDidNumber(did_number, company_uuid);
            if (result.ok) {
                return _super.sendSuccess.call(this, res, result.message);
            }
            return _super.sendError.call(this, res, result.message);
        });
    }
    removeForwardCallAction(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const userData = req.auth;
                const { uuid } = req.body;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's own company's number, or none: this took the
                   call handling off any company's number whose id was named. */
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        uuid: uuid,
                        company_uuid: String((userData && userData.company_uuid) || ""),
                    },
                });
                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
                const forward_call_actions = JSON.parse(findDid === null || findDid === void 0 ? void 0 : findDid.forward_call_actions);
                if (((_b = (_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.call_handling) === null || _a === void 0 ? void 0 : _a.business_hours) === null || _b === void 0 ? void 0 : _b.type) == "AI") {
                    try {
                        yield TenantApiService_1.TenantApiService.callTenantApi(userData === null || userData === void 0 ? void 0 : userData.db_name, "ai/agent/remove-did", // Tenant API endpoint
                        "POST", {
                            agent_uuid: (_d = (_c = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.call_handling) === null || _c === void 0 ? void 0 : _c.business_hours) === null || _d === void 0 ? void 0 : _d.value,
                            did_uuid: uuid,
                        }, // Data if it's a POST request
                        userData);
                    }
                    catch (err) {
                        console.error("Error while calling tenant API to remove DID from agent:", err);
                    }
                }
                findDid.forward_call_actions = null;
                yield findDid.save();
                const didNumber = String((_e = findDid === null || findDid === void 0 ? void 0 : findDid.did_number) !== null && _e !== void 0 ? _e : "").trim();
                const didDigitsOnly = didNumber.replace(/\D/g, "");
                const callerIdCandidates = Array.from(new Set([didNumber, didDigitsOnly ? `+${didDigitsOnly}` : "", didDigitsOnly].filter(Boolean)));
                if (callerIdCandidates.length > 0) {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* Only this company's people: the number is this company's. */
                    yield User_1.default.update({ caller_id: null }, {
                        where: {
                            company_uuid: String((userData && userData.company_uuid) || ""),
                            caller_id: {
                                [sequelize_1.Op.in]: callerIdCandidates,
                            },
                        },
                    });
                }
                return _super.sendSuccess.call(this, res, "Call forwarding action removed Successfully.");
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
    setDefaultDid(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid } = req.auth;
                const { did_number } = req.body;
                const findDid = yield DIDNumber_1.default.findOne({
                    where: {
                        did_number: CommonHelper_1.default.sanitizePhoneNumber(did_number, false),
                        user_uuid: uuid,
                    },
                });
                if (!findDid) {
                    return _super.sendError.call(this, res, "DID number not found.");
                }
                yield User_1.default.update({
                    caller_id: (0, utils_1.sanitizeNumber)(did_number),
                }, {
                    where: { uuid: uuid },
                });
                return _super.sendSuccess.call(this, res, "DID successfully set to default.");
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
    assignToIvr(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, db_name } = req.auth;
            const { ivr_value, ivr_name, did_number } = req.body;
            /**
             * Fetch the did_number, if it is not linked with anyone.
             *
             * @query {string} did_number - The unique identifier for the user.
             * @returns {Promise<Object>} - A promise resolving to the did_number data.
             * @throws {Error} - If the did_number is not found or a error occurs.
             */
            const findDid = yield DIDNumber_1.default.findOne({
                where: {
                    company_uuid,
                    did_number: CommonHelper_1.default.sanitizePhoneNumber(did_number, false),
                    did_type: "L",
                    user_uuid: {
                        [sequelize_1.Op.or]: [
                            { [sequelize_1.Op.eq]: null }, // NULL values
                            { [sequelize_1.Op.eq]: "" }, // Empty string values
                        ],
                    },
                },
            });
            if (findDid) {
                let transaction = yield database_1.sequelize.transaction();
                try {
                    yield DIDNumber_1.default.update({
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
                    }, {
                        where: {
                            uuid: findDid.uuid,
                        },
                    });
                    /**
                     * @QUERY UPDATE DID NUMBER IN TENANT IVR TABLE
                     */
                    yield database_1.sequelize.query(`UPDATE ${db_name}.ivrs SET did_number = :did_number WHERE extension = :ivr_value`, {
                        replacements: { did_number, ivr_value },
                    });
                    yield transaction.commit();
                    return _super.sendSuccess.call(this, res, "DID Assigned Successfully.");
                }
                catch (error) {
                    yield transaction.rollback();
                    return _super.sendError.call(this, res, (_a = error.message) !== null && _a !== void 0 ? _a : "An unexpected error occurred");
                }
            }
            return _super.sendError.call(this, res, "DID Number is already assigned.");
        });
    }
    releaseDid(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { db_name } = req.auth;
            const { did_number } = req.params;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* Whose number is it? What follows finds the number by itself and
               takes it off its account - any company's, for anybody signed in
               who named it. It is looked up on the caller's own account first,
               by the very text that will be used to find it again, and a number
               that is not theirs is answered as one that is not there. */
            const forwardingOwner = String((req.auth && req.auth.company_uuid) || "").trim();
            const ownedForRelease = forwardingOwner && String(did_number || "").trim()
                ? yield DIDNumber_1.default.findOne({
                    where: { company_uuid: forwardingOwner, did_number: String(did_number), deleted_at: null },
                    attributes: ["uuid"],
                })
                : null;
            if (!ownedForRelease) {
                return _super.sendError.call(this, res, "DID number not found");
            }
            try {
                /* ...and THAT row is the one taken off its account: the helper
                   is handed its id and its company, and no longer looks the
                   number up again by itself. */
                const response = yield CommonHelper_1.default.releaseDidForwarding(db_name, did_number, { uuid: ownedForRelease.uuid, company_uuid: forwardingOwner });
                if (response) {
                    return _super.sendSuccess.call(this, res, "DID Released Successfully.");
                }
                else {
                    return _super.sendError.call(this, res, "Unable to release DID number.");
                }
            }
            catch (error) {
                return _super.sendError.call(this, res, (_a = error.message) !== null && _a !== void 0 ? _a : "An unexpected error occurred");
            }
        });
    }
    releasedNumberListing(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid: authCompanyUuid } = req.auth;
            const { company_uuid = "", limit = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", } = req.query;
            if (authCompanyUuid && company_uuid !== authCompanyUuid) {
                return _super.sendError.call(this, res, "Invalid company_uuid.");
            }
            const parsedLimit = parseInt(limit !== null && limit !== void 0 ? limit : "25") || 25;
            const pageNumber = parseInt(page !== null && page !== void 0 ? page : "1") || 1;
            const offset = (pageNumber - 1) * parsedLimit;
            const where = { company_uuid };
            const sortColumn = sort_col || "id";
            const sortDirection = (sort_dir || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC";
            if (search) {
                where[sequelize_1.Op.or] = [
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("DeletedDIDNumber.did_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("DeletedDIDNumber.did_number")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("user_details.first_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("user_details.last_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                ];
            }
            const releasedDidList = yield DeletedDIDNumber_1.default.findAndCountAll({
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
                        model: Site_1.default,
                        as: "site_data",
                        attributes: ["name"],
                        required: false,
                    },
                    {
                        model: Company_1.default,
                        as: "company_details",
                        attributes: ["name"],
                        required: false,
                    },
                    {
                        model: User_1.default,
                        as: "user_details",
                        attributes: ["first_name", "last_name"],
                        required: false,
                    },
                ],
                distinct: true,
            });
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, releasedDidList, {
                limit: parsedLimit,
                page: pageNumber,
            }), 200);
        });
    }
    getUserAssignedDid(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, uuid } = req.auth;
            const { page = "1", search = null, sort_col = "id", sort_dir = "DESC", filter = [], user_uuid = null, } = req.body;
            try {
                const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
                const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
                const whereCond = {
                    company_uuid: company_uuid,
                    user_uuid: user_uuid !== null && user_uuid !== void 0 ? user_uuid : uuid,
                };
                const userAssignedDid = yield DIDNumber_1.default.findAndCountAll({
                    where: whereCond,
                    attributes: ["uuid", "did_number", "did_country", "is_fax_enabled"],
                    order: [["created_at", "DESC"]],
                    offset,
                    limit,
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, Object.assign({}, (yield (0, paginate_1.paginate)(req, userAssignedDid, {
                    limit,
                    page: parseInt(page !== null && page !== void 0 ? page : "1"),
                }))), 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, (_b = error.message) !== null && _b !== void 0 ? _b : "An unexpected error occurred");
            }
        });
    }
    static getToNumberData(number) {
        return __awaiter(this, void 0, void 0, function* () {
            const getDidDetails = yield DIDNumber_1.default.findOne({
                where: { did_number: CommonHelper_1.default.sanitizePhoneNumber(number, false) },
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
            if (getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.user_uuid) {
                let getUserDetails = yield User_1.default.findOne({
                    where: { uuid: getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.user_uuid },
                });
                // if (getAssignedDetails && getAssignedDetails?.assigned_to_user_uuid) {
                //     getUserDetails = await User.findOne({
                //         where: { uuid: getAssignedDetails?.assigned_to_user_uuid },
                //     });
                // }
                return {
                    tenant_uuid: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.company_uuid,
                    user_uuid: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.uuid,
                    user_name: `${getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.first_name} ${getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.last_name}`,
                    user_profile: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.profile,
                };
            }
            return { tenant_uuid: "", user_uuid: "" };
        });
    }
    static getOmniToNumberData(number) {
        return __awaiter(this, void 0, void 0, function* () {
            let whereCond = { omni_number: number };
            const getOmniChannelDetails = yield OmniChannel_1.default.findOne({
                where: whereCond,
            });
            if (!getOmniChannelDetails) {
                return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
            }
            // const getAssignedDetails = await AssignedCallerId.findOne({
            //     where: { caller_id: number },
            // });
            if (getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.user_uuid) {
                let getUserDetails = yield User_1.default.findOne({
                    where: { uuid: getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.user_uuid },
                });
                // if (getAssignedDetails && getAssignedDetails?.assigned_to_user_uuid) {
                //     getUserDetails = await User.findOne({
                //         where: { uuid: getAssignedDetails?.assigned_to_user_uuid },
                //     });
                // }
                return {
                    tenant_uuid: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.company_uuid,
                    user_uuid: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.uuid,
                    user_name: `${getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.first_name} ${getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.last_name}`,
                    user_profile: getUserDetails === null || getUserDetails === void 0 ? void 0 : getUserDetails.profile,
                    token: getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.token,
                    number_app_id: ((getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.type) === "whatsapp") ? getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.phone_number_id : getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.page_id,
                };
            }
            return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
        });
    }
    getDidCount(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, role, uuid } = req.auth;
            const where = { company_uuid };
            if (role === "AGENT") {
                where["user_uuid"] = uuid;
            }
            return yield DIDNumber_1.default.count({ where });
        });
    }
    buyVirtualDidOLD(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { did_id, caller_id, company_uuid, site_uuid, uuid, type } = req.body;
                /** ---------------- Company Validation ---------------- */
                const companyDetail = yield Company_1.default.findOne({
                    where: { uuid: company_uuid },
                });
                if (!companyDetail) {
                    console.warn("[buyVirtualDidOLD] Company not found:", company_uuid);
                    return _super.sendError.call(this, res, "Company does not exist.");
                }
                /** ---------------- DID Existence Check ---------------- */
                const checkDidExist = yield DIDNumber_1.default.findOne({
                    where: { company_uuid },
                });
                if (checkDidExist) {
                    console.warn("[buyVirtualDidOLD] DID already exists for company:", company_uuid);
                    return _super.sendError.call(this, res, "DID already in use. Please purchase from the DID Number tab after logging in.");
                }
                /** ---------------- User & Plan ---------------- */
                const userDetail = yield User_1.default.findOne({ where: { uuid } });
                const planInfo = yield Plan_1.default.findOne({
                    where: { uuid: companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_uuid },
                });
                /** ---------------- DID Order ---------------- */
                const didw = new DidwwControllerOwn_1.default();
                const information = yield didw.createOrderInternal(did_id, userDetail, req.body);
                if (!information ||
                    information.status !== 200 ||
                    !information.data ||
                    information.data.length === 0) {
                    console.error("[buyVirtualDidOLD] DID order failed:", information);
                    return _super.sendError.call(this, res, "Unable to process DID at the moment. Please try again.");
                }
                /** ---------------- DID Creation Loop ---------------- */
                for (const data of information.data) {
                    try {
                        yield DIDNumber_1.default.create({
                            company_uuid,
                            site_uuid: userDetail === null || userDetail === void 0 ? void 0 : userDetail.site_uuid,
                            created_by: uuid,
                            user_uuid: uuid,
                            did_number: data.didNumber,
                            did_country: data === null || data === void 0 ? void 0 : data.country,
                            did_state: data === null || data === void 0 ? void 0 : data.state,
                            did_name: "Main DID",
                            buy_date: companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_start_date,
                            renewal_date: (companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_start_date)
                                ? (0, utils_1.addDays)(companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_start_date, 30)
                                : companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_start_date,
                            monthly_cost: 0.0,
                            setup_cost: 0.0,
                            did_type: "L",
                            did_order_id: data === null || data === void 0 ? void 0 : data.order_id,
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
                        }, { returning: true });
                    }
                    catch (err) {
                        console.error("[buyVirtualDidOLD] DID DB insert failed:", err);
                        return _super.sendError.call(this, res, `Unable to create DID ${err.message}`);
                    }
                    /** ---------------- Trunk Creation ---------------- */
                    const orderstatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/order/status`, { order_id: data === null || data === void 0 ? void 0 : data.order_id });
                    if ((orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.status) === 200) {
                        const didUniqueId = (_a = orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.data) === null || _a === void 0 ? void 0 : _a.uuid;
                        if (didUniqueId) {
                            yield (0, didHelper_1.addTrunkWholesale)(didUniqueId);
                        }
                    }
                }
                /** ---------------- User & Company Updates ---------------- */
                yield Company_1.default.update({ free_did: true }, { where: { uuid: company_uuid } });
                yield User_1.default.update({
                    caller_id: CommonHelper_1.default.sanitizePhoneNumber(caller_id, false),
                }, { where: { uuid } });
                /** ---------------- DB Provisioning ---------------- */
                yield AuthController_1.default.databaseHandle();
                /** ---------------- Billing ---------------- */
                yield Billing_1.default.create({
                    bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                    user_uuid: uuid,
                    company_uuid,
                    plan_uuid: companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.plan_uuid,
                    type: "DID Charges",
                    mode: "Credit Card",
                    desc: "DID Purchase",
                    amount: 0.0,
                    total_amount: 0.0,
                    total_license: companyDetail === null || companyDetail === void 0 ? void 0 : companyDetail.licenses,
                    paid_date: new Date(),
                    status: "completed",
                    ip_address: yield CommonHelper_1.default.getClientIp(req),
                    user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                });
                return _super.sendSuccess.call(this, res, "DID purchased Successfully.");
            }
            catch (error) {
                console.error("[buyVirtualDidOLD] Fatal error:", error);
                return _super.sendError.call(this, res, error);
            }
        });
    }
    buyVirtualDid(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            let transaction = null;
            try {
                const { did_id, caller_id, company_uuid, uuid, type, device_id = null, device_token = null, device_token_voip = null, device_type = "W", version = null, } = req.body;
                /* ---------------- PARALLEL VALIDATIONS ---------------- */
                const [companyDetail, existingDid, userDetail] = yield Promise.all([
                    Company_1.default.findOne({ where: { uuid: company_uuid } }),
                    DIDNumber_1.default.findOne({ where: { company_uuid } }),
                    User_1.default.findOne({ where: { uuid } }),
                ]);
                if (!companyDetail) {
                    return _super.sendError.call(this, res, "Company does not exist.");
                }
                if (!userDetail) {
                    return _super.sendError.call(this, res, "User not found.");
                }
                if (existingDid) {
                    return _super.sendError.call(this, res, "DID already in use. Please purchase from the DID Number tab after logging in.");
                }
                // const planInfo = await Plan.findOne({
                //   where: { uuid: companyDetail.plan_uuid },
                // });
                /* ---------------- EXTERNAL API ---------------- */
                const didw = new DidwwControllerOwn_1.default();
                let information;
                try {
                    console.time("[createOrderInternal] execution time");
                    information = yield didw.createOrderInternal(Array.isArray(did_id) ? did_id : [did_id], userDetail, req.body);
                    console.timeEnd("[createOrderInternal] execution time");
                }
                catch (didOrderErr) {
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
                    return _super.sendError.call(this, res, `We could not complete this number purchase (ref ${ref}). Please try again or choose another number.`);
                }
                if (!information ||
                    information.status !== 200 ||
                    !((_a = information.data) === null || _a === void 0 ? void 0 : _a.length)) {
                    return _super.sendError.call(this, res, "Unable to process DID at the moment. Please try again.");
                }
                /* ---------------- PRE-COMPUTE (OUTSIDE TRANSACTION) ---------------- */
                const sanitizedCallerId = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);
                const countryInfo = yield findCountryInfo(companyDetail.country);
                const [settings, callForwarding, billNo, ipAddress] = yield Promise.all([
                    CommonHelper_1.default.generateDefaultGeneralSetting(countryInfo, `${userDetail.first_name} ${userDetail.last_name}`, uuid, userDetail.extension.toString(), userDetail),
                    CommonHelper_1.default.generateCallForwarding({
                        first_name: userDetail.first_name,
                        last_name: userDetail.last_name,
                        extension: userDetail.extension.toString(),
                        phone: sanitizedCallerId,
                    }),
                    CommonHelper_1.default.generateUniqueTimeString(),
                    CommonHelper_1.default.getClientIp(req),
                ]);
                const didRegionalSettings = yield Promise.all(information.data.map((data) => __awaiter(this, void 0, void 0, function* () {
                    var _a;
                    return getCountryRegionalSettings(yield findCountryInfo((_a = data.country) !== null && _a !== void 0 ? _a : data.country_iso), userDetail, uuid, settings.operational_hours.regional);
                })));
                /* ---------------- TRANSACTION (SHORT & FAST) ---------------- */
                transaction = yield database_1.sequelize.transaction();
                // Bulk DID insert
                const didPayload = information.data.map((data, index) => {
                    var _a, _b, _c, _d;
                    const rawDidNumber = (_a = data.didNumber) !== null && _a !== void 0 ? _a : data.did_number;
                    const didNumber = CommonHelper_1.default.normalizePurchasedDidNumber(rawDidNumber);
                    const didCountry = String((_c = (_b = data.country) !== null && _b !== void 0 ? _b : data.country_iso) !== null && _c !== void 0 ? _c : "").trim() || null;
                    return {
                        company_uuid,
                        site_uuid: userDetail.site_uuid,
                        created_by: uuid,
                        user_uuid: uuid,
                        did_number: didNumber,
                        did_country: didCountry,
                        did_state: (_d = data.state) !== null && _d !== void 0 ? _d : null,
                        did_name: "Main DID",
                        buy_date: companyDetail.plan_start_date,
                        renewal_date: companyDetail.plan_start_date ? (0, utils_1.addDays)(companyDetail.plan_start_date, 30) : null,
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
                yield Promise.all([
                    DIDNumber_1.default.bulkCreate(didPayload, { transaction }),
                    Company_1.default.update({ free_did: true }, { where: { uuid: company_uuid }, transaction }),
                    User_1.default.update({
                        caller_id: sanitizedCallerId,
                        settings,
                        call_forwarding: callForwarding,
                    }, { where: { uuid }, transaction }),
                    Billing_1.default.create({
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
                    }, { transaction }),
                ]);
                yield transaction.commit();
                console.timeEnd("[Transaction] bulk insert & updates");
                /* ---------------- POST-COMMIT (NON-BLOCKING) ---------------- */
                setImmediate(() => AuthController_1.default.databaseHandle());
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
                setImmediate(() => __awaiter(this, void 0, void 0, function* () {
                    try {
                        yield Promise.all(information.data.map((data) => __awaiter(this, void 0, void 0, function* () {
                            const purchasedNumber = (data && (data.didNumber || data.did_number)) || "";
                            yield (0, didHelper_1.bindPurchasedDidToTrunk)(purchasedNumber);
                        })));
                    }
                    catch (e) {
                        console.error("Post-DID background task failed:", e);
                    }
                }));
                /* ---------------- RESPONSE ---------------- */
                const domain = ((_b = companyDetail.db_name) !== null && _b !== void 0 ? _b : "").replace("mcm_", "") +
                    ".mycountrymobile.com";
                const responseObject = {
                    auth: Object.assign(Object.assign({}, userDetail.dataValues), { company_uuid, plan_uuid: companyDetail.plan_uuid, company_name: companyDetail.name, free_did: true }),
                };
                if (type === "login") {
                    const findRole = yield Role_1.default.findOne({
                        where: { name: userDetail.role },
                        attributes: ["permission"],
                    });
                    let sip_credentials = (0, stunHelper_1.createCredentials)((_c = userDetail.extension) !== null && _c !== void 0 ? _c : 0);
                    sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: userDetail.extension, password: userDetail.password, domain, caller_id: userDetail.caller_id });
                    responseObject.auth.rbac = (_d = findRole === null || findRole === void 0 ? void 0 : findRole.permission) !== null && _d !== void 0 ? _d : {};
                    responseObject.sip_credentials = sip_credentials;
                    const loginToken = (0, authHelper_1.generateToken)({ uuid });
                    responseObject.token = loginToken;
                    const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase())
                        ? String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase()
                        : "W");
                    yield DeviceSecurityModel_1.default.create({
                        company_uuid,
                        user_uuid: uuid,
                        extension: (_e = userDetail === null || userDetail === void 0 ? void 0 : userDetail.extension) !== null && _e !== void 0 ? _e : null,
                        ip_address: ipAddress,
                        user_agent: String((_f = req.headers["user-agent"]) !== null && _f !== void 0 ? _f : "Unknown"),
                        version: version,
                        token: yield CommonHelper_1.default.encrypt(loginToken),
                        device_id: device_id,
                        device_token: device_token,
                        device_type: normalizedDeviceType,
                        device_token_voip: device_token_voip,
                    });
                }
                /* ---------------- NOTIFICATIONS (NON-BLOCKING) ---------------- */
                const notificationDidData = didPayload[0];
                const notificationBuyDate = (notificationDidData === null || notificationDidData === void 0 ? void 0 : notificationDidData.buy_date)
                    ? (0, utils_1.formatDate)(new Date(notificationDidData.buy_date))
                    : (0, utils_1.formatDate)();
                const notificationAmount = Number(0).toFixed(2);
                setImmediate(() => __awaiter(this, void 0, void 0, function* () {
                    var _a, _b, _c;
                    try {
                        yield SmsController_1.SmsController.sendNotification({
                            type: "did_purchase",
                            email_notification: {
                                subject: "Your main number is ready",
                                body: "BUY_DID_NOTIFICATION",
                                template: true,
                                data: {
                                    name: `${userDetail.first_name} ${userDetail.last_name}`,
                                    did_number: caller_id,
                                    did_country: (_a = notificationDidData === null || notificationDidData === void 0 ? void 0 : notificationDidData.did_country) !== null && _a !== void 0 ? _a : "",
                                    did_state: (_b = notificationDidData === null || notificationDidData === void 0 ? void 0 : notificationDidData.did_state) !== null && _b !== void 0 ? _b : "",
                                    did_type: (_c = notificationDidData === null || notificationDidData === void 0 ? void 0 : notificationDidData.did_type) !== null && _c !== void 0 ? _c : "",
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
                        }, userDetail.email, null, req, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null);
                    }
                    catch (err) {
                        console.error("Notification failed:", err);
                    }
                }));
                return _super.sendSuccess.call(this, res, "DID purchased successfully.", responseObject);
            }
            catch (error) {
                if (transaction)
                    yield transaction.rollback();
                return _super.sendError.call(this, res, error.message || "Failed to purchase DID.");
            }
        });
    }
    completeDidProcess(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { did_process, did_ids } = req.body;
            try {
                let responseMessage = "";
                if (did_process.payment_succeeded === true) {
                    yield CommonHelper_1.default.buyDidProcess(did_ids, did_process);
                    responseMessage = "DID number purchased successfully.";
                }
                else {
                    responseMessage = "Unable to purchase DID number!";
                }
                return _super.sendSuccess.call(this, res, responseMessage, true);
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
    getDidNumbersCount(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { company_uuid, role, uuid } = req.auth;
                const result = yield DIDNumber_1.default.findAndCountAll({
                    where: { company_uuid },
                    attributes: ["type"],
                    group: ["type"],
                });
                const typeMap = {
                    F: "free",
                    P: "paid",
                    A: "assigned",
                };
                const counts = {
                    assigned: 0,
                };
                result.count.forEach((item) => {
                    const key = typeMap[item.type];
                    counts[key] = item.count;
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                    counts,
                }, 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
    didCountryV2(request, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { limit = 25, page = 1, search = null, sort_col = "id", sort_dir = "ASC", filter = [], } = request.body;
                const parsedLimit = Math.max(parseInt(limit), 1) || 25;
                const pageNumber = Math.max(parseInt(page), 1) || 1;
                const offset = (pageNumber - 1) * parsedLimit;
                let queryOptions = {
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
                    filter.forEach(({ key, value }) => {
                        queryOptions.where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                    });
                }
                if (search) {
                    queryOptions.where[sequelize_1.Op.or] = [
                        { country_name: { [sequelize_1.Op.like]: `${search}%` } },
                        { dial_code: { [sequelize_1.Op.like]: `${search}%` } },
                        { country_code_iso2: { [sequelize_1.Op.like]: `${search}%` } },
                    ];
                }
                const getDidCountryList = yield DidCountryModel_1.default.findAndCountAll(queryOptions);
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(request, getDidCountryList, {
                    limit,
                    page: parseInt(page !== null && page !== void 0 ? page : "1"),
                }), 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
}
exports.default = DidController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
