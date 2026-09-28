import { HttpException } from "@/exceptions/HttpException";
import { IUser } from "@/RequestWithUser";
import { PhoneNumberFormat, PhoneNumberUtil } from "google-libphonenumber";
import mongoose from "mongoose";
import { IBlockedNumber, BlockedKind, BlockedLine, BlockedScope, BlockedTreatment } from "@/models/request/tenant/IBlockedNumber";
import { BaseTenantRepository } from "./BaseTenantRepository";

const phoneUtil = PhoneNumberUtil.getInstance();

/* Emergency and service numbers can never be blocked. The list is explicit:
   a pattern loose enough to catch every emergency number would catch
   ordinary numbers too. */
const EMERGENCY = new Set(["000", "100", "101", "102", "108", "110", "111", "112", "113", "117", "118", "119", "911", "912", "933", "999"]);
const SHORT_CODE_MAX = 6;
const MAX_ENTRIES = 5000;

const digitsOf = (value: unknown): string => String(value ?? "").replace(/\D/g, "");
const tailOf = (digits: string): string => (digits.length > 9 ? digits.slice(-9) : digits);

/* The roles allowed to block for the whole company. The role string is the
   gate everywhere else on the platform, so it is the gate here too. */
const COMPANY_ROLES = new Set(["ADMIN", "MANAGER", "SUB-ADMIN"]);

export interface IBlockedAddRequest {
    numbers?: string[];
    kind?: BlockedKind;
    scope?: BlockedScope;
    treatment?: BlockedTreatment;
    line?: BlockedLine;
    dids?: string[];
    label?: string;
    reason?: string;
    note?: string;
    source?: string;
    /* The default country for a number typed without a country code. */
    country?: string;
}

export interface IBlockedListRequest {
    search?: string;
    line?: BlockedLine | "all";
    page?: number;
    limit?: number;
}

export interface IBlockedUpdateRequest {
    id: string;
    scope?: BlockedScope;
    treatment?: BlockedTreatment;
    label?: string;
    reason?: string;
    note?: string;
}

export class BlockedNumberRepository extends BaseTenantRepository {
    /**
     * E.164 for a typed number, or null when it is not a real number. A number
     * without a country code is read in `country` (the company's own country,
     * sent by the screen), so "415 555 1212" from a US company is +14155551212.
     */
    public static toE164(raw: unknown, country?: string): string | null {
        const text = String(raw ?? "").trim();
        if (!text) return null;
        const cleaned = text.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
        if (!cleaned) return null;
        const region = String(country || "US").toUpperCase();
        const attempts = cleaned.startsWith("+") ? [cleaned] : [cleaned, `+${cleaned}`];
        for (const attempt of attempts) {
            try {
                const parsed = phoneUtil.parse(attempt, region);
                if (phoneUtil.isValidNumber(parsed)) {
                    return phoneUtil.format(parsed, PhoneNumberFormat.E164);
                }
            } catch {
                /* try the next reading */
            }
        }
        /* Not a number libphonenumber knows, but long enough to be a real
           dialled string - an unusual range, a new area code. Kept as typed
           digits so a caller from it can still be stopped. */
        const digits = digitsOf(cleaned);
        if (digits.length >= 7 && digits.length <= 15) return `+${digits}`;
        return null;
    }

    private static canBlockForCompany(user: IUser | null | undefined): boolean {
        return COMPANY_ROLES.has(String(user?.roleId || "").toUpperCase());
    }

    private static async model(user: IUser | null | undefined) {
        const tenantDB = await this.getTenantDBFromUser(user);
        return tenantDB.models.blocked_number as mongoose.Model<IBlockedNumber>;
    }

