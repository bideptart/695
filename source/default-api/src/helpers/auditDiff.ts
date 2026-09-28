/* Field-level before/after for the audit log - the pure part.
 *
 * Split out of AuditLogService for the same reason helpers/permissionTree.ts is
 * split out of PermissionTreeService: this half is pure - no database, no
 * express, no sequelize - so it can be read and tested on its own. The service
 * keeps the I/O.
 *
 * What it is for: storing what MOVED, rather than a second copy of the whole
 * record. A log that repeats every field on every write is a log nobody reads.
 */

export type FieldChange = { from: unknown; to: unknown };

/** Unset is unset. A column read back as null and a field absent from the
 *  request body both mean "no value"; treating that pair as a change would
 *  fill the log with edits nobody made. */
const unset = (v: unknown): boolean => v === null || v === undefined;

export function diffFields(
    before: Record<string, any> | null | undefined,
    after: Record<string, any> | null | undefined,
    fields: string[],
): Record<string, FieldChange> | null {
    const out: Record<string, FieldChange> = {};
    for (const f of fields) {
        const a = before ? before[f] : undefined;
        const b = after ? after[f] : undefined;
        if (a === b) continue;
        if (unset(a) && unset(b)) continue;
        out[f] = { from: unset(a) ? null : a, to: unset(b) ? null : b };
    }
    return Object.keys(out).length ? out : null;
}
