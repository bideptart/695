import { Types } from 'mongoose';
export interface ICampaignAgentActivityAttributes {
    _id: string;
    userDetail: {};
    campaignId: Types.ObjectId;
    campaignNumberId: Types.ObjectId;
    companyId: string;
    siteId: string;
    contactId: Types.ObjectId;
    contactName: string;
    contactNumber: string;
    contactEmail: string;
    didNumber: string;
    skippingContact: boolean;
    doNothing: boolean;
    callDate: Date;
    callDuration: number;
    callStatus: string;
    isDisposition: boolean;
    disposition: object;
    isCallSchedule: boolean;
    callScheduleDate: Date;
    isCallRetry: boolean;
    callRetryDate: Date;
    sipCallId: string;
    createdAt: Date;
    updatedAt: Date;
}
