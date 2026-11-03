import { userInitialState } from '../../../constants';
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { Input } from '@/components/ui/input';
import { useFormContext } from 'react-hook-form';
import OrderSummary from '../order-summary';
import PaymentScreen from '@/components/payment';
import { KeyRound, Mail, Users } from 'lucide-react';
import { INVITE_RESEND_WHERE } from '@/lib/server-enforcement-truth';
import { PASSWORD_RULE_TEXT } from '../schema';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';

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
      'You tell them the password yourself. They can sign in with it straight away. No e-mail is sent.',
    tag: '',
  },
  {
    value: 'individual',
    id: 'password-individual',
    icon: KeyRound,
    title: 'Set a password for each person',
    blurb:
      'You tell each person their password yourself. They can sign in with it straight away. No e-mail is sent.',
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

  /* The fields an option asks for, in the tinted panel under the cards. */
  const panel =
    passwordType === 'common' ? (
      <div className="pad-exp">
        <div className="pad-grid2">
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
        </div>
        {/* The rules, before they are broken. They were only ever shown as
            errors, one rule at a time, so setting a password could fail five
            times running. 30 is the server's limit. */}
        <p className="pad-pwhint">{PASSWORD_RULE_TEXT}</p>
      </div>
    ) : passwordType === 'individual' ? (
      <div className="pad-exp">
        <div className="pad-pwtable">
          <div className="pad-pwrow pad-pwhead" aria-hidden="true">
            <span>Person</span>
            <span>
              Password <span className="pad-req">*</span>
            </span>
            <span>
              Confirm password <span className="pad-req">*</span>
            </span>
          </div>
          {watchUsers?.map((field: typeof userInitialState, index: number) => {
            const name =
              [field?.first_name, (field as any)?.last_name].filter(Boolean).join(' ') ||
              `Person ${index + 1}`;
            const role = roleDisplayName((field as any)?.role?.label);
            return (
              <div className="pad-pwrow" key={index}>
                <span className="pad-pwname">
                  {name}
                  {role ? <span className="pk-tag acc">{role}</span> : null}
                </span>
                <Input
                  required
                  aria-required="true"
                  aria-label={`Password for ${name}`}
                  showEye={true}
                  placeholder="Password"
                  type="password"
                  {...register(`users.${index}.password`)}
                  error={errors?.users?.[index]?.password?.message}
                />
                <Input
                  required
                  aria-required="true"
                  aria-label={`Confirm password for ${name}`}
                  showEye={true}
                  placeholder="Confirm password"
                  type="password"
                  {...register(`users.${index}.confirm_password`)}
                  error={errors?.users?.[index]?.confirm_password?.message}
                />
              </div>
            );
          })}
        </div>
        <p className="pad-pwhint">
          Each password: {PASSWORD_RULE_TEXT} It cannot be the person&apos;s e-mail address.
        </p>
      </div>
    ) : null;

  return (
    <div className="pad-step2 flex min-h-0 flex-col">
      {status === 'show_payment' ? (
        <div className="flex flex-col gap-4 xl:flex-row">
          <section className="mcm-pay-card pad-pay w-full xl:w-1/2">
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
              /* The amount on the button that charges it. Falls back to "Pay"
                 until the price has been worked out. */
              submitButtonText={
                paymentProps?.totalDue
                  ? `Pay $${Number(paymentProps.totalDue).toFixed(2)} ${paymentProps?.totalCurrency || 'USD'}`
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
          <div className="pad-lead">
            <h3>How should they sign in?</h3>
            <p>
              This applies to everybody you are adding. Nothing here e-mails a password out. With
              an invite link they choose their own; with a password you set, they can sign in at
              once and no e-mail is sent.
            </p>
          </div>

          {/* Radix's group, so the arrow keys move between the cards and only
              the chosen one is a tab stop - each card is the radio itself. */}
          <RadioGroupPrimitive.Root
            className="pad-signin"
            aria-label="How they sign in"
            value={passwordType}
            onValueChange={(value) => {
              setTypeOfPassword(value);
              setValue('password_type', value, { shouldValidate: true });
            }}
          >
            {PASSWORD_OPTIONS.map((option) => {
              const OptionIcon = option.icon;
              return (
                <RadioGroupPrimitive.Item
                  key={option.value}
                  value={option.value}
                  id={option.id}
                  className={`pad-signin-card${option.tag ? ' is-wide' : ''}`}
                >
                  <span className="pad-signin-i" aria-hidden="true">
                    <OptionIcon />
                  </span>
                  <span className="pad-signin-t">
                    <b>
                      {option.title}
                      {option.tag ? <span className="pk-tag ok">{option.tag}</span> : null}
                    </b>
                    <span className="pad-signin-d">{option.blurb}</span>
                  </span>
                  <span className="pad-signin-dot" aria-hidden="true" />
                </RadioGroupPrimitive.Item>
              );
            })}
          </RadioGroupPrimitive.Root>
          {panel}

          {/* What this will cost, before the button that leads to paying - the
              same component the payment view uses, on the same cached lookup,
              so the two cannot show different numbers. */}
          {orderSummary?.totalPayableUnit > 0 ? (
            <div className="pad-cost">
              <h3>What you&apos;ll pay</h3>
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
