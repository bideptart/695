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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const database_1 = require("../../config/database");
const sequelize_1 = require("sequelize");
const AddonCatalogueEntry_1 = __importDefault(require("../../models/AddonCatalogueEntry"));
const AddonPlanOverride_1 = __importDefault(require("../../models/AddonPlanOverride"));
const Plan_1 = __importDefault(require("../../models/Plan"));
class AdminAddonController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.changeStatus = this.changeStatus.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1", search = null, sort_col = "sort_order", sort_dir = "ASC", } = req.body;
            /* addon-list-accepts-limit: `limit` is what the portal sends; `length`
               is kept for any caller that still uses it. */
            const limit = parseInt(req.body.limit !== null && req.body.limit !== void 0 ? req.body.limit : (length !== null && length !== void 0 ? length : "25")) || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const queryOptions = {
                where: Object.assign({}, (search && { name: { [sequelize_1.Op.like]: `%${search}%` } })),
                include: [
                    {
                        model: AddonPlanOverride_1.default,
                        as: "plan_overrides",
                        required: false,
                        attributes: ["uuid", "plan_uuid", "state", "override_price"],
                    },
                ],
                limit,
                offset,
                distinct: true,
                order: sort_col ? [[sort_col, sort_dir]] : [],
            };
            const model = yield AddonCatalogueEntry_1.default.findAndCountAll(queryOptions);
            /*MCM_BACK_OFFICE_API_V1*/
            /* Each add-on also says whether it DOES anything: a switch some
               code reads, or a reader of what companies hold. False is an
               add-on that can be bought and changes nothing
               (helpers/backOfficeStore.adminAddonRows; it never throws). */
            model.rows = require("../../helpers/backOfficeStore").adminAddonRows(model.rows);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    /* Create when no uuid is sent, update when one is. plan_overrides is
       replace-all: whatever the drawer submits is the complete set of
       exceptions for this add-on afterwards - a plan left out is not
       "unchanged", it goes back to the default (ADD_ON at the catalogue
       price), same as unchecking it in the drawer would suggest. */
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const data = req.body;
            const { uuid, plan_overrides = [] } = data, fields = __rest(data, ["uuid", "plan_overrides"]);
            if (fields.addon_key) {
                const clash = yield AddonCatalogueEntry_1.default.findOne({
                    where: Object.assign({ addon_key: fields.addon_key }, (uuid ? { uuid: { [sequelize_1.Op.ne]: uuid } } : {})),
                });
                if (clash)
                    return this.sendError(res, `"${fields.addon_key}" is already in use by another add-on.`);
            }
            if (Array.isArray(plan_overrides) && plan_overrides.length) {
                const planUuids = plan_overrides.map((o) => o.plan_uuid);
                const knownPlans = yield Plan_1.default.count({ where: { uuid: { [sequelize_1.Op.in]: planUuids } } });
                if (knownPlans !== new Set(planUuids).size) {
                    return this.sendError(res, "One or more plans in the override list could not be found.");
                }
            }
            const result = yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                let entry;
                if (uuid) {
                    yield AddonCatalogueEntry_1.default.update(fields, { where: { uuid }, transaction });
                    entry = (yield AddonCatalogueEntry_1.default.findOne({ where: { uuid }, transaction }));
                    if (!entry)
                        throw Object.assign(new Error("Add-on not found."), { statusCode: 404 });
                }
                else {
                    entry = yield AddonCatalogueEntry_1.default.create(fields, { transaction });
                }
                yield AddonPlanOverride_1.default.destroy({ where: { addon_uuid: entry.uuid }, transaction });
                if (Array.isArray(plan_overrides) && plan_overrides.length) {
                    yield AddonPlanOverride_1.default.bulkCreate(plan_overrides.map((o) => {
                        var _a;
                        return ({
                            addon_uuid: entry.uuid,
                            plan_uuid: o.plan_uuid,
                            state: o.state,
                            override_price: (_a = o.override_price) !== null && _a !== void 0 ? _a : null,
                        });
                    }), { transaction });
                }
                return entry;
            }));
            const withOverrides = yield AddonCatalogueEntry_1.default.findOne({
                where: { uuid: result.uuid },
                include: [{ model: AddonPlanOverride_1.default, as: "plan_overrides", required: false }],
            });
            return this.sendSuccess(res, uuid ? "Add-on updated successfully" : "Add-on created successfully", withOverrides, 200);
        });
    }
    /* Soft delete: status -> 'D'. Never a hard delete - company_addons rows
       already sold under this addon_key must keep reading a real catalogue
       row (findAddon() still needs to answer for it when quoting a renewal
       or a cancellation), the same reason Plan.remove is a status flip, not
       a destroy, for a plan companies are already on. */
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const entry = yield AddonCatalogueEntry_1.default.findOne({ where: { uuid } });
            if (!entry)
                return this.sendError(res, "Add-on not found.", null, 404);
            entry.status = "D";
            yield entry.save();
            return this.sendSuccess(res, "Add-on deactivated successfully.");
        });
    }
    /* A one-click toggle from the list, without resubmitting the whole
       row through the upsert validator (which requires addon_key/name/
       price/per) - the same reasoning and shape as
       PlansController.changeStatus. */
    changeStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, status } = req.params;
            if (!["A", "D"].includes(String(status))) {
                return this.sendError(res, "Invalid status value. Must be 'A' or 'D'.");
            }
            const entry = yield AddonCatalogueEntry_1.default.findOne({ where: { uuid } });
            if (!entry)
                return this.sendError(res, "Add-on not found.", null, 404);
            entry.status = status;
            yield entry.save();
            const action = status === "A" ? "activated" : "deactivated";
            return this.sendSuccess(res, `Add-on ${action} successfully`);
        });
    }
}
exports.default = AdminAddonController;
/*MCM_BACK_OFFICE_API_CUT 22b8deea0512*/
