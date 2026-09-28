import Joi from "joi";

const roleValidator = Joi.object({
    name: Joi.string().required().custom((value, helpers) => {
        const restricted = ['manager', 'admin', 'member'];
        if (restricted.includes(value.toLowerCase())) {
            return helpers.message({ custom: '"{#label}" cannot be one of the restricted values (case-insensitive)' });
        }
        return value; // Validation passed
    }),
    description: Joi.string().required(),
    permission: Joi.string().required()
});

export default roleValidator;

