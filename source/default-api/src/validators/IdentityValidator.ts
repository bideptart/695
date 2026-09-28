import Identity from "@/models/Identity/IdentityModel";
import Joi from "joi";

export const identityCreateValidation = Joi.object({
    type: Joi.string().required().messages({
        "any.required": "The type field is required."
    }),

    firstname: Joi.string().required().messages({
        "any.required": "The firstname field is required."
    }),

    lastname: Joi.string().required().messages({
        "any.required": "The lastname field is required."
    }),

    email: Joi.string().required().messages({
        "any.required": "The email field is required."
    }),

    prefix: Joi.string().required().messages({
        "any.required": "The prefix field is required."
    }),

    phone: Joi.string().required().messages({
        "any.required": "The phone field is required."
    }),

    country: Joi.string().required().messages({
        "any.required": "The country field is required."
    }),

    tax_id: Joi.string().required().messages({
        "any.required": "The tax_id field is required."
    }),

    id_number: Joi.string().required().messages({
        "any.required": "The id_number field is required."
    }),

    birth_place: Joi.string().required().messages({
        "any.required": "The birth_place field is required."
    }),

    birth_date: Joi.string().required().messages({
        "any.required": "The birth_date field is required."
    }),

    description: Joi.string().required().messages({
        "any.required": "The description field is required."
    }),

    // -----------------------------
    // 👇 Conditional Business Fields
    // -----------------------------
    company_name: Joi.string()
        .allow("", null)                // allow empty when not required
        .when("type", {
            is: "business",
            then: Joi.string().required().messages({
                "any.required": "company_name is required when type is business."
            })
        }),

    website: Joi.string()
        .allow("", null)
        .when("type", {
            is: "business",
            then: Joi.string().required().messages({
                "any.required": "website is required when type is business."
            })
        }),

    vat_number: Joi.string()
        .allow("", null)
        .when("type", {
            is: "business",
            then: Joi.string().required().messages({
                "any.required": "vat_number is required when type is business."
            })
        }),

    company_registration_number: Joi.string()
        .allow("", null)
        .when("type", {
            is: "business",
            then: Joi.string().required().messages({
                "any.required": "company_registration_number is required when type is business."
            })
        })
}).unknown(true);      // 👈 allow any extra fields;


export const identityAddressAddValidation = Joi.object({
    identity_id: Joi.string()
        .required()
        .external(async (value) => {
            const result = await Identity.findOne({
                where: { identity_id: value }
            });

            if (!result) {
                throw new Error("The selected identity_id does not exist.");
            }

            // return internal numeric ID (same as customSanitizer)
            return result.identity_id;
        })
        .messages({
            "any.required": "The identity_id field is required."
        }),

    country: Joi.string()
        .required()
        .messages({
            "any.required": "The country field is required."
        }),

    state: Joi.string()
        .required()
        .messages({
            "any.required": "The state field is required."
        }),

    city: Joi.string()
        .required()
        .messages({
            "any.required": "The city field is required."
        }),

    zipcode: Joi.string()
        .required()
        .messages({
            "any.required": "The zipcode field is required."
        }),

    address: Joi.string()
        .required()
        .messages({
            "any.required": "The address field is required."
        }),

    description: Joi.string()
        .required()
        .messages({
            "any.required": "The description field is required."
        })
});


