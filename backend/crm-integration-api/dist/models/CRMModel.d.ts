import mongoose from "mongoose";
import { ICRMAttributes } from "./request/ICRMAttributes";
export declare enum CRMType {
    HUBSPOT = "HUBSPOT",
    SALESFORCE = "SALESFORCE",
    PIPEDRIVE = "PIPEDRIVE",
    ZENDESK = "ZENDESK",
    ZAPIER = "ZAPIER",
    ZOHO = "ZOHO",
    MONDAY = "MONDAY",
    MS_TEAMS = "MS_TEAMS"
}
export declare const CRMModel: mongoose.Model<ICRMAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ICRMAttributes, {}, mongoose.DefaultSchemaOptions> & ICRMAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, mongoose.Schema<ICRMAttributes, mongoose.Model<ICRMAttributes, any, any, any, mongoose.Document<unknown, any, ICRMAttributes, any, {}> & ICRMAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, ICRMAttributes, mongoose.Document<unknown, {}, mongoose.FlatRecord<ICRMAttributes>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<ICRMAttributes> & Required<{
    _id: string;
}> & {
    __v: number;
}>>;
