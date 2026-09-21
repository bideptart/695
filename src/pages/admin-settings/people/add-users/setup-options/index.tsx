import { userInitialState } from '../../../constants';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Input } from '@/components/ui/input';
import { useFormContext } from 'react-hook-form';
import OrderSummary from '../order-summary';
import PaymentScreen from '@/components/payment';
import { KeyRound, Mail, Users } from 'lucide-react';
import { INVITE_RESEND_WHERE } from '@/lib/server-enforcement-truth';

/* The three ways somebody can end up with a password, as cards rather than a
   bare radio list. Each one is a decision about what the new person receives,
   so each gets a title, a sentence saying what actually happens, and a visible
   selected state — the list before this was three dots and grey text, and the
   chosen option looked the same as the two that were not. */
const PASSWORD_OPTIONS = [
  {
    value: 'email',
    id: 'password-email',
    icon: Mail,
    title: 'Send them an invite link',
    blurb:
      /* "3 days" is not a guess: default-api's helpers/inviteToken.ts has
         INVITE_TTL_HOURS = 72, in source and in the deployed build. If that
         constant ever changes, this sentence has to change with it.

         PE-7. "from the People list" pointed at a screen with no such button
         on it. There is one now, and this names the tab it is on rather than
         the screen, so nobody searches the Active list for it. The words come
         from lib/server-enforcement-truth.ts so the promise and the place
         cannot drift apart.

         Revoke is deliberately NOT promised here. The button exists on the
         Pending tab and says for itself that it needs the next release; a
         promise made on this screen would be read before anybody got as far as
         seeing that. */
      `They get an e-mail with a link to choose their own password, and stay Invited rather than Active until they follow it. The link works for 3 days. You can send it again from ${INVITE_RESEND_WHERE}`,
    tag: 'Recommended',
  },
  {
    value: 'common',
    id: 'password-common',
    icon: Users,
    title: 'Set one password for everyone',
    blurb:
      'You tell them the password yourself. They also get the invite link, in case they want to choose their own.',
    tag: '',
  },
  {
    value: 'individual',
    id: 'password-individual',
    icon: KeyRound,
    title: 'Set a password for each person',
    blurb: 'You tell each person their password yourself. They also get the invite link.',
    tag: '',
  },
];

