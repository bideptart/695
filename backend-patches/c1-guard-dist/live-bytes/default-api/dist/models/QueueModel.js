"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const QueueSchema = new mongoose_1.Schema({
    // company_uuid: {
    //   type: Schema.Types.ObjectId,
    //   ref: "Company",
    //   default: null
    // },
    // user_uuid: {
    //   type: Schema.Types.ObjectId,
    //   ref: "User",
    //   default: null,
    // },
    company_uuid: {
        type: String,
        default: null
    },
    user_uuid: {
        type: String,
        default: null,
    },
    site_uuid: { type: Object, default: null },
    campaign_uuid: { type: String, default: null },
    name: { type: String, required: true },
    extension: { type: String, required: true },
    manager: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    members: { type: mongoose_1.Schema.Types.Mixed, default: [] },
    domain: { type: String, default: null },
    type: { type: String, enum: ['CAMPAIGN', 'QUEUE'], default: 'QUEUE' },
    script_type: { type: String, enum: ['text', 'library'], default: 'text' },
    script: { type: String, default: null },
    agentDisposition: {
        type: [Object],
        default: null,
    },
    systemDisposition: {
        type: [Object],
        default: null,
    },
    description: { type: String, default: null },
    settings: {
        type: Object,
        default: {},
    },
    // Booleans (MySQL tinyint 0/1)
    auto_answer: { type: Boolean, default: false },
    call_recording: { type: Boolean, default: false },
    config_applied: { type: Boolean, default: false },
    // Numbers
    max_wait_time: { type: Number, default: 0 },
    wrap_seconds: { type: Number, default: 0 },
    moh_sound: { type: String, default: '$${hold_music}' }
}, {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }
});
QueueSchema.index({ user_uuid: 1, company_uuid: 1, extension: 1 });
QueueSchema.index({ company_uuid: 1, name: 1 });
QueueSchema.index({ company_uuid: 1, extension: 1 });
const QueueModel = mongoose_1.default.model("queues", QueueSchema);
exports.default = QueueModel;