    public static async list(requestData: IBlockedListRequest, user: IUser | null | undefined) {
        const Model = await this.model(user);
        const query: Record<string, any> = { companyId: user?.companyUuid };
        const line = requestData?.line || "all";
        /* Everyone sees the company list, the shared-line list and their own;
           nobody sees a colleague's personal blocks. */
        const mine = { line: "personal", user_uuid: user?.userUuid };
        if (line === "company") query.line = "company";
        else if (line === "personal") Object.assign(query, mine);
        else if (line === "shared") query.line = "shared";
        else query.$or = [{ line: "company" }, { line: "shared" }, mine];

        const search = String(requestData?.search || "").trim();
        if (search) {
            const needle = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const searchDigits = digitsOf(search);
            const ors: any[] = [{ label: { $regex: needle, $options: "i" } }, { note: { $regex: needle, $options: "i" } }, { reason: { $regex: needle, $options: "i" } }];
            if (searchDigits) ors.push({ digits: { $regex: searchDigits } });
            query.$and = [{ $or: ors }];
        }

        const limit = Math.min(Math.max(Number(requestData?.limit) || 200, 1), 1000);
        const page = Math.max(Number(requestData?.page) || 1, 1);
        const [rows, total] = await Promise.all([
            Model.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            Model.countDocuments(query),
        ]);
        return { rows, total, page, limit };
    }

    public static async add(requestData: IBlockedAddRequest, user: IUser | null | undefined) {
        if (!requestData) throw new HttpException(422, "No data received.");
        const kind: BlockedKind = requestData.kind || "number";
        const line: BlockedLine = requestData.line || "personal";
        if (line === "company" && !this.canBlockForCompany(user)) {
            throw new HttpException(403, "Only an admin can block a number for the whole company.");
        }
        /* The lines a shared block protects. Reach (may THIS person block for
           THESE lines) is decided by the gateway, which knows the numbers,
           the locations and the departments; here they only have to be real
           numbers. */
        const lineDids: string[] = [];
        if (line === "shared") {
            const seenLine = new Set<string>();
            for (const raw of requestData.dids || []) {
                const e164 = this.toE164(raw, requestData.country);
                if (!e164) continue;
                const d = digitsOf(e164);
                if (seenLine.has(d)) continue;
                seenLine.add(d);
                lineDids.push(e164);
            }
            if (!lineDids.length) throw new HttpException(422, "Choose at least one line to block this number on.");
        }
        const lineKey = line === "shared" ? lineDids.map(digitsOf).sort().join(",") : line === "personal" ? String(user?.userUuid || "") : "";
        const Model = await this.model(user);
        const existing = await Model.countDocuments({ companyId: user?.companyUuid });
        if (existing >= MAX_ENTRIES) {
            throw new HttpException(422, `The block list is full (${MAX_ENTRIES} entries).`);
        }

        const base = {
            companyId: String(user?.companyUuid || ""),
            kind,
            scope: requestData.scope || "both",
            treatment: requestData.treatment || "reject",
            line,
            user_uuid: line === "personal" ? String(user?.userUuid || "") : "",
            dids: lineDids,
            did_digits: lineDids.map(digitsOf),
            line_key: lineKey,
            label: String(requestData.label || "").trim().slice(0, 120),
            reason: String(requestData.reason || "").trim().slice(0, 60),
            note: String(requestData.note || "").trim().slice(0, 500),
            source: String(requestData.source || "directory").trim().slice(0, 40),
            created_by: { uuid: String(user?.userUuid || ""), name: String(user?.userName || "").trim() },
        };

        const entries: Array<{ number: string; digits: string; tail: string }> = [];
        const rejected: Array<{ number: string; reason: string }> = [];

        if (kind === "anonymous") {
            entries.push({ number: "", digits: "", tail: "" });
        } else {
            const seen = new Set<string>();
            for (const raw of requestData.numbers || []) {
                const typed = String(raw ?? "").trim();
                if (!typed) continue;
                const digits = digitsOf(typed);
                if (!digits) { rejected.push({ number: typed, reason: "not a number" }); continue; }
                if (EMERGENCY.has(digits)) { rejected.push({ number: typed, reason: "emergency numbers cannot be blocked" }); continue; }
                if (kind === "number") {
                    if (digits.length <= SHORT_CODE_MAX) { rejected.push({ number: typed, reason: "short codes and service numbers cannot be blocked" }); continue; }
                    const e164 = this.toE164(typed, requestData.country);
                    if (!e164) { rejected.push({ number: typed, reason: "not a valid phone number" }); continue; }
                    const d = digitsOf(e164);
                    if (seen.has(d)) continue;
                    seen.add(d);
                    entries.push({ number: e164, digits: d, tail: tailOf(d) });
                } else {
                    /* A prefix is a country code and, usually, an area code: at
                       least one digit, at most eight, always with the country
                       code so "+44" and "+1 415" mean what they say. */
                    if (digits.length < 1 || digits.length > 8) { rejected.push({ number: typed, reason: "a prefix is 1 to 8 digits, starting with the country code" }); continue; }
                    if (seen.has(digits)) continue;
                    seen.add(digits);
                    entries.push({ number: `+${digits}`, digits, tail: "" });
                }
            }
        }

        if (!entries.length) {
            throw new HttpException(422, rejected[0]?.reason ? `${rejected[0].number}: ${rejected[0].reason}` : "Enter a number to block.");
        }

        const added: any[] = [];
        const already: string[] = [];
        for (const entry of entries) {
            const key = { companyId: base.companyId, kind, digits: entry.digits, line, line_key: lineKey };
            const found = await Model.findOne(key).lean();
            if (found) { already.push(entry.number || "anonymous"); continue; }
            const doc = await Model.create({ ...base, ...entry, hits: 0, last_hit_at: null });
            added.push(doc.toObject());
        }
        return { added, already, rejected };
    }

