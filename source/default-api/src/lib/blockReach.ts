/* Who may block a caller for which numbers.
 *
 * The reference products derive it from the role: a person blocks for the
 * numbers that ring them; whoever runs a shared line (a department's number)
 * blocks for that line; the account owner blocks for the whole company. Our
 * admin-scope rule (helpers/adminScope.ts, the 9 Sep 2026 decision) already
 * says which locations and departments each role reaches, so a person's
 * blocking reach is simply the company's numbers inside that scope:
 *
 *   ADMIN        every number, and "the whole company" as a line of its own
 *   MANAGER      the numbers at the locations they reach (stored scope, or
 *                their own location); a stored company scope = the owner's reach
 *   SUB-ADMIN    the numbers routed to the departments they run
 *   SUPERVISOR   the numbers routed to the departments they belong to
 *   AGENT        their own numbers, which the personal line already covers
 *
 * Fails closed: an unreadable scope or list reaches nothing beyond the
 * person's own line, and the message says so.
 */
import DIDNumber from "@/models/DIDNumber";
import User from "@/models/User";
import { TenantApiService } from "@/services/TenantApiService";

export interface ReachLine {
    number: string;
    label: string;
    site_uuid: string | null;
    user_uuid: string | null;
    /** What the number rings: "EXTENSION 1000", "GROUP <uuid>", ... */
    route: string;
    route_value: string;
}

export type ReachLevel = "company" | "lines" | "own";

export interface BlockReach {
    role: string;
    level: ReachLevel;
    /** The lines this person may block a caller on (all of them for the owner). */
    lines: ReachLine[];
    /** One sentence for the screen. */
    message: string;
}

export interface ReachInput {
    role: string;
    own_uuid: string;
    stored_scope: { level?: string; location_uuids?: string[]; group_uuids?: string[] } | null;
    site_uuid: string | null;
    managed_group_uuids: string[];
    member_group_uuids: string[];
    dids: ReachLine[];
}

const digitsOf = (value: unknown): string => String(value ?? "").replace(/\D/g, "");
const GROUP_ROUTE_TYPES = new Set(["GROUP", "DEPARTMENT", "RING_GROUP", "RINGGROUP", "RING GROUP"]);

const parseJson = (value: unknown): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value ?? null;
};

/** One number of the company as a reach line, from its did_numbers row. */
export const lineFromDid = (row: any): ReachLine => {
    const actions = parseJson(row?.forward_call_actions) || {};
    const bh = actions?.call_handling?.business_hours || {};
    return {
        number: String(row?.did_number || ""),
        label: String(row?.label || row?.did_name || bh?.label || "").trim(),
        site_uuid: row?.site_uuid ? String(row.site_uuid) : null,
        user_uuid: row?.user_uuid ? String(row.user_uuid) : null,
        route: String(bh?.type || "").toUpperCase(),
        route_value: String(bh?.value ?? ""),
    };
};

/** The pure rule, so it can be proved without a database. */
export const computeReach = (input: ReachInput): BlockReach => {
    const role = String(input.role || "").toUpperCase();
    const stored = input.stored_scope || null;
    const dids = input.dids || [];

    if (role === "ADMIN") {
        return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
    }

    if (role === "MANAGER") {
        if (stored?.level === "company") {
            return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
        }
        const sites = stored?.level === "location" && Array.isArray(stored.location_uuids) && stored.location_uuids.length
            ? stored.location_uuids.map(String)
            : input.site_uuid ? [String(input.site_uuid)] : [];
        const lines = dids.filter((line) => line.site_uuid && sites.includes(line.site_uuid));
        return { role, level: "lines", lines, message: lines.length ? "You can block a caller for the numbers at your location, or for your own numbers." : "You can block a caller for your own numbers. Your location has no numbers to block on." };
    }

    if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
        const groups = role === "SUB-ADMIN"
            ? (stored?.level === "group" && Array.isArray(stored.group_uuids) && stored.group_uuids.length ? stored.group_uuids.map(String) : input.managed_group_uuids || [])
            : input.member_group_uuids || [];
        const lines = dids.filter((line) => GROUP_ROUTE_TYPES.has(line.route) && groups.includes(line.route_value));
        const who = role === "SUB-ADMIN" ? "the departments you run" : "your departments";
        return { role, level: "lines", lines, message: lines.length ? `You can block a caller for the lines of ${who}, or for your own numbers.` : `You can block a caller for your own numbers. No number rings ${who} yet.` };
    }

    const own = dids.filter((line) => line.user_uuid && line.user_uuid === input.own_uuid);
    return { role: role || "AGENT", level: "own", lines: own, message: "You can block a caller for your own numbers. Ask an admin to block one for the company." };
};

