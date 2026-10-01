/* Why the Save button on a My Account screen is greyed out.
 *
 * A disabled button with nothing beside it is the same problem as an inert
 * control wearing a different hat: the person acts, nothing happens, and the
 * screen does not say why. The sentence comes from the gate itself
 * (`lib/account-record-save`), so the words a person reads here and the words
 * a refused save would have used are always the same words.
 *
 * Only the failed-load case is worth interrupting somebody for — it is the one
 * that means "your settings are not on this screen". "Still loading" and "a
 * save is already running" resolve on their own within a second, and a banner
 * that flashes on every page load teaches people to ignore banners.
 */

import { AlertTriangle } from 'lucide-react';

interface SaveBlockedNoteProps {
  /** `gate.reason` from `accountSaveGate`, or null when the save may proceed. */
  reason: string | null;
  /** True only for the reason worth showing. Pass `accountLoadState(...).loadFailed`. */
  show: boolean;
}

export const SaveBlockedNote = ({ reason, show }: SaveBlockedNoteProps) => {
  if (!show || !reason) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
    >
      <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
      <p className="leading-relaxed">{reason}</p>
    </div>
  );
};

export default SaveBlockedNote;
