"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.returnToInventory = exports.claimFromInventory = void 0;
/* Taking a number off our own shelf, for the purchase paths.
 *
 * A number we already own is not in the carrier's available list any more, so
 * the ordinary buy path - findDID, then place an order - answers 404 for it.
 * Both purchase flows therefore ask here first: if the thing the customer
 * picked is one of ours, it is claimed and no carrier call happens at all.
 *
 * Kept separate from DidInventoryController so the HTTP layer and the purchase
 * flows share one definition of "claimed", rather than two that can drift.
 *
 * Ported into source on 14 Sep 2026 from the running build
 * (dist/helpers/didInventory.js on 104), which had no TypeScript behind it.
 */
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
/* Accepts whatever the screens send: a bare number, a +-prefixed one, or the
   uuid of the inventory row. The carrier's own ids are 36-character uuids with
   dashes and will simply not match, which is what makes this safe to call on
   every purchase. */
const asCandidate = (value) => String(value == null ? "" : value).trim();
/**
 * Claim a number from stock.
 *
 * Returns the row when this call is the one that sold it, or when the same
 * company already owns it (a retried payment callback must not error). Returns
 * null when the id is not ours - the caller then carries on to the carrier
 * exactly as before.
 *
 * Success is judged on affected rows, never by re-reading the status: a row
 * sold an hour ago also reads 'sold', and trusting that would let two customers
 * be charged for one number.
 */
const claimFromInventory = (idOrNumber, companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const candidate = asCandidate(idOrNumber);
    if (!candidate)
        return null;
    const digits = candidate.replace(/[^0-9]/g, "");
    if (!digits || digits.length < 8)
        return null;
    try {
        const [, affected] = yield database_1.sequelize.query(`UPDATE did_inventory
                SET status = 'sold', company_uuid = :company, sold_at = NOW(),
                    held_until = NULL, held_by = NULL
              WHERE did_number = :number AND status IN ('free', 'held')`, { replacements: { number: digits, company: companyUuid || null }, type: sequelize_1.QueryTypes.UPDATE });
        const rows = yield database_1.sequelize.query(`SELECT uuid, did_number, country_iso, region_name, did_type, area_code, area_name,
                    setup_cost, monthly_cost, didww_did_id, status, company_uuid
               FROM did_inventory WHERE did_number = :number LIMIT 1`, { replacements: { number: digits }, type: sequelize_1.QueryTypes.SELECT });
        const row = rows[0];
        if (!row)
            return null;
        /*MCM_NUMBERS_ROUND3_V1*/
        /* The row says whether THIS call is the one that sold it (the count of
           rows it changed). The answer below - "this company already owns
           it" - is a row that read `sold` before the call began, and must
           never be mistaken for one, by whoever puts a claim back. */
        if (Number(affected) > 0)
            return Object.assign(row, { taken_now: true });
        /* Not changed by us. Only treat it as ours if this company already owns
           it; anything else belongs to somebody else and must not be handed
           over a second time. */
        if (row.status === "sold" && companyUuid && row.company_uuid === companyUuid)
            return row;
        /* It is one of our numbers but no longer available. Say so distinctly:
           falling through to the carrier would 404 and report a confusing
           "unable to process" instead of "pick another number". */
        const taken = new Error("That number has just been taken. Please choose another.");
        taken.inventoryConflict = true;
        throw taken;
    }
    catch (error) {
        if (error && error.inventoryConflict)
            throw error;
        /* A database problem here must not take number-buying down with it -
           fall through and let the carrier path run as it always did. */
        console.error("[did-inventory] claim failed, falling back to the carrier:", error && error.message);
        return null;
    }
});
exports.claimFromInventory = claimFromInventory;
/** Put a number back, for a purchase that failed after the claim. */
/*MCM_NUMBERS_ROUND3_V1*/
/* PUT BACK ONLY WHAT THIS ORDER TOOK. This set the stock row of the number
   back to on-sale by the number alone, wherever the row read `sold` - which
   is also what the row of a number its company bought long ago reads. An
   order that named a stock number the company already had, beside a carrier
   number, put the customer's live number back on sale. `taken` says whose
   order it was and whether the claim itself took the number; a number that
   any number row holds - on an account, or released - is left where it is
   (helpers/numbersRound3Store: putBackOnShelf). Called with no `taken`, it
   puts nothing back. */
const returnToInventory = (didNumber, taken) => __awaiter(void 0, void 0, void 0, function* () {
    const digits = String(didNumber || "").replace(/[^0-9]/g, "");
    if (!digits)
        return;
    try {
        yield require("./numbersRound3Store").putBackOnShelf(digits, taken);
    }
    catch (error) {
        console.error("[did-inventory] could not return number to stock:", error && error.message);
    }
});
exports.returnToInventory = returnToInventory;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
