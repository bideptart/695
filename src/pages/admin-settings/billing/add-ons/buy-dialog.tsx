/* Buying one add-on: pick a quantity, read the quote, pay.
 *
 * The quote comes from the server for the quantity chosen (prorated to the end
 * of the paid period, Stripe's tax on top), and the purchase sends back only
 * the add-on id, the quantity, the card and the quote's tax id; the server
 * prices it again and refuses a mismatch. The card is charged today for the
 * rest of this period; from the next period the add-on sits on the plan bill.
 * Nothing is switched on until the payment webhook confirms the charge - the
 * success message says so rather than promising the feature is live.
 *
 * The same payment component the seat purchase uses (saved card or new card,
 * 3-D Secure through handle3DSPayment), so a customer meets one payment
 * screen, not two.
 *
 * An add-on the company's plan includes is quoted as free. Nothing is charged
 * for it, so no card is asked for: the dialog says so and adds it.
 *
 * How many may be chosen is the server's. `maxQty` is null when there is no
 * limit - the catalogue writes that as 0, and this dialog used to read the 0
 * as "one at most", so an add-on sold without limit could only ever be bought
 * one at a time.
 */

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PaymentScreen from '@/components/payment';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { CloseIcon } from '@/assets/icons';
import { CARDS_TYPE } from '@/constants/common-const';
import { handleAlert } from '@/lib/utils';
import { formatMoney, moneyOrUnavailable } from '@/lib/billing-money';
import { buyAddon, quoteAddonQuiet } from '@/services/api';
import {
  FREE_QUOTE_TEXT,
  buyPayloadOf,
  freeBuyPayloadOf,
  isFreeQuote,
  quoteLines,
  type AddonQuote,
} from '@/lib/addon-purchase';
import type { AddOn } from '@/lib/addons';

const refusalOf = (error: unknown): string => {
  const e = error as any;
  return String(e?.response?.data?.message || e?.response?.data?.data?.message || e?.message || 'The quote could not be fetched.');
};

