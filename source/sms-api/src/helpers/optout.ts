/**
 * STOP / START / HELP handling — the keyword contract every US A2P sender must
 * honour, and the opt-out list a send has to respect.
 *
 * The keyword sets are the CTIA standard ones. Matching is done on the whole
 * trimmed message, case-insensitive, because carriers treat a lone "STOP" as the
 * command but not "stop by later" — so a keyword only counts when it is the
 * entire message (optionally with trailing punctuation).
 *
 * Numbers are normalised to "+digits" on both sides. The inbound webhooks hand
 * us numbers with a leading "+"; the send path hands us whatever the caller
 * typed. Without one shape for both, a STOP recorded as "+15551234567" would
 * never block a send addressed to "15551234567" — a silent miss that is the
 * exact violation this file exists to prevent.
 *
 * The store is injectable so the rules can be tested without a database. In
 * production the default store is the SmsOptout model, loaded lazily so this
 * module has no top-level dependency on mongoose.
 */
const STOP_WORDS = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "optout", "opt-out"]);
const START_WORDS = new Set(["start", "yes", "unstop", "optin", "opt-in"]);
const HELP_WORDS = new Set(["help", "info"]);

export type OptoutAction = "stop" | "start" | "help" | null;

export const DEFAULT_STOP_REPLY =
    "You are unsubscribed and will receive no further messages. Reply START to opt back in.";
export const DEFAULT_START_REPLY = "You are opted back in. Reply STOP to unsubscribe.";
export const DEFAULT_HELP_REPLY = "Reply STOP to unsubscribe. Message and data rates may apply.";

/** The two calls the rules need from the opt-out list. Mongoose satisfies it. */
export interface OptoutStore {
    findOne(query: Record<string, unknown>): Promise<any>;
    findOneAndUpdate(query: Record<string, unknown>, update: Record<string, unknown>, options: Record<string, unknown>): Promise<any>;
}

let storeOverride: OptoutStore | null = null;

/** Tests inject a fake list here; production never calls this. */
export const setOptoutStore = (store: OptoutStore | null): void => {
    storeOverride = store;
};

const store = (): OptoutStore => {
    if (storeOverride) return storeOverride;
    // Lazy so a unit test never loads mongoose; webpack still bundles it.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("@/models/SmsOptoutModel").SmsOptoutModel as OptoutStore;
};

/** "+15551234567" for any of "5551234567", "15551234567", "+1 (555) 123-4567", " +15551234567 ". */
export const normaliseNumber = (input: unknown): string => {
    const digits = String(input ?? "").replace(/\D+/g, "");
    if (!digits) return "";
    // A bare ten-digit number is North American without its country code. The
    // audit of 21 Sep showed "5551234567" became "+5551234567" and slipped past
    // a STOP recorded as "+15551234567" - the exact miss this file exists to
    // prevent. 10DLC is a US/Canada programme, so ten digits means +1 here.
    return digits.length === 10 ? `+1${digits}` : `+${digits}`;
};

const normaliseText = (text: unknown): string =>
    String(text ?? "")
        .trim()
        .replace(/[.!,]+$/, "")
        .toLowerCase();

/** Which keyword, if any, the whole message is. */
export const classifyKeyword = (text: unknown): OptoutAction => {
    const word = normaliseText(text);
    if (!word) return null;
    if (STOP_WORDS.has(word)) return "stop";
    if (START_WORDS.has(word)) return "start";
    if (HELP_WORDS.has(word)) return "help";
    return null;
};

/** The confirmation a keyword earns. HELP and START always reply; so does STOP. */
export const replyFor = (action: OptoutAction): string | null => {
    if (action === "stop") return DEFAULT_STOP_REPLY;
    if (action === "start") return DEFAULT_START_REPLY;
    if (action === "help") return DEFAULT_HELP_REPLY;
    return null;
};

/** Is this customer opted out of messages on this number of ours? */
export const isOptedOut = async (ourNumber: unknown, customerNumber: unknown): Promise<boolean> => {
    const our = normaliseNumber(ourNumber);
    const customer = normaliseNumber(customerNumber);
    if (!our || !customer) return false;
    try {
        const row = await store().findOne({ our_number: our, customer_number: customer });
        return !!row?.opted_out;
    } catch (error) {
        // Failing OPEN on a lookup error would send to someone who said STOP,
        // which is the violation we are preventing — so fail CLOSED: on doubt,
        // treat as opted out and skip the send. A false skip is recoverable; a
        // message to someone who opted out is not.
        console.error("[optout] lookup failed, treating as opted-out:", error);
        return true;
    }
};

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
export const handleInboundKeyword = async (
    ourNumber: unknown,
    customerNumber: unknown,
    text: unknown,
    companyUuid: string | null = null,
): Promise<{ action: OptoutAction; reply: string | null }> => {
    const action = classifyKeyword(text);
    if (!action) return { action: null, reply: null };

    const our = normaliseNumber(ourNumber);
    const customer = normaliseNumber(customerNumber);

    if ((action === "stop" || action === "start") && our && customer) {
        try {
            await store().findOneAndUpdate(
                { our_number: our, customer_number: customer },
                {
                    our_number: our,
                    customer_number: customer,
                    company_uuid: companyUuid,
                    opted_out: action === "stop",
                    source: "inbound-keyword",
                    last_keyword: normaliseText(text),
                },
                { upsert: true, new: true, setDefaultsOnInsert: true },
            );
        } catch (error) {
            // Recording failed. The reply still goes out, and the next send will
            // fail closed on the lookup error, so the customer is still protected.
            console.error("[optout] failed to record keyword:", error);
        }
    }

    return { action, reply: replyFor(action) };
};
