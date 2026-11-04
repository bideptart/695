import { useEffect, useRef, useState, type FC } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { formInitialState } from '../../constants';
import AddUserInfo, { type ValidationErrorMap } from './add-user-info';
import { inviteBlockedReason } from './invite-limits';
import SetupOption from './setup-options';
import { ArrowLeft, Check, Info } from 'lucide-react';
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
import AssignOwnNumbers from './assign-us-numbers';
import { notify } from './number-helpers';
import { addedPrompt } from '@/lib/included-number';
import { useGetMyPlanDetails } from '@/hooks/common';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { ADMIN_BY_DEFAULT_WARNING, willBecomeAdminByDefault } from '@/lib/invite-role';
import { handleAlert } from '@/lib/utils';
import { clearDraft, draftPeople, loadDraft, saveDraft, type AddPeopleDraft, type SavedDraft } from '@/lib/add-people-draft';
import { httpApi } from '@/lib/licensing/http-api';
import { mem } from '../../licensing/memory';
import type { ActionResult, LicensingSnapshot } from '@/lib/licensing/types';
import { newKey } from '@/lib/licensing/view';
import { cardIdFor, defaultPayWith, type PayWith } from '@/lib/licensing/pay-with';
import PlanStep, { defaultPlanFor, planProblem, seatNeeds } from './plan-step';
import ReviewStep, { reviewBlocked } from './review-step';
import '@/components/mcm/people-kit/people-kit.css';
import './add-people.css';

/* What Add people had when the person left for Add credits (see lib/return-after-payment). */
export type { AddPeopleDraft };

interface AddUsersProps {
  initialDraft?: AddPeopleDraft | null;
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

const AddUsers: FC<AddUsersProps> = ({ setDrawerState, onDirtyChange, initialDraft }) => {
  const { data: dataGetMyPlanDetails } = useGetMyPlanDetails();
  const { user: me, refetch: refetchUserApi } = useUser();
  /* Whose draft this is: the signed-in person (the id sits on the user or on its user_info). */
  const draftOwner = String((me as any)?.uuid || (me as any)?.user_info?.uuid || (me as any)?.id || 'me');

  const [isPaymentRequired, setIspaymentRequired] = useState<any>(false);
  const [orderSummary, setOrderSummary] = useState<any>(null);
  const [currentStep, setCurrentStep] = useState(initialDraft?.step ?? 1);
  /* A company billed by Licensing: each person gets a plan of their own, which
     adds a step (Choose plan) and turns payment into a review (Review and add).
     Anyone else keeps the original steps. `lic` is null until it is known. */
  const [lic, setLic] = useState<LicensingSnapshot | null>(null);
  const [licReady, setLicReady] = useState(false);
  const licensed = !!lic?.subscription;
  const [planPicks, setPlanPicks] = useState<string[]>(initialDraft?.planPicks ?? []);
  const [payWithPick, setPayWithPick] = useState<PayWith | null>(initialDraft?.payWith ?? null);
  const [cardPick, setCardPick] = useState<string | null>(null);
  const payWith: PayWith = payWithPick ?? (lic ? defaultPayWith(lic, 'seat') : 'credits');
  const [placing, setPlacing] = useState(false);
  useEffect(() => {
    let live = true;
    httpApi
      .load()
      .then((snap) => live && setLic(snap))
      .catch(() => undefined)
      .finally(() => live && setLicReady(true));
    return () => {
      live = false;
    };
  }, []);
  const applyLic = (r: ActionResult) => {
    if (r.ok) setLic(r.snapshot);
  };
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
    initialDraft?.typeOfPassword || formInitialState?.password_type || 'email',
  );
  const [isUserValidatorError, setIsUserValidatorError] = useState(false);
  /* The server's answers on email, phone and extension, held here so they
     survive going to step 2 and Back (step 1 unmounts in between). */
  const [validationErrors, setValidationErrors] = useState<ValidationErrorMap>({});
  /* Once people exist nothing on this form is unsaved any more. */
  const [created, setCreated] = useState(false);
  /* The finished screen after a free add: a big tick, who was added, and the
     choice to give them numbers now. It used to be a confirm dialog stacked on
     top of this one. */
  const [alertAssignNumber, setAlertAssignNumber] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  /* How they were told to sign in, kept from the moment of the add so the
     finished screen describes what was actually sent. */
  const [addedMode, setAddedMode] = useState<string>('email');
  const [newUsers, setNewUsers] = useState([]);
  /* The last step, after any invite: give the new people numbers, the
     company's own first, in this window. */
  const [assignStep, setAssignStep] = useState(false);
  /* Who of them can be given a NEW number here, and who cannot: a new number
     is ordered against the seat's included number, and the answer to adding
     a person says how many the seat has and has used (lib/included-number.ts).
     A seat with none left is named, with where a number is bought; the
     company's own numbers can still be given to everybody in the next step. */
  const addedNotice = addedPrompt(newUsers as any[]);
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
    clearDraft(draftOwner);
    clearDraft('me');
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
    if (licensed) {
      /* The seats changed: re-read them here and let the Billing pages re-read too. */
      mem.snap = null;
      httpApi.load().then(setLic).catch(() => undefined);
    }
    const users = data?.data?.result?.createdUsers || [];
    setCreated(true);
    onDirtyChange?.(false);
    /* Bottom-right: top-centre sits over the dialog's close button. */
    notify(addedMessage(users?.length || watchUsers?.length || 0, data?.data?.message));

