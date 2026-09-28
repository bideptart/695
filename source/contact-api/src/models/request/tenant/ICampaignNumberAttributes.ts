import { Types } from 'mongoose';

export interface ICampaignNumberAttributes {
    _id?: string;
    campaignId: Types.ObjectId;
    companyId: string;
    createdById: string;
    contactId: Types.ObjectId; //Need to change it to array
    contactName: string;
    contactEmail: string;
    contactNumber: string;
    contactNumberType: string;
    requestStatus: 'SCHEDULED' | 'IN_PROCESS' | 'PAUSED' | 'CANCELLED' | 'INSUFFICIENT_CREDIT' | 'ERROR' | 'COMPLETED' | 'ATTEMPT_LIMIT_EXHAUSTED';
    sipcallID: [Object]
    sipcallDetail: [Object]
    disposition: {
        name: string,
        extension: string,
        uuid: string,
        disposition: {},
        createdAt: any,
    };
    systemDisposition: string;
    callStatus: string;
    callAgent: [Object];
    errorResponse: string;
    startExecutionDate: Date;
    remainingAttempts: number;
    totalAttempts: number;
    is_dnc: boolean;
    cost: string;
    createdAt: Date;
    updatedAt: Date;
}