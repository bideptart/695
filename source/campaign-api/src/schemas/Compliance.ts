import Joi from "joi";

export const complianceReportValidation = Joi.object({
    from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow("", null),
    to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow("", null),
    timezone: Joi.string().max(64).allow("", null),
    campaignId: Joi.string().allow("", null),
    abandonCapPercent: Joi.number().min(0).max(100).allow(null),
}).unknown(true);
