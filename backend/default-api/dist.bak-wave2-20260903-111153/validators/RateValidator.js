"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ratecardUpdateValidation = exports.ratecardInsertValidation = exports.callRateListValidation = exports.callRateUpsertValidation = exports.callRateIncreaseDecreaseValidation = void 0;
const joi_1 = __importDefault(require("joi"));
const CommonValidator_1 = require("./CommonValidator");
exports.callRateIncreaseDecreaseValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: CommonValidator_1.joiRatecardUUID,
    percentage: joi_1.default.number()
        .positive()
        .max(100)
        .required().messages({
        "number.base": "Percentage must be a number.",
        "number.positive": "Percentage must be a positive number.",
    }),
    service: CommonValidator_1.joiService,
    alpha2code: joi_1.default.string().required(),
    is_increase: joi_1.default.boolean().required(),
    type: CommonValidator_1.joiType, //Mobile or Landline
});
exports.callRateUpsertValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: CommonValidator_1.joiRatecardUUID,
    dialprefix: joi_1.default.string().required().max(10).messages({
        "string.base": "Dial Prefix is a required field.",
        "string.empty": "Dial Prefix is a required field.",
        "any.required": "Dial Prefix is a required field."
    }),
    destination: joi_1.default.string().required().max(100).messages({
        "string.base": "Destination is a required field.",
        "string.empty": "Destination is a required field.",
        "any.required": "Destination is a required field."
    }),
    rate: joi_1.default.number().required().messages({
        "number.base": "Rate must be a number.",
        "any.required": "Rate is a required field."
    }),
    type: CommonValidator_1.joiType,
    // uuid: joiUUID,
    service: CommonValidator_1.joiService,
});
exports.callRateListValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    ratecard_uuid: CommonValidator_1.joiRatecardUUID,
    //SMS or CALL
    service: CommonValidator_1.joiService,
    //Mobile or Landline
    // type: joiType,
    search: joi_1.default.string().optional(),
    page: joi_1.default.number().optional(),
    limit: joi_1.default.number().optional(),
    filter: joi_1.default.array()
        .items(joi_1.default.object({
        key: joi_1.default.string().required(),
        value: joi_1.default.alternatives()
            .try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean())
            .required(),
    }))
        .optional()
        .allow(null),
});
exports.ratecardInsertValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    name: joi_1.default.string().required().min(3).max(100).messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field."
    }),
    service: CommonValidator_1.joiService,
});
exports.ratecardUpdateValidation = joi_1.default.object().options({
    abortEarly: false
}).keys({
    uuid: CommonValidator_1.joiUUID,
    service: CommonValidator_1.joiService,
    name: joi_1.default.string().required().min(3).max(100).messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field."
    }),
});
