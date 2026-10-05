import { Schema, model } from "mongoose";

/**
 * How many of a fax line's included pages have been taken in one calendar
 * month (UTC). One document per company, line and month.
 *
 * The `_id` IS those three (allowanceKey in helpers/fax.ts), for the reason the
 * send claim's is its pair: the `_id` index is made by MongoDB with the
 * collection, so "one count per line per month" never waits for an index that
 * mongoose builds in the background, and never depends on one that failed to
 * build. Nothing here has any other index; every read is by `_id`.
 *
 * Only the count is kept. How many pages a line includes is a setting on the
 * fax licence, which default-api owns and states on every claim.
 *
 * A month's documents are simply left behind when the month is over: one small
 * document per line per month, and last month's is what a bill is checked
 * against.
 */
const faxAllowanceSchema = new Schema(
    {
        /* `<company uuid>:<line digits>:<YYYY-MM>` */
        _id: { type: String, required: true },
        companyId: { type: String, required: true },
        /* The line's number, digits only. */
        line: { type: String, required: true },
        period: { type: String, required: true },
        /* Free pages taken and not given back. Never below 0, and never moved
           above what the claim that moved it said the line includes. */
        used: { type: Number, default: 0 },
        updatedAt: { type: Date, default: null },
    },
    { versionKey: false },
);

export const FaxAllowanceModel = model("fax_allowance", faxAllowanceSchema);
