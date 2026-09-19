/* The gate in front of the fax webhooks.
 *
 * Rolls out in two steps on purpose, because switching an unchecked endpoint to
 * checked in one move risks the opposite failure - every genuine inbound fax
 * rejected because a key was not configured, which nobody notices until a
 * customer asks where their fax went.
 *
 *   TELNYX_WEBHOOK_MODE=observe  (default) - verify, log the verdict, let the
 *       request through either way. Deploying this changes no behaviour. Watch
 *       for `verified` in the logs; a run of them proves the key and the raw
 *       body are both wired up.
 *
 *   TELNYX_WEBHOOK_MODE=enforce - reject anything that does not verify. Flip to
 *       this only once observe mode has been quiet for a day.
 *
 * Defaulting to `observe` is deliberate and is the one thing to revisit: an
 * unverified webhook is still accepted until somebody flips the switch, so this
 * patch is not finished on the day it ships.
 */

import { NextFunction, Response } from "express";
import { IRequest } from "@/interfaces/IRequest";
import CommonHelper from "@/helpers/CommonHelper";
import { verifyTelnyxSignature } from "@/helpers/TelnyxWebhookVerifier";

const MODE = () =>
    String(process.env.TELNYX_WEBHOOK_MODE || "observe").trim().toLowerCase() === "enforce"
        ? "enforce"
        : "observe";

export const telnyxWebhookAuth = async (
    request: IRequest,
    response: Response,
    next: NextFunction,
): Promise<void> => {
    const mode = MODE();

    /* The company is not known before the payload is read, and the key is held
       per Telnyx account, so this reads the platform's own settings rather than
       a tenant's. `telnyx_public_key` sits in the same blob as the API key. */
    let publicKey = "";
    try {
        const details: any = await CommonHelper.getTelnyxDetails(
            null,
            String(process.env.DEFAULT_WEBSITE_UUID || "").trim() || null,
        );
        publicKey = String(details?.telnyx_public_key || "").trim();
    } catch {
        publicKey = "";
    }

    const result = verifyTelnyxSignature({
        publicKey,
        signature: request.headers["telnyx-signature-ed25519"] as string,
        timestamp: request.headers["telnyx-timestamp"] as string,
        /* Set by the body parser. Absent means the raw body was never kept, and
           the check cannot work at all - which the reason code says out loud
           rather than passing silently. */
        rawBody: (request as any).rawBody,
    });

    if (result.valid) {
        next();
        return;
    }

    console.warn(
        `[telnyx-webhook] unverified (${result.reason}) mode=${mode} path=${request.path}`,
    );

    if (mode === "enforce") {
        response.status(401).json({ success: false, error: { message: "Invalid webhook signature." } });
        return;
    }

    next();
};

export default telnyxWebhookAuth;
