import Joi from "joi";
import { ALLOWANCE_MESSAGES, isLedgerDate, LEDGER_MESSAGES, MAX_FAX_PAGES, MAX_LEDGER_LIMIT, MAX_USAGE_LINES } from "@/helpers/fax";

/* default-api adds its own fields to the body it forwards (the rate, what it
   charged, who the receiver is), so unknown keys are allowed throughout. */

const IDEMPOTENCY_KEY_MESSAGE = "The idempotency key must be 16 to 64 letters, digits, hyphens or underscores";

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/* Whatever is wrong with a field, the caller is told the one sentence that
   says what the field must be. */
const sameMessage = (message: string) => ({ "*": message });

export const faxSendValidation = Joi.object().unknown(true).keys({
    from: Joi.string().trim().required().messages({ "any.required": "From is required", "string.empty": "From is required" }),
    to: Joi.string().trim().required().messages({ "any.required": "To is required", "string.empty": "To is required" }),
    mediaUrl: Joi.string().trim().max(2048).required().messages({
        "any.required": "A fax document is required",
        "string.empty": "A fax document is required",
    }),
    /* The name of the file somebody attached. A label: cleanFileName in
       helpers/fax.ts makes it safe to keep and show, or passes it over.
       Whatever is sent - long, odd, not text at all - is cleaned or ignored,
       never refused: a name is no reason not to send a fax. */
    fileName: Joi.any().optional(),
    pageCount: Joi.number().integer().min(1).max(1000).required().messages({
        "any.required": "Page count is required",
        "number.base": "Page count must be a whole number",
        "number.min": "Page count must be at least 1",
        "number.max": "A fax cannot be more than 1000 pages",
    }),
    /* The carrier's credentials. default-api sends them in the `x-fax-carrier`
       header now, so that they are not in the body this service's request log
       writes down; one that has not changed yet still sends them here. So they
       may be left out of the body - and a send that has them in neither place
       is refused by the repository, with the sentence it always was. */
    telnyx_details: Joi.object().unknown(true).keys({
        telnyx_api_key: Joi.string().required(),
        telnyx_fax_connection_id: Joi.string().required(),
    }).optional(),
    /* One per composed fax, made by the portal. Leaving it out is allowed and
       means "send, as before"; anything else that is not a key is refused -
       quietly sending without the protection the caller asked for would be
       worse than saying so. */
    idempotency_key: Joi.string().pattern(/^[A-Za-z0-9_-]{16,64}$/).optional().messages({
        "string.base": IDEMPOTENCY_KEY_MESSAGE,
        "string.empty": IDEMPOTENCY_KEY_MESSAGE,
        "string.pattern.base": IDEMPOTENCY_KEY_MESSAGE,
    }),
    /* How many of the pages default-api claimed from the line's allowance, and
       the month it claimed them in. Checked again by sendAllowance in
       helpers/fax.ts, which is what the repository goes by. */
    allowance_pages: Joi.number().integer().min(0).max(Joi.ref("pageCount")).optional().allow(null)
        .messages(sameMessage(ALLOWANCE_MESSAGES.sendPages)),
    allowance_period: Joi.string().pattern(PERIOD).optional().allow(null).messages(sameMessage(ALLOWANCE_MESSAGES.sendPeriod)),
});

/* The allowance and usage calls. Each has one sentence per field, the same one
   checkAllowanceRequest and checkUsageRequest give: the repository checks
   again, because the body is used as it arrived and is also called without
   these schemas. */
const lineItem = Joi.alternatives().try(Joi.string().trim().pattern(/^\+?\d{5,20}$/), Joi.number().integer().positive());
const line = lineItem.required();

export const faxAllowanceClaimValidation = Joi.object().unknown(true).keys({
    line: line.messages(sameMessage(ALLOWANCE_MESSAGES.line)),
    pages: Joi.number().integer().min(1).max(MAX_FAX_PAGES).required().messages(sameMessage(ALLOWANCE_MESSAGES.pages)),
    included: Joi.number().integer().min(0).optional().allow(null).messages(sameMessage(ALLOWANCE_MESSAGES.included)),
    period: Joi.string().pattern(PERIOD).optional().allow(null).messages(sameMessage(ALLOWANCE_MESSAGES.period)),
});

