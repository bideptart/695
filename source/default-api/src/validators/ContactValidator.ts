import Joi from "joi";

export const userPhoneInfo = Joi.object({
  ext: Joi.string().optional().allow('').messages({
    'string.base': 'Ext must be a string'
  }),

  phone: Joi.string().optional().allow('').messages({
    'string.base': 'Phone must be a string'
  })
});
