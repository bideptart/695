import { Types } from "mongoose";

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

export type SourceType = 'LEAD' | 'CONTACT' | 'CALL';

export interface INoteEntry {
    note: string;
    name: string;
    extension: string;
    user_uuid: string;
    source: SourceType;
    createdAt: Date | string;
}

export interface ICampaignNumber {
    _id?: any;
    campaignId: Types.ObjectId;
    company_uuid: string;
    createdById: string;
    contactId: Types.ObjectId; //Need to change it to array
    contactName: string;
    contactEmail: string;
    contactNumber: string;
    didNumber: string;
    campaignDetail: Record<string, any>;
    contactNumberType: string;
    requestStatus: 'SCHEDULED' | 'IN_PROCESS' | 'PAUSED' | 'CANCELLED' | 'INSUFFICIENT_CREDIT' | 'ERROR' | 'COMPLETED' | 'ATTEMPT_LIMIT_EXHAUSTED' | 'CALLBACK_SCHEDULED';
    assignedTo: string;
    reservedTo?: string | null;
    reservedAt?: Date | null;
    reservationExpiresAt?: Date | null;
    //leadStatus: StatusEnum;
    hangupCause:string;
    sipcallDetail: [Object]
    disposition: {
        name: string | null,
        extension: string | null,
        uuid: string | null,
        disposition: Record<string, any> | string | null,
        createdAt: Date | string | null,
    };
    notes: INoteEntry[];
    systemDisposition: string;
    agentActivity: [Object];
    callDeclinedByAgent?: [Object];
    errorResponse: string;
    startExecutionDate: Date;
    remainingCallAttempts: number;
    billSec:number;
    duration:number;
    callEndTime: Date;
    isVoicemail: boolean;
    recordfile?: string;
    transcriptedFile?: string;
    totalCallAttempts: number;
    isDnc: boolean;
    consent?: { status: string; date?: Date | null; source?: string | null };
    cost: string;
    createdAt: Date;
    updatedAt: Date;
};
