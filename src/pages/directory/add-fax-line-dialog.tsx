import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueries } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import Flag from '@/components/flag';
import { handleAlert } from '@/lib/utils';
import { getFaxAvailableDid, getFaxDidCountryList, reserveFaxDidNumber } from '@/services/api';
import {
  FAX_COUNTRY_ISO,
  FAX_COUNTRY_LABEL,
  FAX_NUMBER_TYPE,
  FAX_NUMBER_TYPE_LABEL,
  offeredFaxCountries,
} from '@/lib/fax-offer';
import { buildFaxBillingDetails } from '@/lib/fax-pricing';
import { rememberPendingPurchase } from '@/lib/pending-number-purchases';
import { useGetMyPlanDetails } from '@/hooks/common';
import PaymentModal from '@/pages/admin-settings/numbers/all-numbers/add-number-new/modal/payment-modal';
import { useCanBuyNumbers } from '@/pages/admin-settings/numbers/all-numbers/add-number-new/inline-add-number-drawer';

/* Give one person a fax line, from their own row.
 *
 * Fax attaches to a person, so it is bought where that person is - not from a
 * generic add-a-number wizard, which asks "which number" and never asks "for
 * whom", so the line silently lands on whoever happened to be signed in.
 *
 * The purchase itself is the existing, proven one: reserve the number, then the
 * same checkout the numbers page uses, including its 3-D Secure handling. The
 * only thing this screen adds is the person. `buy-did-numbers` authorizes a
 * card and returns "processing"; the number is ordered afterwards by the
 * payment webhook, so the person is sent WITH the purchase and the server
 * provisions the number to them. The intended assignee is still written onto
 * the pending record: the provisioning panel uses it to say who the number is
 * for while it is being set up, and to finish the assignment itself on a
 * server that does not yet take the person with the purchase.
 */

interface Person {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
}

interface AddFaxLineDialogProps {
  open: boolean;
  person: Person | null;
  onClose: () => void;
}

const nameOf = (person: Person | null): string =>
  [person?.first_name, person?.last_name].filter(Boolean).join(' ') ||
  person?.name ||
  'this person';

