export interface IGetToken extends IAuthCrm {
    code: string;
}
export interface IContactGET {
    objectId: string;
}
export interface IGetBoardID {
    board_id: string;
}

export interface IDisconnect {
    type: string;
}

export enum CRMAuthEnum {
    ZOHO = "ZOHO",
    HUBSPOT = "HUBSPOT",
    PIPEDRIVE = "PIPEDRIVE",
    MONDAY = "MONDAY",
    SALESFORCE = "SALESFORCE",
    ZENDESK = "ZENDESK",
    MICROSOFT365 = "MICROSOFT365",
    MS_TEAMS = "MS_TEAMS",
}

export interface IAuthCrm {
    type: CRMAuthEnum;
    azure_details?: any;
    callback_url?: string | null;
}
export interface ICallLog {
    callData: object;
    sourceCrm: string;
    domain: string;
    type: string;
    value: string;
    name: string;
    member: string;
    phone: string;
    direction: "Inbound" | "Outbound";
    didNumber: string;
    didName: string;
    time: string; // ISO datetime string
    status: string;
    duration: number;
    billsec: number;
    isVoicemail: number; // 0 = false, 1 = true
    recordfile: string;
    transcriptedFile: string;
    accountcode: string;
    extension: string;
    sipcallID: string;
    callID: string;
    ContactUUID: string;
    CampaignNumberUuid: string;
    CampaignType: string;
    db_name: string;
}



export interface ICallWebhookPayload {
    domain: string;
    type: string;
    value: string;
    name: string;
    member: string;
    phone: string;
    direction: "Inbound" | "Outbound";
    didNumber: string;
    didName: string;
    time: string;
    status: string;
    duration: number;
    billsec: number;
    isVoicemail: number;
    recordfile: string;
    transcriptedFile: string;
    accountcode: string;
    extension: string;
    sipcallID: string;
    callID: string;
    ContactUUID: string;
    CampaignNumberUuid: string;
    CampaignType: string;
    sourceCrm: string;
    balance: number;
    db_name: string;

    userDetail: IUserDetail;

    user: IUser;

    callReceivers: ICallReceiver[];
}

export interface IUserDetail {
    user_uuid: string;
    company_uuid: string;
    username: string;
    extension: string;
    role: string;
    callerId: string;
    userFromName: string;
    domain: string;
    connectionTenant: string;
}

export interface IUser {
    userId: string;
    companyId: string;
    extension: string;
    first_name: string;
    last_name: string;
    email: string;
    roleId: string;
    role: string;
    domain: string;
    db_name: string;
}

export interface ICallReceiver {
    user_uuid: string;
    first_name: string;
    last_name: string;
    email: string;
    extension: string;
}
