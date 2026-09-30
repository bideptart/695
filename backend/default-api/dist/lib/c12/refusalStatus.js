"use strict";
/* Which HTTP code a C12 refusal gets.
 *
 * BaseController.sendError defaults to 422 for everything, which is right for
 * "what you typed is not allowed" and wrong for "somebody else already has
 * it". The screens need to tell those two apart: a 422 belongs under the
 * field, a 409 belongs beside the thing that is already there, usually with
 * the holder's name and a way to go and look at them.
 *
 * 409 CONFLICT means the request is well-formed and the world is in the way.
 * Retyping will not help; something has to give first - somebody has to give
 * up an extension, a successor has to be chosen, a loop has to be broken.
 *
 * 422 means the value itself is not allowed, and the fix is in the field.
 *
 * Anything not listed is 422, because a code this file has not been told
 * about is more likely to be a validation than a collision.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.statusForC12Refusal = exports.C12_CONFLICT_CODES = void 0;
/** Refusal codes where the world, not the value, is the problem. */
exports.C12_CONFLICT_CODES = [
    "IN_USE", // an extension somebody else holds
    "CYCLE", // a reporting line that would close a loop
    "NO_SUCCESSOR", // the default office, with nowhere for it to go
    "LAST_OFFICE", // the only office there is
    "IS_DEFAULT", // the default office, being cleared rather than handed over
    "ALREADY_DEFAULT", // it is already the default
    "OVERLAP", // two offices' extension ranges touching
    "NO_LICENCES", // every contact-centre seat is taken
];
const statusForC12Refusal = (code) => exports.C12_CONFLICT_CODES.includes(String(code !== null && code !== void 0 ? code : "")) ? 409 : 422;
exports.statusForC12Refusal = statusForC12Refusal;
