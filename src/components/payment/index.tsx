import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import {
  CardCvcElement,
  CardExpiryElement,
  CardNumberElement,
  useElements,
  useStripe,
} from '@stripe/react-stripe-js';
import VisaCardImage from '@/assets/images/visa-card.png';
import CardImage from '@/assets/images/cardimage.png?url';
import { useGetSavedCards } from '@/hooks/common';
import { handleAlert } from '@/lib/utils';
import { Button } from '../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Checkbox } from '../ui/checkbox';
import Loader from '../custom/loader';
import { getPaymentErrorMessage } from './payment-error';
import { useUser } from '@/hooks/use-user';

const PAYMENT_TYPES = {
  NEW_CARD: 'New Card',
  SAVED_CARD: 'Saved Cards',
};

const PaymentScreen = forwardRef(
  (
    {
      onSuccessPayment = () => {},
      submitButtonText = 'Pay',
      isSavedPaymentCard = false,
      onSuccess3dsPayment = () => {},
      onFailure3dsPayment = () => {},
      isApiLoad = false,
      enableSaveCard = true,
      showIsSaveCard = true,
      showIsStaticSaveCard = false,
      /* For a screen with its own fixed footer: the form's Pay button is not
         drawn, the footer draws it and calls `pay()` on the ref, and learns
         whether it can be pressed from onPayStateChange. Every other screen
         that uses this form is unchanged. */
      hideSubmitButton = false,
      onPayStateChange,
      // staticSavedCards = []
    }: any,
    ref,
  ) => {
    const stripe: any = useStripe();
    const elements: any = useElements();
    // Free trial accounts do not keep cards on file.
    const isTrial = useUser()?.user?.company_info?.is_trial === 'Y';
    const [cardHolderName, setCardHolderName] = useState('');
    const [error, setError] = useState<string | undefined | null>(null);
    const [loader, setLoader] = useState(false);
    const [selectedCard, setSelectedCard] = useState<any>(null);
    const [paymentType, setPaymentType] = useState<any>(
      isSavedPaymentCard ? PAYMENT_TYPES.NEW_CARD : PAYMENT_TYPES.SAVED_CARD,
    );

    const [isSavedCard, setIsSavedCard] = useState(false);

    const { data: dataGetSavedCards, isLoading: isLoadingSavedCard } =
      useGetSavedCards(enableSaveCard);

    const isStripeError = !stripe || !elements;
    const isDisabled = isLoadingSavedCard
      ? true
      : paymentType === PAYMENT_TYPES.NEW_CARD
        ? isStripeError || !cardHolderName.trim()
        : !selectedCard;

    // const { mutate: mutateAddCard, isPending } = useMutation({
    //   mutationFn: addCard,
    // });

    const isLoading = [loader, isApiLoad].includes(true);
    const hasSavedCards = Boolean(dataGetSavedCards?.length);
    const shouldShowSubmitButton = paymentType === PAYMENT_TYPES.NEW_CARD || hasSavedCards;
    const payLabel =
      paymentType === PAYMENT_TYPES.SAVED_CARD && selectedCard?.last4
        ? `${submitButtonText} with •••• ${selectedCard.last4}`
        : submitButtonText;
    useEffect(() => {
      onPayStateChange?.({
        disabled: !shouldShowSubmitButton || isDisabled || isLoading,
        loading: isLoading,
        label: payLabel,
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shouldShowSubmitButton, isDisabled, isLoading, payLabel]);

    /* Open on New Card when there is nothing saved to pick.
       Every screen that pays passes `isSavedPaymentCard={false}`, which starts
       on the Saved Cards tab - eight of them: invite people, add a number,
       add-ons, top-up, storage, plan, change plan and renew plan. For a company
       that has never saved a card that tab is empty, and the Pay button is
       deliberately hidden on an empty Saved Cards tab (above), so the first
       thing a first-time buyer saw was "No saved card" and no way to pay until
       they noticed the other tab.
       Keyed on the saved-card lookup only, not on `paymentType`: somebody who
       clicks over to Saved Cards on purpose is not bounced back. */
    useEffect(() => {
      if (isLoadingSavedCard || isSavedPaymentCard) return;
      if (!hasSavedCards) setPaymentType(PAYMENT_TYPES.NEW_CARD);
    }, [isLoadingSavedCard, hasSavedCards]);

    const resetPaymentState = () => {
      elements?.getElement(CardNumberElement)?.clear();
      elements?.getElement(CardExpiryElement)?.clear();
      elements?.getElement(CardCvcElement)?.clear();
      setCardHolderName('');
      setError(null);
      setLoader(false);
      setSelectedCard(null);
      setIsSavedCard(false);
      setPaymentType(
        isSavedPaymentCard || !hasSavedCards ? PAYMENT_TYPES.NEW_CARD : PAYMENT_TYPES.SAVED_CARD,
      );
    };

    const handle3DSFailure = (paymentError: unknown) => {
      const message = getPaymentErrorMessage(paymentError);

      setLoader(false);
      setError(message);
      handleAlert({ text: message, type: 'error' });
      onFailure3dsPayment(paymentError, message);
    };

    const handle3DS = async (clientSecret: unknown = null) => {
      if (!stripe || !elements) {
        handle3DSFailure('Payment service is unavailable. Please try again.');
        return;
      }

      if (typeof clientSecret !== 'string' || !clientSecret.trim()) {
        handle3DSFailure('Unable to authenticate this payment. Please try again.');
        return;
      }

      setLoader(true);

      let result;
      try {
        result = await stripe.confirmCardPayment(clientSecret);
      } catch (paymentError) {
        handle3DSFailure(paymentError);
        return;
      }

      if (result?.error) {
        handle3DSFailure(result.error);
      } else if (result?.paymentIntent && result?.paymentIntent.status === 'succeeded') {
        setLoader(false);
        setError(null);
        onSuccess3dsPayment(result.paymentIntent);
      } else {
        handle3DSFailure(result?.paymentIntent || result);
      }
    };

    useImperativeHandle(ref, () => ({
      handle3DSPayment: (clientSecret: unknown) => {
        return handle3DS(clientSecret);
      },
      resetPaymentState,
      pay: () => handlePay(),
    }));

    const handlePay = async () => {
      if (isDisabled) return;
      if (paymentType === PAYMENT_TYPES.NEW_CARD) {
        if (isStripeError) return handleAlert({ text: 'Stripe was not working.', type: 'error' });
        try {
          setLoader(true);
          const cardElement = elements.getElement(CardNumberElement);
          const { error: createPaymentError, paymentMethod } = await stripe.createPaymentMethod({
            type: 'card',
            card: cardElement as any,
            /* The name on the card, which this form has always required - Pay
               stays disabled until it is typed - and then never sent: there was
               no billing_details here, and none of the eight screens that use
               this form put the name in their own payload either. So the one
               field that gated payment was thrown away. It goes to the card
               processor now, where it is used in fraud checks and appears on
               the payment record. Trimmed so a stray space is not the "name". */
            billing_details: { name: cardHolderName.trim() },
          });
          if (createPaymentError) {
            setLoader(false);
            setError(createPaymentError?.message);
          } else {
            setLoader(false);
            setError(null);
            // if (isSavedCard) {
            //   mutateAddCard({
            //     payment_method_id: paymentMethod?.id || paymentMethod?.payment_method_id,
            //   });
            // }
            onSuccessPayment({
              ...paymentMethod,
              isSavedCard,
              cardHolderName,
              paymentType: 'NEW_CARD',
              setLoader,
            });
          }
        } catch (error) {
          setLoader(false);
          return error;
        }
      } else {
        setLoader(false);
        onSuccessPayment({ ...selectedCard, setLoader });
      }
    };

    const RenderCardComponents = {
      ...(isSavedPaymentCard === false && {
        [PAYMENT_TYPES.SAVED_CARD]: (
          <SavedCards
            cards={dataGetSavedCards}
            selectedCard={selectedCard}
            setSelectedCard={setSelectedCard}
          />
        ),
      }),
      [PAYMENT_TYPES.NEW_CARD]: (
        <NewCard
          error={error}
          cardHolderName={cardHolderName}
          setCardHolderName={setCardHolderName}
          isSavedCard={isSavedCard}
          setIsSavedCard={setIsSavedCard}
          showIsSaveCard={showIsSaveCard && !isTrial}
        />
      ),
    };

    useEffect(() => {
      setSelectedCard(null);
    }, [paymentType]);

    if (isLoadingSavedCard) {
      return (
        <div className="flex items-center justify-center h-full">
          <Loader variant="blue" />
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-4 w-full">
        <Tabs
          defaultValue={paymentType}
          value={paymentType}
          onValueChange={(v) => setPaymentType(v)}
          className="flex w-full"
        >
          {(enableSaveCard || showIsStaticSaveCard) && (
            <div className="border-b border-gray-200 w-full">
              <TabsList className="flex text-sm font-semibold text-center  p-0 rounded-none min-h-10 ">
                {Object?.values(PAYMENT_TYPES)?.map((v: any) => {
                  return (
                    <TabsTrigger
                      key={v}
                      className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary border-b-2 px-6  text-gray-700 cursor-pointer h-full rounded-none w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs "
                      value={v}
                    >
                      {v}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </div>
          )}

          <TabsContent value={paymentType}>{RenderCardComponents[paymentType]}</TabsContent>
        </Tabs>
        {shouldShowSubmitButton && !hideSubmitButton ? (
          <div className="flex justify-end">
            <Button
              variant={'outline'}
              onClick={handlePay}
              disabled={isDisabled || isLoading}
              /* Sized to its label, at least as wide as before. It was capped
                 at 9rem, which a label naming the amount and the card
                 ("Pay $0.67 USD with •••• 4242") wraps inside. */
              className="min-w-36 whitespace-nowrap"
            >
              {/* Which card is charged, on the button that charges it. The order
                  summary beside this states the amount but never the card. */}
              {isLoading ? (
                <Loader variant="blue" />
              ) : paymentType === PAYMENT_TYPES.SAVED_CARD && selectedCard?.last4 ? (
                `${submitButtonText} with •••• ${selectedCard.last4}`
              ) : (
                submitButtonText
              )}
            </Button>
          </div>
        ) : null}
      </div>
    );
  },
);

export default PaymentScreen;

const SavedCards = ({ cards, selectedCard, setSelectedCard }: any) => {
  return (
    <div
      className="w-full flex flex-col gap-2 max-h-[250px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-gray-100 
                rounded-xl pr-1"
    >
      {cards?.length > 0
        ? cards?.map(({ uuid = '', last4 = '', ...card }) => (
            <label key={uuid} htmlFor={uuid} className="cursor-pointer">
              <input
                type="radio"
                id={uuid}
                name="saved-card-list"
                checked={selectedCard?.uuid === uuid}
                onChange={() =>
                  setSelectedCard({ uuid, last4, paymentType: 'SAVED_CARD', ...card })
                }
                className="peer hidden"
              />
              <div
                className="flex items-center gap-4 px-3
                            rounded-xl border border-gray-300 
                            peer-checked:border-primary peer-checked:bg-primary/10 
                            transition-all duration-300 shadow-sm hover:shadow-md"
              >
                <img src={VisaCardImage} alt="Visa Card" className="w-10 h-10 object-contain" />

                <div className="flex items-center gap-2 text-gray-900">
                  <p className="text-md font-semibold tracking-wider">****</p>
                  <p className="text-md font-semibold tracking-wider">{last4}</p>
                </div>
              </div>
            </label>
          ))
        : 'No saved cards yet. Use the New Card tab to pay with a card.'}
    </div>
  );
};

const NewCard = ({
  error,
  cardHolderName,
  setCardHolderName,
  isSavedCard,
  setIsSavedCard,
  showIsSaveCard,
}: any) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="h-8 mt-2">
        <img src={CardImage} alt="Card Image" className="h-full" />
      </div>
      {error && <p className="text-red-500 font-normal">{error}</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="flex gap-1.5 w-full flex-col">
          {/* A real label, tied to the box, and marked required. This was a
              plain <p>, so a screen reader announced the box only by its
              placeholder, "Name" - and it is the one field whose absence
              disables Pay. The three card fields below come from the card
              processor, which names them itself. */}
          <Label htmlFor="card-holder-name" required>
            Name on card
          </Label>
          <Input
            id="card-holder-name"
            aria-required="true"
            autoComplete="cc-name"
            placeholder="As it appears on the card"
            value={cardHolderName}
            onChange={(e) => setCardHolderName(e.target.value)}
            className="p-3 min-h-10"
          />
        </div>
        <div className="flex gap-1.5 w-full flex-col">
          <p className="flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            Card Number
          </p>
          <CardNumberElement
            options={{
              showIcon: true,
              placeholder: '**** **** **** ****',
            }}
            className="stripe-element w-full border normal-case border-gray-300 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5 disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm hover:border-primary rounded-xl focus:border-primary p-3 min-h-10"
          />
        </div>
        <div className="flex gap-1.5 w-full flex-col">
          <p className="flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            Expiration Date
          </p>
          <CardExpiryElement className="stripe-element w-full border normal-case border-gray-300 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5 disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm hover:border-primary rounded-xl focus:border-primary p-3 min-h-10" />
        </div>
        <div className="flex gap-1.5 w-full flex-col">
          <p className="flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            CVC
          </p>
          <CardCvcElement className="stripe-element w-full border normal-case border-gray-300 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5 disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm hover:border-primary rounded-xl focus:border-primary p-3 min-h-10" />
        </div>
      </div>
      {showIsSaveCard && (
        <div className="flex gap-2 cursor-pointer">
          <Checkbox id="1" value={isSavedCard} onCheckedChange={(e) => setIsSavedCard(e)} />
          <Label htmlFor="1" className="cursor-pointer">
            Save this card for future payments
          </Label>
        </div>
      )}
    </div>
  );
};
