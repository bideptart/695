import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import PaymentScreen from '@/components/payment';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import Flag from '@/components/flag';
import { CARDS_TYPE } from '@/constants/common-const';
import { handleAlert } from '@/lib/utils';
import { formatMoney, moneyOrUnavailable } from '@/lib/billing-money';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { PEOPLE_MAX_PAGES, fetchAllPages } from '@/lib/fetch-all-pages';
import {
  buyAddon,
  faxAssignLine,
  getFaxAvailableDid,
  getFaxLicence,
  getUserList,
  quoteAddonQuiet,
  reserveFaxDidNumber,
} from '@/services/api';
import {
  FAX_COUNTRY_ISO,
  FAX_COUNTRY_LABEL,
  FAX_NUMBER_TYPE,
  FAX_NUMBER_TYPE_LABEL,
} from '@/lib/fax-offer';
import {
  DUE_TODAY_UNKNOWN,
  FAX_ADDON_KEY,
  faxLineStep,
  faxRefusalOf,
  isSupplierOutOfCredit,
  licenceLateText,
  licencePurchaseNotAllowed,
  licencePriceWords,
  lineAddedText,
  lineNotAddedAfterPurchaseText,
  lineNotAddedText,
  numberNotHeldText,
  readFaxLicence,
  supplierOutOfCreditText,
  setupFeeWords,
  waitForFaxLicence,
} from '@/lib/fax-licence';
import {
  FREE_QUOTE_TEXT,
  buyPayloadOf,
  freeBuyPayloadOf,
  isFreeQuote,
  quoteLines,
  type AddonQuote,
} from '@/lib/addon-purchase';
import { useCanBuyNumbers } from '@/pages/admin-settings/numbers/all-numbers/add-number-new/inline-add-number-drawer';

/* Give one person a fax line.
 *
 * A fax line needs a fax licence (docs/FAX-LICENCE-MODEL.md), and adding a
 * line is never itself a payment. So the first thing this dialog does is ask
 * the server where the company stands - `POST /api/fax/licence` - and what it
 * shows next follows from the answer (lib/fax-licence.ts, `faxLineStep`):
 *
 *   not on sale        the server's reason, and no number search
 *   a licence is spare the sentence saying so, a number, and the line is added
 *                      (`POST /api/fax/assign-line`). No card, no payment.
 *   none spare         the server's price, one-off fee and what is due today;
 *                      then ONE licence is bought through the add-on purchase
 *                      every other add-on uses (quote, card, buy); then, once
 *                      the licence shows on the account, the line is added.
 *   at the limit       said, and nothing is sold
 *
 * There is one place money is taken (the add-on purchase) and one place a
 * number is ordered (assign-line). The old combined purchase authorised a card
 * and left the number to a payment webhook, which is how somebody was charged
 * and got nothing they could see. Here a payment that succeeds and a number
 * that cannot be had leaves a spare licence and a message saying so.
 *
 * "Success" is said once, after assign-line has answered: the line exists.
 *
 * Fax attaches to a person. Opened from somebody's row it is for them; opened
 * from Numbers or the Add-ons page it asks who the line is for.
 */

interface Person {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
}

interface AddFaxLineDialogProps {
  open: boolean;
  /* Who the line is for. Null: the dialog asks. */
  person: Person | null;
  onClose: () => void;
}

const nameOf = (person: Person | null | undefined): string =>
  [person?.first_name, person?.last_name].filter(Boolean).join(' ') || person?.name || '';

/* How long a licence that was just paid for is waited for. The purchase
   normally writes it before `buy` answers; a card challenge or a slow payment
   webhook can make it later. Past this the dialog stops waiting and says what
   is true - it does not keep somebody staring at a spinner. */
const LICENCE_WAIT_MS = 45_000;
const LICENCE_POLL_MS = 2_500;

type Phase = 'choose' | 'pay' | 'waiting' | 'late';

