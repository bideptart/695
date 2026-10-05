import { useEffect, useRef, useState, type FC } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { formInitialState } from '../../constants';
import AddUserInfo, { type ValidationErrorMap } from './add-user-info';
import { inviteBlockedReason } from './invite-limits';
import SetupOption from './setup-options';
import { ChevronRight, Info } from 'lucide-react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addMember, templateList } from '@/services/api';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import {
  ROLE_TEMPLATES_KEY,
  readRoleTemplates,
  withStarterSettings,
  type StarterTemplate,
} from '@/lib/role-templates';
import Loader from '@/components/custom/loader';
import { useUser } from '@/hooks/use-user';
import {
  passwordValidationSchema,
  schemaValidationForAddIndividualPassword,
  schemaValidationForAddUser,
} from './schema';
import { yupResolver } from '@hookform/resolvers/yup';
import AlertConfirm from '@/components/custom/alert-confirm';
import MultipleAssignNumber from './multiple-assign-number';
import AssignUsNumbers from './assign-us-numbers';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useGetMyPlanDetails } from '@/hooks/common';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { ADMIN_BY_DEFAULT_WARNING, willBecomeAdminByDefault } from '@/lib/invite-role';
import { handleAlert } from '@/lib/utils';

interface AddUsersProps {
  setDrawerState: (state: boolean) => void;
  /* The outer Dialog's own X, Escape and outside-click live in
     people-screen.tsx, one level up from this form - they cannot see
     `hasUnsavedInput` below, so this is how they find out. */
  onDirtyChange?: (isDirty: boolean) => void;
}

/* "3 people added", keeping whatever else the server said after its own
   "People added." (the invite-link sentence). */
const addedMessage = (count: number, serverMessage?: string) => {
  const who = count === 1 ? '1 person' : `${count} people`;
  const tail = String(serverMessage || '')
    .replace(/^\s*(people|users|members?)\s+(added|created)(\s+successfully)?\.?\s*/i, '')
    .trim();
  return count > 0 ? `${who} added.${tail ? ` ${tail}` : ''}` : serverMessage || 'People added.';
};

