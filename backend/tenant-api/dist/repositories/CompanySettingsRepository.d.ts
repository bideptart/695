import { Sequelize } from "sequelize";
import { FoldedSettings } from "../helpers/companySettingsSections";
export declare const MIGRATION_ACTOR = "migration";
export interface CompanySettingsRow {
    section: string;
    settings: any;
    version: number;
    updated_at: Date | string | null;
    updated_by: string | null;
    updated_by_name: string | null;
}
export interface CompanySettingsHistoryRow {
    id: number;
    section: string;
    settings: any;
    version: number;
    changed_by: string | null;
    changed_by_name: string | null;
    changed_at: Date | string | null;
    updated_at: Date | string | null;
    updated_by: string | null;
    updated_by_name: string | null;
}
export interface ListResult {
    sections: {
        [section: string]: CompanySettingsRow;
    };
    migrated_from_template: boolean;
}
export interface EffectiveSettings extends FoldedSettings {
    source: "company_settings" | "user_template" | "none";
}
export declare class CompanySettingsError extends Error {
    status: number;
    current?: CompanySettingsRow | null;
    detail?: any;
    constructor(message: string, status: number, current?: CompanySettingsRow | null, detail?: any);
}
/**
 * Make sure both tables exist. Idempotent; safe to call on every request because it
 * only reaches the database once per tenant per process.
 */
export declare const ensureCompanySettingsTables: (sequelize: Sequelize, tenantDbName?: string) => Promise<void>;
export declare const invalidateEffectiveSettings: (tenantDbName?: string) => void;
export declare class CompanySettingsRepository {
    private static connect;
    private static selectAll;
    private static selectOne;
    private static insertHistory;
    /**
     * Copy the "Company Default" template row into sections, once.
     *
     * Only when the table is empty. The template row is left exactly as it was: the
     * old screens keep reading it until each is moved over, and nothing is lost if
     * this has to be rolled back. Returns how many rows were written.
     */
    static migrateFromTemplate: (tenantDbName: string, sequelize: Sequelize) => Promise<number>;
    static list: (tenantDbName: string) => Promise<ListResult>;
    static get: (tenantDbName: string, section: string) => Promise<CompanySettingsRow | null>;
    /**
     * Upsert one section.
     *
     * With `expectedVersion` set, the save is refused (409, current row attached)
     * unless the stored version still matches. Without it, the save always lands.
     * Either way the version goes up by one and a history row is written in the same
     * transaction, so the log can never disagree with the table.
     */
    static save: (tenantDbName: string, section: string, settings: any, actor: {
        uuid: string | null;
        name: string | null;
    }, expectedVersion?: number | null) => Promise<CompanySettingsRow>;
    static history: (tenantDbName: string, section: string, limit?: number) => Promise<CompanySettingsHistoryRow[]>;
    /**
     * The company's rules as one `{ settings, greetings }` object, for the code that
     * seeds and locks a person's settings.
     *
     * `company_settings` first; when it is empty, the folded "Company Default"
     * template row; when there is neither, empty objects. Never throws: on the user
     * update path an unreadable company record must mean "no rules", which is what
     * the platform did before this existed.
     */
    static effective: (tenantDbName: string) => Promise<EffectiveSettings>;
}
