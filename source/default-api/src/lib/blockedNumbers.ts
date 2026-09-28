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
import mongoose from "mongoose";

const digitsOf = (value: unknown): string => String(value ?? "").replace(/\D/g, "");

/* The digit strings a caller's number may have been saved as. */
export const numberVariants = (value: unknown): string[] => {
    const digits = digitsOf(value);
    if (!digits) return [];
    const out = new Set<string>([digits]);
    if (digits.length === 10) out.add(`1${digits}`);
    if (digits.length === 11 && digits.startsWith("1")) out.add(digits.slice(1));
    return [...out];
};

const tailOf = (digits: string): string => (digits.length > 9 ? digits.slice(-9) : digits);

/** The matching entry from a list already read out of the database, or null. */
export const matchingBlock = (
    entries: any[],
    sender: unknown,
    ownerUserUuid: string,
    /** The number the text was sent to - what a shared-line block is keyed on. */
    dest?: unknown,
): any | null => {
    const variants = numberVariants(sender);
    const digits = digitsOf(sender);
    const tail = tailOf(digits);
    const destVariants = new Set(numberVariants(dest));
    const wanted = (entry: any): boolean => {
        const scope = String(entry?.scope || "both");
        if (scope !== "messages" && scope !== "both") return false;
        const line = String(entry?.line || "company");
        if (line === "personal" && String(entry?.user_uuid || "") !== String(ownerUserUuid || "")) return false;
        if (line === "shared") {
            const lines: string[] = Array.isArray(entry?.did_digits) ? entry.did_digits.map(String) : [];
            if (!destVariants.size || !lines.some((d) => destVariants.has(d))) return false;
        }
        return true;
    };
    for (const entry of entries || []) {
        if (!wanted(entry)) continue;
        const kind = String(entry?.kind || "number");
        const entryDigits = String(entry?.digits || "");
        if (kind === "anonymous") {
            if (!digits) return entry;
            continue;
        }
        if (!digits) continue;
        if (kind === "prefix") {
            if (entryDigits && variants.some((variant) => variant.startsWith(entryDigits))) return entry;
            continue;
        }
        if (variants.includes(entryDigits) || (tail && String(entry?.tail || "") === tail)) return entry;
    }
    return null;
};

/**
 * The block that stops a text from `sender` to `ownerUserUuid`'s number at
 * company `companyUuid`, or null. `dbName` is the tenant database.
 */
export const blockFor = async (
    dbName: string,
    companyUuid: string,
    sender: unknown,
    ownerUserUuid: string,
    dest?: unknown,
): Promise<any | null> => {
    const db = String(dbName || "").trim();
    if (!db || !companyUuid) return null;
    try {
        const tenant = mongoose.connection.useDb(db, { useCache: true });
        const collection = tenant.collection("blocked_numbers");
        const digits = digitsOf(sender);
        const variants = numberVariants(sender);
        const tail = tailOf(digits);
        /* One query, narrowed to what could possibly match: the exact digits,
           the same tail, every prefix, and the anonymous entry. */
        const ors: any[] = [{ kind: "prefix" }, { kind: "anonymous" }];
        if (digits) ors.push({ digits: { $in: variants } });
        if (tail) ors.push({ tail });
        const entries = await collection
            .find({ companyId: String(companyUuid), $or: ors }, { projection: { _id: 1, kind: 1, digits: 1, tail: 1, scope: 1, line: 1, user_uuid: 1, did_digits: 1, treatment: 1, number: 1 } })
            .limit(500)
            .toArray();
        const hit = matchingBlock(entries, sender, ownerUserUuid, dest);
        if (hit?._id) {
            collection.updateOne({ _id: hit._id }, { $inc: { hits: 1 }, $set: { last_hit_at: new Date() } }).catch(() => undefined);
        }
        return hit;
    } catch (error: any) {
        console.warn(`[SMS_BLOCKED] block list unreadable for ${db}: ${error?.message || error}`);
        return null;
    }
};
