import Joi from "joi";

export const deleteSmsHistory = Joi.object().options({ abortEarly: false }).keys({
    chat_ids: Joi.array().empty().required().messages({
        'array.base': 'Chat ID should be a type of array',
        'array.empty': 'Chat ID is required',
        'any.required': 'Chat ID is required',
    }),
});
