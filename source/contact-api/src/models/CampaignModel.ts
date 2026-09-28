import mongoose, { Schema, model } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { ICampaignAttributes } from "./request/ICampaignAttributes";

const previewSettingsSchema = new mongoose.Schema({
    call_per_second: { type: Number, default: 10 },
    preview_time: { type: Number, default: 30 },
    wrapup_time: { type: Number, default: 30 },
    max_ring_time: { type: Number, default: 30 },
    max_attempt_per_record: { type: Number, default: 3 },
    skip_record: { type: Boolean, default: true },
    agent_contact_limit: { type: Number, default: 3 },
    default_retry_period: { type: Number, default: 30 },
    default_retry_period_type: { type: String, default: null },
});

// Predictive Settings Schema
const predictiveSettingsSchema = new mongoose.Schema({
    ring_time: { type: Number, default: 30 },
    max_attempt: { type: Number, default: 3 },
    retry_after: { type: Number, default: 60 },
    call_per_second: { type: Number, default: 10 }
});

const CampaignSchema: Schema<ICampaignAttributes> = new Schema(
    {
        uuid: {
            type: String,
            required: true,
            unique: true,
            default: uuidv4,
        },
        name: {
            type: String,
            required: true,
        },
        campaignType: {
            type: String,
            enum: ['SMS', 'MMS', 'EMAIL', 'CALL'],
            default: "SMS",
        },
        campaignStatus: {
            type: String,
            enum: ['NEW', 'PROCESSING', 'PAUSE', 'COMPLETED'],
            default: "NEW",
        },
        companyId: {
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
            type: [Object],
            default: null,
        },
        contactId: {
            type: [String],
            default: null,
        },
        groupId: {
            type: [String],
            default: null,
        },
        contactMethod: {
            type: String,
            enum: ['RANDOM', 'ASCENDING', 'DESCENDING'],
            default: 'RANDOM',
        },
        contactType: {
            type: String,
            default: null,
        },
        callerId: {
            type: [String],
            default: null,
        },
        agentDisposition: {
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
        allowSkipping: {
            type: Boolean,
            default: true,
        },
        agentScripting: {
            type: Boolean,
            default: true,
        },
        forwardTo: {
            type: String,
            enum: ['IVR', 'EXTENSION', 'VOICEMAIL', 'MESSAGE', 'QUEUE', 'PHONE'],
            default: null,
        },
        forwardToId: {
            type: String,
            default: null,
        },
        timezone: {
            type: String,
            default: 'America/New_York',
        },
        startDate: {
            type: Date,
            default: null,
        },
        startTime: {
            type: String,
            default: null,
        },
        endDate: {
            type: Date,
            default: null,
        },
        endTime: {
            type: String,
            default: null,
        },
        daysToRun: {
            type: [String],
            default: null,
        },
        holidays: {
            type: [String],
            default: null,
        },
        amd: {
            type: Boolean,
            comment: 'Answering Machine Detection',
            default: true,
        },
        action: {
            type: String,
            enum: ['HANGUP', 'DROP_VOICEMAIL'],
            default: 'HANGUP',
        },
        voicemail: {
            type: String,
            default: null,
        },
        dialMethod: {
            type: String,
            enum: ['NORMAL', 'PREDICTIVE', 'AUTODIAL', 'PREVIEW'],
            default: 'PREDICTIVE',
        },
        setting: {
            predictive_settings: predictiveSettingsSchema,
            preview_dial_settings: previewSettingsSchema,
            auto_dial_settings: previewSettingsSchema
        }
    },
    {
        timestamps: true,
    },
);

export const Campaign = model<ICampaignAttributes>("campaigns", CampaignSchema);
