export declare const LIBRARY_TYPES: readonly string[];
export declare const DEFAULT_LIBRARY_TYPE = "greeting";
export declare const isAdminRole: (role: unknown) => boolean;
export declare const isLibraryType: (type: unknown) => boolean;
export declare const normaliseLibraryType: (type: unknown) => string;
export interface LibraryCaller {
    uuid: string | null | undefined;
    role: string | null | undefined;
}
export interface LibraryRow {
    user_uuid?: string | null;
    is_default?: boolean | number | string | null;
}
export interface DeleteDecision {
    allowed: boolean;
    reason: string;
}
/**
 * May `caller` delete the recording described by `row`?
 *
 * `row` null means the library has no record of the file. That happens for an
 * orphan (the row went, the file stayed) and for a file name that was never in the
 * library. Only an admin may clear those up: with no row there is nobody to be "the
 * uploader".
 */
export declare const libraryDeleteDecision: (caller: LibraryCaller, row: LibraryRow | null | undefined) => DeleteDecision;
/**
 * May `caller` delete a file at `<pathUuid>/<type>/<name>` at all, before the row is
 * even looked at? The company in the path must be the caller's own. A person's own
 * uuid is accepted too: some older paths file a person's recordings under the
 * person, not the company.
 */
export declare const fileBelongsToCaller: (caller: {
    uuid: string | null | undefined;
    company_uuid: string | null | undefined;
}, pathUuid: unknown) => boolean;
