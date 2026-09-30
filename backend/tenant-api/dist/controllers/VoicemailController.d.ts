import { Request, Response } from "express";
import { BaseController } from "./BaseController";
/**
 * The workflow on a voicemail: who owns it, whether it is dealt with, and the
 * note left on it. A voicemail is a call_history row; this controller manages
 * the separate voicemail_actions row that carries the team's handling of it.
 */
export declare class VoicemailController extends BaseController {
    /** Current assignee / resolved / note for one voicemail (null if untouched). */
    getAction: (request: Request, response: Response) => Promise<any>;
    /** Assignee / resolved / note for a page of voicemails, keyed by call_uuid,
     *  so the inbox badges a whole list in one round trip. */
    listActions: (request: Request, response: Response) => Promise<any>;
    /**
     * Assign / resolve / note a voicemail. Body carries only the fields being
     * changed; the actor and timestamp are taken from the authenticated user and
     * the server clock, never the body.
     */
    upsertAction: (request: Request, response: Response) => Promise<any>;
}
export default VoicemailController;
