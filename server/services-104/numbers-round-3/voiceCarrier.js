"use strict";
/* A voice number at the carrier: finding it, and giving it back - BY ITS NUMBER.
 *
 * The voice carrier is DIDWW's own v3 API (DID_WW_URL). What default-api
 * called to give a number back when its 30 days were up was
 * `POST {DID_WW_URL}release`, which is not a resource of that API: the call
 * could only fail, so a released voice number was never given back and its row
 * was kept and retried for ever. The carrier's own way is the one the Release
 * button used to take at once (helpers/didHelper: find the number in the
 * carrier's list, then mark that DID `terminated`); this is that, with the
 * answers read carefully:
 *
 *    listed, not terminated   terminate it by the id the carrier just gave
 *    listed, terminated       the carrier has already been told: nothing to do
 *    not listed               the carrier answered and the number is not on
 *                             the account: the ONLY thing that means "it is
 *                             gone"
 *    anything else            (no address, no answer, an answer that cannot be
 *                             read) is thrown. The caller keeps the row.
 *
 * Reading the list is what Undo asks too, before it brings a number back.
 *
 * WHAT HAS NOT BEEN PROVED AGAINST THE CARRIER: `terminateNumber`. The lookup
 * was run against the real account while this was written (a read); the
 * termination is the request body helpers/didHelper.releaseDidNumber has
 * always sent, and could not be tried without giving a real number up.
 *
 * The carrier's key is in the headers helpers/didHelper builds (WW_HEADER). It
 * is never logged here: an error from the HTTP library carries the request it
 * made, headers and all, so only its status and the carrier's own sentence are
 * ever read from one (helpers/numbersRound3).
 *
 * Installed as dist/helpers/voiceCarrier.js by
 * server/services-104/apply-numbers-round-3.sh; exercised by
 * numbers-round-3/test/ with a stand-in for the HTTP library.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const numbersRound3 = require("./numbersRound3");

/* How long the carrier is waited for. Patience, not a price. */
exports.settings = { timeoutMs: 15000 };

const base = () => String(require("../config/wwConfig").DID_WW_URL || "").trim();
const headers = () => require("./didHelper").WW_HEADER;
const http = () => { const library = require("axios"); return library.default || library; };

/** `{ listed: true, id, terminated, expiresAt }` or `{ listed: false }` for a
    number on the voice carrier's account. Throws when it cannot be found out. */
async function findNumber(didNumber) {
    const digits = numbersRound3.digitsOf(didNumber);
    if (!digits) throw new Error("there is no number to look up");
    if (!base()) throw new Error("the voice carrier's address is not set, so it was not asked");
    const response = await http().get(`${base()}dids`, { headers: headers(), params: { "filter[number]": digits }, timeout: exports.settings.timeoutMs });
    return numbersRound3.listedVoiceNumber(response && response.data, digits);
}
exports.findNumber = findNumber;

/** Tells the carrier to let a number go, by the carrier's own id for it - one
    `findNumber` gave. Throws when the carrier does not accept it. */
async function terminateNumber(carrierId) {
    const id = String(carrierId === null || carrierId === undefined ? "" : carrierId).trim();
    if (!id) throw new Error("there is no carrier id to release by");
    if (!base()) throw new Error("the voice carrier's address is not set, so it was not asked");
    await http().patch(`${base()}dids/${encodeURIComponent(id)}`, { data: { type: "dids", id, attributes: { terminated: true } } }, { headers: headers(), timeout: exports.settings.timeoutMs });
}
exports.terminateNumber = terminateNumber;
