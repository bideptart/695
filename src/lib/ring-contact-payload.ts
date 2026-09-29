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
