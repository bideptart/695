import { Schema } from "mongoose";
export interface ICampaignPreviewEvent {
    company_uuid: string;
    campaign_id: string;
    user_uuid: string;
    extension: string;
    domain: string;
    event: "preview_offered" | "preview_skipped" | "preview_dialled" | "wrapup_ended";
    seconds: number;
    contact_id: string;
    campaign_number_id: string;
    at: Date;
}
export declare const PREVIEW_EVENT_NAMES: readonly ["preview_offered", "preview_skipped", "preview_dialled", "wrapup_ended"];
export declare const CampaignPreviewEventSchema: Schema<ICampaignPreviewEvent, import("mongoose").Model<ICampaignPreviewEvent, any, any, any, import("mongoose").Document<unknown, any, ICampaignPreviewEvent, any, {}> & ICampaignPreviewEvent & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>, {}, {}, {}, {}, import("mongoose").DefaultSchemaOptions, ICampaignPreviewEvent, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<ICampaignPreviewEvent>, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").FlatRecord<ICampaignPreviewEvent> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
