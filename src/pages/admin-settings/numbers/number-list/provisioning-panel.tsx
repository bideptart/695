import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { allNumbersList, faxReassignLine } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { isFaxLine } from '@/lib/number-labels';
import {
  forgetPendingPurchase,
  pendingPurchaseNotice,
  reconcilePendingPurchases,
  viewPendingPurchases,
  type PendingPurchaseView,
} from '@/lib/pending-number-purchases';

/* Fax numbers that were paid for the old way and have not arrived yet.
 *
 * NOTHING WRITES THESE ANY MORE. Until 1 Oct 2026 a fax number was bought in
 * one step that authorised a card and left the number to be ordered by a
 * payment webhook, and the browser kept a note of the purchase so the
 * inventory could say "setting up" in the meantime. A fax line is now added
 * with a fax licence (docs/FAX-LICENCE-MODEL.md): the licence is bought like
 * any add-on, the number is ordered when the line is added, and the dialog
 * does not say "done" before the line exists. There is no gap left to cover,
 * so no new note is made.
 *
 * The panel stays for the notes already in people's browsers. Somebody whose
 * old purchase stalled still needs to be told it could not be confirmed and
 * which number to quote to support, and deleting the panel would delete that
 * with it. When the last of those notes has been dismissed or has caught up
 * with the inventory, this file can go. */
const ProvisioningPanel = () => {
  const queryClient = useQueryClient();
  const [tick, setTick] = useState(0);
  const [rows, setRows] = useState<PendingPurchaseView[]>([]);

  /* Only polls while something is actually pending, and stops on its own once
     the strip is empty - an idle Numbers page must not sit and poll for ever. */
  const hasPending = rows.length > 0;
  const { data: liveNumbers = [] } = useQuery({
    queryKey: ['provisioningWatch', 'allNumbersList'],
    queryFn: () => allNumbersList({ page: 1, limit: 200 }),
    select: (response: any) => {
      const result =
        response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? response;
      if (Array.isArray(result)) return result;
      if (Array.isArray(result?.rows)) return result.rows;
      return [];
    },
    refetchInterval: hasPending ? 8000 : false,
    refetchOnWindowFocus: hasPending,
  });

  /* Re-read on every poll and on a one-second clock, so "3 minutes ago" moves
     and a row that quietly arrived disappears without anyone pressing refresh. */
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const next = viewPendingPurchases(liveNumbers);
    setRows(next);
  }, [liveNumbers, tick]);

  /* A line bought from somebody's row was bought FOR them, but could not be
     given to them at the time - the number did not exist yet. If it has now
     turned up, the intention recorded at purchase is carried out, once.

     Through the fax line's own call, which changes whose line it is and
     nothing else. This used to go through the number-assign a call number
     uses, which also writes call handling onto the number; the server now
     refuses that for a fax line, and nothing here may ask for it. */
  const assignedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
    const live = new Map<string, any>(
      (liveNumbers || [])
        .map((row: any) => [digits(row?.did_number ?? row?.number ?? row?.phone_number), row] as [string, any])
        .filter(([key]: [string, any]) => Boolean(key)),
    );

    /* Read from the store with an EMPTY live list on purpose: the normal view
       drops rows that have arrived, and an arrival is exactly what this needs
       to see. */
    const arrived = viewPendingPurchases([]).filter(
      (row) =>
        row.assignTo?.uuid &&
        !assignedRef.current.has(row.didNumber) &&
        live.has(digits(row.didNumber)),
    );

    arrived.forEach((row) => {
      assignedRef.current.add(row.didNumber);
      const number = live.get(digits(row.didNumber));
      /* Already theirs, or not a fax line after all: nothing to do. */
      if (!number?.uuid || !isFaxLine(number)) return;
      if (String(number?.user_uuid ?? '') === row.assignTo!.uuid) return;

      void faxReassignLine({ uuid: String(number.uuid), assign_to_user_uuid: row.assignTo!.uuid })
        .then(() => {
          handleAlert({
            text: `${row.didNumber} is ready and assigned to ${row.assignTo!.name}.`,
            type: 'success',
          });
          invalidateNumberLists(queryClient);
        })
        .catch(() => {
          handleAlert({
            text: `${row.didNumber} arrived but could not be given to ${row.assignTo!.name}. It is in Numbers — use Reassign fax line on its row.`,
            type: 'error',
          });
        });
    });
  }, [liveNumbers]);

  /* A number that turned up is no longer pending, and the table below should
     show it - so drop the note and let the real lists refetch. */
  const arrivedSignature = useMemo(
    () => (liveNumbers || []).map((n: any) => n?.did_number).join('|'),
    [liveNumbers],
  );
  useEffect(() => {
    if (!arrivedSignature) return;
    const before = viewPendingPurchases(liveNumbers).length;
    reconcilePendingPurchases(liveNumbers);
    if (viewPendingPurchases(liveNumbers).length !== before) invalidateNumberLists(queryClient);
  }, [arrivedSignature]);

  if (!rows.length) return null;

  return (
    <div className="mb-3 flex flex-col gap-2">
      {rows.map((row) => {
        const stalled = row.status === 'unconfirmed';
        /* The words live beside the rule that decides them
           (lib/pending-number-purchases.ts), so what this strip claims is
           tested without a browser. */
        const notice = pendingPurchaseNotice(row);
        return (
          <div
            key={row.didNumber}
            data-testid="pending-purchase"
            data-status={row.status}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2.5 ${
              stalled
                ? 'border-amber-300 bg-amber-50'
                : 'border-primary/30 bg-primary/5'
            }`}
          >
            <span className="flex shrink-0 items-center gap-2">
              {stalled ? null : (
                <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
              )}
              <span className="text-sm font-semibold text-gray-900">{row.didNumber}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  stalled ? 'bg-amber-100 text-amber-800' : 'bg-primary/10 text-primary'
                }`}
              >
                {notice.badge}
              </span>
            </span>

            <p className="text-xs text-gray-600">{notice.text}</p>

            <button
              type="button"
              onClick={() => {
                forgetPendingPurchase(row.didNumber);
                setRows((current) => current.filter((r) => r.didNumber !== row.didNumber));
              }}
              className="ml-auto rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label={`Dismiss ${row.didNumber}`}
              title="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default ProvisioningPanel;
