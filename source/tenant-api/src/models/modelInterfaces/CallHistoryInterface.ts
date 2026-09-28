export interface CallsHistoryInterface {
    id: bigint;
    xml_cdr_uuid: string | null;
    domain_name: string | null;
    accountcode: string | null;
    site_uuid: string | null;
    context: string | null;
    direction: string | null;
    contact_uuid: string | null;
    contact_name: string | null;
    caller_id_number: string | null;
    display_caller_number: string | null;
    caller_destination: string | null;
    destination_number: string | null;
    forward_type:
    | "IVR"
    | "EXTENSION"
    | "PHONE"
    | "NUMBER"
    | "GROUP"
    | "DEPARTMENT"
    | "VOICEMAIL"
    | "CAMPAIGN"
    | "QUEUE"
    | "HANGUP"
    | "CONFERENCE"
    | "MESSAGE"
    | "VOICEMAILGROUP"
    | "AI"
    | null;
    forward_value: string | null;
    forward_name: string | null;
    sipcall_id: string | null;
    sentiment: string | null;
    crm: string | null;
    sentiment_score: number;
    csat: number | null;
    keywords: string | null;
    contact_type: string | null;
    campaign_number_uuid: string | null;
    campaign_type: string | null;
    extension: string | null;
    did_name: string | null;
    members: string | null;
    is_voicemail: boolean;
    start_stamp: Date;
    answer_stamp: Date | null;
    end_stamp: Date | null;
    duration: number;
    recording_duration: number;
    is_missed: boolean;
    billsec: number | null;
    bridge_uuid: string | null;
    remote_media_ip: string | null;
    waitsec: string | null;
    digits_dialed: string | null;
    hangup_cause: string | null;
    cost: number;
    charge: number;
    destination_name: string | null;
    ai_session_id: string | null;
    ai_agent_id: string | null;
    recording_file: string | null;
    hold_time: string | null;
    b_leg_uuid: string | null;
    context_path: string | null;
    wrap_up_start_time: string | null;
    wrap_up_end_time: string | null;
    size: string;
    is_deleted: "Y" | "N";
    push_status: "Y" | "N";
    status: string | null;
    call_flow: string | null;
    transcript_file: string | null;
    seen_at: Date | null;
}

export interface CallsHistoryCreationAttributes
    extends Omit<
        CallsHistoryInterface,
        "id" | "start_stamp" | "answer_stamp" | "end_stamp" | "seen_at"
    > { }
