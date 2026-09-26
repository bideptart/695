import { Schema } from "mongoose";
import { ICallHistory } from "../request/tenant/ICallHistory";

export const CallHistorySchema = new Schema<ICallHistory>(
    {
        xml_cdr_uuid: { type: String, default: null },
        domain_name: { type: String, default: null },
        accountcode: { type: String, default: null },
        context: { type: String, default: null },
        direction: { type: String, default: null },
        contact_uuid: { type: String, default: null },
        contact_name: { type: String, default: null },
        caller_id_number: { type: String, default: null },
        caller_destination: { type: String, default: null },
        destination_number: { type: String, default: null },

        forward_type: {
            type: String,
            enum: [
                "IVR",
                "EXTENSION",
                "PHONE",
                "NUMBER",
                "GROUP",
                "DEPARTMENT",
                "VOICEMAIL",
                "CAMPAIGN",
                "QUEUE",
                "HANGUP",
                "CONFERENCE",
                "MESSAGE",
                "VOICEMAILGROUP",
                "AI"
            ],
            default: null,
        },
        forward_value: { type: String, default: null, index: true },
        forward_name: { type: String, default: null },
        sipcall_id: { type: String, default: null },
        campaign_number_uuid: { type: String, default: null },
        campaign_type: { type: String, default: null },
        extension: { type: String, default: null, index: true },
        did_name: { type: String, default: null },
        members: { type: String, default: null, index: true },
        is_voicemail: { type: Boolean, default: false },
        start_stamp: { type: Date, default: Date.now },
        answer_stamp: { type: Date, default: null },
        end_stamp: { type: Date, default: null },
        duration: { type: Number, default: 0 },
        recording_duration: { type: Number, default: 0 },
        is_missed: { type: Boolean, default: false },
        billsec: { type: Number, default: 0 },
        bridge_uuid: { type: String, default: null },
        remote_media_ip: { type: String, default: null },
        waitsec: { type: String, default: null },
        digits_dialed: { type: Number, default: 0 },
        hangup_cause: { type: String, default: null },
        cost: { type: Number, default: 0 },
        charge: { type: Number, default: 0 },
        destination_name: { type: String, default: null },
        recording_file: { type: String, default: null },
        size: { type: String, default: "0" },
        is_deleted: { type: String, enum: ["Y", "N"], default: "N" },
        push_status: { type: String, enum: ["Y", "N"], default: "N" },
        status: { type: String, default: null },
        call_flow: { type: String, default: null },
        transcript_file: { type: String, default: null },
        seen_at: { type: Date, default: null },
    },
    {
        timestamps: true,
    }
);
CallHistorySchema.index({ accountcode: 1 });
CallHistorySchema.index({ direction: 1 });


