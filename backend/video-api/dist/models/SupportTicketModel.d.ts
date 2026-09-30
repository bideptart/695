import { Document } from "mongoose";
import { ISupportTicketAttributes } from "./request/ISupportTicketRequest";
export declare const SupportTicket: import("mongoose").Model<ISupportTicketAttributes, {}, {}, {}, Document<unknown, {}, ISupportTicketAttributes, {}, {}> & ISupportTicketAttributes & Required<{
    _id: string;
}> & {
    __v: number;
}, any>;
