import { Document } from "mongoose";
export interface IQueueTier extends Document {
    queue: string;
    agent: string;
    state: string;
    level: number;
    position: number;
    created_at: Date;
    updated_at: Date;
}