    public static async update(requestData: IBlockedUpdateRequest, user: IUser | null | undefined) {
        if (!requestData?.id || !mongoose.Types.ObjectId.isValid(requestData.id)) {
            throw new HttpException(422, "That block does not exist.");
        }
        const Model = await this.model(user);
        const doc = await Model.findOne({ _id: requestData.id, companyId: user?.companyUuid });
        if (!doc) throw new HttpException(404, "That block does not exist.");
        this.assertMayEdit(doc, user);
        const patch: Record<string, any> = {};
        if (requestData.scope) patch.scope = requestData.scope;
        if (requestData.treatment) patch.treatment = requestData.treatment;
        if (requestData.label !== undefined) patch.label = String(requestData.label || "").trim().slice(0, 120);
        if (requestData.reason !== undefined) patch.reason = String(requestData.reason || "").trim().slice(0, 60);
        if (requestData.note !== undefined) patch.note = String(requestData.note || "").trim().slice(0, 500);
        await Model.updateOne({ _id: doc._id }, { $set: patch });
        return Model.findById(doc._id).lean();
    }

    public static async remove(ids: string[], user: IUser | null | undefined) {
        const valid = (ids || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (!valid.length) throw new HttpException(422, "Nothing to unblock.");
        const Model = await this.model(user);
        const docs = await Model.find({ _id: { $in: valid }, companyId: user?.companyUuid }).lean();
        const removable = docs.filter((doc) => this.mayEdit(doc, user)).map((doc) => doc._id);
        if (!removable.length) throw new HttpException(403, "You cannot remove that block.");
        const result = await Model.deleteMany({ _id: { $in: removable } });
        return { removed: result.deletedCount || 0 };
    }

    /* A person may change their own blocks; a shared block, whoever set it or
       an admin; a company block takes an admin. */
    private static mayEdit(doc: any, user: IUser | null | undefined): boolean {
        if (doc?.line === "company") return this.canBlockForCompany(user);
        if (doc?.line === "shared") {
            return String(doc?.created_by?.uuid || "") === String(user?.userUuid || "") || this.canBlockForCompany(user);
        }
        return String(doc?.user_uuid || "") === String(user?.userUuid || "") || this.canBlockForCompany(user);
    }

    private static assertMayEdit(doc: any, user: IUser | null | undefined): void {
        if (!this.mayEdit(doc, user)) throw new HttpException(403, "You cannot change that block.");
    }
}
