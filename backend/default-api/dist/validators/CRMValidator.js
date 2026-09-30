"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCallLogs = void 0;
const joi_1 = __importDefault(require("joi"));
exports.createCallLogs = joi_1.default.object({
    callData: joi_1.default.object({
        id: joi_1.default.number().integer().required(),
        xml_cdr_uuid: joi_1.default.string().uuid().required(),
        sipcall_id: joi_1.default.string().required(),
        accountcode: joi_1.default.string().uuid().required(),
        contact_uuid: joi_1.default.string().allow('', null),
        contact_name: joi_1.default.string().allow('', null),
        domain_name: joi_1.default.string().required(),
        recording_file: joi_1.default.string().allow('', null),
        extension: joi_1.default.string().allow('', null),
        is_voicemail: joi_1.default.boolean().required(),
        did_name: joi_1.default.string().allow('', null),
        billsec: joi_1.default.string()
            .pattern(/^\d{2}:\d{2}:\d{2}$/)
            .required()
            .messages({
            'string.pattern.base': 'billsec must be in HH:MM:SS format',
        }),
        billsectotal: joi_1.default.number().integer().min(0).required(),
        start_stamp: joi_1.default.date().iso().required(),
        caller_id_number: joi_1.default.string().required().messages({
            'string.empty': 'caller_id_number is required',
        }),
        caller_id_name: joi_1.default.string().allow('', null),
        caller_destination: joi_1.default.string().allow('', null),
        destination_number: joi_1.default.string()
            .pattern(/^\+?[1-9]\d{6,14}$/)
            .required()
            .messages({
            'string.pattern.base': 'destination_number must be a valid E.164 phone number',
        }),
        forward_type: joi_1.default.string()
            .valid('PHONE', 'EXTENSION', 'VOICEMAIL')
            .required(),
        forward_value: joi_1.default.string().allow('', null),
        forward_name: joi_1.default.string().allow('', null),
        bridge_uuid: joi_1.default.string().uuid().required(),
        charge: joi_1.default.number().precision(2).min(0).required(),
        direction: joi_1.default.string()
            .valid('Inbound', 'Outbound')
            .required(),
        status: joi_1.default.string()
            //  .valid('ANSWERED', 'NO_ANSWER', 'TRANSFER', 'BUSY', 'FAILED')//'connected', 'no_answer', 'busy', 'left_message', 'wrong_number'
            .required(),
        transcript_file: joi_1.default.string().allow(null),
        members: joi_1.default.string().allow('', null),
        digits_dialed: joi_1.default.string().required(),
        seen_at: joi_1.default.date().allow(null),
        count: joi_1.default.number().integer().min(0).required(),
        via_did: joi_1.default.string()
            .pattern(/^\+?[1-9]\d{6,14}$/)
            .required(),
        start_stamp_format: joi_1.default.string()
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