const AddUsers: FC<AddUsersProps> = ({ setDrawerState, onDirtyChange }) => {
  const { data: dataGetMyPlanDetails } = useGetMyPlanDetails();
  const { user: me, refetch: refetchUserApi } = useUser();

  const [isPaymentRequired, setIspaymentRequired] = useState<any>(false);
  const [orderSummary, setOrderSummary] = useState<any>(null);
  const [currentStep, setCurrentStep] = useState(1);
  /* Starts from the form's own default, not a hard-coded 'common'. The form
     opens with "Send them an invite link" chosen (password_type: 'email' in
     formInitialState), but this said 'common', so step 2 validated a password
     that the invite-link option never shows a box for. The check failed with
     nothing on screen, and the step-2 button - "Submit", later "Continue to
     payment" / "Add 1 person" - silently did nothing for anybody who kept the
     recommended option. It only worked after clicking another option and back,
     which is the one thing that called setTypeOfPassword. Present since at
     least the 11 Sep commit. */
  const [typeOfPassword, setTypeOfPassword] = useState<string>(
    formInitialState?.password_type || 'email',
  );
  const [isUserValidatorError, setIsUserValidatorError] = useState(false);
  /* The server's answers on email, phone and extension, held here so they
     survive going to step 2 and Back (step 1 unmounts in between). */
  const [validationErrors, setValidationErrors] = useState<ValidationErrorMap>({});
  /* Once people exist nothing on this form is unsaved any more. */
  const [created, setCreated] = useState(false);
  const [alertAssignNumber, setAlertAssignNumber] = useState(false);
  const [showAssignNumber, setShowAssignNumber] = useState(false);
  const [newUsers, setNewUsers] = useState([]);
  /* Step 4, after a paid invite: give the new people US numbers the company
     already owns, in this window. */
  const [assignStep, setAssignStep] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const [status, setStatus] = useState('');
  const queryClient: any = useQueryClient();
  const paymentRef = useRef<any>(null);
  const paymentData = useRef<any>(null);

  const [paymentCalculation, setPaymentCalculation] = useState<{
    total_amount: number;
    tax_calculation_id: string | null;
    currency?: string;
  } | null>(null);
  const dueCurrency = paymentCalculation?.currency || 'USD';

  /* Which settings template each role starts with (Default permissions page).
     Each person whose role has one is sent that template's settings; the
     server seeds them with it instead of the platform defaults. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const roleTemplates = readRoleTemplates((companyDefaults as any)?.settings?.[ROLE_TEMPLATES_KEY]);
  const { data: starterTemplates = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => templateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as StarterTemplate[],
    enabled: Object.keys(roleTemplates).length > 0,
  });
  const applyStarterTemplates = (rows: any[]) =>
    withStarterSettings(rows || [], roleTemplates, starterTemplates as StarterTemplate[]);

  const { mutate: mutateAddMember, isPending: isPendingAddMember } = useMutation({
    mutationFn: addMember,
    onSuccess: ({ data }) => {
      if (data?.data?.result?.requires_action) {
        paymentRef.current.handle3DSPayment(data?.data?.result?.client_secret);
        return;
      }

      handleSuccess(data);
    },
    onError: (error: any) => {
      /* The API refuses to create users when the company has no licence left,
         even if this screen believed the seats were free. Without this the
         admin is dead-ended: the payment step only renders once payment is
         already known to be required. Open it instead of failing silently. */
      const response = error?.response;
      const body = response?.data || {};
      const errorCode = String(body?.code || body?.error_code || body?.data?.code || '');
      const errorMessage = String(body?.message || '');
      /* The server answers 422 "Payment is required for this transaction." */
      const needsPayment =
        response?.status === 402 ||
        errorCode.toUpperCase() === 'PAYMENT_REQUIRED' ||
        /payment[\s_-]*required/i.test(errorMessage) ||
        /payment\b.*\brequired/i.test(errorMessage);

      // Anything else already surfaces through the shared axios error toast.
      if (!needsPayment) return;

      paymentRef.current?.resetPaymentState();
      paymentData.current = null;
      setIspaymentRequired(true);
      setOrderSummary((prev: any) => {
        const watchUserLength = watchUsers?.length || 0;
        return {
          ...(prev || {}),
          watchUserLength,
          availableLicenses: prev?.availableLicenses ?? 0,
          totalPayableUnit: prev?.totalPayableUnit || watchUserLength,
        };
      });
      setCurrentStep(2);
      setStatus('show_payment');
    },
  });

  const handleSuccess = (data: any) => {
    paymentRef.current?.resetPaymentState();
    paymentData.current = null;
    setStatus('');
    setPaymentCalculation(null);
    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
    queryClient.invalidateQueries({ queryKey: ['useGetMyPlanDetails'] });
    /* The People tabs read these: without them the invite expiry and Resend
       lagged behind the new rows. */
    queryClient.invalidateQueries({ queryKey: ['pendingInvites'] });
    queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
    queryClient.invalidateQueries({ queryKey: ['directoryPersonStates'] });
    invalidateGlobalUsersDirectory(queryClient);

    refetchUserApi();
    const users = data?.data?.result?.createdUsers || [];
    setCreated(true);
    onDirtyChange?.(false);
    handleAlert({ text: addedMessage(users?.length || watchUsers?.length || 0, data?.data?.message), type: 'success' });

    if (users?.length > 0) {
      setNewUsers(users);
      /* A paid invite goes straight on to step 4 in this window. An invite
         that needed no payment keeps the "assign now / later" prompt. */
      if (isPaymentRequired) setAssignStep(true);
      else setAlertAssignNumber(true);
    }
  };

  const getResolver = (currentStep: any, typeOfPassword: any) => {
    if (currentStep === 1) {
      return yupResolver(schemaValidationForAddUser);
    }

    if (currentStep === 2) {
      if (typeOfPassword === 'common') {
        return yupResolver(passwordValidationSchema);
      }

      if (typeOfPassword === 'individual') {
        return yupResolver(schemaValidationForAddIndividualPassword);
      }
    }
    return undefined;
  };

  const formInstance = useForm<any>({
    defaultValues: formInitialState,
    resolver: getResolver(currentStep, typeOfPassword),
    mode: 'onChange',
  });

  const { handleSubmit, watch } = formInstance;

  const [watchPasswordType, watchPassword, watchUsers, watchSite] = watch([
    'password_type',
    'password',
    'users',
    'site',
  ]);

  /* Extension auto-fills itself the moment a card appears, so its presence
     says nothing about whether a person typed anything. Site and the four
     name/contact fields only ever hold a value once somebody put it there. */
  const hasUnsavedInput =
    Boolean(watchSite?.value) ||
    (watchUsers || []).some(
      (u: any) => Boolean(u?.first_name || u?.last_name || u?.email || u?.phone),
    );

  useEffect(() => {
    onDirtyChange?.(hasUnsavedInput && !created);
  }, [hasUnsavedInput, created]);

  /* Payment is a step of its own when seats have to be bought: it used to
     replace the Setup options panel while the header still said step 2. */
  const needsPaymentStep = (orderSummary?.totalPayableUnit ?? 0) > 0;
  const StepContent = [
    { number: 1, title: 'Add user info' },
    { number: 2, title: 'Setup options' },
    ...(needsPaymentStep
      ? [
          { number: 3, title: 'Payment' },
          { number: 4, title: 'Assign numbers' },
        ]
      : []),
  ];
  const shownStep = assignStep ? 4 : status === 'show_payment' ? 3 : currentStep;
  const [payState, setPayState] = useState<{ disabled: boolean; loading: boolean; label: string }>({
    disabled: true,
    loading: false,
    label: 'Pay',
  });

  /* Seats, said once along the top rather than in a panel of its own. The
     numbers come from the step that computes them, so the two cannot disagree;
     until it has run there is nothing worth showing. */
  const seatLine = orderSummary
    ? {
        free: orderSummary?.availableLicenses ?? 0,
        adding: orderSummary?.watchUserLength ?? 0,
        toBuy: orderSummary?.totalPayableUnit ?? 0,
      }
    : null;


  /* The last thing checked before anybody is created. The platform writes
     "ADMIN" into a person's role column when it is sent no role name, so a row
     that reaches here without one becomes an administrator with the whole
     company and the billing screen.
     Step 1's schema does make Role compulsory, so this should never fire - but
     the cases it exists for are the ones the schema cannot see: a role deleted
     between opening the form and submitting it, or a value cleared by hand.
     `invite-role.ts` has said for a while that the check belongs on the
     payload rather than the form, and that the caller must stop. It was written
     and exported and then never called; this is the caller. */
  const blockedByMissingRole = (rows: any[]) => {
    const bad = (rows || []).findIndex((row: any) => willBecomeAdminByDefault(row?.role?.label));
    if (bad < 0) return false;
    handleAlert({
      text: `Person ${bad + 1}: ${ADMIN_BY_DEFAULT_WARNING}`,
      type: 'error',
    });
    return true;
  };

  const onSubmit = (data: any) => {
    const { password_type, users, site } = data || {};
    const blocked = inviteBlockedReason(me, dataGetMyPlanDetails);
    if (blocked) {
      handleAlert({ text: blocked, type: 'error' });
      return;
    }

    if (currentStep === 1) {
      setCurrentStep((p) => p + 1);
    } else {
      if (isPaymentRequired) {
        setStatus('show_payment');
      } else {
        if (blockedByMissingRole(users)) return;
        mutateAddMember({
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          users: applyStarterTemplates(users)?.map(({ confirm_password, password, role, ...item }: any) => ({
            ...item,
            /* The name, not the id. `value` is always a uuid (role_uuid, or the
                   custom role's uuid), and sending it here wrote a uuid into
                   users.role — the display-name column. Every guard that compares
                   that column to "ADMIN", "MANAGER" or "AGENT" then silently
                   stopped working, including the one that prevents an
                   administrator being deleted. The role ids still travel
                   separately as role_uuid / custom_role_uuid. */
            role: role?.label,
            password: password_type === 'common' ? data?.password : password,
          })),
          site_uuid: site?.value,
        });
      }
    }
  };

  const onSuccessPayment = (paymentMethod: any) => {
    /* Checked here too: this path builds its own payload from `watchUsers` and
       never passes through onSubmit. */
    if (blockedByMissingRole(watchUsers)) {
      paymentMethod?.setLoader?.(false);
      return;
    }
    // const planCost = dataGetMyPlanDetails?.current_plan_details?.discount_enabled
    //   ? dataGetMyPlanDetails?.current_plan_details?.discount_price
    //   : dataGetMyPlanDetails?.current_plan_details?.original_price;
    // const proratedCost = getLicenseCalculatedPlanCost({
    //   planCost,
    //   plan_expiration_date: dataGetMyPlanDetails?.current_plan_details?.plan_expiration_date,
    // });
    // const available =
    //   (dataGetMyPlanDetails?.license_detail?.free_licenses || 0) +
    //   (dataGetMyPlanDetails?.license_detail?.free_revoked_licenses || 0);

    // const totalAmountPayable = (watchUsers?.length - available) * +proratedCost;

    // const taxPercentage = Number(
    //   dataGetMyPlanDetails?.last_billing?.tax_detail?.tax_percentage ?? 0,
    // );

    // const totalTax = (taxPercentage * (totalAmountPayable ?? 0)) / 100;

    const payload = {
      payment: {
        amount: paymentCalculation?.total_amount,
        tax_calculation_id: paymentCalculation?.tax_calculation_id,
        payment_method_id: paymentMethod?.id || paymentMethod?.payment_method_id,
        save: paymentMethod?.isSavedCard,
      },
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      users: applyStarterTemplates(watchUsers)?.map(({ confirm_password, role, password, ...item }: any) => ({
        ...item,
        /* The name, not the id. `value` is always a uuid (role_uuid, or the
                   custom role's uuid), and sending it here wrote a uuid into
                   users.role — the display-name column. Every guard that compares
                   that column to "ADMIN", "MANAGER" or "AGENT" then silently
                   stopped working, including the one that prevents an
                   administrator being deleted. The role ids still travel
                   separately as role_uuid / custom_role_uuid. */
        role: role?.label,
        password: watchPasswordType === 'common' ? watchPassword : password,
      })),
      site_uuid: watchSite?.value,
    };

    paymentMethod.setLoader(false);
    mutateAddMember(payload);

    paymentData.current = payload;
  };

  const handle3DSSuccess = (paymentIntent?: { id?: string }) => {
    mutateAddMember({
      ...paymentData?.current,
      payment: {
        ...paymentData?.current?.payment,
        status: 'confirmed',
        /* Which payment Stripe confirmed, so the server can look it up rather
           than take "confirmed" on trust. add-member already reads this key. */
        ...(paymentIntent?.id ? { payment_intent_id: paymentIntent.id } : {}),
      },
    });
    paymentData.current = null;
  };

  const handle3DSFailure = () => {
    paymentData.current = null;
    setStatus('');
  };

  const stepLookUp: any = {
    1: (
      <AddUserInfo
        {...{
          setIspaymentRequired,
          setOrderSummary,
          setIsUserValidatorError,
          dataGetMyPlanDetails,
          setPaymentCalculation,
          validationErrors,
          setValidationErrors,
        }}
      />
    ),
    2: (
      <SetupOption
        {...{
          isPaymentRequired,
          orderSummary,
          status,
          dataGetMyPlanDetails,
          setPaymentCalculation,
          paymentProps: {
            onSuccessPayment,
            paymentRef,
            onPayStateChange: setPayState,
            /* So the button that charges the card can name the amount. */
            totalDue: paymentCalculation?.total_amount,
            totalCurrency: dueCurrency,
            isApiLoad: isPendingAddMember,
            handle3DSSuccess,
            handle3DSFailure,
          },
          setTypeOfPassword,
        }}
      />
    ),
  };
  return (
    <>
      <FormProvider {...formInstance}>
        <div className="mcm-page mcm-invite w-full h-full min-h-0 overflow-hidden flex flex-col justify-between">
          {/* Where you are, and what it will cost, on one line. A two-step
              stepper centred across a 1180px drawer spent the whole top of the
              screen saying "1 — 2"; a breadcrumb says the same thing in the
              corner and gives the finished step back as a way to return. */}
          <div className="mcm-invite-head">
            <nav className="mcm-crumbs" aria-label="Progress">
              {StepContent.map((step, index) => {
                const done = shownStep > step.number;
                const current = shownStep === step.number;

                return (
                  <span key={step.number} className="mcm-crumb-wrap">
                    {index > 0 ? (
                      <ChevronRight className="mcm-crumb-sep" aria-hidden="true" />
                    ) : null}
                    {/* Only a step you can actually go back to is a button. A
                        crumb you cannot click was a `disabled` one, and
                        index.css paints every disabled control grey with
                        `!important` — which is where the chip behind these came
                        from. Plain text also reads correctly to a screen
                        reader, where a disabled button does not. */}
                    {/* Both directions work now. Going back was a button; going
                        forward was plain text, so clicking "Setup options" did
                        nothing. The next step is a submit button for this
                        form, so it runs exactly what "Save & Continue" runs -
                        the same checks, and it stops on the same errors. */}
                    {/* Once people have been created (step 4) the earlier steps
                        are finished for good, so they are no longer buttons. */}
                    {done && assignStep ? (
                      <span className="mcm-crumb is-done">
                        <span className="mcm-crumb-num" aria-hidden="true">
                          {step.number}
                        </span>
                        {step.title}
                      </span>
                    ) : done ? (
                      <button
                        type="button"
                        className="mcm-crumb is-done"
                        onClick={() => {
                          if (status === 'show_payment') paymentRef.current?.resetPaymentState?.();
                          setCurrentStep(step.number);
                          setStatus('');
                        }}
                      >
                        <span className="mcm-crumb-num" aria-hidden="true">
                          {step.number}
                        </span>
                        {step.title}
                      </button>
                    ) : current ? (
                      <span aria-current="step" className="mcm-crumb is-current">
                        <span className="mcm-crumb-num" aria-hidden="true">
                          {step.number}
                        </span>
                        {step.title}
                      </span>
                    ) : step.number === shownStep + 1 && !isPendingAddMember && step.number < 4 ? (
                      <button type="submit" form="mcm-invite-form" className="mcm-crumb is-next">
                        <span className="mcm-crumb-num" aria-hidden="true">
                          {step.number}
                        </span>
                        {step.title}
                      </button>
                    ) : (
                      <span className="mcm-crumb">
                        <span className="mcm-crumb-num" aria-hidden="true">
                          {step.number}
                        </span>
                        {step.title}
                      </span>
                    )}
                  </span>
                );
              })}
            </nav>

            {seatLine ? (
              <div className="mcm-seatline">
                <span className="mcm-seatstat">
                  <i className="is-free" aria-hidden="true" />
                  {seatLine.free} free
                </span>
                <span className="mcm-seatstat">
                  <i className="is-add" aria-hidden="true" />
                  {seatLine.adding} adding
                </span>
                {seatLine.toBuy > 0 ? (
                  <span className="mcm-seatstat is-buy">
                    <i className="is-buy" aria-hidden="true" />
                    {seatLine.toBuy} to buy
                  </span>
                ) : null}
                <CustomTooltip
                  text="Free = unused licenses your plan already has. Adding = everyone on this form. To buy = how many of them need a new license because free doesn't cover them all."
                  side="bottom"
                  /* A dark tip of readable width. Unstyled it ran one line
                     across the whole window. */
                  className="mcm-infotip"
                >
                  <Info className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-label="What free, adding and to buy mean" />
                </CustomTooltip>
              </div>
            ) : null}
          </div>
          {assignStep ? (
            <div className="mcm-invite-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <AssignUsNumbers users={newUsers} onDone={() => setDrawerState(false)} />
            </div>
          ) : (
          <form
            id="mcm-invite-form"
            onSubmit={handleSubmit(onSubmit)}
            className="h-full min-h-0 w-full flex flex-1 flex-col overflow-hidden"
          >
            {/* The fields scroll; the footer stays put under them. In the
                centred window a long list pushed Back / Continue a whole
                scroll away, and the cost line with them. The scroll area ends
                above the footer, so nothing sits underneath it. */}
            <div className="mcm-invite-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              {stepLookUp?.[currentStep]}
            </div>
              <div className="mcm-invite-foot">
                {/* What is about to happen, next to the button that does it. */}
              <div className="flex min-w-0 flex-col gap-0.5">
              <p className="mcm-invite-foot-summary">
                <strong>
                  {watchUsers?.length || 0} {watchUsers?.length === 1 ? 'person' : 'people'}
                </strong>
                {orderSummary?.totalPayableUnit > 0 ? (
                  <span className="is-buy">
                    {orderSummary.totalPayableUnit} seat
                    {orderSummary.totalPayableUnit === 1 ? '' : 's'} to buy
                    {/* The amount, now that step 2 works it out before payment. */}
                    {paymentCalculation?.total_amount
                      ? ` — $${Number(paymentCalculation.total_amount).toFixed(2)} ${dueCurrency} due today`
                      : ''}
                  </span>
                ) : (
                  <span>no extra charge</span>
                )}
              </p>
              {/* What happens after the last click, said before it. The lede
                  above covers signing in; nothing said the account exists
                  straight away or that it has no phone number until one is
                  assigned - that only surfaced in the success dialog, after
                  the fact. */}
              {currentStep === 2 && status !== 'show_payment' ? (
                <p className="text-xs text-gray-500">
                  They can sign in once they accept the invite. Phone numbers are assigned after this.
                </p>
              ) : null}
              </div>
              <div className="flex min-w-max flex-nowrap justify-start gap-2 overflow-x-auto overflow-y-hidden sm:justify-end lg:min-w-0 lg:justify-end lg:overflow-visible">
                {/* On every other view the forward button is here, bottom right.
                    On the payment view it sits inside the card form instead,
                    so the only button in this corner was Back - exactly where
                    somebody who had clicked forward twice would click again. */}

                <button
                  onClick={() => {
                    if (currentStep === 1) {
                      /* Nothing typed yet: close outright, same as before.
                         Something typed: check first, so a stray click on
                         Cancel can't silently throw away a filled-in form. */
                      if (hasUnsavedInput) {
                        setShowDiscardConfirm(true);
                        return;
                      }
                      setDrawerState(false);
                    } else if (status === 'show_payment') {
                      /* Back from the payment form goes to the sign-in options
                         it came from. The payment view is still step 2, so the
                         plain "step - 1" below sent people all the way to step 1,
                         past the choice they had just made, and closed the card
                         form without a word. */
                      paymentRef.current?.resetPaymentState?.();
                    } else {
                      setCurrentStep((prev) => prev - 1);
                    }
                    setStatus('');
                  }}
                  type="button"
                  className="btn ghost shrink-0"
                >
                  {currentStep === 1 ? 'Cancel' : 'Back'}
                </button>
                {status === 'show_payment' ? (
                  <button
                    type="button"
                    className="btn primary shrink-0"
                    disabled={payState.disabled}
                    title={payState.disabled && !payState.loading ? 'Enter the card details above first' : undefined}
                    onClick={() => paymentRef.current?.pay?.()}
                  >
                    {payState.loading ? <Loader variant="white" /> : payState.label}
                  </button>
                ) : null}
                {status !== 'show_payment' && (
                  <button
                    type="submit"
                    disabled={isPendingAddMember || isUserValidatorError}
                    className="btn primary shrink-0"
                  >
                    {isPendingAddMember ? (
                      /* white, not `blue`: this button is filled with the
                         accent now, and a --primary spinner can vanish into it
                         on tenants whose brand colour is close to it. */
                      <Loader variant="white" />
                    ) : currentStep === 2 ? (
                      /* "Submit" read as the final click, but when a seat has to
                         be bought it creates nobody - it swaps this panel for
                         the payment form. Say which of the two it does. */
                      isPaymentRequired ? (
                        'Continue to payment'
                      ) : (watchUsers?.length || 0) === 1 ? (
                        'Add 1 person'
                      ) : (
                        `Add ${watchUsers?.length || 0} people`
                      )
                    ) : paymentCalculation?.total_amount ? (
                      /* The amount due today, on the button that charges it —
                         the order summary above already computed it, so this
                         is the same number, not a second guess at it. */
                      `Save & Continue — $${Number(paymentCalculation.total_amount).toFixed(2)} ${dueCurrency} due today`
                    ) : (
                      'Save & Continue'
                    )}
                  </button>
                )}
                </div>
              </div>
          </form>
          )}

          {/* Two real choices, not one button that goes nowhere.
              This had `singleButton: true`, and AlertConfirm then draws ONLY the
              single button - whose handler just closed the drawer. So the dialog
              said "go to Extensions to assign the DID number", offered "Go Now",
              and pressing it went nowhere; `onConfirm` below, which opens the
              number-assignment dialog, could never be reached, and "Assign Now"
              / "Assign Later" were never drawn.
              The assignment dialog uses the same reserveDid / assignNumber calls
              as the main Add number screen and sign-up, so it is no more fragile
              than those.
              The wording drops "Extensions" (a screen name) and "DID" (carrier
              jargon) and says the one thing an admin needs to know: without a
              number, calls to these people do not connect. */}
          <AlertConfirm
            {...{
              apiLoading: false,
              headerText: newUsers?.length === 1 ? 'Person added' : 'People added',
              onConfirm: () => {
                setShowAssignNumber(true);
                setAlertAssignNumber(false);
              },
              onCancel: () => {
                setDrawerState(false);
              },
              onClose: () => {
                setDrawerState(false);
              },
              open: alertAssignNumber,
              setOpen: setAlertAssignNumber,
              descriptionTextComp: (
                <div className="text-md">
                  {newUsers?.length === 1
                    ? 'They can sign in once they accept the invite. They have no phone number yet, so calls to them will not connect until one is assigned.'
                    : 'They can sign in once they accept the invite. They have no phone numbers yet, so calls to them will not connect until each has one assigned.'}
                </div>
              ),
              closeBtnText: 'Do it later',
              confirmBtnText: newUsers?.length === 1 ? 'Assign a number now' : 'Assign numbers now',
            }}
          />

          <AlertConfirm
            open={showDiscardConfirm}
            setOpen={setShowDiscardConfirm}
            headerText="Discard this invite?"
            descriptionTextComp={
              <div className="text-md">
                {(watchUsers?.length || 0) > 1
                  ? `You've started adding ${watchUsers.length} people. Closing now throws away everything you've typed.`
                  : "You've started typing this person's details. Closing now throws away what you've typed."}
              </div>
            }
            closeBtnText="Keep editing"
            confirmBtnText="Discard"
            onConfirm={() => {
              setShowDiscardConfirm(false);
              setDrawerState(false);
            }}
            onCancel={() => setShowDiscardConfirm(false)}
            onClose={() => setShowDiscardConfirm(false)}
          />
        </div>
      </FormProvider>
      {showAssignNumber && (
        <Dialog open={showAssignNumber} onOpenChange={setShowAssignNumber}>
          <DialogContent
            className="md:w-3/6 p-3 max-h-[99%] overflow-y-auto w-full"
            showCloseButton={false}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => e.preventDefault()}
          >
            <MultipleAssignNumber
              {...{
                users: newUsers,
                handleClose: () => {
                  setShowAssignNumber(false);
                  setDrawerState(false);
                },
                showAssignNumber,
                setShowAssignNumber,
              }}
            />
          </DialogContent>
        </Dialog>
      )}
      {/* {showAssignNumber && (
        <SideDrawer
          isOpen={showAssignNumber}
          handleClose={() => setShowAssignNumber(false)}
          isHeader={true}
          width="45%"
          content={
            <MultipleAssignNumber
              {...{
                users: newUsers,
                handleClose: () => {
                  setShowAssignNumber(false);
                  setDrawerState(false);
                },
                showAssignNumber,
                setShowAssignNumber,
              }}
            />
          }
        />
      )} */}
    </>
  );
};

export default AddUsers;