/** The reach of the signed-in person, from their row, the numbers and the departments. */
export const blockReachFor = async (auth: any): Promise<BlockReach> => {
    const company_uuid = String(auth?.company_uuid || "");
    const own_uuid = String(auth?.uuid || "");
    const role = String(auth?.role || "").toUpperCase();
    let stored_scope: any = null;
    let site_uuid: string | null = auth?.site_uuid ? String(auth.site_uuid) : null;
    let dids: ReachLine[] = [];
    let managed: string[] = [];
    let members: string[] = [];
    try {
        const row: any = await User.findOne({ where: { uuid: own_uuid, company_uuid }, attributes: ["site_uuid", "settings"], paranoid: false, raw: true });
        const settings = parseJson(row?.settings);
        stored_scope = settings?.admin_scope && typeof settings.admin_scope === "object" ? settings.admin_scope : null;
        if (row?.site_uuid) site_uuid = String(row.site_uuid);
    } catch (error: any) {
        console.warn("[BLOCK_REACH] person row unreadable:", error?.message || error);
    }
    try {
        const rows: any[] = await DIDNumber.findAll({ where: { company_uuid, status: "A" }, attributes: ["did_number", "user_uuid", "site_uuid", "forward_call_actions"], raw: true });
        dids = rows.map(lineFromDid).filter((line) => line.number);
    } catch (error: any) {
        console.warn("[BLOCK_REACH] numbers unreadable:", error?.message || error);
    }
    if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
        try {
            const response = await TenantApiService.callTenantApi(String(auth?.db_name || ""), "department/listing", "POST", { page: 1, limit: 200 }, auth);
            const rows: any[] = response?.data?.data?.result?.rows || [];
            for (const group of rows) {
                const uuid = String(group?.uuid || "");
                if (!uuid) continue;
                const manager = parseJson(group?.manager);
                if (String(manager?.user_uuid || "") === own_uuid) managed.push(uuid);
                const list = parseJson(group?.members);
                if (Array.isArray(list) && list.some((m: any) => String(m?.user_uuid ?? m?.uuid ?? "") === own_uuid)) members.push(uuid);
            }
        } catch (error: any) {
            console.warn("[BLOCK_REACH] departments unreadable:", error?.message || error);
        }
    }
    return computeReach({ role, own_uuid, stored_scope, site_uuid, managed_group_uuids: managed, member_group_uuids: members, dids });
};

/** Whether this reach allows a block on `line` for `dids`. */
export const reachAllows = (reach: BlockReach, line: string, dids: unknown): { ok: boolean; message?: string } => {
    if (line === "company") {
        if (reach.level === "company") return { ok: true };
        return { ok: false, message: `Only the account owner can block a caller for the whole company. ${reach.message}` };
    }
    if (line === "shared") {
        const wanted = (Array.isArray(dids) ? dids : []).map(digitsOf).filter(Boolean);
        if (!wanted.length) return { ok: false, message: "Choose at least one line to block this number on." };
        const allowed = new Set(reach.lines.map((l) => digitsOf(l.number)));
        const outside = wanted.filter((d) => !allowed.has(d));
        if (outside.length) return { ok: false, message: `You cannot block for +${outside.join(", +")}. ${reach.message}` };
        return { ok: true };
    }
    return { ok: true };
};
