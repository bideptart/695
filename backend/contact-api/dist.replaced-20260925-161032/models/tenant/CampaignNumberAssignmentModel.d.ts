import { Schema, Document } from "mongoose";
import { ICampaignNumberAssignmentAttributes } from "../request/tenant/ICampaignNumberAssignmentAttributes";
export declare const CampaignNumberAssignmentSchema: Schema<ICampaignNumberAssignmentAttributes>;
export declare const CampaignNumberAssignment: import("mongoose").Model<ICampaignNumberAssignmentAttributes, {}, {}, {}, Document<unknown, {}, ICampaignNumberAssignmentAttributes, {}, {}> & ICampaignNumberAssignmentAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
