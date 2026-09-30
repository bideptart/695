import { NoteAttributes } from "./request/NoteAttributes";
export declare const NoteModel: import("mongoose").Model<NoteAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, NoteAttributes, {}, {}> & NoteAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
