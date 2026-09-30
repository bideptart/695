import mongoose from "mongoose";
export declare const createChat: mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
}, {
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps, mongoose.Document<unknown, {}, mongoose.FlatRecord<{
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps>, {}, mongoose.MergeType<mongoose.DefaultSchemaOptions, {
    timestamps: true;
}>> & mongoose.FlatRecord<{
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>;
export declare const ChatModel: mongoose.Model<{
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps, {}, {}, {}, mongoose.Document<unknown, {}, {
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps, {}, {
    timestamps: true;
}> & {
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, mongoose.Schema<any, mongoose.Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
}, {
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps, mongoose.Document<unknown, {}, mongoose.FlatRecord<{
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps>, {}, mongoose.MergeType<mongoose.DefaultSchemaOptions, {
    timestamps: true;
}>> & mongoose.FlatRecord<{
    isHidden: string[];
    favoriteChats: string[];
    users: any[];
    companyUuid?: string;
    siteId?: string;
    name?: string;
    description?: string;
    chatId?: string;
    isConnected?: boolean;
    isGroupChat?: boolean;
    metaData?: any;
} & mongoose.DefaultTimestampProps> & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}>>;
