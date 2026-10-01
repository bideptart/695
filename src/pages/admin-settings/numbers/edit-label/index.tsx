import { FC, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { CloseIcon } from '@/assets/icons';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { callForwarding, updateDidLabel } from '@/services/api';
import NumberCallerIdName from '../number-caller-id-name';
import {
  LABEL_MAX_LENGTH,
  buildLabelPatch,
  checkLabel,
  isFaxLine,
  labelOf,
  normaliseLabel,
} from '@/lib/number-labels';
import { canRename } from '@/lib/number-row-actions';

/**
 * Naming one number.
 *
 * Three numbers can ring the same line, and until now the only thing telling
 * them apart on this screen was the digits. A label is the few words that say
 * which is which — "Accounting voicemail", "Invoice footer", "Partner line".
 *
 * The two sentences at the foot are not boilerplate. A label saved here rides
 * inside the number's call-handling record, because that is the only part of a
 * number the platform lets anything change — so removing that number's
 * forwarding, or releasing the number, takes the label with it. Somebody who
 * writes thirty labels and then tidies up a number's routing should have been
 * told that beforehand, not discovered it afterwards.
 *
 * It is also the only per-number editor there is, so the caller-ID name for one
 * number lives here too, as its own panel with its own Save. The two are stored
 * in different places and neither save touches the other.
 */

interface EditNumberLabelProps {
  did: any;
  open: boolean;
  onClose: () => void;
}

const EditNumberLabel: FC<EditNumberLabelProps> = ({ did, open, onClose }) => {
  const queryClient = useQueryClient();
  const [value, setValue] = useState<string>(() => labelOf(did));

  /* A fax line is named in its own column and nowhere else. It has no call
     handling to keep a label in and no caller ID to name, so for a fax line
     this dialog is the label alone: no fallback into the call-handling record,
     no caller-ID panel, and a footnote that is true of the column. */
  const fax = isFaxLine(did);
  const allowed = canRename(did);
  const check = checkLabel(value);
  const normalised = normaliseLabel(value);
  const unchanged = normalised === labelOf(did);

  /* Save the label to the number's own column first. That is the durable home
     — it survives Remove forwarding and Release, which both wipe the
     call-handling blob. If the column route is not bound yet the API answers
     404, and we fall back to writing the name into the blob exactly as before,
     so a label is never lost while the backend catches up. Any other error is
     a real failure and is surfaced. */
  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const durableName = normaliseLabel(value);
      try {
        return await updateDidLabel({ uuid: String(did.uuid), did_name: durableName });
      } catch (error: any) {
        if (error?.response?.status === 404 && !fax) {
          const patch = buildLabelPatch(did, value);
          if (patch) return await callForwarding(patch);
        }
        throw error;
      }
    },
    onSuccess: () => {
      invalidateNumberLists(queryClient);
      handleAlert({
        text: normalised ? 'Label saved.' : 'Label cleared.',
        type: 'success',
      });
      onClose();
    },
    /* A failed save must not read as success: the admin would carry on
       believing the number is named, and the next person to see it would not
       know why it is not. */
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'The label could not be saved. Please try again.',
        type: 'error',
      });
    },
  });

  const handleSave = () => {
    /* Guard on the same conditions the blob write needs, so the button never
       fires a save that both paths would reject. The mutation reads did/value
       from closure and picks the durable column route first. */
    if (!canRename(did).ok || !checkLabel(value).ok) return;
    mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-lg p-4" showCloseButton={false}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <DialogTitle className="text-md font-semibold text-gray-900">Edit number</DialogTitle>
            <div className="text-sm text-gray-800">{did?.did_number}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer opacity-70 transition-opacity hover:opacity-100"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        </div>

        {allowed.ok ? (
          <div className="mt-3 flex flex-col gap-2">
            <Input
              label="Label"
              placeholder={fax ? 'Accounts fax' : 'Accounting voicemail'}
              value={value}
              maxLength={LABEL_MAX_LENGTH}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
              error={check.ok ? undefined : check.reason}
            />
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>Shown beside this number wherever numbers are listed.</span>
              <span>
                {normalised.length}/{LABEL_MAX_LENGTH}
              </span>
            </div>
            {/* Said plainly and up front, because it is the one thing about this
                label a person cannot work out from the screen. */}
            <p className="mt-1 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-800">
              {fax
                ? 'The label is kept with the fax number itself, so it stays until you change it.'
                : "The label is kept with this number's call handling, so removing its forwarding or releasing the number clears it. It appears on these admin screens only — it is not shown on the softphone or in call history."}
            </p>
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-800">
            {allowed.reason}
          </p>
        )}

        {/* Its own store and its own Save, so it stands apart from the label.
            Not for a fax line: a number that makes no calls has no caller ID. */}
        {fax ? null : <NumberCallerIdName did={did} />}

        <DialogFooter>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="transparent" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!allowed.ok || !check.ok || unchanged || isPending}
              onClick={handleSave}
            >
              {isPending ? 'Saving...' : 'Save label'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditNumberLabel;
