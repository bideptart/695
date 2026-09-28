
import Joi from "joi";
import { joiRatecardUUID, joiService, joiType, joiUUID } from "./CommonValidator";
import { serve } from "swagger-ui-express";


export const createCallLogs = Joi.object({
    callData: Joi.object({
        id: Joi.number().integer().required(),
        xml_cdr_uuid: Joi.string().uuid().required(),
        sipcall_id: Joi.string().required(),
        accountcode: Joi.string().uuid().required(),
        contact_uuid: Joi.string().allow('', null),
        contact_name: Joi.string().allow('', null),
        domain_name: Joi.string().required(),
        recording_file: Joi.string().allow('', null),
        extension: Joi.string().allow('', null),
        is_voicemail: Joi.boolean().required(),
        did_name: Joi.string().allow('', null),
        billsec: Joi.string()
            .pattern(/^\d{2}:\d{2}:\d{2}$/)
            .required()
            .messages({
                'string.pattern.base': 'billsec must be in HH:MM:SS format',
            }),

        billsectotal: Joi.number().integer().min(0).required(),
        start_stamp: Joi.date().iso().required(),
        caller_id_number: Joi.string().required().messages({
            'string.empty': 'caller_id_number is required',
        }),
        caller_id_name: Joi.string().allow('', null),
        caller_destination: Joi.string().allow('', null),

        destination_number: Joi.string()
            .pattern(/^\+?[1-9]\d{6,14}$/)
            .required()
            .messages({
                'string.pattern.base': 'destination_number must be a valid E.164 phone number',
            }),

        forward_type: Joi.string()
            .valid('PHONE', 'EXTENSION', 'VOICEMAIL')
            .required(),

        forward_value: Joi.string().allow('', null),
        forward_name: Joi.string().allow('', null),
        bridge_uuid: Joi.string().uuid().required(),
        charge: Joi.number().precision(2).min(0).required(),

        direction: Joi.string()
            .valid('Inbound', 'Outbound')
            .required(),

        status: Joi.string()
            //  .valid('ANSWERED', 'NO_ANSWER', 'TRANSFER', 'BUSY', 'FAILED')//'connected', 'no_answer', 'busy', 'left_message', 'wrong_number'
            .required(),

        transcript_file: Joi.string().allow(null),
        members: Joi.string().allow('', null),
        digits_dialed: Joi.string().required(),
        seen_at: Joi.date().allow(null),
        count: Joi.number().integer().min(0).required(),
        via_did: Joi.string()
            .pattern(/^\+?[1-9]\d{6,14}$/)
            .required(),

        start_stamp_format: Joi.string()
            .pattern(/^\d{4}-\d{2}-\d{2}$/)
            .required()
            .messages({
                'string.pattern.base': 'start_stamp_format must be YYYY-MM-DD',
            }),
    })
        .required()
        .messages({
            'any.required': 'callData is a required field.',
            'object.base': 'callData must be an object.',
        })
        .unknown(false), // ❌ block extra fields

})
    .options({
        abortEarly: false,
    });





