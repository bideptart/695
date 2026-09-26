import { Queue } from "bullmq";
type QueueAdd = Queue["add"];
export declare const Queues: {
    CONTACT: {
        add: QueueAdd;
    };
};
export {};
