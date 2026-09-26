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
const paginate_1 = require("../../utils/paginate");
const BaseController_1 = __importDefault(require("../../controllers/BaseController"));
const AdminNotification_1 = __importDefault(require("../../models/Admin/AdminNotification"));
const sequelize_1 = require("sequelize");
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
class AdminNotificationController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.create = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const notification = yield AdminNotification_1.default.create(request.body);
            return this.sendSuccess(response, "Notification created successfully", notification, 201);
        });
        this.update = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const _a = request.body, { uuid } = _a, data = __rest(_a, ["uuid"]);
            const notification = yield AdminNotification_1.default.findOne({
                where: { uuid },
            });
            if (!notification) {
                return this.sendError(response, "Notification not found", null, 404);
            }
            yield notification.update(Object.assign(Object.assign({}, data), { dispatched_at: null }));
            return this.sendSuccess(response, "Notification updated successfully", notification);
        });
        this.list = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const params = ((_a = request.body) !== null && _a !== void 0 ? _a : {});
            const page = Math.max(1, Number(params.page) || 1);
            const limit = Math.min(100, Math.max(1, Number((_b = params.limit) !== null && _b !== void 0 ? _b : params.length) || 25));
            const where = {};
            if ((_c = params.search) === null || _c === void 0 ? void 0 : _c.trim()) {
                const search = `%${params.search.trim()}%`;
                Object.assign(where, {
                    [sequelize_1.Op.or]: [
                        { title: { [sequelize_1.Op.like]: search } },
                        { description: { [sequelize_1.Op.like]: search } },
                        { version: { [sequelize_1.Op.like]: search } },
                    ],
                });
            }
            if (Array.isArray(params.filter)) {
                params.filter.forEach(({ key, value }) => {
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
            const result = yield AdminNotification_1.default.findAndCountAll({
                where,
                limit,
                offset: (page - 1) * limit,
                order: [[sortColumn, sortDirection]],
                attributes: { exclude: ["id"] },
            });
            return this.sendSuccess(response, "Success", yield (0, paginate_1.paginate)(request, result, { page, limit }));
        });
    }
}
exports.default = AdminNotificationController;
