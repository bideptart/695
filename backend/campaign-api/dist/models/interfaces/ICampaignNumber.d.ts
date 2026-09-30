import { Types } from "mongoose";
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
    contactId: Types.ObjectId;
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
    dialerHeldReason?: string | null;
    dialerClaimedAt?: Date | null;
    /** Why the agent stopped holding this lead: a deliberate decline
     *  (SKIPPED) or the preview countdown running out (NOT_DIALED). */
    lastSkipStatus?: string | null;
    /** How long the agent held the lead before it went back, in seconds. */
    lastSkipDwellSeconds?: number | null;
    lastSkipDispositionId?: string | null;
    lastSkipDispositionName?: string | null;
    previewOnly?: boolean;
    ownerExtension?: string | null;
    hangupCause: string;
    sipcallDetail: [Object];
    disposition: {
        name: string | null;
        extension: string | null;
        uuid: string | null;
        disposition: Record<string, any> | string | null;
        createdAt: Date | string | null;
    };
    notes: INoteEntry[];
    systemDisposition: string;
    agentActivity: [Object];
    callDeclinedByAgent?: [Object];
    unreachedAttempts?: number;
    dialerUnreachedReason?: string | null;
    errorResponse: string;
    startExecutionDate: Date;
    remainingCallAttempts: number;
    billSec: number;
    duration: number;
    callEndTime: Date;
    isVoicemail: boolean;
    recordfile?: string;
    transcriptedFile?: string;
    totalCallAttempts: number;
    isDnc: boolean;
    consent?: {
        status: string;
        date?: Date | null;
        source?: string | null;
    };
    cost: string;
    createdAt: Date;
    updatedAt: Date;
}
