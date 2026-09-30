import { Types } from 'mongoose';
export declare const statusEnum: {
    PENDING: string;
    IN_PROGRESS: string;
    DIALED: string;
    CONTACTED: string;
    CONVERTED: string;
    NOT_INTERESTED: string;
    INVALID: string;
    CLOSED: string;
};
export type StatusEnum = typeof statusEnum[keyof typeof statusEnum];
export interface ICampaignNumberAssignmentAttributes {
    _id?: string;
    campaignId: Types.ObjectId;
    campaignNumberId: Types.ObjectId;
    companyId: string;
    contactId: Types.ObjectId;
    assignedTo: string;
    status: StatusEnum;
    createdAt: Date;
    updatedAt: Date;
}
