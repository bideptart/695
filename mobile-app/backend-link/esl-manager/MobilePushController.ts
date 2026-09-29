import axios from "axios";
import { secret } from "@/config/secret";

/* ---------------------------------------------------------------------------
   THE MISSING LINK.

   Everything else needed to ring a sleeping handset already exists on this
   platform. notification-api is deployed on 181 and running; its route
   `POST /api/v1/notification/push` answered a probe on 19 Sep 2026 with a
   proper 422 validation error, which means the route is live. It builds a real
   Apple VoIP push and a high-priority Android message. The login API already
   stores `device_token`, `device_token_voip` and `device_type` per device.

   What did not exist is anything in the CALL path that calls it. Verified with
   a control on 19 Sep: the services that call notification-api are chat-api,
   campaign-api, contact-api and default-api's SMS path. No service in the call
   path calls it. The same search shape found `device_token_voip` in 20 files,
   so the search works and the zero was real.

   Consequence without this file: an incoming call rings the app only while it
   is open on screen. Lock the phone and the call is missed.

   ---------------------------------------------------------------------------
   SAFETY

   This is additive and defaults to OFF. With MOBILE_CALL_PUSH_ENABLED unset,
   every function here returns immediately. Nothing about existing call
   behaviour changes until the flag is switched on deliberately.

   It is also fire-and-forget: it never returns a rejected promise into the
   event path, and never delays a call. A push that fails must never be able to
   stop a call that would otherwise have connected.
   --------------------------------------------------------------------------- */

const ENABLED = String(process.env.MOBILE_CALL_PUSH_ENABLED ?? "").toLowerCase() === "true";

/* default-api owns the User and DeviceSecurity tables. Rather than give
   esl-manager its own database credentials, it asks default-api to resolve the
   devices and fire the push — the same shape the SMS path already uses. */
const RESOLVER_URL = `${secret.MAIN_API_URL ?? process.env.MAIN_API_URL ?? ""}/api/internal/call-push`;
const INTERNAL_KEY = process.env.INTERNAL_SERVICE_KEY ?? "";

/* A call generates several events for the same leg. Pushing on each one makes
   the handset ring repeatedly for one call — the most obvious possible bug and
   the reason this cache exists. Entries expire so a genuine second call from
   the same person still rings. */
const recentlyPushed = new Map<string, number>();
const DEDUPE_MS = 45_000;

function alreadyPushed(key: string): boolean {
    const now = Date.now();

    /* Sweep on write rather than on a timer: this map is small and a timer in
       a long-lived process is one more thing that can leak. */
    for (const [k, at] of recentlyPushed) {
        if (now - at > DEDUPE_MS) {
            recentlyPushed.delete(k);
        }
    }

    if (recentlyPushed.has(key)) {
        return true;
    }
    recentlyPushed.set(key, now);
    return false;
}

const header = (event: any, name: string): string => {
    try {
        return String(event?.getHeader?.(name) ?? "").trim();
    } catch {
        return "";
    }
};

/* An extension is 2-6 digits. Anything else is an outside number, a queue, an
   IVR or a gateway, and pushing for those would wake handsets for calls that
   were never going to ring them. */
const looksLikeExtension = (v: string): boolean => /^\d{2,6}$/.test(v);

export class MobilePushController {
    /* Called from ESLController.handleEvent on CHANNEL_CREATE. Deliberately
       synchronous and throw-proof from the caller's point of view. */
    public static onChannelCreate(event: any): void {
        if (!ENABLED) {
            return;
        }
        try {
            void MobilePushController.maybePush(event);
        } catch (error: any) {
            console.error("MobilePushController ~ onChannelCreate", error?.message ?? error);
        }
    }

    private static async maybePush(event: any): Promise<void> {
        const direction = header(event, "Call-Direction");
        const destination =
            header(event, "Caller-Destination-Number") ||
            header(event, "variable_sip_to_user") ||
            header(event, "Caller-Callee-ID-Number");

        /* Only inbound legs aimed at an extension. An outbound leg the switch
           created to reach the handset is not something to push about. */
        if (direction && direction !== "inbound") {
            return;
        }
        if (!looksLikeExtension(destination)) {
            return;
        }

        const domain =
            header(event, "variable_domain_name") ||
            header(event, "variable_sip_to_host") ||
            header(event, "Caller-Context");
        if (!domain || domain === "default") {
            return;
        }

        const callUuid = header(event, "Unique-ID") || header(event, "Channel-Call-UUID");
        const callerId = header(event, "Caller-Caller-ID-Number") || "Unknown";
        const callerName = header(event, "Caller-Caller-ID-Name") || "";

        /* Dedupe on the call, not the extension: two people calling the same
           person at once should both ring. */
        if (alreadyPushed(`${domain}|${destination}|${callUuid}`)) {
            return;
        }

        if (!RESOLVER_URL || !INTERNAL_KEY) {
            console.error(
                "MobilePushController ~ enabled but MAIN_API_URL or INTERNAL_SERVICE_KEY is unset; no push sent",
            );
            return;
        }

        try {
            await axios.post(
                RESOLVER_URL,
                {
                    domain,
                    extension: destination,
                    callerId,
                    callerName,
                    callUuid,
                },
                {
                    headers: { "x-internal-key": INTERNAL_KEY },
                    /* Short. A handset that has not been woken within two
                       seconds will not be woken in time for this call anyway,
                       and a slow resolver must never hold an ESL event. */
                    timeout: 2000,
                },
            );
        } catch (error: any) {
            /* Logged, never thrown. A push failure must not affect the call. */
            console.error(
                `MobilePushController ~ push failed for ${destination}@${domain}:`,
                error?.message ?? error,
            );
        }
    }
}

export default MobilePushController;
