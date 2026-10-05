"use strict";
/* A fax number at the carrier: finding it, and giving it back - BY ITS NUMBER.
 *
 * Telnyx knows a number by an id of its own (a long run of digits). A number
 * ORDER answers with other ids - the order's, and each order line's, both
 * uuids - and it was an order line's id that was kept on the row as `did_id`.
 * `phoneNumbers.delete(id)` wants the number's own: by the order line's it
 * fails, and a failure read as "it is already gone" would archive a number
 * Telnyx still holds and bills for.
 *
 * So nothing here trusts an id it was handed. It asks the carrier for the
 * number, takes the id from that answer, and releases by it:
 *
 *    listed        release it by the id the carrier just gave
 *    not listed    the carrier answered and the number is not on the account:
 *                  the ONLY thing that means "already released"
 *    anything else (no key, no answer, an answer that cannot be read) is
 *                  thrown. The caller keeps the row and says so.
 *
 * services/TelnyxService.releaseFaxDidNumber is left as it is - the payment
 * controller's rollback calls it - and this stands beside it.
 *
 * Installed as dist/helpers/faxCarrier.js by
 * server/services-104/apply-fax-settlement.sh. The decisions with no network
 * in them are in ./faxSettlement (e164, listedNumber) and tested there; this
 * file is exercised by the patched-dist tests with a stand-in for the carrier's
 * library.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const faxSettlement = require("./faxSettlement");

/* How long a number just ordered is waited for before it is recorded without
   its id: it can take a moment to appear on the account. Patience, not a
   price - and a release finds the number by itself anyway. */
exports.settings = { attempts: 5, delayMs: 1000 };

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function clientFor(companyUuid) {
    const details = await require("./CommonHelper").default.getTelnyxDetails(companyUuid);
    const apiKey = String((details && details.telnyx_api_key) || "").trim();
    if (!apiKey) throw new Error("no Telnyx key is stored for this company, so Telnyx was not asked");
    const library = require("telnyx");
    return new (library.default || library)({ apiKey });
}

async function find(client, didNumber) {
    const number = faxSettlement.e164(didNumber);
    if (!number) throw new Error("there is no number to look up");
    return faxSettlement.listedNumber(await client.phoneNumbers.list({ filter: { phone_number: number } }), number);
}

/** `{ listed: true, id, status, connectionId }` or `{ listed: false }` for a
    number on this company's carrier account. Throws when it cannot be found
    out. */
async function findNumber(didNumber, companyUuid) {
    return find(await clientFor(companyUuid), didNumber);
}
exports.findNumber = findNumber;

/** Releases a number by the carrier's own id for it - one `findNumber` gave. */
async function deleteNumber(carrierId, companyUuid) {
    const id = String(carrierId === null || carrierId === undefined ? "" : carrierId).trim();
    if (!id) throw new Error("there is no carrier id to release by");
    await (await clientFor(companyUuid)).phoneNumbers.delete(id);
}
exports.deleteNumber = deleteNumber;

/** Finds the number and gives it back, in one go.
 *
 *    { released: true, id }           it was on the account and has been released
 *    { released: false, listed: false }   the carrier does not list it: there
 *                                     was nothing to give back
 *
 *  Throws when the carrier could not be asked or would not release it. */
async function releaseNumber(didNumber, companyUuid) {
    const client = await clientFor(companyUuid);
    const held = await find(client, didNumber);
    if (!held.listed) return { released: false, listed: false };
    await client.phoneNumbers.delete(held.id);
    return { released: true, id: held.id };
}
exports.releaseNumber = releaseNumber;

/** A number that has just been ordered: waits, a few short tries, for the
 *  carrier to list it.
 *
 *    { listed: true, id, ... }     it is there, and this is its id
 *    { listed: false, error }      not after every try. `error` is the last
 *                                  thing that went wrong asking, if anything
 *                                  did - otherwise the carrier simply does not
 *                                  list it yet
 *
 *  It does not throw: the caller has an order in hand either way, and must
 *  decide what to do with a number it cannot see. */
async function waitForNumber(didNumber, companyUuid, options = {}) {
    const attempts = Math.max(1, Number(options.attempts === undefined ? exports.settings.attempts : options.attempts) || 1);
    const delayMs = Math.max(0, Number(options.delayMs === undefined ? exports.settings.delayMs : options.delayMs) || 0);
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            const held = await findNumber(didNumber, companyUuid);
            if (held.listed) return held;
            lastError = null;
        }
        catch (error) {
            lastError = error;
        }
        if (attempt < attempts && delayMs > 0) await pause(delayMs);
    }
    return { listed: false, error: lastError };
}
exports.waitForNumber = waitForNumber;
