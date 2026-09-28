import { IRequestAdmin } from "@/interfaces/IRequest";
import { paginate } from "@/utils/paginate";
import BaseController from "@/controllers/BaseController";
import { Response } from "express";
import AdminNotification from "@/models/Admin/AdminNotification";
import { Op, WhereOptions } from "sequelize";

const sortableColumns = new Set([
    "id",
    "title",
    "role",
    "version",
    "status",
    "publish_at",
    "created_at",
    "updated_at",
]);

const filterableColumns = new Set([
    "id",
    "title",
    "description",
    "role",
    "version",
    "status",
    "publish_at",
    "created_at",
    "updated_at",
]);

export default class AdminNotificationController extends BaseController {
    public create = async (request: IRequestAdmin, response: Response) => {
        const notification = await AdminNotification.create(request.body);

        return this.sendSuccess(
            response,
            "Notification created successfully",
            notification,
            201,
        );
    };

    public update = async (request: IRequestAdmin, response: Response) => {
        const { uuid, ...data } = request.body;
        const notification = await AdminNotification.findOne({
            where: { uuid },
        });

        if (!notification) {
            return this.sendError(response, "Notification not found", null, 404);
        }

        await notification.update({
            ...data,
            dispatched_at: null,
        });

        return this.sendSuccess(
            response,
            "Notification updated successfully",
            notification,
        );
    };

    public list = async (request: IRequestAdmin, response: Response) => {
        const params = (request.body ?? {}) as Record<string, any>;
        const page = Math.max(1, Number(params.page) || 1);
        const limit = Math.min(
            100,
            Math.max(1, Number(params.limit ?? params.length) || 25),
        );
        const where: WhereOptions = {};

        if (params.search?.trim()) {
            const search = `%${params.search.trim()}%`;
            Object.assign(where, {
                [Op.or]: [
                    { title: { [Op.like]: search } },
                    { description: { [Op.like]: search } },
                    { version: { [Op.like]: search } },
                ],
            });
        }

        if (Array.isArray(params.filter)) {
            params.filter.forEach(({ key, value }: { key: string; value: string | number | boolean }) => {
                if (filterableColumns.has(key)) {
                    Object.assign(where, { [key]: value });
                }
            });
        }

        const sortColumn = sortableColumns.has(params.sort_col)
            ? params.sort_col
            : "created_at";
        const sortDirection = String(params.sort_dir).toUpperCase() === "ASC"
            ? "ASC"
            : "DESC";

        const result = await AdminNotification.findAndCountAll({
            where,
            limit,
            offset: (page - 1) * limit,
            order: [[sortColumn, sortDirection]],
            attributes: { exclude: ["id"] },
        });

        return this.sendSuccess(
            response,
            "Success",
            await paginate(request, result, { page, limit }),
        );
    };
}
