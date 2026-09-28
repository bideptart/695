"use strict";
/* number-purchase-otp-104-131 - the purchase step, run once a super-admin's emailed code is verified.
 *
 * NOT CONNECTED YET: the DIDWW buying script is to be supplied by the owner. Until then a verified
 * request is only QUEUED - no carrier call, no charge, no numbers created.
 *
 * To connect it, replace execute() so it buys `request.quantity` numbers of `request.did_type` in
 * `request.country` / `request.region` and returns one of:
 *   { status: "completed", result: { numbers: [...], order_id } }
 *   { status: "failed",    error: "why" }
 *   { status: "queued",    result: { note } }        (e.g. handed to a background job)
 * It is called at most once per request (the verify step is single-use). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.execute = exports.CONNECTED = void 0;
exports.CONNECTED = false;
const execute = async (request) => ({
    status: "queued",
    result: { note: "Waiting for the DIDWW purchase script.", quantity: request.quantity, country: request.country, region: request.region || null, did_type: request.did_type },
});
exports.execute = execute;
