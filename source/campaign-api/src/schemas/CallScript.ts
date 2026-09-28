import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();
const dialMethodFilterValues = ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'QUEUE'];

export const addCallScriptValidation = Joi.object({
  name: Joi.string().empty().required().trim(true).messages({
    "string.base": "Name is required",
    "string.empty": "Name is required",
    "any.required": "Name is required",
  }),
  script: Joi.array()
    .items(
      Joi.object().required()
    )
    .min(1)
    .required()
    .messages({
      "array.base": "Call Script data format is invalid",
      "array.min": "Call Script content cannot be empty",
      "any.required": "Call Script content is required",
    }),

  dialMethod: Joi.string()
    .valid('PREDICTIVE', 'PROGRESSIVE', 'PREVIEW','QUEUE','CLIENT')
    .required()
    .messages({
      'any.only': 'dialMethod must be PREVIEW, PROGRESSIVE ,PREDICTIVE or CLIENT',
      'any.required': 'dialMethod is required',
    }),
  uuid: Joi.string().allow(null, ""),
  client_uuid: Joi.string().trim().optional().allow(null, ""),
  userDetail: userDetailSchema
});

export const callScriptUuidValidation = Joi.object().options({ abortEarly: false }).keys({
  uuid: Joi.string().empty().required().trim(true).messages({
    'string.base': 'Call Script uuid is required.',
    "string.empty": 'Call Script uuid is required',
    "any.required": 'Call Script uuid is required',
  }),
  userDetail: userDetailSchema
});

const allowedFields = ['name', 'dialMethod'];
const strictFilters = Joi.array().items(
  Joi.object({
    key: Joi.string().valid(...allowedFields).required(),
    value: Joi.when('key', {
      is: 'dialMethod',
      then: Joi.alternatives().try(
        Joi.string().valid(...dialMethodFilterValues),
        Joi.array().items(Joi.string().valid(...dialMethodFilterValues)).min(1)
      ).required(),
      otherwise: Joi.alternatives().try(
        Joi.string(),
        Joi.number(),
        Joi.boolean()
      ).required()
    })
  })
);

export const CallScriptPaginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(200).default(25),
  search: Joi.string().allow('').trim().optional(),
  client_uuid: Joi.string().allow('').trim().optional(),
  sort: Joi.object({
    key: Joi.string().required(),
    desc: Joi.boolean().required()
  }).optional(),

  // Strict filters validation
  filters: strictFilters,
  userDetail: userDetailSchema
}).unknown(false);

export const callScriptByIdValidation = Joi.object().options({ abortEarly: false }).keys({
  scriptId: Joi.string().hex().length(24).required(),
  userDetail: userDetailSchema
}).unknown(false);

