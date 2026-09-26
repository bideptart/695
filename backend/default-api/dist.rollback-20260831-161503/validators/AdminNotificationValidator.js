"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminNotificationListValidation = exports.adminNotificationUpdateValidation = exports.adminNotificationCreateValidation = void 0;
const joi_1 = __importDefault(require("joi"));
const roles = ["GLOBAL", "ADMIN", "SUB-ADMIN", "MANAGER", "AGENT"];
const statuses = ["DRAFT", "PUBLISHED"];
const notificationFields = {
    title: joi_1.default.string().trim().max(255).allow(null, ""),
    description: joi_1.default.string().allow(null, ""),
    role: joi_1.default.string().valid(...roles),
    version: joi_1.default.string().trim().max(100).allow(null, ""),
    status: joi_1.default.string().valid(...statuses),
    publish_at: joi_1.default.when("status", {
        is: "PUBLISHED",
        then: joi_1.default.date().required().messages({
            "any.required": "publish_at is required when status is PUBLISHED",
            "date.base": "publish_at must be a valid date",
        }),
        otherwise: joi_1.default.date().allow(null, "").empty(""),
    }),
};
exports.adminNotificationCreateValidation = joi_1.default.object(Object.assign(Object.assign({}, notificationFields), { role: notificationFields.role.default("GLOBAL"), status: notificationFields.status.default("DRAFT") })).options({ abortEarly: false, stripUnknown: true });
exports.adminNotificationUpdateValidation = joi_1.default.object(Object.assign({ uuid: joi_1.default.string().uuid().required() }, notificationFields))
    .or("title", "description", "role", "version", "status", "publish_at")
    .custom((value, helpers) => {
    const hasStatus = Object.prototype.hasOwnProperty.call(value, "status");
    const publishAt = value.publish_at ? new Date(value.publish_at) : null;
    if (hasStatus && publishAt && publishAt < new Date()) {
        return helpers.error("any.invalid");
    }
    return value;
})
    .messages({
    "any.invalid": "Status cannot be changed when publish at is in the past",
})
    .options({ abortEarly: false, stripUnknown: true });
exports.adminNotificationListValidation = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).default(1),
    limit: joi_1.default.number().integer().min(1).max(100),
    length: joi_1.default.number().integer().min(1).max(100),
    search: joi_1.default.string().allow(null, ""),
    filter: joi_1.default.array()
        .items(joi_1.default.object({
        key: joi_1.default.string().required(),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean()).required(),
    }))
        .optional(),
    sort_col: joi_1.default.string()
        .valid("id", "title", "role", "version", "status", "publish_at", "created_at", "updated_at")
        .default("created_at"),
    sort_dir: joi_1.default.string()
        .valid("ASC", "DESC", "asc", "desc")
        .default("DESC"),
}).options({ abortEarly: false, stripUnknown: true });