export const AddonBuyDialog = ({
  addOn,
  maxQty,
  onClose,
}: {
  addOn: AddOn | null;
  /* The most that may be chosen, from the server: 1 for an account-wide
     add-on, `max_lines - held` for fax licences. Null means no limit. */
  maxQty: number | null;
  onClose: () => void;
}) => {
  const open = Boolean(addOn);
  const [qty, setQty] = useState(1);
  const paymentRef = useRef<any>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    setQty(1);
  }, [addOn?.id]);

  const {
    data: quote,
    isFetching: quoting,
    error: quoteError,
  } = useQuery({
    queryKey: ['addonQuote', addOn?.id, qty],
    queryFn: () => quoteAddonQuiet({ addon_id: addOn?.id, qty }),
    select: (d) => (d?.data?.data?.result ?? null) as AddonQuote | null,
    enabled: open && qty > 0,
    retry: false,
    staleTime: 60_000,
  });

  const finish = (message?: string) => {
    paymentRef.current?.resetPaymentState();
    handleAlert({
      text: message || 'Payment taken. The add-on appears on your plan as soon as the payment is confirmed.',
      type: 'success',
    });
    queryClient.invalidateQueries({ queryKey: ['companyAddons'] });
    /* A fax licence bought here is one more held, and one more spare. */
    queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
    queryClient.invalidateQueries({ queryKey: ['getMyPlanDetails'] });
    queryClient.invalidateQueries({ queryKey: ['getBillingList'] });
    onClose();
  };

  const { mutate, isPending: buying } = useMutation({
    mutationKey: ['buyAddon'],
    mutationFn: buyAddon,
    onSuccess: ({ data }) => {
      const result = data?.data?.result;
      if (result?.requires_action) {
        paymentRef.current?.handle3DSPayment(result?.payment_intent);
        return;
      }
      /* An add-on the plan includes took no payment, so the message does not
         speak of one. */
      finish(result?.free === true ? 'Added to your plan. Nothing was charged.' : data?.data?.message);
    },
    onError: (error) => {
      handleAlert({ text: refusalOf(error), type: 'error' });
    },
  });

  const onSuccessPayment = (card: any) => {
    if (!quote) return;
    mutate(buyPayloadOf(quote, { paymentType: card?.paymentType, id: card?.id, uuid: card?.uuid }, CARDS_TYPE));
  };

  const lines = quoteLines(quote);
  /* Null is "no limit", and is not turned into a number here. */
  const cap = typeof maxQty === 'number' && maxQty > 0 ? Math.floor(maxQty) : null;
  const atCap = cap !== null && qty >= cap;
  const total = quote ? formatMoney(quote.total_amount) : null;
  const free = isFreeQuote(quote);
  const unit = addOn?.per || quote?.per || '';

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent
        className="w-full max-h-[99%] overflow-y-auto bg-white p-3 sm:max-w-xl"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        showCloseButton={false}
      >
        <div className="flex items-center justify-between text-md font-semibold">
          <span className="truncate">Add {addOn?.name}</span>
          <button type="button" onClick={onClose} className="cursor-pointer text-gray-500 opacity-70 hover:opacity-100" aria-label="Close">
            <CloseIcon className="h-3 w-3" />
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between rounded-md border border-gray-200 px-3 py-2">
          <div>
            <p className="text-sm font-medium text-gray-900">How many?</p>
            <p className="text-xs text-gray-600" data-testid="addon-qty-note">
              {cap === 1
                ? 'This one covers the whole account.'
                : `${cap !== null ? `Up to ${cap}. ` : ''}${unit ? `Charged per ${unit}.` : ''}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={qty <= 1 || buying} onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Fewer">
              −
            </Button>
            <span className="w-8 text-center text-sm font-semibold tabular-nums">{qty}</span>
            <Button type="button" variant="outline" size="sm" disabled={atCap || buying} onClick={() => setQty((q) => (cap !== null ? Math.min(cap, q + 1) : q + 1))} aria-label="More">
              +
            </Button>
          </div>
        </div>

        <div className="mt-2 rounded-md border border-gray-200">
          {quoteError ? (
            <p className="px-3 py-2 text-xs text-red-700">{refusalOf(quoteError)}</p>
          ) : !quote ? (
            <p className="px-3 py-2 text-xs text-gray-500">{quoting ? 'Working out the price…' : 'No quote yet.'}</p>
          ) : free ? (
            <p className="px-3 py-2 text-xs text-gray-700" data-testid="addon-free">{FREE_QUOTE_TEXT}</p>
          ) : (
            <table className="w-full text-xs">
              <tbody>
                {lines.map((line) => (
                  <tr key={line.label} className={line.label === 'Total today' ? 'font-semibold text-gray-900' : 'text-gray-700'}>
                    <td className="px-3 py-1.5">
                      {line.label}
                      {line.note ? <span className="block text-[11px] font-normal text-gray-500">{line.note}</span> : null}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{moneyOrUnavailable(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {free ? null : (
          <p className="mt-2 text-[11px] text-gray-500">
            Your card is charged today for the rest of this billing period. From the next period the add-on is on your plan bill. Nothing is
            switched on until the payment is confirmed, and you can stop it from the Add-ons page at any time; it then ends with the period.
          </p>
        )}

        {quote && !quoteError && free ? (
          /* Nothing to pay, so nothing to pay with: no card form at all. */
          <div className="mt-2 flex justify-end px-1">
            <Button type="button" disabled={buying || quoting} onClick={() => mutate(freeBuyPayloadOf(quote))}>
              {buying ? 'Adding…' : `Add ${quote.qty === 1 ? 'it' : `${quote.qty}`} to your plan`}
            </Button>
          </div>
        ) : quote && !quoteError ? (
          <div className="mt-2 px-1">
            <PaymentScreen
              ref={paymentRef}
              onSuccessPayment={onSuccessPayment}
              isSavedPaymentCard={false}
              onSuccess3dsPayment={() => finish()}
              onFailure3dsPayment={() => handleAlert({ text: 'The card authentication did not complete. Nothing was charged.', type: 'error' })}
              isApiLoad={buying || quoting}
              submitButtonText={total ? `Pay ${total}` : 'Pay'}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export default AddonBuyDialog;
