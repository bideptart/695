import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { allNumbersList, faxReassignLine, getUserList } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { isFaxLine } from '@/lib/number-labels';
import { PEOPLE_MAX_PAGES, fetchAllPages } from '@/lib/fetch-all-pages';
import { faxRefusalOf } from '@/lib/fax-licence';
import { holderName } from '@/lib/number-row-actions';
import {
  forgetPendingPurchase,
  handOverOffers,
  handOverQuestion,
  pendingOwnerOf,
  pendingPurchaseNotice,
  reconcilePendingPurchases,
  viewPendingPurchases,
  type HandOverOffer,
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
 * WHAT THIS PANEL MAY DO WITH A NOTE (2 Oct 2026). A note is something found
 * in the browser's storage, not something the server said. So:
 *
 *   - it is read only if it was written for the person signed in, in their
 *     company, less than a day ago; any other note is deleted, unread
 *     (lib/pending-number-purchases.ts);
 *   - it is never acted on. This panel used to hand an arrived fax line to
 *     whoever the note named, by itself, the moment the number appeared. It
 *     now SHOWS that the line has arrived and who the note says it was for,
 *     and changes whose line it is only when somebody presses the button and
 *     then confirms a question that names the number and the person;
 *   - the person's name in that question is the server's name for the id in
 *     the note, never the name written in the note. A note naming somebody the
 *     server does not list on this account is dropped.
 */
const ProvisioningPanel = () => {
  const queryClient = useQueryClient();
  const { user } = useUser();
  /* Null until the signed-in person and their company are both known; while it
     is null nothing is read and nothing is removed. */
  const ownerUserUuid = pendingOwnerOf(user)?.userUuid ?? '';
  const ownerCompanyUuid = pendingOwnerOf(user)?.companyUuid ?? '';
  const owner = useMemo(
    () => (ownerUserUuid && ownerCompanyUuid ? { userUuid: ownerUserUuid, companyUuid: ownerCompanyUuid } : null),
    [ownerUserUuid, ownerCompanyUuid],
  );

  const [tick, setTick] = useState(0);
  const [rows, setRows] = useState<PendingPurchaseView[]>([]);
  const [offers, setOffers] = useState<HandOverOffer[]>([]);
  /* The offer somebody has pressed the button on, and is being asked about. */
  const [asking, setAsking] = useState<HandOverOffer | null>(null);
  const [refusal, setRefusal] = useState('');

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
    setRows(viewPendingPurchases(liveNumbers, owner));
    /* A line that is not a fax line after all has nothing to hand over. */
    const next = handOverOffers(liveNumbers, owner).filter((offer) => offer.line?.uuid && isFaxLine(offer.line));
    setOffers((current) =>
      current.length === next.length &&
      current.every(
        (offer, i) =>
          offer.didNumber === next[i].didNumber &&
          offer.assignToUuid === next[i].assignToUuid &&
          offer.line === next[i].line,
      )
        ? current
        : next,
    );
  }, [liveNumbers, tick, owner]);

  /* Who the ids in the notes are, according to the server - asked only when
     there is an offer to show. */
  const { data: people, isSuccess: peopleKnown } = useQuery({
    queryKey: ['faxLinePeople'],
    queryFn: () => fetchAllPages(getUserList, {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: (list: any[]) =>
      (list || [])
        .map((row) => ({
          uuid: String(row?.uuid || ''),
          name: [row?.first_name, row?.last_name].filter(Boolean).join(' ') || String(row?.name || row?.email || ''),
        }))
        .filter((row) => row.uuid && row.name),
    enabled: offers.length > 0,
    staleTime: 60_000,
  });
  const nameOf = (uuid: string): string => (people || []).find((row) => row.uuid === uuid)?.name ?? '';

  /* A note that names nobody the server lists on this account is not an offer
     of anything. It is dropped rather than left waiting. */
  useEffect(() => {
    if (!peopleKnown || !owner) return;
    const known = new Set((people || []).map((row) => row.uuid));
    const strangers = offers.filter((offer) => !known.has(offer.assignToUuid));
    if (!strangers.length) return;
    strangers.forEach((offer) => forgetPendingPurchase(offer.didNumber, owner));
    setOffers((current) => current.filter((offer) => known.has(offer.assignToUuid)));
  }, [peopleKnown, people, offers, owner]);

  /* A number that turned up is no longer pending, and the table below should
     show it - so drop the note and let the real lists refetch. A note that is
     still an offer is kept until it is answered. */
  const arrivedSignature = useMemo(
    () => (liveNumbers || []).map((n: any) => n?.did_number).join('|'),
    [liveNumbers],
  );
  useEffect(() => {
    if (!arrivedSignature || !owner) return;
    const before = viewPendingPurchases(liveNumbers, owner).length;
    reconcilePendingPurchases(liveNumbers, owner);
    if (viewPendingPurchases(liveNumbers, owner).length !== before) invalidateNumberLists(queryClient);
  }, [arrivedSignature, owner]);

  const dismissOffer = (offer: HandOverOffer) => {
    forgetPendingPurchase(offer.didNumber, owner);
    setOffers((current) => current.filter((row) => row.didNumber !== offer.didNumber));
  };

  /* The only place a line changes hands, and only after the question below
     was answered. Through the fax line's own call, which changes whose line it
     is and nothing else; the number-assign a call number uses also writes call
     handling onto the number, and the server refuses that for a fax line. */
  const { mutate: handOver, isPending: handingOver } = useMutation({
    mutationFn: (offer: HandOverOffer) =>
      faxReassignLine({ uuid: String(offer.line.uuid), assign_to_user_uuid: offer.assignToUuid }),
    onSuccess: (_answer, offer) => {
      handleAlert({ text: `${offer.lineNumber} now belongs to ${nameOf(offer.assignToUuid)}.`, type: 'success' });
      dismissOffer(offer);
      setAsking(null);
      invalidateNumberLists(queryClient);
      queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
      queryClient.invalidateQueries({ queryKey: ['faxAssignedDidNumbers'] });
    },
    onError: (error: any) =>
      setRefusal(faxRefusalOf(error) || 'The fax line could not be changed. Nothing about it has changed.'),
  });

  const shownOffers = offers.filter((offer) => nameOf(offer.assignToUuid));
  if (!rows.length && !shownOffers.length) return null;

  const question = asking
    ? handOverQuestion(asking.lineNumber, nameOf(asking.assignToUuid), holderName(asking.line) || null)
    : null;

  return (
    <div className="mb-3 flex flex-col gap-2">
      {shownOffers.map((offer) => {
        const name = nameOf(offer.assignToUuid);
        const holder = holderName(offer.line);
        return (
          <div
            key={`offer-${offer.didNumber}`}
            data-testid="pending-handover"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5"
          >
            <span className="flex shrink-0 items-center gap-2">
              {/* The number as the server lists it, not as the note wrote it. */}
              <span className="text-sm font-semibold text-gray-900">{offer.lineNumber}</span>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                Fax · Arrived
              </span>
            </span>
            <p className="text-xs text-gray-600">
              This fax line has arrived. A note in this browser says it was ordered for {name}.{' '}
              {holder ? `It belongs to ${holder} now.` : 'It is not assigned to anyone yet.'} Nothing has been
              changed.
            </p>
            <span className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setRefusal('');
                  setAsking(offer);
                }}
              >
                Give it to {name}…
              </Button>
              <button
                type="button"
                onClick={() => dismissOffer(offer)}
                className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                aria-label={`Dismiss ${offer.lineNumber}`}
                title="Dismiss: leave the line as it is"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          </div>
        );
      })}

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
                forgetPendingPurchase(row.didNumber, owner);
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

      <Dialog open={Boolean(asking)} onOpenChange={(next) => !next && !handingOver && setAsking(null)}>
        <DialogContent className="sm:max-w-md" data-testid="pending-handover-confirm">
          <DialogTitle>{question?.title}</DialogTitle>
          <p className="text-sm text-muted-foreground">{question?.text}</p>
          {refusal ? (
            <p role="alert" className="text-sm text-red-700" data-testid="pending-handover-refusal">
              {refusal}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(null)} disabled={handingOver}>
              Leave it as it is
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => asking && handOver(asking)}
              disabled={!asking || handingOver}
            >
              {handingOver ? 'Saving…' : question?.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ProvisioningPanel;