export const faxAllowanceReleaseValidation = Joi.object().unknown(true).keys({
    line: line.messages(sameMessage(ALLOWANCE_MESSAGES.line)),
    pages: Joi.number().integer().min(1).max(MAX_FAX_PAGES).required().messages(sameMessage(ALLOWANCE_MESSAGES.pages)),
    period: Joi.string().pattern(PERIOD).required().messages(sameMessage(ALLOWANCE_MESSAGES.period)),
});

export const faxUsageValidation = Joi.object().unknown(true).keys({
    /* An empty list is a fair question - somebody with no fax line - and has an empty answer. */
    lines: Joi.array().items(lineItem.messages(sameMessage(ALLOWANCE_MESSAGES.lines))).max(MAX_USAGE_LINES).required()
        .messages(sameMessage(ALLOWANCE_MESSAGES.lines)),
    period: Joi.string().pattern(PERIOD).optional().allow(null).messages(sameMessage(ALLOWANCE_MESSAGES.period)),
});

/* A company's fax history. The sentences are checkLedgerRequest's, which
   checks again - and is the one that knows `from` may not come after `to`. */
const ledgerDay = (message: string) =>
    Joi.string().custom((value, helpers) => (isLedgerDate(value) ? value : helpers.error("any.invalid")))
        .optional().allow(null).messages(sameMessage(message));

export const faxLedgerValidation = Joi.object().unknown(true).keys({
    from: ledgerDay(LEDGER_MESSAGES.from),
    to: ledgerDay(LEDGER_MESSAGES.to),
    /* Left out, it asks for every fax of the company; an empty list asks for
       none. null is neither, and is refused: the wide answer is never given
       to a question that did not plainly ask for it. */
    lines: Joi.array().items(lineItem.messages(sameMessage(ALLOWANCE_MESSAGES.lines))).max(MAX_USAGE_LINES).optional()
        .messages(sameMessage(ALLOWANCE_MESSAGES.lines)),
    /* The same two choices, in the same words, as a conversation's filter. */
    direction: Joi.valid("outbound", "inbound").optional().messages({
        "any.only": "Direction must be outbound or inbound",
    }),
    status: Joi.valid("delivered", "received", "failed", "pending").optional().messages({
        "any.only": "Status must be delivered, received, failed or pending",
    }),
    page: Joi.number().integer().min(1).optional().allow(null).messages(sameMessage(LEDGER_MESSAGES.page)),
    limit: Joi.number().integer().min(1).max(MAX_LEDGER_LIMIT).optional().allow(null).messages(sameMessage(LEDGER_MESSAGES.limit)),
});

export const faxToNumberListValidation = Joi.object().unknown(true).keys({
    fromVirtualNumber: Joi.string().trim().required().messages({
        "any.required": "A fax number is required",
        "string.empty": "A fax number is required",
    }),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
});

export const faxListValidation = Joi.object().unknown(true).keys({
    filters: Joi.object().unknown(true).keys({
        faxMessageId: Joi.string().trim().pattern(/^\d{5,20}_\d{0,20}$/).required().messages({
            "any.required": "A fax conversation is required",
            "string.empty": "A fax conversation is required",
            "string.pattern.base": "That is not a fax conversation",
        }),
        /* The same words as historyFilter in helpers/fax.ts, which checks
           again: the repository is also called without this schema. */
        direction: Joi.valid("outbound", "inbound").optional().messages({
            "any.only": "Direction must be outbound or inbound",
        }),
        status: Joi.valid("delivered", "received", "failed", "pending").optional().messages({
            "any.only": "Status must be delivered, received, failed or pending",
        }),
    }).required().messages({ "any.required": "A fax conversation is required" }),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
    /* Strict: the body is used as it arrived, and "true" in quotes would pass a
       lenient check here and then not be the boolean the repository looks for. */
    peek: Joi.boolean().strict().optional().messages({ "boolean.base": "Peek must be true or false" }),
});
