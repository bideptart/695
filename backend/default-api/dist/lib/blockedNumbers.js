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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.blockFor = exports.matchingBlock = exports.numberVariants = void 0;
/* The block list, read by the SMS gateway.
 *
 * Directory > Blocked writes one document per block to
 * `<tenant db>.blocked_numbers` (owned by contact-api). The switch reads it
 * for calls; this is the same read for texts. A blocked sender's text is not
 * delivered to anybody's inbox - there is no spam folder for texts, so every
 * treatment means the same thing here - and the entry's counter is bumped so
 * the screen can say how often the block has done its job.
 *
 * Fails OPEN: an unreadable list delivers the text, as it always did, and
 * logs why. A block is a convenience for the person who set it; a text lost
 * to a database hiccup is a customer's message gone.
 */
const mongoose_1 = __importDefault(require("mongoose"));
const digitsOf = (value) => String(value !== null && value !== void 0 ? value : "").replace(/\D/g, "");
/* The digit strings a caller's number may have been saved as. */
const numberVariants = (value) => {
    const digits = digitsOf(value);
    if (!digits)
        return [];
    const out = new Set([digits]);
    if (digits.length === 10)
        out.add(`1${digits}`);
    if (digits.length === 11 && digits.startsWith("1"))
        out.add(digits.slice(1));
    return [...out];
};
exports.numberVariants = numberVariants;
const tailOf = (digits) => (digits.length > 9 ? digits.slice(-9) : digits);
/** The matching entry from a list already read out of the database, or null. */
const matchingBlock = (entries, sender, ownerUserUuid, 
/** The number the text was sent to - what a shared-line block is keyed on. */
dest) => {
    const variants = (0, exports.numberVariants)(sender);
    const digits = digitsOf(sender);
    const tail = tailOf(digits);
    const destVariants = new Set((0, exports.numberVariants)(dest));
    const wanted = (entry) => {
        const scope = String((entry === null || entry === void 0 ? void 0 : entry.scope) || "both");
        if (scope !== "messages" && scope !== "both")
            return false;
        const line = String((entry === null || entry === void 0 ? void 0 : entry.line) || "company");
        if (line === "personal" && String((entry === null || entry === void 0 ? void 0 : entry.user_uuid) || "") !== String(ownerUserUuid || ""))
            return false;
        if (line === "shared") {
            const lines = Array.isArray(entry === null || entry === void 0 ? void 0 : entry.did_digits) ? entry.did_digits.map(String) : [];
            if (!destVariants.size || !lines.some((d) => destVariants.has(d)))
                return false;
        }
        return true;
    };
    for (const entry of entries || []) {
        if (!wanted(entry))
            continue;
        const kind = String((entry === null || entry === void 0 ? void 0 : entry.kind) || "number");
        const entryDigits = String((entry === null || entry === void 0 ? void 0 : entry.digits) || "");
        if (kind === "anonymous") {
            if (!digits)
                return entry;
            continue;
        }
        if (!digits)
            continue;
        if (kind === "prefix") {
            if (entryDigits && variants.some((variant) => variant.startsWith(entryDigits)))
                return entry;
            continue;
        }
        if (variants.includes(entryDigits) || (tail && String((entry === null || entry === void 0 ? void 0 : entry.tail) || "") === tail))
            return entry;
    }
    return null;
};
exports.matchingBlock = matchingBlock;
/**
 * The block that stops a text from `sender` to `ownerUserUuid`'s number at
 * company `companyUuid`, or null. `dbName` is the tenant database.
 */
const blockFor = (dbName, companyUuid, sender, ownerUserUuid, dest) => __awaiter(void 0, void 0, void 0, function* () {
    const db = String(dbName || "").trim();
    if (!db || !companyUuid)
        return null;
    try {
        const tenant = mongoose_1.default.connection.useDb(db, { useCache: true });
        const collection = tenant.collection("blocked_numbers");
        const digits = digitsOf(sender);
        const variants = (0, exports.numberVariants)(sender);
        const tail = tailOf(digits);
        /* One query, narrowed to what could possibly match: the exact digits,
           the same tail, every prefix, and the anonymous entry. */
        const ors = [{ kind: "prefix" }, { kind: "anonymous" }];
        if (digits)
            ors.push({ digits: { $in: variants } });
        if (tail)
            ors.push({ tail });
        const entries = yield collection
            .find({ companyId: String(companyUuid), $or: ors }, { projection: { _id: 1, kind: 1, digits: 1, tail: 1, scope: 1, line: 1, user_uuid: 1, did_digits: 1, treatment: 1, number: 1 } })
            .limit(500)
            .toArray();
        const hit = (0, exports.matchingBlock)(entries, sender, ownerUserUuid, dest);
        if (hit === null || hit === void 0 ? void 0 : hit._id) {
            collection.updateOne({ _id: hit._id }, { $inc: { hits: 1 }, $set: { last_hit_at: new Date() } }).catch(() => undefined);
        }
        return hit;
    }
    catch (error) {
        console.warn(`[SMS_BLOCKED] block list unreadable for ${db}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
        return null;
    }
});
exports.blockFor = blockFor;
