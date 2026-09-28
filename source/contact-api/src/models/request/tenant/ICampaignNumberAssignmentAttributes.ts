import { Types } from 'mongoose';

export const statusEnum = {
    PENDING: "PENDING",
    IN_PROGRESS: "IN_PROGRESS",
    DIALED: "DIALED",
    CONTACTED: "CONTACTED",
    CONVERTED: "CONVERTED",
    NOT_INTERESTED: "NOT_INTERESTED",
    INVALID: "INVALID",
    CLOSED: "CLOSED"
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