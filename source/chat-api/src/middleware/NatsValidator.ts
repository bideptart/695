import Joi from "joi";

export const NatsValidator = async (schema: Joi.ObjectSchema, payload: any) => {
    try {
        const value = await schema.validateAsync(payload, {
            abortEarly: false,
            allowUnknown: false,
            convert: false,
        });
        return { value };
    } catch (error: any) {
        const formattedErrors = error.details.map((detail: any) => {
            if (detail.type === "object.unknown") {
                return `Unknown key ${detail.context?.key} is not allowed`;
            }
            return detail.message;
        });

        const errors = error.details
            ? formattedErrors[0]
            : error?.message?.replace(/\s?\(.*\)/g, "");

        return { error: errors };
    }
};
