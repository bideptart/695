import mongoose from "mongoose";
import { ICompany } from "./interfaces/ICompany";
export declare const CompanySchema: mongoose.Schema<ICompany, mongoose.Model<ICompany, any, any, any, mongoose.Document<unknown, any, ICompany, any, {}> & ICompany & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}, any>, {}, {}, {}, {}, mongoose.DefaultSchemaOptions, ICompany, mongoose.Document<unknown, {}, mongoose.FlatRecord<ICompany>, {}, mongoose.DefaultSchemaOptions> & mongoose.FlatRecord<ICompany> & Required<{
    _id: mongoose.Types.ObjectId;
}> & {
    __v: number;
}>;
