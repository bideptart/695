import { Schema } from "mongoose";
import { campaignDialMethod, campaignStatus, campaignTypeEnum, ICampaign } from "./interfaces/ICampaign";

const CampaignMemberSchema = new Schema(
    {
        user_uuid: { type: String, required: true },
        company_uuid: { type: String, default: null },
        first_name: { type: String, default: null },
        last_name: { type: String, default: null },
        username: { type: String, default: null },
        email: { type: String, default: null },
        extension: { type: String, default: null },
        role: { type: String, default: null },
        domain: { type: String, default: null },
    },
    { _id: false, strict: false },
);

export const CampaignSchema: Schema<ICampaign> = new Schema(
    {
        name: {
            type: String,
            required: true,
        },
        queue: {
            type: String,
            required: false,
        },
        domain: {
            type: String,
            required: false,
            default: null,
        },
        queue_extension: {
            type: String,
            required: false,
        },
        /* The campaign's own queue record id: what a number's inbound rule
           points at when calls to the outgoing number go to the team. */
        queue_uuid: {
            type: String,
            default: null,
        },
        campaignType: {
            type: String,
            enum: Object.values(campaignTypeEnum),
            default: campaignTypeEnum.CALL,
        },
        campaignStatus: {
            type: String,
            enum: Object.values(campaignStatus),
            default: campaignStatus.NEW,
        },
        company_uuid: {
            type: String,
            required: false,
        },
        siteId: {
            type: String,
            default: null,
        },
        createdById: {
            type: String,
            required: false,
        },
        createdByName: {
            type: String,
            default: null,
        },
        members: {
            type: [CampaignMemberSchema],
            default: null,
        },
        contactId: {
            type: [String],
            default: [],
        },
        groupId: {
            type: [String],
            default: [],
        },
        callerId: {
            type: [String],
            default: [],
        },
        agentDisposition: {
            type: [Object],
            default: null,
        },
        systemDisposition: {
            type: [Object],
            default: null,
        },
        script: {
            type: String,
            default: null,
        },
        description: {
            type: String,
            default: null,
        },
        rotateCallerId: {
            type: Boolean,
            default: true,
        },
        /* Only dial leads whose contact has consent on file (status GIVEN). */
        require_consent: {
            type: Boolean,
            default: false,
        },
        allowSkipping: {
            type: Boolean,
            default: true,
        },
        agentScripting: {
            type: Boolean,
            default: true,
        },
        timezone: {
            type: String,
            default: 'America/New_York',
        },
        startDate: {
            type: Date,
            default: null,
        },
        endDate: {
            type: Date,
            default: null,
        },
        dialMethod: {
            type: String,
            enum: Object.values(campaignDialMethod),
            default: campaignDialMethod.PREDICTIVE,
        },
        dialerSetting: {
            preview_time: { type: Number, default: 30 },
            ringing_agent_time: { type: Number, default: 30 },
            wrapup_time: { type: Number, default: 30 },
            /* OPTIONAL | MANDATORY | MANDATORY_TIMEOUT | MANDATORY_FORCED_TIMEOUT |
               AGENT_REQUESTED - the same rules a queue's after_call.wrapup_prompt has. */
            wrapup_mode: { type: String, default: "MANDATORY_TIMEOUT" },
            max_ring_time: { type: Number, default: 30 },
            default_retry_period: { type: Number, default: 3 },
            default_retry_period_type: { type: String, default: "min" },
            max_attempt_per_record: { type: Number, default: 3 },
            agent_contact_limit: { type: Number, default: 10 },
            answering_detection_machine: { type: Object, default: {} },
            auto_answering: { type: Object, default: { enable: false, timeout: 2 } },
            /* Pacing. Declared here because this subdocument is strict: a key it
               does not name is dropped on the way in, without an error. The
               website sends all four, and the dialer reads them back off the
               campaign - without these lines the save succeeds, the admin's
               numbers are thrown away, and the dialer paces on defaults. */
            max_lines: { type: Number, default: 0 },
            max_calls_per_agent: { type: Number, default: 3 },
            target_abandon_rate: { type: Number, default: 3 },
            compliance_abandon_seconds: { type: Number, default: 2 },
        },
        settings: {
            type: Object,
            default: {},
        },
    },
    {
        timestamps: true,
    },
);

CampaignSchema.index({ name: "text", dialMethod: "text", campaignStatus: "text" });

CampaignSchema.index({
  createdById: 1,
  created_at: -1
});



