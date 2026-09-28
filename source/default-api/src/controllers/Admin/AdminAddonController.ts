/* Super-admin control of the add-on catalogue: list, create/update (with its
 * per-plan overrides), and retire. The one thing this repo's existing
 * "catalogue" precedent (RatesController.remove) gets wrong is not copied
 * here: that method calls transaction.commit() without ever passing the
 * transaction into its destroy() calls, so nothing there is actually
 * transactional. Every multi-statement write below passes { transaction }
 * to every query inside it.
 */
import { Response } from "express";
import { IRequestAdmin } from "@/interfaces/IRequest";
import { IQuery } from "@/interfaces/IQuery";
import BaseController from "@controllers/BaseController";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import { sequelize } from "@/config/database";
import { Op } from "sequelize";
import AddonCatalogueEntry from "@/models/AddonCatalogueEntry";
import AddonPlanOverride from "@/models/AddonPlanOverride";
import Plan from "@/models/Plan";

interface PlanOverrideInput {
    plan_uuid: string;
    state: "INCLUDED" | "ADD_ON" | "NOT_AVAILABLE";
    override_price?: number | null;
}

export default class AdminAddonController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.changeStatus = this.changeStatus.bind(this);
    }

    public async list(req: IRequestAdmin, res: Response) {
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "sort_order",
            sort_dir = "ASC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length ?? "25") || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;

        const queryOptions = {
            where: {
                ...(search && { name: { [Op.like]: `%${search}%` } }),
            },
            include: [
                {
                    model: AddonPlanOverride,
                    as: "plan_overrides",
                    required: false,
                    attributes: ["uuid", "plan_uuid", "state", "override_price"],
                },
            ],
            limit,
            offset,
            distinct: true,
            order: sort_col ? [[sort_col, sort_dir]] : [],
        } as IQuery;

        const model = await AddonCatalogueEntry.findAndCountAll(queryOptions);

        return this.sendSuccess(res, API_RESPONSE.SUCCESS, await paginate(req, model, { limit, page: parseInt(page ?? "1") }), 200);
    }

    /* Create when no uuid is sent, update when one is. plan_overrides is
       replace-all: whatever the drawer submits is the complete set of
       exceptions for this add-on afterwards - a plan left out is not
       "unchanged", it goes back to the default (ADD_ON at the catalogue
       price), same as unchecking it in the drawer would suggest. */
    public async upsert(req: IRequestAdmin, res: Response) {
        const data = req.body as Record<string, any>;
        const { uuid, plan_overrides = [], ...fields } = data;

        if (fields.addon_key) {
            const clash = await AddonCatalogueEntry.findOne({
                where: {
                    addon_key: fields.addon_key,
                    ...(uuid ? { uuid: { [Op.ne]: uuid } } : {}),
                },
            });
            if (clash) return this.sendError(res, `"${fields.addon_key}" is already in use by another add-on.`);
        }

        if (Array.isArray(plan_overrides) && plan_overrides.length) {
            const planUuids = plan_overrides.map((o: PlanOverrideInput) => o.plan_uuid);
            const knownPlans = await Plan.count({ where: { uuid: { [Op.in]: planUuids } } });
            if (knownPlans !== new Set(planUuids).size) {
                return this.sendError(res, "One or more plans in the override list could not be found.");
            }
        }

        const result = await sequelize.transaction(async (transaction) => {
            let entry: AddonCatalogueEntry;
            if (uuid) {
                await AddonCatalogueEntry.update(fields, { where: { uuid }, transaction });
                entry = (await AddonCatalogueEntry.findOne({ where: { uuid }, transaction })) as AddonCatalogueEntry;
                if (!entry) throw Object.assign(new Error("Add-on not found."), { statusCode: 404 });
            } else {
                entry = await AddonCatalogueEntry.create(fields, { transaction });
            }

            await AddonPlanOverride.destroy({ where: { addon_uuid: entry.uuid }, transaction });
            if (Array.isArray(plan_overrides) && plan_overrides.length) {
                await AddonPlanOverride.bulkCreate(
                    plan_overrides.map((o: PlanOverrideInput) => ({
                        addon_uuid: entry.uuid,
                        plan_uuid: o.plan_uuid,
                        state: o.state,
                        override_price: o.override_price ?? null,
                    })),
                    { transaction },
                );
            }

            return entry;
        });

        const withOverrides = await AddonCatalogueEntry.findOne({
            where: { uuid: result.uuid },
            include: [{ model: AddonPlanOverride, as: "plan_overrides", required: false }],
        });

        return this.sendSuccess(res, uuid ? "Add-on updated successfully" : "Add-on created successfully", withOverrides, 200);
    }

    /* Soft delete: status -> 'D'. Never a hard delete - company_addons rows
       already sold under this addon_key must keep reading a real catalogue
       row (findAddon() still needs to answer for it when quoting a renewal
       or a cancellation), the same reason Plan.remove is a status flip, not
       a destroy, for a plan companies are already on. */
    public async remove(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        const entry = await AddonCatalogueEntry.findOne({ where: { uuid } });
        if (!entry) return this.sendError(res, "Add-on not found.", null, 404);

        entry.status = "D";
        await entry.save();

        return this.sendSuccess(res, "Add-on deactivated successfully.");
    }

    /* A one-click toggle from the list, without resubmitting the whole
       row through the upsert validator (which requires addon_key/name/
       price/per) - the same reasoning and shape as
       PlansController.changeStatus. */
    public async changeStatus(req: IRequestAdmin, res: Response) {
        const { uuid, status } = req.params;

        if (!["A", "D"].includes(String(status))) {
            return this.sendError(res, "Invalid status value. Must be 'A' or 'D'.");
        }

        const entry = await AddonCatalogueEntry.findOne({ where: { uuid } });
        if (!entry) return this.sendError(res, "Add-on not found.", null, 404);

        entry.status = status as "A" | "D";
        await entry.save();

        const action = status === "A" ? "activated" : "deactivated";
        return this.sendSuccess(res, `Add-on ${action} successfully`);
    }
}
