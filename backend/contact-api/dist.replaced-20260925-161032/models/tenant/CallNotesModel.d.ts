import { Schema } from "mongoose";
import { ICallNoteAttributes } from "../request/tenant/ICallNoteAttributes";
export declare const callNoteSchema: Schema<ICallNoteAttributes>;
export declare const CallNote: import("mongoose").Model<ICallNoteAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, ICallNoteAttributes, {}, {}> & ICallNoteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
