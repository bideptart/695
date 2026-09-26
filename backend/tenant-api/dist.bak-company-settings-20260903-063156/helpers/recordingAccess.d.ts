/** The two answers an admin gives on the Policies screen. */
export interface RecordingAccessPolicy {
    /** May a person play back a call they were on themselves? */
    own: boolean;
    /** May an admin play back a call that belongs to somebody else? */
    adminsAll: boolean;
}
/** Exactly how the platform behaves when nothing has been decided. */
export declare const PERMISSIVE_RECORDING_ACCESS: RecordingAccessPolicy;
/** Whose call this is, as far as the row lets us tell. */
export type RecordingOwnership = "own" | "other" | "unknown";
/** Trim a value into the plain string an extension is compared as. */
export declare const normalizeExtension: (value: unknown) => string;
/** True when this value looks like one of our own extensions rather than an
 *  outside phone number or a star code. */
export declare const isExtensionDialTarget: (value: unknown, maxLength?: number) => boolean;
/**
 * Pull the two answers out of a company record's `settings` blob.
 *
 * Hand it anything at all — undefined, a string, half a record. Anything it
 * cannot read comes back as "allowed", which is today's behaviour.
 */
export declare const readRecordingAccessPolicy: (settings: unknown) => RecordingAccessPolicy;
/**
 * Has anybody actually switched something off?
 *
 * This is the cheap question the request path asks first. When the answer is no —
 * which it is for every company that has never opened the Policies screen — the
 * request is left completely alone and nothing else in this file runs.
 */
export declare const isRecordingAccessRestricted: (policy: RecordingAccessPolicy) => boolean;
/**
 * Whose call is this?
 *
 * Three answers, not two, and the third is the important one. A call that came in
 * on a public number and was answered out of a queue names the queue, not the
 * person who picked it up — so quite ordinary rows genuinely cannot be matched to
 * anybody. Guessing "theirs" would hand over a recording the policy meant to
 * withhold. Guessing "somebody else's" would deny people their own calls, which
 * is the failure this whole design exists to avoid. So it says "unknown", and the
 * decision below treats unknown as allowed.
 */
export declare const ownershipOf: (row: any, viewerExtension: string) => RecordingOwnership;
/**
 * The decision itself, for one person looking at one call.
 *
 * The order of these three tests is not arbitrary:
 *
 *  1. An admin allowed to hear everybody's calls is of course allowed to hear
 *     their own. Without this first, an admin who switched off self-listening for
 *     the company would lock themselves out of the very recordings they keep the
 *     right to audit.
 *
 *  2. "People may play their own calls" switched off blocks a call we know is
 *     theirs.
 *
 *  3. "Admins may play anybody's" switched off blocks an admin from a call we
 *     know belongs to somebody else. A non-admin listening to a colleague's call
 *     is not covered by either answer, so it is left exactly as it is today — the
 *     existing role flag decides that one. Blocking it here would be this file
 *     inventing a third rule nobody asked for.
 */
export declare const mayHearRecording: (policy: RecordingAccessPolicy, ownership: RecordingOwnership, isAdmin: boolean) => boolean;
/** Who is asking. */
export interface RecordingViewer {
    /** Their extension, as the call rows spell it. Empty when we do not know it. */
    extension: string;
    /** True only for the ADMIN role, which is the same test the website makes. */
    isAdmin: boolean;
}
/**
 * Walk a response and blank the recording file name on every call this person is
 * not allowed to hear.
 *
 * It works on the already-serialised, plain-object form of the response, so it
 * does not care which endpoint produced it or how deeply the rows are nested. Any
 * object anywhere in the payload that carries a recording file name is judged on
 * its own fields; everything else is left untouched.
 *
 * The value is set to null rather than deleted, because the website checks
 * whether the field is truthy and a missing key and an empty one read the same,
 * while a deleted key can upset code that copies rows around.
 *
 * Returns how many recordings were withheld, which is what the caller logs.
 */
export declare const scrubRecordings: (payload: any, policy: RecordingAccessPolicy, viewer: RecordingViewer) => number;
