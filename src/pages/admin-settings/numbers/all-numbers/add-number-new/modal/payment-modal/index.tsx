import PaymentScreen from '@/components/payment';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  allNumbersList,
  assignDIDNumber,
  buyFaxDidNumbers,
  didAssign,
  didCompleteProcess,
  didCreateOrder,
  removeAssignNumber,
} from '@/services/api';
import { watchFaxNumberArrival } from '@/lib/fax-provisioning-watch';
import { assignPurchasedNumber } from '@/lib/assign-purchased-number';
import {
  forgetPendingPurchase,
  getPendingPurchase,
  rememberPendingPurchase,
} from '@/lib/pending-number-purchases';
import { getEnv, handleAlert } from '@/lib/utils';
import { CloseIcon } from '@/assets/icons';

const PaymentModal = ({
  modalState,
  setModalState,
  handleClose,
  data,
  amount,
  billingDetails,
  IDs,
  features,
  isFaxNumber,
  faxReservationId,
  faxAssignToUserUuid,
}: any) => {
  const queryClient = useQueryClient();
  const paymentRef = useRef<any>(null);
  const paymentData = useRef<any>(null);

  const { mutate: mutateDIDAssign } = useMutation({
    mutationKey: ['didAssign'],
    mutationFn: didAssign,
  });

  const { mutate: mutateCreateOrder, isPending } = useMutation({
    mutationFn: isFaxNumber ? buyFaxDidNumbers : didCreateOrder,
    onSuccess: (response) => {
      const responseData = response?.data?.data ?? response?.data ?? response;
      const result = responseData?.result;

      if (result?.requires_action) {
        paymentData.current = result?.didProcessObj;
        paymentRef.current.handle3DSPayment(result?.payment_intent || result?.payment_intent_id);
        return;
      }
      handleSuccess(responseData?.message);
    },
  });
  const handleSuccess = (message = 'Order Created Successfully') => {
    paymentRef.current?.resetPaymentState();
    paymentData.current = null;
    setModalState(false);
    if (data?.groupId?.needs_registration) {
      mutateDIDAssign({
        did_number: data?.virtualNumbers?.[0]?.name as string,
        did_id: data?.virtualNumbers?.[0]?.value,
        identity_id: IDs?.identity_id,
        address_id: IDs?.address_id,
        callback_url: `${getEnv()?.VITE_API_BASE_URL}/api/identity/did/assign/callback`,
      });
    }
    handleClose();
    invalidateNumberLists(queryClient);
    /* A fax purchase is not finished here, so it is not announced as finished.
       The server has authorized a card and queued the order; the number is
       ordered by the Stripe webhook afterwards, and when THAT fails the
       customer is currently told nothing at all. Somebody bought a number, was
       told it worked, and never got one. So: say what is actually true, then
       watch for the number and report what really happened.
       (lib/fax-provisioning-watch.ts) */
    if (isFaxNumber) {
      const didNumber = String(data?.virtualNumbers?.[0]?.name || '').trim();
      handleAlert({
        text: didNumber
          ? `Payment authorized. Setting up ${didNumber} - it will appear in Numbers shortly.`
          : 'Payment authorized. Your fax number is being set up.',
        type: 'success',
      });

      if (didNumber) {
        /* Written down before anything else, because a toast is gone on the next
           render and gone on refresh - which is exactly when somebody goes
           looking for the number they just paid for. Numbers shows this until
           the real row arrives. */
        rememberPendingPurchase({ didNumber, startedAt: Date.now(), isFax: true });

        void watchFaxNumberArrival({
          didNumber,
          fetchNumbers: () => allNumbersList({ page: 1, limit: 200 }),
        }).then((outcome) => {
          if (outcome === 'arrived') {
            /* Assign it HERE, where the person who bought it is standing.

               The numbers page can do this too, and does - but only if somebody
               opens it, and the buyer has no reason to. Worse, this watcher
               used to delete the record on arrival, so by the time Numbers was
               ever opened the intention was gone for good. Whoever sees the
               arrival first carries it out; `forgetPendingPurchase` runs only
               once the assignment is settled. */
            const intended = getPendingPurchase(didNumber)?.assignTo;

            if (intended?.uuid) {
              /* Not a bare assign: the number arrives held by whoever bought
                 it, because that is the user the payment intent names, and the
                 assign endpoint only takes numbers out of the spare pool. See
                 lib/assign-purchased-number.ts - it releases first when that is
                 what the server is complaining about. */
              void assignPurchasedNumber({
                didNumber,
                personUuid: intended.uuid,
                assign: assignDIDNumber,
                unassign: removeAssignNumber,
              }).then((assignOutcome) => {
                if (assignOutcome === 'failed') {
                  /* Left in the pending store on purpose: the numbers page
                     retries on arrival, so a failure here is a delay rather
                     than a loss. */
                  invalidateNumberLists(queryClient);
                  handleAlert({
                    text: `${didNumber} arrived but could not be assigned to ${intended.name}. It is in Numbers - assign it there.`,
                    type: 'error',
                  });
                  return;
                }

                forgetPendingPurchase(didNumber);
                invalidateNumberLists(queryClient);
                handleAlert({
                  text: `${didNumber} is ready and assigned to ${intended.name}.`,
                  type: 'success',
                });
              });
              return;
            }

            forgetPendingPurchase(didNumber);
            invalidateNumberLists(queryClient);
            handleAlert({
              text: `${didNumber} is ready. Assign it to a user in Numbers before faxing from it.`,
              type: 'success',
            });
            return;
          }
          /* Unconfirmed, NOT failed - we cannot see the webhook from here, and
             a slow order must not be reported as a broken one. The pending row
             is deliberately LEFT in place: it carries the number and the advice
             long after this toast has gone. */
          invalidateNumberLists(queryClient);
          handleAlert({
            text: `${didNumber} has not appeared in Numbers yet - it is still listed there as setting up.`,
            type: 'error',
          });
        });
      }
      return;
    }

    if (message) handleAlert({ text: message, type: 'success' });
  };

  const { mutate: mutateDidCompleteProcess, isPending: didCompletePending } = useMutation({
    mutationKey: ['didCompleteProcess'],
    mutationFn: didCompleteProcess,
  });

  /* A declined 3DS challenge used to close this modal and stop there - no
     toast, no message, nothing. The bookkeeping call below only tells the
     server the charge didn't go through; it says nothing to the person who
     was just declined, so that had to be said here regardless of whether the
     bookkeeping call itself succeeds. */
  const notifyPaymentFailed = () =>
    handleAlert({
      text: 'The payment was not completed, so no number was purchased. Please try again.',
      type: 'error',
    });

  const isApiLoad = [isPending, didCompletePending].some((v) => v);

  useEffect(() => {
    if (!modalState) return;

    const forceBodyPointerEvents = () => {
      if (document?.body?.style?.pointerEvents === 'none') {
        document.body.style.pointerEvents = 'auto';
      }
    };

    forceBodyPointerEvents();
    const intervalId = window.setInterval(forceBodyPointerEvents, 75);

    return () => {
      window.clearInterval(intervalId);
      if (document?.body?.style?.pointerEvents === 'auto') {
        document.body.style.pointerEvents = '';
      }
    };
  }, [modalState]);

  const handle3DSFailure = () => {
    const failedPaymentData = paymentData.current;
    paymentData.current = null;
    setModalState(false);
    notifyPaymentFailed();

    if (!failedPaymentData) return;

    mutateDidCompleteProcess({
      did_process: { ...failedPaymentData, payment_succeeded: false },
      did_ids: failedPaymentData?.requestedData?.did_ids,
    });
  };

  const handle3DSSuccess = () => {
    const confirmedPaymentData = paymentData.current;

    /* A fax DID is finished by the payment webhook, not from here.
       `/api/fax/buy-did-numbers` authorizes the charge and returns
       `{requires_action, payment_intent}` - it never returns the
       `didProcessObj` that only the DIDWW order path builds, so there is
       nothing for `complete-did-process` to complete. Calling it anyway sent
       `did_ids: undefined` into the DIDWW purchase routine: the customer
       cleared the card challenge, was charged, and then watched a modal that
       never closed and never said anything. */
    if (isFaxNumber || !confirmedPaymentData) {
      handleSuccess(
        'Payment authorized. Your fax number is being set up and will appear in Numbers shortly.',
      );
      return;
    }

    mutateDidCompleteProcess(
      {
        did_process: { ...confirmedPaymentData, payment_succeeded: true },
        did_ids: confirmedPaymentData?.requestedData?.did_ids,
      },
      {
        onSuccess: (data) => {
          handleSuccess(data?.data?.data?.message);
        },
      },
    );
  };
  const onSuccessPayment = (paymentMethod: any) => {
    const didCity =
      data?.areaCode?.label ||
      data?.areaCode?.value ||
      data?.city?.label ||
      data?.city?.value ||
      data?.city;

    const payload = isFaxNumber
      ? {
          did_number: data?.virtualNumbers?.[0]?.name,
          country_name: data?.location?.label,
          country_iso: data?.location?.value,
          package_uuid: data?.location?.fax_package_uuid,
          reservation_id: faxReservationId,
          /* Who the line is for. The server checks this person is in the
             buyer's company and provisions the number to them, so the line
             reaches the right person even if this tab is closed before the
             number arrives. Left out when nobody was named: the purchase
             validator refuses an empty or unknown field. */
          ...(faxAssignToUserUuid ? { assign_to_user_uuid: faxAssignToUserUuid } : {}),
          did_type: data?.numberType?.value === 'toll_free' ? 'T' : 'L',
          city: '',
          state: '',
          features: ['fax'],
          payment_method_id: paymentMethod?.id || paymentMethod?.payment_method_id,
          save: Boolean(paymentMethod?.isSavedCard),
        }
      : {
          type: 'stripe',
          save: paymentMethod?.isSavedCard,
          payment_method_id: paymentMethod?.id || paymentMethod?.payment_method_id,
          did_ids: data?.virtualNumbers?.length
            ? data?.virtualNumbers?.map((item: any) => item?.value)
            : [data?.groupId?.value],
          amount,
          country: data?.location?.value,
          did_type: data?.numberType,
          ...(didCity ? { did_city: didCity } : {}),
          name: data?.did_name || '',
          site: data?.site?.value,
          callback_url: `${getEnv()?.VITE_API_BASE_URL}/api/didw/callback`,
          package_uuid: billingDetails?.package_uuid,
          package_type: billingDetails?.package_type,
          features: Array.isArray(features) ? features : [],
        };
    paymentMethod?.setLoader(false);
    mutateCreateOrder(payload);
  };
  return (
    <Dialog
      open={modalState}
      onOpenChange={(val) => {
        if (!isApiLoad) setModalState(val);
      }}
    >
      <DialogContent
        className="w-1/2 p-3 max-h-[99%] overflow-y-auto"
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <section className="w-full flex">
          <div className="flex flex-col gap-4 w-full">
            <div className="flex flex-col">
              <div className="flex justify-between items-center">
                <div className="text-gray-900 font-semibold text-lg">Checkout</div>
                <div
                  onClick={() => {
                    if (!isApiLoad) setModalState(false);
                  }}
                  className="cursor-pointer text-gray-500 ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
                >
                  <CloseIcon className="w-3 h-3" />
                </div>
              </div>
              <div className="text-gray-800 text-sm">Select and add your payment information</div>
            </div>
            <PaymentScreen
              ref={paymentRef}
              onSuccessPayment={onSuccessPayment}
              submitButtonText={`Pay $${amount || 0} due today`}
              isSavedPaymentCard={false}
              onSuccess3dsPayment={() => handle3DSSuccess()}
              onFailure3dsPayment={handle3DSFailure}
              isApiLoad={isApiLoad}
            />
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
};

export default PaymentModal;