const AddFaxLineDialog = ({ open, person, onClose }: AddFaxLineDialogProps) => {
  const [areaCode, setAreaCode] = useState('');
  const [chosen, setChosen] = useState('');
  const [checkout, setCheckout] = useState(false);
  const [reservationId, setReservationId] = useState('');

  /* Three digits narrow a national shelf to the customer's own town. Blank asks
     for anything the country has, which is the sensible default - most people
     do not care, and the ones who do will type. */
  const typedAreaCode = areaCode.replace(/\D/g, '').slice(0, 3);

  /* Annotated because `useQueries` does not carry a `select` return type
     through its tuple - the same reason step-one.tsx annotates its own. */
  const [{ data: countries = [] }, { data: numbers = [], isFetching }]: any[] = useQueries({
    queries: [
      {
        queryKey: ['faxCountryListForPerson'],
        queryFn: () => getFaxDidCountryList({ limit: 200, page: 1 }),
        select: (res: any) => {
          const result = res?.data?.data?.result ?? res?.data?.result ?? res?.result;
          const rows = Array.isArray(result) ? result : result?.rows || [];
          return offeredFaxCountries(
            rows.map((row: any) => ({
              label: row?.country_name,
              value: row?.country_code_iso2 || row?.country_iso,
              fax_number_types: { local: Boolean(row?.local?.isAvailable) },
              fax_package_uuid: row?.uuid,
              fax_costs: { local: row?.local, toll_free: row?.toll_free },
            })),
          );
        },
        enabled: open,
      },
      {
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
          return (Array.isArray(result) ? result : result?.rows || []).filter(
            (row: any) => row?.phone_number,
          );
        },
        enabled: open,
      },
    ],
  });

  const country = countries[0] ?? null;
  const { data: planDetails } = useGetMyPlanDetails(undefined, open);

  const billing = useMemo(
    () =>
      buildFaxBillingDetails({
        location: country,
        numberTypeValue: FAX_NUMBER_TYPE,
        planDuration: planDetails?.current_plan_details?.plan_duration,
        planExpirationDate: planDetails?.current_plan_details?.plan_expiration_date,
      }),
    [country, planDetails],
  );

  /* The list is rebuilt whenever the area code changes, so a number chosen
     under the old search must not stay selected - it may no longer be offered,
     and reserving a number nobody can see is how a checkout charges for
     something the customer did not pick. */
  useEffect(() => {
    if (chosen && !numbers.some((row: any) => String(row?.phone_number) === chosen)) setChosen('');
  }, [numbers, chosen]);

  useEffect(() => {
    if (open) return;
    setAreaCode('');
    setChosen('');
    setCheckout(false);
    setReservationId('');
  }, [open]);

  /* The same gate the other purchase paths use. Without it a trial or expired
     account could pick a number, HOLD it with the carrier, and reach the card
     form - on a screen whose immediate neighbour, "Assign a number", refuses
     the same person outright. Checked before reserving, so nothing is held on
     an account that cannot complete the purchase. */
  const canBuyNumbers = useCanBuyNumbers();

  const { mutate: reserve, isPending: reserving } = useMutation({
    mutationFn: reserveFaxDidNumber,
    onSuccess: (response: any) => {
      const result =
        response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? {};
      setReservationId(result?.reservation_id || result?.reservation?.id || result?.id || '');
      setCheckout(true);
    },
    onError: (error: any) =>
      handleAlert({
        text:
          error?.response?.data?.error?.message ||
          error?.message ||
          'That number could not be held. Choose another.',
        type: 'error',
      }),
  });

  const money = (value: any) =>
    value === null || value === undefined || value === ''
      ? '--'
      : `$${Number(value).toFixed(2)}`;

  /* Shaped exactly like the numbers wizard's form value, because the same
     checkout reads it. Diverging here would mean two shapes for one payload. */
  const checkoutData = {
    virtualNumbers: [{ name: chosen, value: chosen }],
    location: country,
    numberType: { label: FAX_NUMBER_TYPE_LABEL, value: FAX_NUMBER_TYPE },
    groupId: { value: FAX_NUMBER_TYPE, needs_registration: false },
    did_name: 'Fax DID',
  };

  const ready = Boolean(chosen && country);

  return (
    <>
      <Dialog open={open && !checkout} onOpenChange={(next) => !next && onClose()}>
        <DialogContent className="max-w-md">
          <DialogTitle>Add a fax line</DialogTitle>
          <p className="text-sm text-muted-foreground">
            A fax line is its own number. {nameOf(person)} keeps the number they already have —
            this is a second one, for fax only.
          </p>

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
            />
            <span className="text-xs text-muted-foreground">
              Leave it blank to see what is free anywhere in the US.
            </span>
          </label>

          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-gray-800">Choose a number</span>
            {isFetching ? (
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

          <div className="flex items-baseline justify-between border-t border-gray-200 pt-3">
            <span className="text-sm text-muted-foreground">
              Due today
              {billing.remaining_days ? ` — ${billing.remaining_days} days of this period` : ''}
            </span>
            <span className="font-mono text-base font-medium tabular-nums text-gray-900">
              {money(
                billing.prorated_cost === null
                  ? null
                  : Number(billing.prorated_cost) + Number(billing.setup_cost || 0),
              )}
            </span>
          </div>
          {billing.original_price !== null ? (
            <p className="-mt-2 text-xs text-muted-foreground">
              Then {money(billing.original_price)} a month.
            </p>
          ) : null}

          <DialogFooter>
            <Button variant="transparent" onClick={onClose} disabled={reserving}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!canBuyNumbers()) return;
                reserve({ did_number: chosen });
              }}
              disabled={!ready || reserving}
            >
              {reserving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Continue to payment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {checkout ? (
        <PaymentModal
          modalState={checkout}
          setModalState={setCheckout}
          handleClose={() => {
            /* Written down before the modal closes: the number does not exist
               yet, so the person it was bought for has to be remembered until
               it arrives. */
            if (chosen && person?.uuid) {
              rememberPendingPurchase({
                didNumber: chosen,
                startedAt: Date.now(),
                isFax: true,
                assignTo: { uuid: person.uuid, name: nameOf(person) },
              });
            }
            setCheckout(false);
            onClose();
          }}
          data={checkoutData}
          amount={
            billing.prorated_cost === null
              ? 0
              : Number(billing.prorated_cost) + Number(billing.setup_cost || 0)
          }
          billingDetails={billing}
          IDs={{}}
          features={['fax']}
          isFaxNumber
          faxReservationId={reservationId}
          faxAssignToUserUuid={person?.uuid}
        />
      ) : null}
    </>
  );
};

export default AddFaxLineDialog;
