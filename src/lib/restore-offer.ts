/* What a refused restore means, and what to put in front of the administrator.
 *
 * -----------------------------------------------------------------------------
 * THE SITUATION
 *
 * Removing somebody is a soft delete, and for 72 hours Restore brings them
 * back on their old extension. Their extension is NOT held for them in that
 * window, so somebody else can be given it in the meantime. The old server
 * simply failed at that point.
 *
 * The C12 service half (backend-patches/default-api/c12-service-half/) refuses
 * instead, with 409 `EXTENSION_TAKEN_SINCE_REMOVAL`, naming who holds the
 * number now and offering the next free one in `data.retry`. Sending
 * `use_next_free_extension` accepts the offer, and the move happens in the same
 * transaction as the un-delete.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS IS A MODULE AND NOT AN `if` IN THE SCREEN
 *
 * Three states have to be told apart and only one of them has a button:
 *
 *   · the offer          — 409 EXTENSION_TAKEN_SINCE_REMOVAL with a retry
 *   · any other refusal  — the server's own message, and nothing to press
 *   · the route absent   — an older server, where the screen must behave
 *                          exactly as it did before this was written
 *
 * And the offer can go stale between being made and being taken, which is the
 * one that can loop. NEVER OFFERING TWICE FOR THE SAME NUMBER is the rule that
 * stops it: a second refusal naming the number we already offered is shown as
 * a message, not as another button. A different number is a genuinely new
 * offer and is shown once.
 *
 * No React and no I/O. See tests/restore-offer-test.cjs.
 */

import { c12RefusalCode, c12RefusalHolder, describeC12Error, isC12Absent, isC12Conflict } from '@/lib/c12-api';

/** The code the C12 restore service sends when the old extension is gone. */
export const EXTENSION_TAKEN_SINCE_REMOVAL = 'EXTENSION_TAKEN_SINCE_REMOVAL';

/** And when it cannot offer anything instead. */
export const NO_FREE_EXTENSION = 'NO_FREE_EXTENSION';

/** What to send back to take the offer. */
export const ACCEPT_OFFER_BODY = { use_next_free_extension: true } as const;

export interface RestoreOffer {
  kind: 'offer';
  /** Who holds the old number now, for the sentence. */
  holderName: string;
  /** 'user', 'room', 'queue' and so on, as the server labelled it. */
  holderKind: string;
  /** The extension they had when they were removed. */
  oldExtension: string;
  /** The one being offered instead. */
  nextExtension: string;
  /** The whole question, already written. */
  question: string;
  /** The Restore button's label, which names the number it will use. */
  acceptLabel: string;
}

export interface RestoreMessage {
  kind: 'message';
  text: string;
}

/** An older server. The screen keeps whatever it did before. */
export interface RestoreUnhandled {
  kind: 'unhandled';
}

export type RestoreDecision = RestoreOffer | RestoreMessage | RestoreUnhandled;

/** 'room' -> 'the room', so the sentence reads. Unknown kinds say nothing. */
const holderWord = (kind: string): string => {
  const word = String(kind || '').trim().toLowerCase();
  if (word === 'user' || word === 'person') return '';
  if (!word) return '';
  return `the ${word} `;
};

const refusalData = (error: any): any => error?.response?.data?.data ?? null;

/**
 * Read a failed restore.
 *
 * `alreadyOffered` is the extension this screen has already put a button
 * behind for this person, or '' when it has offered nothing. It is the whole
 * loop guard: an offer that comes back naming the same number has already been
 * refused once by reality, and pressing the same button again would be asking
 * the same question forever.
 */
export const decideRestoreRefusal = (
  error: any,
  alreadyOffered: string = '',
): RestoreDecision => {
  /* An older server has no idea what any of this is. Nothing on the screen
     changes, and the API client's own toast is the whole behaviour. */
  if (isC12Absent(error)) return { kind: 'unhandled' };

  const code = c12RefusalCode(error);

  if (isC12Conflict(error) && code === EXTENSION_TAKEN_SINCE_REMOVAL) {
    const data = refusalData(error);
    const holder = c12RefusalHolder(error);
    const next = String(data?.next_free_extension ?? '').trim();
    const takesOffer = Boolean(data?.retry?.use_next_free_extension);
    const oldExtension = String(holder?.extension ?? data?.person?.extension ?? '').trim();
    const person = String(data?.person?.name ?? '').trim();
    const holderName = String(holder?.name ?? '').trim();

    /* No number to move them to, or a server that named one without offering
       it: there is nothing to press, so say what happened and stop. */
    if (!next || !takesOffer) return { kind: 'message', text: describeC12Error(error, 'Could not restore.') };

    /* THE LOOP GUARD. We already offered this exact number and the server has
       now refused it too. Showing the same button again would ask forever. */
    if (alreadyOffered && alreadyOffered === next) {
      return {
        kind: 'message',
        text:
          `Extension ${next} was taken as well while this was being saved. ` +
          `${person || 'They'} has not been restored. Try again to see the next free number.`,
      };
    }

    const who = holderName ? `${holderWord(holder?.kind ?? '')}${holderName}` : 'somebody else';
    return {
      kind: 'offer',
      holderName,
      holderKind: String(holder?.kind ?? ''),
      oldExtension,
      nextExtension: next,
      question:
        `${person ? `${person}'s` : 'Their'} old extension ${oldExtension} now belongs to ${who}. ` +
        `Restore ${person || 'them'} on ${next} instead?`,
      acceptLabel: `Restore on ${next}`,
    };
  }

  /* Everything else — no free extension left, out of the 72 hours, no licence,
     not an administrator. The server and this screen read the same rules, so
     the server's sentence is the right one and a paraphrase here would be a
     second wording of one rule. */
  return { kind: 'message', text: describeC12Error(error, 'Could not restore.') };
};
