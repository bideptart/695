import Joi from "joi";

const roles = ["GLOBAL", "ADMIN", "SUB-ADMIN", "MANAGER", "AGENT"] as const;
const statuses = ["DRAFT", "PUBLISHED"] as const;

const notificationFields = {
    title: Joi.string().trim().max(255).allow(null, ""),
    description: Joi.string().allow(null, ""),
    role: Joi.string().valid(...roles),
    version: Joi.string().trim().max(100).allow(null, ""),
    status: Joi.string().valid(...statuses),
    publish_at: Joi.when("status", {
        is: "PUBLISHED",
        then: Joi.date().required().messages({
            "any.required": "publish_at is required when status is PUBLISHED",
            "date.base": "publish_at must be a valid date",
        }),
        otherwise: Joi.date().allow(null, "").empty(""),
    }),
};

export const adminNotificationCreateValidation = Joi.object({
    ...notificationFields,
    role: notificationFields.role.default("GLOBAL"),
    status: notificationFields.status.default("DRAFT"),
}).options({ abortEarly: false, stripUnknown: true });

export const adminNotificationUpdateValidation = Joi.object({
    uuid: Joi.string().uuid().required(),
    ...notificationFields,
})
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

export const adminNotificationListValidation = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100),
    length: Joi.number().integer().min(1).max(100),
    search: Joi.string().allow(null, ""),
    filter: Joi.array()
        .items(
            Joi.object({
                key: Joi.string().required(),
                value: Joi.alternatives().try(
                    Joi.string(),
                    Joi.number(),
                    Joi.boolean(),
                ).required(),
            }),
        )
        .optional(),
    sort_col: Joi.string()
        .valid(
            "id",
            "title",
            "role",
            "version",
            "status",
            "publish_at",
            "created_at",
            "updated_at",
        )
        .default("created_at"),
    sort_dir: Joi.string()
        .valid("ASC", "DESC", "asc", "desc")
        .default("DESC"),
}).options({ abortEarly: false, stripUnknown: true });
