import Joi from "joi";

const salesforceType = "SALESFORCE";

const contactPayloadSchema = Joi.object({
    FirstName: Joi.string().allow("", null),
    firstName: Joi.string().allow("", null),
    LastName: Joi.string().allow("", null),
    lastName: Joi.string().allow("", null),
    Email: Joi.string().email().allow("", null),
    email: Joi.string().email().allow("", null),
    Phone: Joi.string().allow("", null),
    phone: Joi.string().allow("", null),
    Title: Joi.string().allow("", null),
    title: Joi.string().allow("", null),
    Department: Joi.string().allow("", null),
    department: Joi.string().allow("", null),
    AccountId: Joi.string().allow("", null),
    accountId: Joi.string().allow("", null),
    MailingStreet: Joi.string().allow("", null),
    mailingStreet: Joi.string().allow("", null),
    MailingCity: Joi.string().allow("", null),
    mailingCity: Joi.string().allow("", null),
    MailingState: Joi.string().allow("", null),
    mailingState: Joi.string().allow("", null),
    MailingPostalCode: Joi.string().allow("", null),
    mailingPostalCode: Joi.string().allow("", null),
    MailingCountry: Joi.string().allow("", null),
    mailingCountry: Joi.string().allow("", null),
    Description: Joi.string().allow("", null),
    description: Joi.string().allow("", null),
}).custom((value, helpers) => {
    if (!value.LastName && !value.lastName) {
        return helpers.error("any.custom", {
            message: "LastName or lastName is required",
        });
    }
    return value;
}, "LastName validator").messages({
    "any.custom": "{{#message}}",
}).unknown(true);

export const salesforceAuthValidation = Joi.object().options({ abortEarly: false }).keys({
    type: Joi.string()
        .uppercase()
        .valid(salesforceType)
        .optional(),
    state: Joi.string().allow("", null).optional(),
    scope: Joi.string().allow("", null).optional(),
    prompt: Joi.string().allow("", null).optional(),
}).unknown(true);

export const salesforceTokenValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        code: Joi.string().required().messages({
            "string.empty": "Authorization code is required",
            "any.required": "Authorization code is required",
        }),
        type: Joi.string()
            .uppercase()
            .valid(salesforceType)
            .optional(),
    })
    .unknown(true);

export const salesforceCallbackValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        code: Joi.string().required().messages({
            "string.empty": "Authorization code is required",
            "any.required": "Authorization code is required",
        }),
        type: Joi.string().allow("", null).optional(),
    })
    .unknown(true);

export const salesforceCreateContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        data: contactPayloadSchema.required(),
    }).unknown(true);

export const salesforceSearchContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        id: Joi.string().optional(),
        email: Joi.string().email().optional(),
        phone: Joi.string().optional(),
        lastName: Joi.string().optional(),
        limit: Joi.number().integer().min(1).max(200).optional(),
    })
    .custom((value, helpers) => {
        if (!value.id && !value.email && !value.phone && !value.lastName) {
            return helpers.error("any.custom", {
                message: "Provide at least one of id, email, phone, or lastName",
            });
        }
        return value;
    }, "search validator")
    .messages({
        "any.custom": "{{#message}}",
    })
    .unknown(true);

export const salesforceGetContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        id: Joi.string().optional(),
        contact_id: Joi.string().optional(),
        contactId: Joi.string().optional(),
    })
    .or("id", "contact_id", "contactId")
    .messages({
        "object.missing": "id (or contact_id/contactId) is required",
    })
    .unknown(true);

export const salesforceListContactsValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        limit: Joi.number().integer().min(1).max(200).optional(),
        nextRecordsUrl: Joi.string().optional(),
        next_records_url: Joi.string().optional(),
        email: Joi.string().email().optional(),
        phone: Joi.string().optional(),
        firstName: Joi.string().optional(),
        lastName: Joi.string().optional(),
    })
    .unknown(true);

export const salesforceRemoveContactValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        id: Joi.string().optional(),
        contact_id: Joi.string().optional(),
        contactId: Joi.string().optional(),
    })
    .or("id", "contact_id", "contactId")
    .messages({
        "object.missing": "id (or contact_id/contactId) is required",
    })
    .unknown(true);

export const salesforceDisconnectValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        type: Joi.string()
            .uppercase()
            .valid(salesforceType)
            .optional(),
    })
    .unknown(true);
