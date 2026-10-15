/**
 * What to spread into a `makeCallQueueAvailable` body for `sip_contact`.
 *
 * Bug found 29 Sep 2026, traced from a live population split (measured
 * against the running database): 287 agents registered right now with an
 * empty ring_contact, plus 193 more carrying a stale one for a tab that is
 * gone. The server (`QueueRepository.setAgentQueueStatus`) treats ANY string
 * here as a real value - including `""` - and writes it straight onto
 * `ring_contact`, which the switch rings. Several call sites sent
 * `sip_contact: sipContact` unconditionally; when the softphone is between
 * WebRTC registrations (`dialpad-context.tsx`'s `unregistered` handler resets
 * `sipContact` to `''`), that silently wiped a good value while the agent
 * stayed logically Available.
 *
 * The fix is to never send the key at all when there is nothing good to send
 * - the server's own `if (typeof sip_contact === "string")` check already
 * means "omitted" and "empty" are different things to it; only "omitted"
 * leaves the stored value alone. `dialpad-work-list.tsx`'s existing
 * `if (!sipContact) return` guard is the same idea, enforced earlier; this
 * covers the call sites that still need to fire (mark the agent Available)
 * even when there is no good tab identity to publish.
 *
 * Does NOT fix: the 193 stale pointers left by campaigns already joined and
 * then abandoned without a clean leave - that is `handleLeaveCampaign` never
 * calling the server, a separate defect in the opposite direction.
 */
export function sipContactField(sipContact: string | null | undefined): { sip_contact?: string } {
    // Trimmed before the decision, not after: the server does
    // sip_contact.trim().slice(0, 200), so a whitespace-only value trims to
    // "" there too - matching that here closes the gap a second reviewer
    // found in the first version, where '   ' slipped past a bare truthiness
    // check and wrote an effectively-empty ring_contact anyway.
    const trimmed = String(sipContact ?? "").trim();
    return trimmed ? { sip_contact: trimmed } : {};
}

/**
 * What to spread into a `makeCallQueueAvailable` body for the paths that are
 * only refreshing a queue row after a call ends - a disposition save, a
 * wrap-up timer expiring - not declaring the agent's availability.
 *
 * Bug found 30 Sep 2026: `duty` is not a stored field. campaign-api computes
 * it fresh on every read from the `status` string on each of a person's
 * queue-agent rows (`QueueRepository.dutyOfRow`: "Available" -> on_duty, "On
 * Break" -> on_break). `setAgentQueueStatus` writes `status` unconditionally
 * whenever it is sent, with no awareness that doing so can BE a duty change,
 * and does not touch `last_status_change` - so for an agent on more than one
 * queue a real break (which updates every row and the timestamp) correctly
 * wins the multi-row tiebreak, but an agent whose only queue membership is
 * one campaign has no tiebreak to win: that single row's status is their
 * whole computed duty. Four call sites sent `status: 'Available'`
 * unconditionally on every call-completion, with no idea that could flip
 * someone's duty back from break/off-duty to on_duty mid-shift, with no
 * human action in between - reported as "off-duty and on-break agents keep
 * receiving queue calls, and are moved to on-duty automatically."
 *
 * None of these four call sites mean to say anything about availability -
 * their job is saving a disposition or ending a wrap-up timer. So `status`
 * is never sent from here, only `state`, which keeps updateData non-empty
 * (the server 400s on an empty update) without touching duty at all -
 * `dutyOfRow` never reads `state` except to detect "logged out", which
 * "Waiting" never matches. The same omit-vs-send distinction as
 * `sipContactField` above, and the same reason: the server treats "sent" and
 * "not sent" as different claims, so a path making no claim should send
 * neither field it has no claim about.
 *
 * Deliberately UNCHANGED: every call site where a human is deliberately
 * joining or asking to ring here (handleRingThisTab, launchCampaign,
 * runAutoJoin, the ring-claim effects) - those genuinely mean "I am
 * available," and still send status.
 *
 * Does NOT fix: the underlying design debt, that duty has no field of its
 * own and any caller can change it by accident. Recorded as debt, not fixed
 * here - a blanket duty check inside setAgentQueueStatus would block the
 * legitimate case of someone on break deliberately joining a campaign, and
 * that endpoint cannot currently tell the two apart.
 */
export const AUTOMATIC_AVAILABILITY_REFRESH = { state: "Waiting" } as const;

/**
 * 13 Oct 2026: the shape above stopped being accepted. campaign-api's Joi
 * rule for POST /api/call-queue/agent/status (`agentStatusValidation`) now
 * has `status: Joi.string().required()`, so every post-call refresh came
 * back 422 "Status is required" - the toast the owner saw on pressing Done
 * after a Progressive call, and the agent's row was never put back to
 * Waiting by that press.
 *
 * So a status has to be sent, and the 30 Sep lesson above still holds: it
 * must not be a duty claim. The status sent is therefore the one that keeps
 * the person's duty exactly where it is - "On Break" for someone on a break,
 * "Logged Out" for someone off duty, "Available" for someone on duty. A
 * change asked for during the call (`pending`) is what the queue service
 * applies the moment the call ends, so it is the duty that counts by the
 * time the wrap-up is done. When the duty is not known at all the refresh
 * sends "Available", which is what every join and ring-here call sends and
 * what these four sites sent before 30 Sep.
 */
export type DutyForRefresh =
    | { duty?: string | null; pending?: { duty?: string | null } | null }
    | null
    | undefined;

export function statusKeepingDuty(mine: DutyForRefresh): "Available" | "On Break" | "Logged Out" {
    const duty = String(mine?.pending?.duty || mine?.duty || "").trim();
    if (duty === "on_break") return "On Break";
    if (duty === "off_duty") return "Logged Out";
    return "Available";
}

export function automaticAvailabilityRefresh(mine: DutyForRefresh): { status: string; state: "Waiting" } {
    return { status: statusKeepingDuty(mine), ...AUTOMATIC_AVAILABILITY_REFRESH };
}
