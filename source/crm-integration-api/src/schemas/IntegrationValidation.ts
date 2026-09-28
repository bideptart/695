import Joi from "joi";

export const oauthCodeBodyValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        code: Joi.string().required().messages({
            "string.empty": "Authorization code is required",
            "any.required": "Authorization code is required",
        }),
        type: Joi.string().allow("", null).optional(),
    }).unknown(true);

export const oauthCodeQueryValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        code: Joi.string().required().messages({
            "string.empty": "Authorization code is required",
            "any.required": "Authorization code is required",
        }),
        type: Joi.string().allow("", null).optional(),
    }).unknown(true);

const mondayContactValidation = Joi.object({
    name: Joi.string().allow("", null).optional(),
    firstName: Joi.string().allow("", null).optional(),
    lastName: Joi.string().allow("", null).optional(),
    email: Joi.string().email().allow("", null).optional(),
    phone: Joi.string().allow("", null).optional(),
    company: Joi.string().allow("", null).optional(),
}).unknown(true);

export const mondayCreateContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        board_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        boardId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        board_name: Joi.string().allow("", null).optional(),
        boardName: Joi.string().allow("", null).optional(),
        group_id: Joi.string().allow("", null).optional(),
        groupId: Joi.string().allow("", null).optional(),
        data: mondayContactValidation.optional(),
        contact: mondayContactValidation.optional(),
        name: Joi.string().allow("", null).optional(),
        firstName: Joi.string().allow("", null).optional(),
        lastName: Joi.string().allow("", null).optional(),
        email: Joi.string().email().allow("", null).optional(),
        phone: Joi.string().allow("", null).optional(),
        company: Joi.string().allow("", null).optional(),
    }).unknown(true)
    .or("data", "contact", "name", "email", "phone");

export const mondayRemoveContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        item_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        itemId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        contact_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        contactId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
    })
    .unknown(true)
    .or("item_id", "itemId", "contact_id", "contactId", "id")
    .messages({
        "object.missing": "item_id (or itemId/contact_id/contactId/id) is required",
    });

export const mondayGetContactsValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        board_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        boardId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        limit: Joi.number().integer().min(1).max(500).optional(),
    })
    .unknown(true)
    .or("board_id", "boardId", "id")
    .messages({
        "object.missing": "board_id (or boardId/id) is required",
    });

export const mondaySyncContactsValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        board_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        boardId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        board_name: Joi.string().allow("", null).optional(),
        boardName: Joi.string().allow("", null).optional(),
        add: Joi.array().items(mondayContactValidation).optional(),
        add_contacts: Joi.array().items(mondayContactValidation).optional(),
        remove: Joi.array().items(
            Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.object({
                    item_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                    itemId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                    id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                }).unknown(true)
            )
        ).optional(),
        remove_contacts: Joi.array().items(
            Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.object({
                    item_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                    itemId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                    id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
                }).unknown(true)
            )
        ).optional(),
    })
    .unknown(true)
    .or("add", "add_contacts", "remove", "remove_contacts");

export const integrationRemoveContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        contact_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        contactId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        person_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        personId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        object_id: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
        objectId: Joi.alternatives().try(Joi.string(), Joi.number()).optional(),
    })
    .unknown(true)
    .or("id", "contact_id", "contactId", "person_id", "personId", "object_id", "objectId")
    .messages({
        "object.missing": "id (or contact_id/contactId/person_id/personId/object_id/objectId) is required",
    });
