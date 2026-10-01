import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { allNumbersList, assignDIDNumber, removeAssignNumber } from '@/services/api';
import { assignPurchasedNumber } from '@/lib/assign-purchased-number';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import {
  forgetPendingPurchase,
  reconcilePendingPurchases,
  viewPendingPurchases,
  type PendingPurchaseView,
} from '@/lib/pending-number-purchases';

/* Numbers that have been paid for but have not arrived yet.
 *
 * A number purchase is not finished when the card clears. `buy-did-numbers`
 * authorizes the payment; the number is ordered afterwards by the Stripe
 * webhook, and the row in this very table is created only when that succeeds.
 * The old checkout said "Order Created Successfully" at the authorization and
 * closed, so a purchase that failed later left the customer with a success
 * message, no number, and nothing to look at. One was reported on 19 Sep.
 *
 * This is the inventory telling the truth in the meantime, the way any mature
 * system handles an asynchronous resource: the thing you paid for appears
 * immediately, carrying a status, and the status is what changes. Nothing here
 * claims the number exists - it says it is being set up, and says so until it
 * either arrives or has plainly taken too long.
 *
 * Per-browser, for now, because the server keeps no record between authorizing
 * and provisioning. When it does, these rows come from the server and this
 * panel reads them instead. */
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
     assigned at the time - the number did not exist yet. Now it does, so the
     intention recorded at purchase is carried out before the pending note is
     dropped. Assignment is attempted once per arrival; if it fails the number
     is still safely in the inventory, unassigned, and the toast says so rather
     than leaving somebody to wonder where their fax line went. */
  const assignedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
    const present = new Set(
      (liveNumbers || [])
        .map((row: any) => digits(row?.did_number ?? row?.number ?? row?.phone_number))
        .filter(Boolean),
    );

    /* Read from the store with an EMPTY live list on purpose: the normal view
       drops rows that have arrived, and an arrival is exactly what this needs
       to see. */
    const arrived = viewPendingPurchases([]).filter(
      (row) =>
        row.assignTo?.uuid &&
        !assignedRef.current.has(row.didNumber) &&
        present.has(digits(row.didNumber)),
    );

    arrived.forEach((row) => {
      assignedRef.current.add(row.didNumber);
      /* Not a bare assign. The number arrives held by whoever bought it - the
         payment intent names the buyer, and provisioning writes that onto the
         row - while the assign endpoint only takes numbers out of the spare
         pool. `liveNumbers` is passed so a number that is already on the right
         person is left completely alone rather than released and re-assigned,
         which would re-derive their caller ID for nothing.
         (lib/assign-purchased-number.ts) */
      void assignPurchasedNumber({
        didNumber: row.didNumber,
        personUuid: row.assignTo!.uuid,
        assign: assignDIDNumber,
        unassign: removeAssignNumber,
        liveNumbers,
      }).then((outcome) => {
        if (outcome === 'failed') {
          handleAlert({
            text: `${row.didNumber} arrived but could not be assigned to ${row.assignTo!.name}. It is in Numbers — assign it there.`,
            type: 'error',
          });
          return;
        }

        if (outcome === 'assigned') {
          handleAlert({
            text: `${row.didNumber} is ready and assigned to ${row.assignTo!.name}.`,
            type: 'success',
          });
        }
        invalidateNumberLists(queryClient);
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

  const minutes = (ms: number) => Math.max(1, Math.round(ms / 60000));

  return (
    <div className="mb-3 flex flex-col gap-2">
      {rows.map((row) => {
        const stalled = row.status === 'unconfirmed';
        return (
          <div
            key={row.didNumber}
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
                {row.isFax ? 'Fax · ' : ''}
                {stalled ? 'Taking longer than usual' : 'Setting up'}
              </span>
            </span>

            <p className="text-xs text-gray-600">
              {stalled ? (
                <>
                  Paid for {minutes(row.elapsedMs)} minutes ago and still not in your inventory.
                  If the order did not complete, the authorization is cancelled and your card is
                  not charged. Contact support with this number if it does not appear.
                </>
              ) : (
                <>
                  Payment authorized. The carrier is assigning this number - it will appear in the
                  list below on its own, usually within a minute.
                </>
              )}
            </p>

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
