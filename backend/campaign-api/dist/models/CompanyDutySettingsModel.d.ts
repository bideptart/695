import { Schema } from "mongoose";
/**
 * A thin mirror of the "Company > Duty policy" section (source of truth is
 * tenant-api's MySQL company_settings), holding only the one number the
 * sweep needs. campaign-api has no MySQL connection and this is not worth
 * adding cross-service auth for - the website writes this alongside the real
 * setting whenever it is saved (see company-duty-policy.tsx), so this
 * document is always at most one save behind, and the sweep tolerates that.
 */
export interface ICompanyDutySettings {
    company_uuid: string;
    /** 0 = off (default). */
    idle_signout_minutes: number;
    updated_at: Date;
}
export declare const CompanyDutySettingsSchema: Schema<ICompanyDutySettings, import("mongoose").Model<ICompanyDutySettings, any, any, any, import("mongoose").Document<unknown, any, ICompanyDutySettings, any, {}> & ICompanyDutySettings & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ICompanyDutySettings, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<ICompanyDutySettings>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<ICompanyDutySettings> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
