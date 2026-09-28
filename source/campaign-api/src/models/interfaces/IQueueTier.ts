import { Document } from "mongoose";

export interface IQueueTier extends Document {
    queue: string;      // The queue name or UUID
    agent: string;      // The agent name or UUID
    state: string;      // Ready, No Answer, etc.
    level: number;      // Tier level (priority)
    position: number;   // Position within the level
    created_at: Date;
    updated_at: Date;
}
