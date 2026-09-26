/** The reserved row name. The website uses this exact string. */
export declare const COMPANY_DEFAULT_TEMPLATE_NAME = "Company Default";
/** One "Company Default" row, folded from however many were found. */
export interface CompanyDefaults {
    /** The row a save should be written back to: the most recently saved one. */
    uuid: string;
    name: string;
    settings: Record<string, any>;
    greetings: Record<string, any>;
    created_by: string | null;
    updated_at: Date | string | null;
    /** How many rows were folded together. More than one means a split record. */
    sourceRowCount: number;
}
/**
 * Fold however many "Company Default" rows were found into one answer.
 *
 * Pure — no database, no clock, no surprises — so the folding rule can be tested
 * on its own.
 *
 * The fold is by top-level section: `company_policies` from the newest row that
 * has one, `company_security` from the newest row that has one, and so on. It is
 * deliberately not a deep merge. Each screen owns its whole section and writes it
 * whole, so mixing two versions of one section field by field would produce a
 * setting nobody ever chose.
 */
export declare const mergeCompanyDefaultRows: (rows: any[]) => CompanyDefaults | null;
/**
 * Read the company's rules straight from its database, skipping the cache.
 *
 * Used where an admin must see what they just saved. Returns null when there is
 * no company record, and also when the database could not be reached — the
 * caller cannot tell the two apart on purpose, because both mean the same thing
 * to it: carry on exactly as before.
 */
export declare const fetchCompanyDefaults: (tenantDbName: string) => Promise<CompanyDefaults | null>;
/**
 * The same read, held for a minute.
 *
 * This is the one the request path uses.
 */
export declare const readCompanyDefaults: (tenantDbName: string) => Promise<CompanyDefaults | null>;
/**
 * Forget what was read, so the next read goes to the database.
 *
 * Called after anything saves a template, so an admin who changes a rule sees it
 * take effect on their very next request rather than up to a minute later.
 * Passing no name forgets every company, which is what a bulk change would want.
 */
export declare const invalidateCompanyDefaults: (tenantDbName?: string) => void;
/**
 * Put the one true "Company Default" row into a template list.
 *
 * The list query this joins onto only returns rows the person asking created,
 * which is right for the presets people make for themselves and wrong for the
 * company's own rules. This adds the folded company row so every admin sees the
 * same one, and so the next save updates it instead of making another copy.
 *
 * It only ever adds or replaces. It never removes anything and never raises, so
 * if the extra read fails the list comes back exactly as it would have.
 *
 * `nameFilter` is whatever the caller asked to filter names by, so a search for
 * something else does not get the company row pushed into it.
 */
export declare const withCompanyDefaultRow: (tenantDbName: string, rows: any[], page: number, nameFilter?: string) => Promise<{
    rows: any[];
    added: number;
}>;
