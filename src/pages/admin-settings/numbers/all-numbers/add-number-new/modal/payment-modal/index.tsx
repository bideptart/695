import PaymentScreen from '@/components/payment';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { didAssign, didCompleteProcess, didCreateOrder } from '@/services/api';
import { getEnv, handleAlert } from '@/lib/utils';
import { CloseIcon } from '@/assets/icons';
import { amountCorrectedText, orderPlacedText, payButtonText, refusedAmountOf } from '@/lib/number-order-amount';

/* The checkout for a number bought from the Numbers page.
 *
 * It buys call numbers and nothing else. It used to buy fax numbers too
 * (`isFaxNumber`): it authorised a card through /api/fax/buy-did-numbers,
 * watched the inventory for the number to arrive, and then assigned it to
 * somebody through the ordinary number-assign. All three are gone. A fax line
 * is added with a fax licence, from its own dialog
 * (pages/directory/add-fax-line-dialog.tsx, docs/FAX-LICENCE-MODEL.md): the
 * licence is the only thing paid for, the number is ordered when the line is
 * added, and it is given to its person by a call that writes no call handling
 * onto it.
 *
 * THE AMOUNT IS THE SERVER'S (docs/FAX-ROUND-3.md, A3 and A5). What is shown
 * on the button is the server's quote for the numbers chosen. It is still sent
 * with the order - the server that is live today charges what it is sent - but
 * the purchase does not depend on it: a server that works the charge out
 * itself may ignore it, and one that refuses a different amount says what the
 * right one is. That amount is then shown here, the order is quoted again, and
 * paying again sends the server's own figure. Nothing is charged by a refusal.
 */
const PaymentModal = ({
  modalState,
  setModalState,
  handleClose,
  data,
  amount,
  billingDetails,
  IDs,
  features,
}: any) => {
  const queryClient = useQueryClient();
  const paymentRef = useRef<any>(null);
  const paymentData = useRef<any>(null);
  /* The amount the server said this order costs, when it refused the one it
     was sent. It wins over the quote for as long as this checkout is open:
     it is the server's answer about this very order. */
  const [serverAmount, setServerAmount] = useState<number | null>(null);
  const [amountNotice, setAmountNotice] = useState<string | null>(null);
  const payAmount: number | null = serverAmount ?? (typeof amount === 'number' ? amount : null);

  const { mutate: mutateDIDAssign } = useMutation({
    mutationKey: ['didAssign'],
    mutationFn: didAssign,
  });

  const { mutate: mutateCreateOrder, isPending } = useMutation({
    mutationFn: didCreateOrder,
    onSuccess: (response) => {
      const responseData = response?.data?.data ?? response?.data ?? response;
      const result = responseData?.result;

      if (result?.requires_action) {
        paymentData.current = result?.didProcessObj;
        paymentRef.current.handle3DSPayment(result?.payment_intent || result?.payment_intent_id);
        return;
      }
      /* The server's sentence, and what it says it charged. */
      handleSuccess(orderPlacedText(response));
    },
    onError: (error: unknown) => {
      /* The request layer has already shown the server's sentence. If the
         refusal was about the amount and carries the right one, the checkout
         takes it: the button now says what the order costs, and the quote is
         asked for again so the bill behind this dialog is right too. The card
         that was chosen or typed is left as it is, so paying again is one
         press. */
      const right = refusedAmountOf(error);
      if (right === null) return;
      setAmountNotice(amountCorrectedText(payAmount, right));
      setServerAmount(right);
      queryClient.invalidateQueries({ queryKey: ['getDIDBillingDetails'] });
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

    /* Nothing to complete: the order answered without the process record
       the completion call needs. The card challenge was cleared, so the modal
       closes and says what is known - the payment - and not that the order
       is finished. */
    if (!confirmedPaymentData) {
      handleSuccess('Payment confirmed. Your number will appear in Numbers once the order completes.');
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

    const payload = {
      type: 'stripe',
      save: paymentMethod?.isSavedCard,
      payment_method_id: paymentMethod?.id || paymentMethod?.payment_method_id,
      did_ids: data?.virtualNumbers?.length
        ? data?.virtualNumbers?.map((item: any) => item?.value)
        : [data?.groupId?.value],
      /* The server's own figure - its quote, or what it said when it refused.
         Never a 0 standing in for an amount nobody could read. */
      ...(payAmount !== null ? { amount: payAmount } : {}),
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
            {amountNotice ? (
              <p
                role="alert"
                data-testid="number-amount-corrected"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
              >
                {amountNotice}
              </p>
            ) : null}
            <PaymentScreen
              ref={paymentRef}
              onSuccessPayment={onSuccessPayment}
              submitButtonText={payButtonText(payAmount)}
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
