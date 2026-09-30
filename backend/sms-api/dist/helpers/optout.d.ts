export type OptoutAction = "stop" | "start" | "help" | null;
export declare const DEFAULT_STOP_REPLY = "You are unsubscribed and will receive no further messages. Reply START to opt back in.";
export declare const DEFAULT_START_REPLY = "You are opted back in. Reply STOP to unsubscribe.";
export declare const DEFAULT_HELP_REPLY = "Reply STOP to unsubscribe. Message and data rates may apply.";
/** The two calls the rules need from the opt-out list. Mongoose satisfies it. */
export interface OptoutStore {
    findOne(query: Record<string, unknown>): Promise<any>;
    findOneAndUpdate(query: Record<string, unknown>, update: Record<string, unknown>, options: Record<string, unknown>): Promise<any>;
}
/** Tests inject a fake list here; production never calls this. */
export declare const setOptoutStore: (store: OptoutStore | null) => void;
/** "+15551234567" for any of "5551234567", "15551234567", "+1 (555) 123-4567", " +15551234567 ". */
export declare const normaliseNumber: (input: unknown) => string;
/** Which keyword, if any, the whole message is. */
export declare const classifyKeyword: (text: unknown) => OptoutAction;
/** The confirmation a keyword earns. HELP and START always reply; so does STOP. */
export declare const replyFor: (action: OptoutAction) => string | null;
/** Is this customer opted out of messages on this number of ours? */
export declare const isOptedOut: (ourNumber: unknown, customerNumber: unknown) => Promise<boolean>;
/**
 * Apply an inbound keyword. Records the opt-out on STOP, clears it on START, does
 * nothing to the list on HELP. Returns the action and the reply that MUST be
 * sent back (null = nothing to send). Safe to call on every inbound message; a
 * non-keyword message is a no-op.
 *
 * The caller is responsible for actually sending `reply`, from the number the
 * customer texted, and for doing so even though that customer is now opted out:
 * the STOP confirmation is the one message the rules require after a STOP.
 */
export declare const handleInboundKeyword: (ourNumber: unknown, customerNumber: unknown, text: unknown, companyUuid?: string | null) => Promise<{
    action: OptoutAction;
    reply: string | null;
}>;