    setAddedCount(users?.length || watchUsers?.length || 0);
    setAddedMode(watchPasswordType || 'email');
    if (users?.length > 0) {
      setNewUsers(users);
      /* A paid invite goes straight on to the assignment step. An invite that
         needed no payment asks first; "now" opens the same step. */
      if (isPaymentRequired) setAssignStep(true);
      else setAlertAssignNumber(true);
    } else {
      /* Nobody came back to give a number to, but the add itself worked. */
      setAlertAssignNumber(true);
    }
  };

  const getResolver = (currentStep: any, typeOfPassword: any) => {
    if (currentStep === 1) {
      return yupResolver(schemaValidationForAddUser);
    }

    if (currentStep === (licensed ? 3 : 2)) {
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
    defaultValues: initialDraft?.form ?? formInitialState,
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
  /* Somebody has been typed in. The location fills itself in when the company has one, so it does not count here. */
  const hasTypedPeople = (watchUsers || []).some((u: any) => Boolean(u?.first_name || u?.last_name || u?.email || u?.phone));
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
  const assignStepNumber = licensed ? 5 : needsPaymentStep ? 4 : 3;
  const StepContent = licensed
    ? [
        { number: 1, title: 'Add user info' },
        { number: 2, title: 'Choose plan' },
        { number: 3, title: 'Setup options' },
        { number: 4, title: 'Review and add' },
        { number: 5, title: 'Assign numbers' },
      ]
    : [
        { number: 1, title: 'Add user info' },
        { number: 2, title: 'Setup options' },
        ...(needsPaymentStep ? [{ number: 3, title: 'Payment' }] : []),
        ...(needsPaymentStep || assignStep ? [{ number: assignStepNumber, title: 'Assign numbers' }] : []),
      ];
  const shownStep = assignStep ? assignStepNumber : status === 'show_payment' ? 3 : currentStep;
  const shownTitle = StepContent.find((step) => step.number === shownStep)?.title || '';
  const [payState, setPayState] = useState<{ disabled: boolean; loading: boolean; label: string }>({
    disabled: true,
    loading: false,
    label: 'Pay',
  });

  /* Seats, said once along the top rather than in a panel of its own. The
     numbers come from the step that computes them, so the two cannot disagree;
     until it has run there is nothing worth showing. */
  const seatLine = orderSummary && licReady && !licensed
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

  const planPeople = (rows: any[]) =>
    (rows || []).map((u: any) => ({ name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim(), email: String(u?.email || '').trim() }));
  /* One plan per person, always as many as there are people. */
  const alignedPicks = (count: number) => {
    const base = lic ? defaultPlanFor(lic) : '';
    return Array.from({ length: count }, (_, i) => planPicks[i] || planPicks[0] || base);
  };

  /* Last step for a company billed by Licensing: buy the seats the choices need
     (nothing is bought for a plan with enough free seats), then create the people
     on those seats. Buying again after a failed create costs nothing: the seats
     bought are free seats now, and the count is taken from the fresh snapshot. */
  const placeLicensed = async (data: any) => {
    const { password_type, users, site } = data || {};
    if (!lic || blockedByMissingRole(users)) return;
    const picks = alignedPicks(users.length);
    const why = reviewBlocked(lic, picks, payWith);
    if (why) {
      handleAlert({ text: why, type: 'error' });
      return;
    }
    setPlacing(true);
    try {
      let snap = lic;
      for (const r of seatNeeds(lic, picks).rows) {
        if (r.toBuy <= 0) continue;
        const res = await httpApi.buySeats({ idempotencyKey: newKey(), planUuid: r.uuid, qty: r.toBuy, payWith, payCardId: cardIdFor(lic, payWith, cardPick) });
        if (!res.ok) {
          handleAlert({ text: res.message, type: 'error' });
          return;
        }
        snap = res.snapshot;
        setLic(snap);
        notify(res.message || `${r.toBuy} seat${r.toBuy === 1 ? '' : 's'} bought.`);
      }
      mutateAddMember({
        /* An invite link only when that is how they sign in; a password you set is theirs at once, with no e-mail. */
        send_invite: password_type === 'email',
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        users: applyStarterTemplates(users)?.map(({ confirm_password, password, role, ...item }: any, i: number) => ({
          ...item,
          role: role?.label,
          password: password_type === 'common' ? data?.password : password,
          plan_uuid: picks[i],
        })),
        site_uuid: site?.value,
      });
    } finally {
      setPlacing(false);
    }
  };

  /* The steps of the Licensing flow: 1 info, 2 plan, 3 setup options, 4 review. */
  const onSubmitLicensed = (data: any) => {
    const users = data?.users || [];
    if (currentStep === 1) {
      if (isUserValidatorError) return;
      setPlanPicks(alignedPicks(users.length));
      setCurrentStep(2);
      return;
    }
    if (currentStep === 2) {
      const picks = alignedPicks(users.length);
      if (picks.some((x) => !x)) {
        handleAlert({ text: 'Choose a plan for everyone.', type: 'error' });
        return;
      }
      for (const r of seatNeeds(lic!, picks).rows) {
        const why = planProblem(lic!, r.uuid, r.count);
        if (why) {
          handleAlert({ text: why, type: 'error' });
          return;
        }
      }
      setCurrentStep(3);
      return;
    }
    if (currentStep === 3) {
      setCurrentStep(4);
      return;
    }
    void placeLicensed(data);
  };

  const onSubmit = (data: any) => {
    const { password_type, users, site } = data || {};
    const blocked = inviteBlockedReason(me, dataGetMyPlanDetails);
    if (blocked) {
      handleAlert({ text: blocked, type: 'error' });
      return;
    }

    if (licensed) {
      onSubmitLicensed(data);
      return;
    }

    if (currentStep === 1) {
      /* The step-2 crumb submits too; it must stop where the footer button does. */
      if (isUserValidatorError) return;
      setCurrentStep((p) => p + 1);
    } else {
      if (isPaymentRequired) {
        setStatus('show_payment');
      } else {
        if (blockedByMissingRole(users)) return;
        mutateAddMember({
          send_invite: password_type === 'email',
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
      send_invite: watchPasswordType === 'email',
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

  const licPeople = planPeople(watchUsers);
  const licPicks = alignedPicks(licPeople.length);
  const stepLookUp: any = {
    1: (
      <AddUserInfo
        {...{
          licensed,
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

  /* What was typed and chosen, without any password, so it can be put back: after adding credits or a
     card, or from a saved draft. Never goes past the last step before the people are created. */
  const draftOf = (): AddPeopleDraft => {
    const raw = formInstance.getValues();
    const form = {
      ...raw,
      password: '',
      confirm_password: '',
      users: (raw.users || []).map((u: any) => ({ ...u, password: '', confirm_password: '' })),
    };
    const needsPasswords = (raw.password_type || 'email') !== 'email';
    const lastStep = licensed ? 4 : 2;
    const passwordStep = licensed ? 3 : 1;
    return { form, step: needsPasswords ? Math.min(currentStep, passwordStep) : Math.min(currentStep, lastStep), planPicks: licPicks, payWith, typeOfPassword, licensed };
  };
  const resumeNote = () => ({ kind: 'add-people' as const, path: `${window.location.pathname}${window.location.search}`, payload: draftOf() });

  /* A saved draft: offered when Add people opens, and written by "Save draft". */
  const uid = draftOwner;
  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(null);
  useEffect(() => {
    /* The signed-in person's own draft, or one saved before the person was known. */
    if (!initialDraft && !created) setSavedDraft(loadDraft(uid) ?? loadDraft('me'));
     
  }, [uid]);
  const keepDraft = () => {
    if (saveDraft(uid, draftOf())) {
      notify('Draft saved. Open Add people any time to carry on where you stopped.');
      /* Saved: close, so that reopening shows the Continue it banner. */
      setDrawerState(false);
    } else handleAlert({ text: 'The draft could not be saved in this browser.', type: 'error' });
  };
  const continueDraft = (d: AddPeopleDraft) => {
    formInstance.reset(d.form as any);
    setTypeOfPassword(d.typeOfPassword || 'email');
    setPlanPicks(d.planPicks || []);
    setPayWithPick(d.payWith || null);
    setCurrentStep(d.licensed === licensed ? Math.max(1, d.step) : 1);
    setSavedDraft(null);
  };
  const dropDraft = () => {
    clearDraft(uid);
    clearDraft('me');
    setSavedDraft(null);
  };
  /* Steps 2 to 4 of the Licensing flow. */
  const licStepLookUp: any = lic
    ? {
        1: stepLookUp[1],
        2: <PlanStep s={lic} people={licPeople} picks={licPicks} setPicks={setPlanPicks} onSales={(uuid) => window.open(`/pricing?planId=${encodeURIComponent(uuid)}`, '_blank', 'noopener')} />,
        3: (
          <SetupOption
            {...{
              isPaymentRequired: false,
              orderSummary: null,
              status: '',
              dataGetMyPlanDetails,
              setPaymentCalculation,
              paymentProps: { onSuccessPayment, paymentRef, onPayStateChange: setPayState, totalDue: 0, totalCurrency: 'USD', isApiLoad: false, handle3DSSuccess, handle3DSFailure },
              setTypeOfPassword,
            }}
          />
        ),
        4: (
          <ReviewStep
            s={lic}
            api={httpApi}
            apply={applyLic}
            people={(watchUsers || []).map((u: any, i: number) => ({ ...licPeople[i], role: String(u?.role?.label || '') }))}
            picks={licPicks}
            payWith={payWith}
            onPayWith={setPayWithPick}
            cardId={cardPick}
            onCardId={setCardPick}
            resume={resumeNote}
          />
        ),
      }
    : {};
  const licNeeds = lic ? seatNeeds(lic, licPicks) : null;
  const licBlocked = lic && currentStep === 4 ? reviewBlocked(lic, licPicks, payWith) : null;
  const peopleCount = watchUsers?.length || 0;
  const peopleWord = `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`;
  /* What the add will cost, said beside the button that commits to it. */
  const costLine =
    orderSummary?.totalPayableUnit > 0 ? (
      <span className="pad-foot-buy">
        {orderSummary.totalPayableUnit} seat
        {orderSummary.totalPayableUnit === 1 ? '' : 's'} to buy
        {/* The amount, now that step 2 works it out before payment. */}
        {paymentCalculation?.total_amount
          ? ` — $${Number(paymentCalculation.total_amount).toFixed(2)} ${dueCurrency} due today`
          : ''}
      </span>
    ) : (
      <span>no extra charge</span>
    );

  const goBack = () => {
    if (status === 'show_payment') {
      /* Back from the payment form goes to the sign-in options it came from.
         The payment view is still step 2, so a plain "step - 1" sent people all
         the way to step 1, past the choice they had just made. */
      paymentRef.current?.resetPaymentState?.();
    } else {
      setCurrentStep((prev) => prev - 1);
    }
    setStatus('');
  };

  /* Nothing typed yet: close outright. Something typed: check first, so a
     stray click on Cancel can't silently throw away a filled-in form. */
  const cancel = () => {
    if (hasUnsavedInput && !created) {
      setShowDiscardConfirm(true);
      return;
    }
    setDrawerState(false);
  };

  /* The finished screen's sentence, one per way of signing in. Every option
     sends the invite e-mail; nobody is Active until they accept it. */
  const doneSentence =
    addedMode === 'common'
      ? 'No e-mail is sent. Everyone can sign in now with the password you set, so tell them what it is.'
      : addedMode === 'individual'
        ? 'No e-mail is sent. Each person can sign in now with the password you set for them, so tell each of them.'
        : 'Invite e-mails are on their way. They can sign in once they accept the invite.';

  return (
    <>
      <FormProvider {...formInstance}>
        <div className="mcm-page mcm-invite pad-wiz w-full h-full min-h-0 overflow-hidden flex flex-col justify-between">
          {alertAssignNumber && !assignStep ? (
            /* After a free add: the prototype's finished screen. Two real
               choices, as the old confirm dialog had - give them numbers now
               (the same reserveDid / assignNumber step the main Add number
               screen uses) or finish. Without a number, calls to these people
               do not connect, and the screen says so. */
            <>
              <div className="pad-scroll min-h-0 flex-1 overflow-y-auto">
                <div className="pad-done" role="status">
                  <div className="pad-done-tick" aria-hidden="true">
                    <Check />
                  </div>
                  <h2>
                    {addedCount} {addedCount === 1 ? 'person' : 'people'} added successfully!
                  </h2>
                  <p>{doneSentence}</p>
                  {newUsers?.length ? (
                    <p className="pad-done-warn">
                      {newUsers.length === 1
                        ? 'They have no phone number yet, so calls to them will not connect until one is assigned.'
                        : 'They have no phone numbers yet, so calls to them will not connect until each has one assigned.'}
                    </p>
                  ) : null}
                  {addedNotice.buyText ? (
                    <p className="pad-done-warn" data-testid="people-added-buy">
                      {addedNotice.buyText}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="pad-foot">
                <div className="pad-foot-row is-end">
                  <button type="button" className="pk-btn" onClick={() => setDrawerState(false)}>
                    Done
                  </button>
                  {newUsers?.length ? (
                    <button
                      type="button"
                      className="pk-btn primary"
                      onClick={() => {
                        setAlertAssignNumber(false);
                        setAssignStep(true);
                      }}
                    >
                      {newUsers.length === 1 ? 'Assign a number now' : 'Assign numbers now'}
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <>
          {/* Where you are, and what it will cost, on one line: the
              prototype's stepper with the seat readings on the right. */}
          <div className="pad-head">
            {/* On a phone the step names do not fit in a row; say where you are instead. */}
            <p className="pad-stepof" data-testid="step-of">
              Step {shownStep} of {StepContent.length} · {shownTitle}
            </p>
            <ol className="pad-stepper" aria-label="Progress">
              {StepContent.map((step, index) => {
                const done = shownStep > step.number;
                const current = shownStep === step.number;
                const num = (
                  <span className="pad-step-n" aria-hidden="true">
                    {done ? <Check /> : step.number}
                  </span>
                );

                return (
                  <li key={step.number} className="pad-step-li">
                    {index > 0 ? <span className="pad-step-bar" aria-hidden="true" /> : null}
                    {/* Only a step you can actually go back to is a button.
                        Forward works too: the next step is a submit button for
                        this form, so it runs exactly what "Save & Continue"
                        runs - the same checks, stopping on the same errors.
                        Once people have been created the earlier steps are
                        finished for good, so they are no longer buttons. */}
                    {done && assignStep ? (
                      <span className="pad-step is-done">
                        {num}
                        {step.title}
                      </span>
                    ) : done ? (
                      <button
                        type="button"
                        className="pad-step is-done"
                        onClick={() => {
                          if (status === 'show_payment') paymentRef.current?.resetPaymentState?.();
                          setCurrentStep(step.number);
                          setStatus('');
                        }}
                      >
                        {num}
                        {step.title}
                      </button>
                    ) : current ? (
                      <span aria-current="step" className="pad-step is-current">
                        {num}
                        {step.title}
                      </span>
                    ) : step.number === shownStep + 1 &&
                      !isPendingAddMember &&
                      step.number !== assignStepNumber ? (
                      <button type="submit" form="mcm-invite-form" className="pad-step is-next">
                        {num}
                        {step.title}
                      </button>
                    ) : (
                      <span className="pad-step">
                        {num}
                        {step.title}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>

            {seatLine ? (
              <div className="pad-badges">
                <span className="pad-badge ok">
                  <i aria-hidden="true" />
                  {seatLine.free} free
                </span>
                <span className="pad-badge acc">
                  <i aria-hidden="true" />
                  {seatLine.adding} adding
                </span>
                {seatLine.toBuy > 0 ? (
                  <span className="pad-badge warn">
                    <i aria-hidden="true" />
                    {seatLine.toBuy} to buy
                  </span>
                ) : null}
                <CustomTooltip
                  text="Free = unused licenses your plan already has. Adding = everyone on this form. To buy = how many of them need a new license because free doesn't cover them all."
                  side="bottom"
                  className="mcm-infotip"
                >
                  <span className="pad-badge-i" tabIndex={0} aria-label="What free, adding and to buy mean">
                    <Info aria-hidden="true" />
                  </span>
                </CustomTooltip>
              </div>
            ) : null}
          </div>
          {assignStep ? (
            <div className="mcm-invite-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <AssignOwnNumbers users={newUsers} onDone={() => setDrawerState(false)} />
            </div>
          ) : (
          <form
            id="mcm-invite-form"
            onSubmit={handleSubmit(onSubmit)}
            className="h-full min-h-0 w-full flex flex-1 flex-col overflow-hidden"
          >
            {/* The fields scroll; the footer stays put under them, with the
                cost line beside the button that commits to it. */}
            <div className="pad-scroll mcm-invite-scroll min-h-0 flex-1 overflow-y-auto">
              {savedDraft && currentStep === 1 && !created && !hasTypedPeople ? (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900" role="status">
                  <span>
                    <b>You have an unfinished draft</b> saved {new Date(savedDraft.savedAt).toLocaleString()}
                    {draftPeople(savedDraft) ? ` · ${draftPeople(savedDraft)} ${draftPeople(savedDraft) === 1 ? 'person' : 'people'}` : ''}.
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className="pk-btn primary" onClick={() => continueDraft(savedDraft.draft)}>
                      Continue it
                    </button>
                    <button type="button" className="pk-btn" onClick={dropDraft}>
                      Discard
                    </button>
                  </span>
                </div>
              ) : null}
              {licensed ? licStepLookUp[currentStep] : stepLookUp?.[currentStep]}
            </div>
            <div className="pad-foot">
              <div className="pad-foot-row">
                {currentStep === 1 ? (
                  <p className="pad-foot-sum">
                    <strong>{peopleWord}</strong>
                    {licensed ? null : (
                      <>
                        <span aria-hidden="true">·</span>
                        {costLine}
                      </>
                    )}
                  </p>
                ) : (
                  <button type="button" className="pk-btn" onClick={goBack}>
                    <ArrowLeft aria-hidden="true" />
                    Back
                  </button>
                )}
                <div className="pad-foot-btns">
                  {hasTypedPeople && !created ? (
                    <button type="button" className="pk-btn" onClick={keepDraft} title="Keep what you have typed, to carry on later">
                      Save draft
                    </button>
                  ) : null}
                  <button type="button" className="pk-btn" onClick={cancel}>
                    Cancel
                  </button>
                  {/* On the payment view the button that charges the card is
                      here, beside Back, rather than below the card form where
                      it sat under the fold. */}
                  {status === 'show_payment' ? (
                    <button
                      type="button"
                      className="pk-btn primary"
                      disabled={payState.disabled}
                      title={payState.disabled && !payState.loading ? 'Enter the card details above first' : undefined}
                      onClick={() => paymentRef.current?.pay?.()}
                    >
                      {payState.loading ? <Loader variant="white" /> : payState.label}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={isPendingAddMember || placing || isUserValidatorError || (licensed && currentStep === 4 && !!licBlocked)}
                      className="pk-btn primary"
                    >
                      {licensed && (isPendingAddMember || placing) ? (
                        <Loader variant="white" />
                      ) : licensed ? (
                        currentStep < 4 ? (
                          'Continue'
                        ) : licNeeds && licNeeds.totalCents > 0 && lic?.showPrices ? (
                          `Pay $${(licNeeds.totalCents / 100).toFixed(2)} and add ${peopleCount === 1 ? '1 person' : `${peopleCount} people`}`
                        ) : (
                          `Add ${peopleCount === 1 ? '1 person' : `${peopleCount} people`}`
                        )
                      ) : isPendingAddMember ? (
                        /* white: this button is filled with the accent, and a
                           brand-coloured spinner can vanish into it. */
                        <Loader variant="white" />
                      ) : currentStep === 2 ? (
                        /* When a seat has to be bought this creates nobody - it
                           opens the payment form. Say which of the two it does. */
                        isPaymentRequired ? (
                          'Continue to payment'
                        ) : peopleCount === 1 ? (
                          'Add 1 person'
                        ) : (
                          `Add ${peopleCount} people`
                        )
                      ) : paymentCalculation?.total_amount ? (
                        /* The amount due today, on the button that leads to
                           charging it - the same number the order summary
                           computed. On a phone it is only in the line beside it. */
                        <>
                          Save &amp; Continue
                          <span className="pad-hide-phone">
                            {` — $${Number(paymentCalculation.total_amount).toFixed(2)} ${dueCurrency} due today`}
                          </span>
                        </>
                      ) : (
                        'Save & Continue'
                      )}
                    </button>
                  )}
                </div>
              </div>
              {/* What happens after the last click, said before it: the
                  account exists straight away, nobody signs in until the
                  invite is accepted, and numbers come after. */}
              {licensed && currentStep === 4 ? (
                <p className="pad-foot-hint">
                  <strong>{peopleWord}</strong> · {watchPasswordType === 'email' ? 'They can sign in once they accept the invite.' : 'They can sign in straight away with the password you set. No e-mail is sent.'} Phone numbers are assigned after this.
                </p>
              ) : null}
              {!licensed && currentStep === 2 ? (
                <p className="pad-foot-hint">
                  <strong>{peopleWord}</strong> · {costLine}.{' '}
                  {status !== 'show_payment'
                    ? (watchPasswordType === 'email' ? 'They can sign in once they accept the invite. Phone numbers are assigned after this.' : 'They can sign in straight away with the password you set. Phone numbers are assigned after this.')
                    : null}
                </p>
              ) : null}
            </div>
          </form>
          )}
            </>
          )}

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
    </>
  );
};

export default AddUsers;
