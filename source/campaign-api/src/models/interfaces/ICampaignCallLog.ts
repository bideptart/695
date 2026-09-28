
export interface ICampaignCallLog {
  domain: string;
  type: string;
  value: string;
  name: string;
  member?: string;
  phone: string;
  direction?: string;
  didNumber: string;
  didName?: string;
  time: Date;
  status: string;
  duration: number;
  billsec: number;
  isVoicemail: boolean;
  recordfile?: string;
  transcriptedFile?: string;
  accountcode: string;
  extension?: string;
  sipcallID: string;
  callID: string;
  hangupCause:string;
  callSkippedByAgent?: [Object];
  campaignId?: string;
  contactId?: string;
  campaignNumberId?: string;
  campaignType?: string;
  source?: string;
  agent?:[Object];
}
