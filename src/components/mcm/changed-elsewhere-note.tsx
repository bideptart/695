/* "This was changed elsewhere — we kept both where we could."
 *
 * Shown after a save that landed on top of somebody else's change: another tab,
 * a phone, or an administrator editing the same person. The save went through —
 * this is not a warning that something failed, and it is worded so nobody reads
 * it as one.
 *
 * It names the fields that moved, because a person who is told only that
 * "something changed" has to go and check every screen. Amber rather than red:
 * nothing was lost, and red here would send people looking for damage.
 *
 * The sentence itself is built in `lib/account-concurrency.ts` so the three
 * screens cannot word it three ways.
 */

import { Info } from 'lucide-react';

import { CHANGED_ELSEWHERE_MESSAGE } from '@/lib/account-concurrency';

interface ChangedElsewhereNoteProps {
  /** `changedElsewhere` from `useRebasedSave`. Empty means nothing to say. */
  keys: readonly string[];
  /** Dismiss, for a note that has been read. Omit to leave it in place. */
  onDismiss?: () => void;
}

export const ChangedElsewhereNote = ({ keys, onDismiss }: ChangedElsewhereNoteProps) => {
  if (!keys || keys.length === 0) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <Info className="mt-0.5 size-4 flex-none" aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-relaxed">{CHANGED_ELSEWHERE_MESSAGE(keys)}</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="flex-none rounded px-2 py-0.5 text-xs font-medium underline underline-offset-2 hover:bg-amber-100"
        >
          Got it
        </button>
      ) : null}
    </div>
  );
};

export default ChangedElsewhereNote;
