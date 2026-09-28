/* Outside-number ("pstn") rows in a person's ring list, made safe on save.
 *
 * users.call_forwarding.incoming_calls.device_options[] holds one row per
 * device that rings: the browser, each desk phone, the mobile app, and one
 * "outside number" row (type "pstn") for the person's own mobile or any other
 * phone the carrier can dial. The switch (person_endpoints.py) rings that row
 * only when it is switched on AND carries a usable number: digits only, 7 to
 * 15 of them. Anything else is skipped with "pstn (no number)".
 *
 * Until 10 Sep 2026 every live user's row was stored switched ON with no
 * number at all, so the row looked live on screen and never rang anywhere.
 * The screen now says so, but the screen is not the only client (older
 * builds, the mobile app, imports), so the rule is enforced here, on save:
 *
 *   - a usable number is stored as digits only ("+1 (415) 555-0100" -> "14155550100"),
 *     exactly the form the switch dials;
 *   - a row switched on without a usable number is switched OFF, so what is
 *     stored never claims to ring;
 *   - an unusable number (too short, too long, letters) is cleared.
 *
 * Nothing else in call_forwarding is touched. The function never throws and
 * passes through anything that is not the expected shape unchanged, so an
 * unrelated save can never be blocked by it.
 */

export const OUTSIDE_NUMBER_MIN_DIGITS = 7;
export const OUTSIDE_NUMBER_MAX_DIGITS = 15;

/** Digits only, 7 to 15 of them, or "" when the value is not a dialable number. */
export function outsideNumberDigits(value: unknown): string {
    const digits = String(value ?? "").replace(/\D/g, "");
    return digits.length >= OUTSIDE_NUMBER_MIN_DIGITS && digits.length <= OUTSIDE_NUMBER_MAX_DIGITS
        ? digits
        : "";
}

export interface NormalisedForwarding {
    /** The call_forwarding value to store (a copy; the input is not mutated). */
    value: any;
    /** Human-readable notes on what changed, empty when nothing did. */
    changed: string[];
}

const isOn = (status: unknown): boolean =>
    status === true || status === 1 || status === "1" || status === "true";

/** Apply the outside-number rule to every pstn row of a call_forwarding value. */
export function normaliseForwardingRows(callForwarding: any): NormalisedForwarding {
    const changed: string[] = [];
    if (!callForwarding || typeof callForwarding !== "object" || Array.isArray(callForwarding)) {
        return { value: callForwarding, changed };
    }
    const incoming = callForwarding.incoming_calls;
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.device_options)) {
        return { value: callForwarding, changed };
    }
    const rows = incoming.device_options.map((row: any) => {
        if (!row || typeof row !== "object" || String(row.type) !== "pstn") return row;
        const raw = row.number;
        const digits = outsideNumberDigits(raw);
        const next = { ...row };
        if (digits) {
            if (String(raw) !== digits) {
                next.number = digits;
                changed.push(`outside number stored as digits (${digits})`);
            }
            return next;
        }
        if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
            next.number = "";
            changed.push("outside number was not dialable (7 to 15 digits) and was cleared");
        }
        if (isOn(row.status)) {
            next.status = false;
            changed.push("outside-number row switched off: it has no number to ring");
        }
        return next;
    });
    if (changed.length === 0) {
        return { value: callForwarding, changed };
    }
    return {
        value: {
            ...callForwarding,
            incoming_calls: { ...incoming, device_options: rows },
        },
        changed,
    };
}