const AddFaxLineDialog = ({ open, person, onClose }: AddFaxLineDialogProps) => {
  const queryClient = useQueryClient();
  const paymentRef = useRef<any>(null);
  const [areaCode, setAreaCode] = useState('');
  const [chosen, setChosen] = useState('');
  const [reservationId, setReservationId] = useState('');
  const [pickedUuid, setPickedUuid] = useState('');
  const [phase, setPhase] = useState<Phase>('choose');
  /* What happened last, when it was not what was asked for. */
  const [notice, setNotice] = useState('');
  /* Set when the supplier refused for want of credit: every number would fail
     the same way, so no further order (or licence payment) is offered until the
     dialog is opened again. */
  const [supplierBlocked, setSupplierBlocked] = useState(false);
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  /* Whether the server said the card payment went through. */
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  /* Set when the purchase was refused because this person may not buy a
     licence (a 403), to the sentence that says so. */
  const [purchaseNotAllowed, setPurchaseNotAllowed] = useState<string | null>(null);
  /* How many licences were held when the purchase began; the new one has
     arrived when the server reports more. */
  const heldBeforeRef = useRef(0);
  /* A wait that outlives the dialog must not write into it. */
  const openRef = useRef(open);
  openRef.current = open;

  /* Three digits narrow a national shelf to the customer's own town. Blank asks
     for anything the country has, which is the sensible default - most people
     do not care, and the ones who do will type. */
  const typedAreaCode = areaCode.replace(/\D/g, '').slice(0, 3);

  const {
    data: licence,
    isPending: licencePending,
    isError: licenceFailed,
    refetch: refetchLicence,
  } = useQuery({
    queryKey: ['faxLicence'],
    queryFn: () => getFaxLicence({}),
    select: readFaxLicence,
    enabled: open,
    retry: false,
    /* Asked afresh each time the dialog opens: what it offers depends on it. */
    staleTime: 0,
  });
  const step = faxLineStep(licence);
  const offersNumbers = step.kind === 'spare' || step.kind === 'buy';

  /* Everybody, not the first page: the person the line is for may be the
     two-hundred-and-first. */
  const { data: people = [] } = useQuery({
    queryKey: ['faxLinePeople'],
    queryFn: () => fetchAllPages(getUserList, {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: (rows: any[]) =>
      (rows || [])
        .map((row) => ({ uuid: String(row?.uuid || ''), name: nameOf(row) || String(row?.email || '') }))
        .filter((row) => row.uuid && row.name),
    enabled: open && !person,
    staleTime: 60_000,
  });

  /* Not asked for until the server has said a line can be added at all. */
  const { data: numbers = [], isFetching: searching, refetch: refetchNumbers } = useQuery({
    queryKey: ['faxNumbersForPerson', typedAreaCode],
    queryFn: () =>
      getFaxAvailableDid({
        country_code: FAX_COUNTRY_ISO,
        number_type: FAX_NUMBER_TYPE,
        did_filter_type: 'fax',
        ...(typedAreaCode ? { national_destination_code: Number(typedAreaCode) } : {}),
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result ?? res?.data?.result ?? res?.result;
      return ((Array.isArray(result) ? result : result?.rows || []) as any[]).filter(
        (row: any) => row?.phone_number,
      );
    },
    enabled: open && offersNumbers,
  });

  /* The list is rebuilt whenever the area code changes, so a number chosen
     under the old search must not stay selected - it may no longer be offered,
     and holding a number nobody can see is how somebody ends up with a line
     they did not pick. Only while choosing: once a number is held it is the
     held one that matters, not whether it is still on the shelf. */
  useEffect(() => {
    if (phase !== 'choose' || adding) return;
    if (chosen && !numbers.some((row: any) => String(row?.phone_number) === chosen)) setChosen('');
  }, [numbers, chosen, phase, adding]);

  useEffect(() => {
    if (open) return;
    setAreaCode('');
    setChosen('');
    setReservationId('');
    setPickedUuid('');
    setPhase('choose');
    setNotice('');
    setSupplierBlocked(false);
    setPurchaseNotAllowed(null);
    setAdding(false);
    setChecking(false);
    setPaymentConfirmed(false);
  }, [open]);

  const target = person?.uuid
    ? { uuid: person.uuid, name: nameOf(person) }
    : people.find((row) => row.uuid === pickedUuid) || null;
  const whoFor = target?.name || nameOf(person) || 'this person';

  /* The same gate the other purchase paths use: a trial or an expired plan is
     told so before a number is held with the carrier for an account that
     cannot take it. The server refuses those too. */
  const canBuyNumbers = useCanBuyNumbers();

  const refreshEverything = () => {
    invalidateNumberLists(queryClient);
    queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
    queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
    queryClient.invalidateQueries({ queryKey: ['companyAddons'] });
    queryClient.invalidateQueries({ queryKey: ['faxAssignedDidNumbers'] });
  };

  /* Order the number and record it for the person. This is the only thing in
     the dialog that makes a fax line, and the only thing success is said after. */
  const addLine = async (afterPurchase: boolean, reservation = reservationId) => {
    setAdding(true);
    try {
      await faxAssignLine({
        did_number: chosen,
        ...(reservation ? { reservation_id: reservation } : {}),
        ...(target?.uuid ? { assign_to_user_uuid: target.uuid } : {}),
      });
      handleAlert({ text: lineAddedText(chosen, target?.name), type: 'success' });
      refreshEverything();
      onClose();
    } catch (error: any) {
      const said = faxRefusalOf(error);
      if (isSupplierOutOfCredit(said)) {
        setSupplierBlocked(true);
        setNotice(supplierOutOfCreditText(afterPurchase));
        setChosen('');
        setReservationId('');
        setPhase('choose');
        refreshEverything();
        void refetchLicence();
        return;
      }
      /* Back to choosing, with what is true about the money: a licence that
         was just bought is on the account, and nothing was charged for the
         number that could not be had. What is spare is then read again from
         the server, not asserted from here. */
      setNotice(
        afterPurchase
          ? lineNotAddedAfterPurchaseText(chosen, said, error?.response?.status)
          : lineNotAddedText(chosen, said),
      );
      setChosen('');
      setReservationId('');
      setPhase('choose');
      refreshEverything();
      void refetchLicence();
      void refetchNumbers();
    } finally {
      setAdding(false);
    }
  };

  const { mutate: reserve, isPending: reserving } = useMutation({
    mutationFn: reserveFaxDidNumber,
    onSuccess: (response: any) => {
      const result =
        response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? {};
      const held = String(result?.reservation_id || result?.reservation?.id || result?.id || '');
      setReservationId(held);
      setNotice('');
      if (step.kind === 'spare') {
        void addLine(false, held);
        return;
      }
      heldBeforeRef.current = licence?.held ?? 0;
      setPhase('pay');
    },
    onError: (error: any) => {
      const said = faxRefusalOf(error);
      if (isSupplierOutOfCredit(said)) {
        setSupplierBlocked(true);
        setNotice(supplierOutOfCreditText(false));
        setChosen('');
        return;
      }
      setNotice(numberNotHeldText(chosen, said));
      setChosen('');
      void refetchNumbers();
    },
  });

  /* One licence, through the add-on's own purchase: the server prorates it to
     the end of the period, adds the one-off fee and the tax, and is asked for
     the quote only when somebody has chosen to buy. */
  const {
    data: quote,
    isFetching: quoting,
    error: quoteError,
  } = useQuery({
    queryKey: ['addonQuote', FAX_ADDON_KEY, 1],
    queryFn: () => quoteAddonQuiet({ addon_id: FAX_ADDON_KEY, qty: 1 }),
    select: (d) => (d?.data?.data?.result ?? null) as AddonQuote | null,
    enabled: open && phase === 'pay',
    retry: false,
    staleTime: 0,
  });

  /* The licence has been paid for (or the payment started). Wait for it to
     show, for a bounded time, then add the line - or say that it has not come. */
  const waitThenAdd = async (confirmed: boolean) => {
    setPaymentConfirmed(confirmed);
    setPhase('waiting');
    const waited = await waitForFaxLicence({
      heldBefore: heldBeforeRef.current,
      fetchLicence: () => getFaxLicence({}),
      intervalMs: LICENCE_POLL_MS,
      timeoutMs: LICENCE_WAIT_MS,
    });
    queryClient.invalidateQueries({ queryKey: ['companyAddons'] });
    queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
    if (!openRef.current) return;
    if (waited.outcome === 'arrived') {
      await addLine(true);
      return;
    }
    setPhase('late');
  };

  const { mutate: buy, isPending: buying } = useMutation({
    mutationKey: ['buyFaxLicence'],
    mutationFn: buyAddon,
    onSuccess: ({ data }) => {
      const result = data?.data?.result;
      if (result?.requires_action) {
        paymentRef.current?.handle3DSPayment(result?.payment_intent);
        return;
      }
      paymentRef.current?.resetPaymentState();
      void waitThenAdd(result?.payment_verified === true || result?.free === true);
    },
    /* The request layer says the server's refusal. Nothing was bought, so the
       dialog stays where it is. When the refusal is that this person may not
       buy a licence at all, the dialog says so itself and stops offering the
       payment: trying another card would be refused the same way. */
    onError: (error: unknown) => {
      paymentRef.current?.resetPaymentState?.();
      setPurchaseNotAllowed(licencePurchaseNotAllowed(error));
    },
  });

  /* "Check again", once the wait has run out: one more look, and the line is
     added if the licence has come. */
  const checkAgain = async () => {
    setChecking(true);
    try {
      const latest = readFaxLicence(await getFaxLicence({}));
      queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
      if (latest && latest.held !== null && latest.held > heldBeforeRef.current) {
        await addLine(true);
      }
    } catch {
      /* Still not known; the message on screen stays true. */
    } finally {
      setChecking(false);
    }
  };

  const busy = reserving || adding || buying || phase === 'waiting';
  const ready = Boolean(chosen && target?.uuid && offersNumbers && !supplierBlocked);
  const lines = quoteLines(quote);
  const free = isFreeQuote(quote);
  const total = quote ? formatMoney(quote.total_amount) : null;

  const close = () => {
    /* Not while a payment or a line is in flight: closing would not stop
       either, and would hide how it ended. */
    if (busy) return;
    onClose();
  };

  const figure = (value: number | null, words: string | null) =>
    words ?? moneyOrUnavailable(value);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="sm:max-w-md"
        data-testid="add-fax-line"
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogTitle>Add a fax line</DialogTitle>

        {phase === 'choose' ? (
          <>
            <p className="text-sm text-muted-foreground">
              A fax line is its own number, for fax only.{' '}
              {person
                ? `${whoFor} keeps the number they already have — this is a second one.`
                : 'It belongs to one person, and their faxes arrive in their Inbox.'}
            </p>

            {notice ? (
              <p
                role="alert"
                data-testid="fax-line-notice"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
              >
                {notice}
              </p>
            ) : null}

            {/* Where the company stands, before anything about a number. */}
            {licencePending ? (
              <p data-testid="fax-licence-state" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking your fax licences…
              </p>
            ) : licenceFailed || step.kind === 'checking' ? (
              /* The request failed, or answered with something that is not a
                 licence. Either way nothing is known, so nothing is offered -
                 and it is said, not left on a spinner. */
              <p
                data-testid="fax-licence-state"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
              >
                Your fax licences could not be read just now, so a line cannot be added from here.
                Nothing has been charged. Close this and try again in a moment.
              </p>
            ) : step.kind === 'spare' ? (
              <p
                data-testid="fax-licence-state"
                className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-gray-900"
              >
                {step.note}
              </p>
            ) : step.kind === 'buy' ? (
              <div
                data-testid="fax-licence-state"
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900"
              >
                <p>{step.note}</p>
                <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs text-gray-700">
                  <dt>Fax licence, a month</dt>
                  <dd className="text-right font-medium tabular-nums" data-testid="fax-licence-price">
                    {figure(step.price, licencePriceWords(step.price))}
                  </dd>
                  <dt>One-off fee</dt>
                  <dd className="text-right font-medium tabular-nums" data-testid="fax-licence-fee">
                    {figure(step.setupFee, setupFeeWords(step.setupFee))}
                  </dd>
                  <dt>
                    Due today, before tax
                    {licence?.remainingDays !== null && licence?.planDays !== null && licence
                      ? ` — ${licence.remainingDays} of ${licence.planDays} days left in this period`
                      : ''}
                  </dt>
                  <dd className="text-right font-medium tabular-nums" data-testid="fax-licence-due">
                    {step.dueToday === null ? DUE_TODAY_UNKNOWN : moneyOrUnavailable(step.dueToday)}
                  </dd>
                </dl>
              </div>
            ) : (
              /* Not on sale, at the limit, or cannot be bought: the reason, and
                 nothing to choose. */
              <p
                data-testid="fax-licence-state"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
              >
                {step.reason}
              </p>
            )}

            {offersNumbers ? (
              <>
                {!person ? (
                  <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-gray-800">Who is the line for?</span>
                    <select
                      aria-label="Who is the line for?"
                      className="min-h-10 w-full rounded-lg border border-gray-200 px-3"
                      value={pickedUuid}
                      onChange={(event) => setPickedUuid(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">Choose a person…</option>
                      {people.map((row) => (
                        <option key={row.uuid} value={row.uuid}>
                          {row.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="flex w-auto items-center gap-2 self-start rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
                  <Flag countryCode={FAX_COUNTRY_ISO} className="text-base leading-none" />
                  <span className="text-sm font-semibold text-gray-900">{FAX_COUNTRY_LABEL}</span>
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                    {FAX_NUMBER_TYPE_LABEL}
                  </span>
                </div>

                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-gray-800">Area code — optional</span>
                  <Input
                    value={areaCode}
                    onChange={(event) => setAreaCode(event.target.value)}
                    placeholder="212"
                    inputMode="numeric"
                    maxLength={3}
                    /* The shared input paints its placeholder as dark as real text,
                       and here that reads as an area code already typed - on a field
                       whose hint says to leave it blank. */
                    className="w-28 placeholder:text-gray-400"
                    disabled={busy}
                  />
                  <span className="text-xs text-muted-foreground">
                    Leave it blank to see what is free anywhere in the US.
                  </span>
                </label>

                <div className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-gray-800">Choose a number</span>
                  {searching ? (
                    <span className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Looking for numbers…
                    </span>
                  ) : numbers.length ? (
                    <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto pr-1">
                      {numbers.slice(0, 12).map((row: any) => {
                        const value = String(row.phone_number);
                        const selected = value === chosen;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setChosen(value)}
                            aria-pressed={selected}
                            disabled={busy || supplierBlocked}
                            className={`rounded-md border px-2.5 py-1.5 font-mono text-xs transition ${
                              selected
                                ? 'border-primary bg-primary/10 font-medium text-primary'
                                : 'border-gray-200 text-gray-700 hover:border-gray-300'
                            }`}
                          >
                            {value}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-1 text-xs font-medium text-amber-700">
                      {typedAreaCode
                        ? `No fax numbers are free in area code ${typedAreaCode} right now. Try another, or clear it.`
                        : 'No US local fax numbers are free right now. Please try again shortly, or contact support.'}
                    </p>
                  )}
                </div>
              </>
            ) : null}

            <DialogFooter>
              <Button variant="transparent" onClick={close} disabled={busy}>
                {offersNumbers ? 'Cancel' : 'Close'}
              </Button>
              {offersNumbers ? (
                <Button
                  onClick={() => {
                    if (!canBuyNumbers()) return;
                    reserve({ did_number: chosen });
                  }}
                  disabled={!ready || busy}
                >
                  {reserving || adding ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : step.kind === 'spare' ? (
                    'Add fax line'
                  ) : (
                    'Continue to payment'
                  )}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}

        {phase === 'pay' ? (
          <>
            <p className="text-sm text-muted-foreground">
              One fax licence, for {chosen}
              {target?.name ? ` — ${target.name}'s fax line` : ''}. The number is added as soon as
              the licence is on the account; adding it costs nothing more.
            </p>
            <div className="rounded-md border border-gray-200" data-testid="fax-licence-quote">
              {quoteError ? (
                <p className="px-3 py-2 text-xs text-red-700">
                  {faxRefusalOf(quoteError) || 'The price could not be fetched.'}
                </p>
              ) : !quote ? (
                <p className="px-3 py-2 text-xs text-gray-500">
                  {quoting ? 'Working out the price…' : 'No quote yet.'}
                </p>
              ) : free ? (
                <p className="px-3 py-2 text-xs text-gray-700">{FREE_QUOTE_TEXT}</p>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    {lines.map((line) => (
                      <tr
                        key={line.label}
                        className={line.label === 'Total today' ? 'font-semibold text-gray-900' : 'text-gray-700'}
                      >
                        <td className="px-3 py-1.5">
                          {line.label}
                          {line.note ? (
                            <span className="block text-[11px] font-normal text-gray-500">{line.note}</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{moneyOrUnavailable(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {quote && !quoteError && free && !purchaseNotAllowed ? (
              /* Nothing to pay, so no card is asked for. */
              <div className="flex justify-end">
                <Button type="button" disabled={buying || quoting} onClick={() => buy(freeBuyPayloadOf(quote))}>
                  {buying ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Add the licence and the line'}
                </Button>
              </div>
            ) : purchaseNotAllowed ? (
              <p
                role="alert"
                data-testid="fax-licence-not-allowed"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
              >
                {purchaseNotAllowed}
              </p>
            ) : quote && !quoteError ? (
              <PaymentScreen
                ref={paymentRef}
                onSuccessPayment={(card: any) => {
                  card?.setLoader?.(false);
                  buy(buyPayloadOf(quote, { paymentType: card?.paymentType, id: card?.id, uuid: card?.uuid }, CARDS_TYPE));
                }}
                isSavedPaymentCard={false}
                onSuccess3dsPayment={() => void waitThenAdd(true)}
                onFailure3dsPayment={() =>
                  handleAlert({ text: 'The card authentication did not complete. Nothing was charged.', type: 'error' })
                }
                isApiLoad={buying || quoting}
                submitButtonText={total ? `Pay ${total}` : 'Pay'}
              />
            ) : null}

            <DialogFooter>
              <Button
                variant="transparent"
                disabled={busy}
                onClick={() => {
                  /* Back to the number, with nothing bought. */
                  setPurchaseNotAllowed(null);
                  setPhase('choose');
                }}
              >
                Back
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {phase === 'waiting' ? (
          <p className="flex items-start gap-2 text-sm text-gray-900" data-testid="fax-licence-waiting">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" />
            <span>
              {adding
                ? `The licence is on the account. Adding ${chosen}…`
                : 'Waiting for the fax licence to show on the account. This usually takes a few seconds.'}
            </span>
          </p>
        ) : null}

        {phase === 'late' ? (
          <>
            <p
              role="alert"
              data-testid="fax-licence-late"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
            >
              {licenceLateText(chosen, paymentConfirmed)}
            </p>
            <DialogFooter>
              <Button variant="transparent" onClick={onClose} disabled={checking || adding}>
                Close
              </Button>
              <Button onClick={() => void checkAgain()} disabled={checking || adding}>
                {checking || adding ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check again'}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default AddFaxLineDialog;
