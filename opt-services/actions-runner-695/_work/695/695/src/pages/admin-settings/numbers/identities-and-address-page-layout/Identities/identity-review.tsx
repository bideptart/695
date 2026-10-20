/* Identities are kept on 695 and checked by the company's admins (owner's
 * decision, 20 Oct 2026): the person fills the form and attaches documents,
 * the identity waits for review, and an admin marks it Verified or Rejected -
 * a rejection always says why, so the person knows what to fix. Nothing here
 * goes to the number supplier. The server (default-api IdentityLocalController)
 * refuses the review for anybody who is not an admin of the same company. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { fetchIdentityDocument, reviewIdentity } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { errorText } from '@/lib/request-error-redaction';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  pending: 'Waiting for review',
  approved: 'Verified',
  rejected: 'Rejected',
};

const BADGE: Record<ReviewStatus, string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  approved: 'border-green-300 bg-green-50 text-green-800',
  rejected: 'border-red-300 bg-red-50 text-red-700',
};

export const reviewStatusOf = (row: any): ReviewStatus => {
  const value = String(row?.status_identity || '').toLowerCase();
  return value === 'approved' || value === 'rejected' ? value : 'pending';
};

export const reviewNoteOf = (row: any): string => {
  const details = row?.identity;
  const review = details && typeof details === 'object' ? details._review : null;
  return String(review?.note || '').trim();
};

export const ReviewBadge = ({ row }: { row: any }) => {
  const status = reviewStatusOf(row);
  const note = status === 'rejected' ? reviewNoteOf(row) : '';
  return (
    <div className="flex flex-col gap-0.5">
      <span
        data-testid="identity-review-status"
        className={`inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-xs font-medium ${BADGE[status]}`}
      >
        {REVIEW_LABEL[status]}
      </span>
      {note ? <span className="max-w-[16rem] text-xs text-red-700">{note}</span> : null}
    </div>
  );
};

/** The Verify / Reject controls for one identity, and the reason box a rejection needs. */
export const ReviewActions = ({ row }: { row: any }) => {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const status = reviewStatusOf(row);
  const identityId = String(row?.identity_id || '');

  const { mutate, isPending } = useMutation({
    mutationFn: reviewIdentity,
    onSuccess: (_data, variables) => {
      handleAlert({
        text: variables.status === 'approved' ? 'Identity verified.' : 'Identity rejected. The reason is shown with it.',
        type: 'success',
      });
      setRejecting(false);
      setNote('');
      queryClient.invalidateQueries({ queryKey: ['getIdentityList'] });
    },
  });

  if (!identityId) return null;
  return (
    <>
      {status !== 'approved' ? (
        <Button
          type="button"
          variant="outline"
          className="h-8 px-3 text-xs"
          disabled={isPending}
          onClick={() => mutate({ identity_id: identityId, status: 'approved' })}
        >
          Verify
        </Button>
      ) : null}
      {status !== 'rejected' ? (
        <Button
          type="button"
          variant="outline"
          className="h-8 px-3 text-xs text-red-600"
          disabled={isPending}
          onClick={() => setRejecting(true)}
        >
          Reject
        </Button>
      ) : null}
      <Dialog open={rejecting} onOpenChange={(open) => !isPending && setRejecting(open)}>
        <DialogContent className="max-w-md">
          <DialogTitle>Reject this identity</DialogTitle>
          <label className="flex flex-col gap-1.5 text-sm" htmlFor="identity-reject-reason">
            <span className="font-medium">Why? The person sees this, so say what to fix.</span>
            <textarea
              id="identity-reject-reason"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. The passport has expired - please upload a current one."
              className="rounded-lg border border-gray-300 p-2 text-sm"
            />
          </label>
          <DialogFooter>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="transparent" disabled={isPending} onClick={() => setRejecting(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={isPending || !note.trim()}
                onClick={() => mutate({ identity_id: identityId, status: 'rejected', note: note.trim() })}
              >
                Reject
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/** Opens a saved document in a new tab, fetched with the sign-in. */
export const openIdentityDocument = async (uuid: string) => {
  /* Opened first, while the click still counts as the person's, so the
     browser does not block it as a pop-up. */
  const tab = window.open('', '_blank');
  try {
    const response: any = await fetchIdentityDocument(uuid);
    const url = URL.createObjectURL(response?.data);
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    tab?.close();
    handleAlert({ text: errorText(error) || 'This document could not be opened.', type: 'error' });
  }
};
