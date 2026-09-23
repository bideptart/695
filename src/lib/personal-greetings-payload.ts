/* The body of a save from My Account > Greetings.
 *
 * -----------------------------------------------------------------------------
 * THE DEFECT THIS FIXES: two of the four slots were saved under a name the
 * switch never looks at.
 *
 * The screen's form fields are named `welcome_greeting`, `voicemail`,
 * `ring_tone` and `on_hold_music` — the same four the admin editor and the
 * company page use. On the way out, the page renamed two of them:
 *
 *     welcome_greeting  ->  welcome        written
 *     on_hold_music     ->  hold           written
 *     ring_tone         ->  ring_tone      written
 *     voicemail         ->  voicemail      written
 *
 * The router on 104.194.8.181 reads the person's record by the LONG names. In
 * `/opt/fs-xml-api-1.2.5/dialplan_service.py`, `call_audio_actions` loops over
 * `("ring_tone", "on_hold_music", "welcome_greeting")` and `greeting_file_for`
 * looks each one up through `_first_greeting_block`, whose only alias list —
 * `GREETING_SLOT_KEYS` — covers `voicemail` and nothing else.
 *
 * So `ring_tone` and `voicemail` matched and played. `welcome` and `hold` never
 * did. The screen hid it by reading BOTH spellings back when it hydrated, so it
 * always showed you the choice it had just failed to make real.
 *
 * Measured on the live central database on 181, 20 September 2026, over the
 * 4,185 `users` rows holding valid greetings JSON:
 *
 *     welcome            4,162      welcome_greeting      23
 *     hold               4,162      on_hold_music         23
 *     ring_tone          4,185      voicemail          4,185
 *
 * Nine of those are not empty placeholders: 5 people have an enabled welcome
 * greeting with a filename under `welcome`, and 4 have enabled hold music under
 * `hold`. Each of them picked a recording, was told it was saved, and has never
 * once had it play. `ring_tone` and `voicemail` at 4,185 are the control — the
 * same query, the same column, the one spelling both sides agree on.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS DOES, AND WHAT IT DELIBERATELY DOES NOT DO
 *
 * It writes each slot under BOTH names. Additive on purpose: the short names
 * are on 4,162 records and are read in at least two places in this app
 * (this page's own hydration, and `people/update-forwarding` line 962, which
 * falls back to `welcome`/`hold`). Dropping them to tidy up would fix the
 * switch and break the screens, which is the same trade this defect already
 * made once, in the other direction.
 *
 * It also starts from the STORED record rather than from nothing. The old save
 * wrote a fresh four-key object over the whole column, so a person saving here
 * deleted the `welcome_greeting` an admin had set for them. That is most of why
 * only 23 records carry the long names.
 *
 * It does NOT repair the nine records that already hold a real choice under the
 * short name only. They are fixed when that person next presses Save, and not
 * before. A one-off backfill is a server job, it is not this change, and it is
 * on the board as its own row.
 *
 * No React and no I/O. See tests/personal-greetings-payload-test.cjs.
 */

/** Form field name -> the older short name the same slot has also been stored under. */
export const GREETING_LEGACY_KEYS = {
  welcome_greeting: 'welcome',
  voicemail: 'voicemail',
  ring_tone: 'ring_tone',
  on_hold_music: 'hold',
} as const;

export type GreetingSlotKey = keyof typeof GREETING_LEGACY_KEYS;

export const GREETING_SLOT_KEYS = Object.keys(GREETING_LEGACY_KEYS) as GreetingSlotKey[];

/** One stored slot, in the shape both the router and the screens read. */
export interface StoredGreetingSlot {
  enabled?: boolean;
  label?: string;
  value?: string;
  uuid?: string;
  is_default?: boolean | number;
  [key: string]: any;
}

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The record as it arrives — parsed, or as JSON text. */
export const parseGreetings = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (isPlainObject(value)) return value;
  try {
    const parsed = JSON.parse(String(value));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * One slot's value from the form.
 *
 * `uuid` and `is_default` travel with it because without them a stock recording
 * that plays fine right after picking it stops playing on the next page load:
 * the player only knows to fetch from the shared default folder, rather than
 * this company's, when it can see one of the two. See greeting-select.tsx.
 */
export const greetingSlotValue = (
  slot: GreetingSlotKey,
  formGreetings: Record<string, any>,
): StoredGreetingSlot => {
  const field = formGreetings?.[slot];
  return {
    enabled: field?.enabled,
    label: field?.value?.label,
    value: field?.value?.value,
    uuid: field?.value?.uuid,
    is_default: field?.value?.is_default,
  };
};

/**
 * The whole `greetings` column for a save from My Account > Greetings.
 *
 * `storedGreetings` is the person's record as loaded; `formGreetings` is the
 * form's `greetings` object. Keys this page does not own travel through
 * untouched, and each of the four slots it does own is written under both its
 * router name and its legacy name, so the switch finds it and the screens that
 * still read the short name keep working.
 */
export const buildPersonalGreetingsPayload = (
  storedGreetings: unknown,
  formGreetings: Record<string, any>,
): Record<string, any> => {
  const next: Record<string, any> = { ...parseGreetings(storedGreetings) };

  for (const slot of GREETING_SLOT_KEYS) {
    const value = greetingSlotValue(slot, formGreetings || {});
    const legacy = GREETING_LEGACY_KEYS[slot];

    /* Whatever else was on the stored slot — a company `override` flag, a key
       added later — is kept under it, with the form's five fields laid on top.
       Read separately for each name: the two copies can disagree today, and the
       form is the tie-breaker for exactly the five fields it owns. */
    const storedSlot = isPlainObject(next[slot]) ? next[slot] : {};
    const storedLegacy = isPlainObject(next[legacy]) ? next[legacy] : {};

    next[slot] = { ...storedSlot, ...value };
    if (legacy !== slot) next[legacy] = { ...storedLegacy, ...value };
  }

  return next;
};
