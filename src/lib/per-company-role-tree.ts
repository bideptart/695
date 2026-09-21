/* C1 on the /roles screen: a company's own copy of a role tree.
 *
 * TODAY there are four `roles` rows and every one of them is
 * `company_uuid = 'PREDEFINED'` (measured on 181, 21 Sep 2026). Two companies
 * cannot have different trees, because there is only one set of trees. The
 * migration adds a unique index on (company_uuid, name) so a company may hold
 * its own row; this module is the behaviour on top of that.
 *
 * COPY ON WRITE. A company has no row of its own until somebody changes
 * something. The first edit copies the shared default and writes the change
 * into the copy. That matters for two reasons: nothing is duplicated 82 times
 * for no reason, and a company that has never touched its roles keeps tracking
 * improvements to the shared default instead of being frozen at the moment the
 * feature shipped.
 *
 * RESET puts the row back to "no row", not to "a copy of today's default" —
 * so after a reset the company tracks the default again.
 *
 * Pure: no imports beyond the reserved-name list, no database, no React.
 */

import { reservedRoleName, reservedRoleNameMessage } from "./reserved-role-names";

export type Tree = Record<string, unknown>;

/** Where a company's tree for one role came from. */
export type TreeSource = "shared-default" | "company-copy";

export interface RoleTreeRow {
    /** 'PREDEFINED' for the shared default, or the company's uuid. */
    company_uuid: string;
    name: string;
    permission: Tree;
}

export const SHARED_COMPANY_UUID = "PREDEFINED";

const isObject = (v: unknown): v is Tree => !!v && typeof v === "object" && !Array.isArray(v);

/** A deep copy that does not share a single node with the original. */
export function cloneTree<T>(tree: T): T {
    if (Array.isArray(tree)) return tree.map((item) => cloneTree(item)) as unknown as T;
    if (isObject(tree)) {
        const out: Tree = {};
        for (const [key, value] of Object.entries(tree)) out[key] = cloneTree(value);
        return out as unknown as T;
    }
    return tree;
}

/** The row in force for this company and role: their own copy if they have
    one, otherwise the shared default. */
export function treeInForce(rows: RoleTreeRow[], companyUuid: string, roleName: string): { row: RoleTreeRow | null; source: TreeSource } {
    const mine = rows.find((r) => r.company_uuid === companyUuid && r.name === roleName);
    if (mine) return { row: mine, source: "company-copy" };
    const shared = rows.find((r) => r.company_uuid === SHARED_COMPANY_UUID && r.name === roleName);
    return { row: shared ?? null, source: "shared-default" };
}

/* ------------------------------------------------------------------ */
/* Reading and writing one leaf                                        */
/* ------------------------------------------------------------------ */

/** `plan_features.monitoring.action.listen` -> the value, or undefined. */
export function readLeaf(tree: Tree | null | undefined, path: string): unknown {
    if (!isObject(tree)) return undefined;
    let node: unknown = tree;
    for (const part of String(path ?? "").split(".").filter(Boolean)) {
        if (!isObject(node)) return undefined;
        node = node[part];
    }
    return node;
}

/** A copy of `tree` with one leaf set. The original is not touched. */
export function writeLeaf(tree: Tree, path: string, value: unknown): Tree {
    const parts = String(path ?? "").split(".").filter(Boolean);
    if (!parts.length) return cloneTree(tree);
    const out = cloneTree(tree);
    let node: Tree = out;
    for (let i = 0; i < parts.length - 1; i += 1) {
        const part = parts[i];
        if (!isObject(node[part])) node[part] = {};
        node = node[part] as Tree;
    }
    node[parts[parts.length - 1]] = value;
    return out;
}

/* ------------------------------------------------------------------ */
/* Copy on write                                                       */
/* ------------------------------------------------------------------ */

export interface EditResult {
    /** The row to UPSERT. Null when the edit changed nothing. */
    row: RoleTreeRow | null;
    /** Did this edit create the company's first copy of that role? */
    copied: boolean;
    /** What the leaf was, and what it became. */
    change: { path: string; from: unknown; to: unknown } | null;
}

