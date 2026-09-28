
import Joi from "joi";
import { joiRatecardUUID, joiService, joiType, joiUUID } from "./CommonValidator";
import { serve } from "swagger-ui-express";


export const callRateIncreaseDecreaseValidation = Joi.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: joiRatecardUUID,
    percentage: Joi.number()
        .positive()
        .max(100)
        .required().messages({
            "number.base": "Percentage must be a number.",
            "number.positive": "Percentage must be a positive number.",
        }),
    service: joiService,
    alpha2code: Joi.string().required(),
    is_increase: Joi.boolean().required(),
    type: joiType,//Mobile or Landline

});

export const callRateUpsertValidation = Joi.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: joiRatecardUUID,
    dialprefix: Joi.string().required().max(10).messages({
        "string.base": "Dial Prefix is a required field.",
        "string.empty": "Dial Prefix is a required field.",
        "any.required": "Dial Prefix is a required field."
    }),
    destination: Joi.string().required().max(100).messages({
        "string.base": "Destination is a required field.",
        "string.empty": "Destination is a required field.",
        "any.required": "Destination is a required field."
    }),
    rate: Joi.number().required().messages({
        "number.base": "Rate must be a number.",
        "any.required": "Rate is a required field."
    }),
    type: joiType,
    // uuid: joiUUID,
    service: joiService,
});

export const callRateListValidation = Joi.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: joiRatecardUUID,
    //SMS or CALL
    service: joiService,
    //Mobile or Landline
    // type: joiType,
    search: Joi.string().optional(),
    page: Joi.number().optional(),
    limit: Joi.number().optional(),
    filter: Joi.array()
        .items(
            Joi.object({
                key: Joi.string().required(),
                value: Joi.alternatives()
                    .try(Joi.string(), Joi.number(), Joi.boolean())
                    .required(),
            })
        )
        .optional()
        .allow(null),
});

export const ratecardInsertValidation = Joi.object().options({
    abortEarly: false
}).keys({
    name: Joi.string().required().min(3).max(100).messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field."
    }),
    service: joiService,
});

export const ratecardUpdateValidation = Joi.object().options({
    abortEarly: false
}).keys({
    uuid: joiUUID,
    service: joiService,
    name: Joi.string().required().min(3).max(100).messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field."
    }),
});





