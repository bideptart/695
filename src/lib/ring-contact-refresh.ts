import { sameSipContact } from './campaign-join-state';

/**
 * The decision behind dialpad-context.tsx's "keep the campaign's stored ring
 * target alive across re-registrations" effect, pulled out as a pure
 * function so it can be proven without mounting React.
 *
 * Bug found 30 Sep 2026, on top of the mechanism this effect already exists
 * to fix (12 Sep dropped-customer blocker: a stale stored contact rings an
 * address nobody answers). `joinedRingContactRef` starts empty on every
 * fresh mount - a genuine first join AND a reload of an already-joined tab
 * look identical to it. The old logic treated "nothing remembered yet" as
 * "the server already has this" and skipped the send - which is exactly
 * backwards on a reload, where the server still has the DEAD contact from
 * before the reload and a send is the one thing that would fix it. Measured
 * live (Section 6, 30 Sep): 68 of 69 registered agents with a stored
 * ring_contact had one stale against their current registration - this is
 * why.
 *
 * The fix: only a REMEMBERED value equal to the current one skips the send.
 * An empty remembered value - first sight, whether that's a genuine first
 * join or a reload - is never treated as "already agrees" and falls through
 * to send, the same as a genuine change would. A fresh mount cannot know
 * what the server has, so the only safe assumption is to publish, not to
 * assume agreement. The write is idempotent (sipContactField in
 * ring-contact-payload.ts is what actually goes on the wire), so a send
 * that turns out to be unnecessary costs nothing; a send that is skipped
 * and was necessary costs the agent every call until the next re-register.
 */

export type RingRefreshAction =
    | { type: "clear" }
    | { type: "skip" }
    | { type: "defer" }
    | { type: "send"; previousContact: string };

export interface RingRefreshInput {
    /** Empty string when not joined to any campaign right now. */
    campaignId: string;
    /** Whether the joined campaign is a server-dialled mode (predictive/progressive) - preview has no stored ring target. */
    isServerDialledCampaign: boolean;
    isRegistered: boolean;
    /** This tab's current SIP contact, from the live WebRTC registration. */
    sipContact: string;
    /** joinedRingContactRef.current - what this effect last confirmed the server has, or '' if nothing has been confirmed this mount. */
    rememberedContact: string;
    /** pendingRingRefreshRef.current - a change was seen while a call was up and is still owed. */
    pendingRefresh: boolean;
    hasLiveCall: boolean;
}

export function decideRingRefresh(input: RingRefreshInput): RingRefreshAction {
    if (!input.campaignId) return { type: "clear" };
    if (!input.isServerDialledCampaign) return { type: "skip" };
    if (!input.isRegistered || !input.sipContact) return { type: "skip" };

    /* Only a value THIS EFFECT has itself confirmed matches the current
       contact is grounds to do nothing. Empty (first sight this mount,
       whatever the reason) is never such a value. */
    if (input.rememberedContact && sameSipContact(input.rememberedContact, input.sipContact)) {
        if (!input.pendingRefresh) return { type: "skip" };
    }

    if (input.hasLiveCall) return { type: "defer" };

    return { type: "send", previousContact: input.rememberedContact };
}
