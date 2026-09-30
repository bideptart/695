import { Schema } from "mongoose";
declare const OtpCountry: import("mongoose").Model<{
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
}, {}, {}, {}, import("mongoose").Document<unknown, {}, {
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
}, {}, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}> & {
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
} & {
    _id: import("mongoose").Types.ObjectId;
}, Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}, {
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
}, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
}>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}>> & import("mongoose").FlatRecord<{
    [x: string]: NativeDate;
    uuid: string;
    alpha2code: string;
    otp_allowed: boolean;
    source_id?: number;
    countrycode?: string;
    countryprefix?: string;
    currency?: string;
    countryname?: string;
    updated_by?: string;
}> & {
    _id: import("mongoose").Types.ObjectId;
}>>;
export default OtpCountry;
