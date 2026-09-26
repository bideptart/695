export declare const SECTION_NAME_RE: RegExp;
export declare const GREETINGS_SECTION = "greetings";
export declare const isValidSectionName: (section: unknown) => section is string;
export interface SectionRow {
    section: string;
    settings: any;
}
export declare const toObject: (value: unknown) => Record<string, any>;
export declare const isValidSectionSettings: (value: unknown) => boolean;
export interface SplitResult {
    rows: SectionRow[];
    skipped: string[];
}
/**
 * Split one "Company Default" record into rows.
 *
 * One row per top-level key of `settings`, plus one `greetings` row when the
 * greetings blob has anything in it. A `settings` key literally named `greetings`
 * would collide with that row; the greetings blob wins, because that is what the
 * platform has always read greetings from, and the collision is reported in
 * `skipped`.
 */
export declare const splitTemplateIntoSections: (settings: unknown, greetings: unknown) => SplitResult;
export interface FoldedSettings {
    settings: Record<string, any>;
    greetings: Record<string, any>;
}
/**
 * The reverse: rows back into the `{ settings, greetings }` pair every existing
 * reader of the company record expects. Used so the policy code can read
 * `company_settings` and the old template row through one shape.
 */
export declare const foldSectionsIntoTemplate: (rows: SectionRow[]) => FoldedSettings;