/**
 * Set one leaf for one company. The FIRST edit copies the shared default; every
 * edit after that writes into the copy that already exists.
 *
 * An edit that sets a leaf to the value it already has returns `row: null`, so
 * a company never gets a copy of its own — and stops tracking the shared
 * default — because somebody clicked a box twice.
 */
export function editCompanyTree(rows: RoleTreeRow[], companyUuid: string, roleName: string, path: string, value: unknown): EditResult {
    const { row, source } = treeInForce(rows, companyUuid, roleName);
    if (!row) return { row: null, copied: false, change: null };

    const from = readLeaf(row.permission, path);
    if (from === value) return { row: null, copied: false, change: null };

    return {
        row: { company_uuid: companyUuid, name: roleName, permission: writeLeaf(row.permission, path, value) },
        copied: source === "shared-default",
        change: { path, from, to: value },
    };
}

/** Put a company back to tracking the shared default: DELETE their row. Not
    "copy today's default in", which would freeze them at this moment. */
export function resetToDefault(rows: RoleTreeRow[], companyUuid: string, roleName: string): { deleteRow: RoleTreeRow | null } {
    const mine = rows.find((r) => r.company_uuid === companyUuid && r.name === roleName);
    return { deleteRow: mine ?? null };
}

/* ------------------------------------------------------------------ */
/* The diff-from-default badge                                         */
/* ------------------------------------------------------------------ */

export interface LeafDiff {
    path: string;
    default: unknown;
    company: unknown;
}

const walk = (tree: unknown, prefix: string, out: Map<string, unknown>): void => {
    if (isObject(tree)) {
        for (const [key, value] of Object.entries(tree)) walk(value, prefix ? `${prefix}.${key}` : key, out);
        return;
    }
    out.set(prefix, tree);
};

/** Every leaf where a company's copy differs from the shared default. */
export function diffFromDefault(sharedTree: Tree | null | undefined, companyTree: Tree | null | undefined): LeafDiff[] {
    const a = new Map<string, unknown>();
    const b = new Map<string, unknown>();
    walk(sharedTree ?? {}, "", a);
    walk(companyTree ?? {}, "", b);
    const paths = new Set([...a.keys(), ...b.keys()]);
    const out: LeafDiff[] = [];
    for (const path of [...paths].sort()) {
        const before = a.get(path);
        const after = b.get(path);
        if (before !== after) out.push({ path, default: before, company: after });
    }
    return out;
}

/** What the badge on the role row says. Empty string = no badge. */
export function differenceBadge(diffs: LeafDiff[]): string {
    if (!diffs.length) return "";
    return diffs.length === 1 ? "1 change from the default" : `${diffs.length} changes from the default`;
}

/* ------------------------------------------------------------------ */
/* Naming a role                                                       */
/* ------------------------------------------------------------------ */

export type NameProblem = { field: "name"; message: string };

export const NAME_MESSAGES = {
    EMPTY: "Give the role a name.",
    TOO_LONG: "A role name is 20 characters at most.",
    DUPLICATE: "Your company already has a role with that name.",
} as const;

/** `roles.name` is varchar(20) on 181. A longer name is not truncated, it is
    refused, because a silently shortened name is a different role. */
export const ROLE_NAME_MAX = 20;

/**
 * May this company call a role this? Reserved names come from the C14 lane's
 * own list, imported rather than restated, so the screen refuses exactly what
 * the server refuses.
 */
export function checkRoleName(proposed: unknown, existingNames: string[] = []): NameProblem | null {
    const name = String(proposed ?? "").trim();
    if (!name) return { field: "name", message: NAME_MESSAGES.EMPTY };
    if (name.length > ROLE_NAME_MAX) return { field: "name", message: NAME_MESSAGES.TOO_LONG };

    const reserved = reservedRoleName(name);
    if (reserved) return { field: "name", message: reservedRoleNameMessage(name, reserved) };

    const taken = existingNames.some((n) => String(n ?? "").trim().toUpperCase() === name.toUpperCase());
    if (taken) return { field: "name", message: NAME_MESSAGES.DUPLICATE };
    return null;
}

export default editCompanyTree;