const SetupOption = ({
  orderSummary,
  status = '',
  paymentProps,
  setTypeOfPassword,
  dataGetMyPlanDetails,
  setPaymentCalculation,
}: any) => {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  }: any = useFormContext();

  // Watch current value of password_type
  const passwordType = watch('password_type');
  const watchUsers = watch('users');

  return (
    <div className="mcm-invite-step flex min-h-0 flex-col gap-4 overflow-y-auto pt-1 pr-0.5">
      {status === 'show_payment' ? (
        <div className="flex flex-col gap-4 xl:flex-row">
          <section className="mcm-pay-card w-full xl:w-1/2">
            <PaymentScreen
              ref={paymentProps?.paymentRef}
              /* Pay is in the window's footer, next to Back, where it can
                 always be seen; at the bottom of this form it sat below the
                 fold and looked missing. */
              hideSubmitButton
              onPayStateChange={paymentProps?.onPayStateChange}
              onSuccessPayment={paymentProps?.onSuccessPayment}
              isSavedPaymentCard={false}
              onSuccess3dsPayment={paymentProps?.handle3DSSuccess}
              onFailure3dsPayment={paymentProps?.handle3DSFailure}
              isApiLoad={paymentProps?.isApiLoad}
              /* The amount on the button that charges it. It was just "Pay",
                 with the figure only in the summary beside it and the footer.
                 Falls back to "Pay" until the price has been worked out. */
              submitButtonText={
                paymentProps?.totalDue
                  ? `Pay $${Number(paymentProps.totalDue).toFixed(2)} USD`
                  : 'Pay'
              }
            />
          </section>
          <OrderSummary
            orderSummary={orderSummary}
            dataGetMyPlanDetails={dataGetMyPlanDetails}
            customClass="w-full"
            mainCustomClass="w-full xl:w-1/2"
            onCalculationChange={setPaymentCalculation}
          />
        </div>
      ) : (
        <>
          <div className="mcm-step-lede">
            <h3>How should they sign in?</h3>
            <p>
              This applies to everybody you are adding. Nothing here e-mails a password out — the
              invite link always lets somebody set their own.
            </p>
          </div>

          <RadioGroup
            className="mcm-choice-list gap-3"
            value={passwordType}
            onValueChange={(value) => {
              setTypeOfPassword(value);
              setValue('password_type', value, { shouldValidate: true });
            }}
          >
            {PASSWORD_OPTIONS.map((option) => {
              const OptionIcon = option.icon;
              const selected = passwordType === option.value;

              return (
                <div key={option.value} className="contents">
                  <label
                    htmlFor={option.id}
                    className={`mcm-choice ${selected ? 'is-selected' : ''}`}
                  >
                    <RadioGroupItem
                      value={option.value}
                      id={option.id}
                      className="mt-0.5 cursor-pointer"
                    />
                    <span className="mcm-choice-icon" aria-hidden="true">
                      <OptionIcon className="h-4 w-4" />
                    </span>
                    <span className="mcm-choice-text">
                      <span className="mcm-choice-title">
                        {option.title}
                        {option.tag ? <span className="mcm-choice-tag">{option.tag}</span> : null}
                      </span>
                      <span className="mcm-choice-blurb">{option.blurb}</span>
                    </span>
                  </label>

                  {/* The fields for an option sit directly under it, so the
                      answer and the thing it asks for are never separated by
                      the two options you did not pick. */}
                  {selected && option.value === 'common' ? (
                    <div className="mcm-choice-panel grid grid-cols-1 gap-4 md:grid-cols-2">
                      <Input
                        required
                        aria-required="true"
                        type="password"
                        label="Password"
                        placeholder="Password"
                        {...register(`password`)}
                        error={errors?.password?.message}
                        showEye={true}
                      />
                      <Input
                        required
                        aria-required="true"
                        type="password"
                        label="Confirm password"
                        placeholder="Confirm password"
                        {...register(`confirm_password`)}
                        error={errors?.confirm_password?.message}
                        showEye={true}
                      />
                      {/* The rules, before they are broken. They were only ever
                          shown as errors, one rule at a time, so setting a password
                          could fail five times running. 30 is the server's limit. */}
                      <p className="mcm-pw-rules md:col-span-2">
                        8 to 30 characters, with an upper and a lower case letter, a number and one
                        of @ $ ! % * ? &amp;. No spaces.
                      </p>
                    </div>
                  ) : null}

                  {selected && option.value === 'individual' ? (
                    <div className="mcm-choice-panel flex flex-col gap-3">
                      {watchUsers?.map((field: typeof userInitialState, index: number) => (
                        <div
                          className="grid grid-cols-1 gap-3 md:grid-cols-3"
                          key={index}
                        >
                          <Input
                            label={index === 0 ? 'Person' : undefined}
                            value={
                              [field?.first_name, (field as any)?.last_name]
                                .filter(Boolean)
                                .join(' ') || `Person ${index + 1}`
                            }
                            disabled
                          />
                          <Input
                            required={index === 0}
                            aria-required="true"
                            showEye={true}
                            label={index === 0 ? 'Password' : undefined}
                            placeholder="Password"
                            type="password"
                            {...register(`users.${index}.password`)}
                            error={errors?.users?.[index]?.password?.message}
                          />
                          <Input
                            required={index === 0}
                            aria-required="true"
                            showEye={true}
                            label={index === 0 ? 'Confirm password' : undefined}
                            placeholder="Confirm password"
                            type="password"
                            {...register(`users.${index}.confirm_password`)}
                            error={errors?.users?.[index]?.confirm_password?.message}
                          />
                        </div>
                      ))}
                      {/* The rules under the fields, set off by a line, so they
                          read as a note about the passwords rather than running
                          into the Person / Password labels above them. */}
                      <p className="mcm-pw-rules">
                        Each password: 8 to 30 characters, with an upper and a lower case letter, a
                        number and one of @ $ ! % * ? &amp;. No spaces.
                      </p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </RadioGroup>
          {/* What this will cost, before the button that leads to paying -
              the same component the payment view uses, on the same cached
              lookup, so the two cannot show different numbers. It sits after
              the sign-in choice, under its own heading, so the price no longer
              reads as part of the question above it. */}
          {orderSummary?.totalPayableUnit > 0 ? (
            <div className="mt-2 flex flex-col gap-2 border-t border-gray-100 pt-4">
              <div className="mcm-step-lede">
                <h3>What you&apos;ll pay</h3>
              </div>
              <OrderSummary
                orderSummary={orderSummary}
                dataGetMyPlanDetails={dataGetMyPlanDetails}
                customClass="w-full"
                mainCustomClass="w-full"
                onCalculationChange={setPaymentCalculation}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

export default SetupOption;
