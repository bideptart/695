"use strict";
/* A plan's id is a KEY, not a GUID.
 *
 * Three plans - Starter, Professional and Ultimate, the three most companies
 * are on - were seeded with ids that have the shape of a GUID and are not one
 * (they contain letters past "f"). Every place that stores or looks a plan up
 * takes the id as text, and has always worked with them. Three validators did
 * not: they asked for a GUID, and so a company could not be moved to one of
 * those plans in the back office, nor an add-on be set for one.
 *
 * The id cannot be changed in the database - companies, bills, role trees,
 * add-on settings and requests all carry it. So the rule is what the id is: a
 * key. The LOOKUP that follows decides whether there is such a plan.
 *
 *   a plan id    text; once trimmed, 1 to 64 characters, each a letter, a
 *                digit, "_" or "-"
 *
 * Anything else - a list, an object, a number, nothing, something longer, a
 * quote, a space inside it - is not a plan id, and is refused by the validator
 * as it always was (422, the field named).
 *
 * Installed as dist/helpers/planId.js by server/services-104/
 * apply-plan-id-fix.sh; tested by plan-id-fix/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const MAX = 64;
const SHAPE = /^[A-Za-z0-9_-]+$/;
exports.MAX_LENGTH = MAX;

/* What a value that is text, and is not a plan id, is answered. The field's
   own name stands where Joi puts it. */
exports.NOT_A_PLAN_ID = "{{#label}} is not a valid plan id";

/** Is this value a plan id? (Trimmed first, as the rule below trims.) */
function isPlanId(value) {
    if (typeof value !== "string") return false;
    const text = value.trim();
    return text.length >= 1 && text.length <= MAX && SHAPE.test(text);
}
exports.isPlanId = isPlanId;

/** The rule, for a Joi schema: `rule(joi).required()` where a GUID was asked
 *  for. `joi` is the caller's own Joi. What is not text is refused in Joi's
 *  own words, as before ('"plan_uuid" must be a string'); text that is not a
 *  plan id is refused as NOT_A_PLAN_ID. The value handed on is trimmed. */
function rule(joi) {
    return joi.string().trim().max(MAX).pattern(SHAPE).messages({
        "string.pattern.base": exports.NOT_A_PLAN_ID,
        "string.max": exports.NOT_A_PLAN_ID,
    });
}
exports.rule = rule;
