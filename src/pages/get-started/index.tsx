import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Country, State, City } from 'country-state-city';
import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
import OtpInput from 'react-otp-input';
import {
  buyVirtualDID,
  countryList,
  getPlanInfo,
  getSignupStatus,
  getTaxesAndFeesQuiet,
  googleLogin,
  resendSignupCredentials,
  retrySignupProvision,
  sendOtpForSignUPQuiet,
  signup,
  signupOnTrial,
  resumeSignupPayment,
  putSignupDraft,
  validateAccountQuiet,
  verifyOtpQuiet,
} from '@/services/api';
import { getPlanDidCountries } from '@/lib/did-countries';
import { SIGNUP_SESSION_EXPIRED_TEXT, isSignupSessionExpiredError, msUntilExpiry, usableSavedFlow } from '@/lib/signup-session';
import { lookupInventory } from '@/lib/did-inventory';
import { useGetPlans } from '@/hooks/common';
import { Turnstile, type TurnstileHandle } from '@/hooks/use-turnstile';
import PaymentScreen from '@/components/payment';
import callerJasonPhoto from '@/assets/images/welcome/caller-jason.jpg';
import callerAmaraPhoto from '@/assets/images/welcome/caller-amara.jpg';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import NumberPicker from '@/components/numbers/number-picker';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { getDeviceId, getEnv, handleAlert, PAYMENT_REQUIRED_FLAG_KEY, SESSION_NAME } from '@/lib/utils';
import { useOrganization } from '@/hooks/use-organisation';
import countryListJson from '@/lib/countries.json';
import { chooseSignupTimezone, readBrowserZone, withPstOption } from '@/lib/campaign-timezone';
import LogoIcon from '@/assets/images/LogoIcon.svg';
import packageJson from '../../../package.json';
import {
  CYCLE_LABELS,
  CYCLE_TO_DURATION,
  EXISTS_COPY,
  FLOW_STORAGE_KEY,
  GOOGLE_SIGNUP_STORAGE_KEY,
  PROVISION_MAX_POLLS,
  PROVISION_POLL_MS,
  signupStatusQueryKey,
  PURCHASE_WINDOW_SECONDS,
  RAIL_LABELS,
  type AccountField,
  type AccountForm,
  type BillingCycle,
  type ExistsReason,
  type IncompleteSignupResume,
  type PlanRow,
  type SignupStatus,
  type StartPath,
  type StartStep,
  addressProblems,
  accountCheckPayload,
  accountServerError,
  buyNumberPayload,
  buyNumberProblems,
  credentialsSentFromBuyResult,
  signupResultPayload,
  clampSeats,
  companyNameHint,
  detailsProblems,
  existsReason,
  formFromIncompleteSignup,
  identifyCheckPayload,
  identifyProblems,
  isGateStep,
  money,
  nextStep,
  prevStep,
  numberCountriesLine,
  numberCountryOptions,
  otpErrorText,
  otpDigits,
  pathFromParams,
  phonePlaceholder,
  phoneWithPrefix,
  planLinkNote,
  prettyNumber,
  provisionState,
  railIndexFor,
  railStepsFor,
  requestErrorText,
  RESEND_COOLDOWN_SECONDS,
  CREDENTIALS_RESEND_COOLDOWN_SECONDS,
  resolveGoogleSignupHandoff,
  restoreFlow,
  resumeStep,
  safeStep,
  seatCeiling,
  seatEntry,
  seatPricePerMonth,
  secondsLeft,
  serializeFlow,
  signupPayload,
  taxCalculationIdOf,
  taxFromQuoteResponse,
  taxQuoteBody,
  splitName,
  stepAfterPlanPicked,
  stepFromParam,
  subtotal,
  trialHeading,
  trialNoun,
  trialEndsOn,
  trialNeedsCard,
  choosePlan,
  planSellable,
  effectivePath,
  cyclesFor,
  withStep,
  PRICING_HANDOFF_STORAGE_KEY,
  parsePricingHandoff,
  INCOMPLETE_SIGNUP_STORAGE_KEY,
  NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY,
  parseIncompleteSignup,
  readIncompleteSignupPayload,
  readSignupNumberIncompletePayload,
  readSignupCredentialsIncompletePayload,
  numberIncompleteAsDraftPrompt,
  paymentIncompleteAsDraftPrompt,
  credentialsIncompleteAsDraftPrompt,
  readSignupDraftPrompt,
  draftResumeLabel,
  identifyProblem,
  SIGNUP_DRAFT_TOKEN_KEY,
  buildSignupDraftBody,
  formFromSignupDraft,
  readSignupDraftFromVerify,
  readGoogleNewSignup,
  type SignupDraftPrompt,
  type SignupDraftView,
} from '@/lib/get-started-flow';
import { categoriesOf, categoryName, categoryOf, plansIn } from '@/lib/licensing/view';
import { PRODUCT_BLURB, type ProductLine } from '@/lib/pricing-cards';
import './get-started.css';

/* Set false to hide the Google button without deleting the code. */
const SHOW_GOOGLE_SIGNIN = true;

/**
 * Get started: the sign-up, trial and purchase flow, in the order the
 * reference products use and our own sign-up did not.
 *
 * Identity first: welcome → identify (email OTP) or Google → /pricing →
 * onboarding (company → address → plan/payment → setting up → number).
 * Plan first (pricing CTA / deep link): welcome with planId kept → same
 * Google or email path → onboarding, skipping /pricing because the plan is
 * already chosen.
 *
 * It lives beside the current /sign-up rather than replacing it, and calls
 * the same server endpoints that flow calls (account check, OTP, tax, sign-up,
 * number purchase). What is new: the order of the questions, the honest
 * "setting things up" step that watches the company's workspace being built
 * and retries it, a clear answer when the company or phone already exists,
 * and the human check on every public form.
 */

const EMPTY_FORM: AccountForm = {
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  company_name: '',
  password: '',
  company_country: 'US',
  company_state: '',
  company_city: '',
  company_address: '',
  company_postal_code: '',
  timezone: '',
};

const TEAM_SIZES = ['Just me', '2 to 10', '11 to 50', 'More than 50'];
const TEAM_USES = ['Business calls and texts', 'Answer customers', 'Call lists'];
const TEAM_TODAY = ['Mobile phones', 'Another provider', 'A desk phone system'];
/* The brand's own policy pages, the same links the log-in page uses. */
/* Every failure in this flow is shown in the card, so the API client's own
   error toast is switched off for its calls. */
const QUIET = { hideToastOnError: true } as const;
const TERMS_URL = 'https://www.mycountrymobile.com/terms-and-conditions/';
const PRIVACY_URL = 'https://www.mycountrymobile.com/privacy-policy/';

const errorText = (error: any, fallback: string) =>
  requestErrorText({
    status: error?.response?.status,
    message: error?.response?.data?.message || error?.response?.data?.error?.message || '',
    fallback,
  });

/* The saved flow, read once. Reloading used to drop a customer whose account
   already existed back onto an empty form. A flow older than the sign-up
   token's two hours, or whose token has already expired, is not resumed. */
const readSavedFlow = () => {
  try {
    return usableSavedFlow(restoreFlow(sessionStorage.getItem(FLOW_STORAGE_KEY)));
  } catch {
    return null;
  }
};

/** Login wrote google_signup after SSO_NEW_USER; take it once if we are still at the gate. */
const readGoogleHandoff = (savedStep: StartStep | null | undefined) => {
  try {
    const raw = sessionStorage.getItem(GOOGLE_SIGNUP_STORAGE_KEY);
    const handoff = resolveGoogleSignupHandoff(raw, savedStep);
    if (handoff) sessionStorage.removeItem(GOOGLE_SIGNUP_STORAGE_KEY);
    return handoff;
  } catch {
    return null;
  }
};

/** Identity parked while the customer picks a plan on /pricing. */
const readPricingHandoff = () => {
  try {
    return parsePricingHandoff(sessionStorage.getItem(PRICING_HANDOFF_STORAGE_KEY));
  } catch {
    return null;
  }
};

const savePricingHandoff = (handoff: { email: string; name?: string; credential?: string }) => {
  try {
    sessionStorage.setItem(
      PRICING_HANDOFF_STORAGE_KEY,
      JSON.stringify({
        email: handoff.email,
        name: handoff.name || '',
        credential: handoff.credential || '',
      }),
    );
  } catch {
    /* private mode */
  }
};

const clearPricingHandoff = () => {
  try {
    sessionStorage.removeItem(PRICING_HANDOFF_STORAGE_KEY);
  } catch {
    /* private mode */
  }
};

const readStoredIncompleteSignup = (): IncompleteSignupResume | null => {
  try {
    const raw = sessionStorage.getItem(INCOMPLETE_SIGNUP_STORAGE_KEY);
    if (!raw) return null;
    return parseIncompleteSignup(JSON.parse(raw));
  } catch {
    return null;
  }
};

const saveIncompleteSignup = (inc: IncompleteSignupResume) => {
  try {
    sessionStorage.setItem(INCOMPLETE_SIGNUP_STORAGE_KEY, JSON.stringify(inc));
  } catch {
    /* private mode */
  }
};

const clearIncompleteSignup = () => {
  try {
    sessionStorage.removeItem(INCOMPLETE_SIGNUP_STORAGE_KEY);
  } catch {
    /* private mode */
  }
};

const readStoredNumberIncompleteSignup = (): IncompleteSignupResume | null => {
  try {
    const raw = sessionStorage.getItem(NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY);
    if (!raw) return null;
    return parseIncompleteSignup(JSON.parse(raw));
  } catch {
    return null;
  }
};

const saveNumberIncompleteSignup = (inc: IncompleteSignupResume) => {
  try {
    sessionStorage.setItem(NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY, JSON.stringify(inc));
  } catch {
    /* private mode */
  }
};

const clearNumberIncompleteSignup = () => {
  try {
    sessionStorage.removeItem(NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY);
  } catch {
    /* private mode */
  }
};

const readStoredDraftToken = (): string => {
  try {
    return String(sessionStorage.getItem(SIGNUP_DRAFT_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
};

const saveDraftToken = (token: string) => {
  try {
    if (token) sessionStorage.setItem(SIGNUP_DRAFT_TOKEN_KEY, token);
    else sessionStorage.removeItem(SIGNUP_DRAFT_TOKEN_KEY);
  } catch {
    /* private mode */
  }
};

const clearDraftToken = () => {
  try {
    sessionStorage.removeItem(SIGNUP_DRAFT_TOKEN_KEY);
  } catch {
    /* private mode */
  }
};

/** Put the cursor in a form field by name, once the screen has drawn it. */
const focusField = (name: string, mode: 'plain' | 'select' | 'end' = 'plain') =>
  window.setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>(`[name="gs-${name}"]`);
    if (!el) return;
    el.focus();
    try {
      if (mode === 'select') el.select();
      if (mode === 'end') el.setSelectionRange(el.value.length, el.value.length);
    } catch {
      /* selects have no selection range */
    }
    el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, 30);

const resultFromNumberResume = (inc: IncompleteSignupResume) => ({
  token: inc.token,
  auth: {
    uuid: inc.uuid,
    company_uuid: inc.company_uuid,
    plan_uuid: inc.plan_uuid,
    email: inc.email,
    first_name: inc.first_name,
    last_name: inc.last_name,
    phone: inc.phone,
    company_name: inc.company_name,
  },
});

const GetStarted = () => {
  const navigate = useNavigate();
  /* 695 branding: the site's own logo from the organisation settings, as before. */
  const { mainSiteInfo } = useOrganization();
  const [params] = useSearchParams();
  const planIdParam = String(params.get('planId') || '');
  const saved = useRef(readSavedFlow()).current;
  const googleHandoff = useRef(readGoogleHandoff(saved?.step)).current;
  const pricingHandoff = useRef(readPricingHandoff()).current;
  const storedIncomplete = useRef(readStoredIncompleteSignup()).current;
  const storedNumberIncomplete = useRef(readStoredNumberIncompleteSignup()).current;
  /* Returning from /pricing with a plan: identity was proved before pricing
     (email OTP or Google), so land on company name/phone. A planId alone with
     no handoff opens welcome (Google / email) — pricing CTA / deep link. */
  const resumeAfterPricing = Boolean(planIdParam && pricingHandoff);
  const identityHandoff = pricingHandoff || googleHandoff;
  /* Email OTP handoff has email but no Google credential; both count as proved. */
  const skipOtpFromHandoff = Boolean(identityHandoff?.email);
  const [resumedPath, setResumedPath] = useState<StartPath | null>(null);
  const [draftToken, setDraftToken] = useState(() => readStoredDraftToken());
  const linkPath: StartPath = resumedPath
    ? resumedPath
    : params.has('isTrial')
      ? pathFromParams(params.get('isTrial'))
      : storedNumberIncomplete?.is_trial || storedIncomplete?.is_trial
        ? 'trial'
        : saved?.path || 'buy';

  const { data: plans = [], isPending: plansPending } = useGetPlans();
  /* Every plan the super-admin publishes with a real price is sellable here;
     a plan whose price rows are nonsense is left to sales (planSellable). */
  const buyable: PlanRow[] = useMemo(() => (plans as PlanRow[]).filter((p) => planSellable(p)), [plans]);
  const [planUuid, setPlanUuid] = useState(planIdParam || storedNumberIncomplete?.plan_uuid || storedIncomplete?.plan_uuid || saved?.planUuid || '');
  /* The linked plan wins only when the flow can sell it; otherwise the first
     sellable plan (choosePlan), and the note under the heading says so. */
  const plan: PlanRow | null = useMemo(() => choosePlan(plans as PlanRow[], planUuid, linkPath), [plans, planUuid, linkPath]);
  const path: StartPath = effectivePath(linkPath, plan);
  /* The plans are shown one section at a time (Business phone, Sell, Support, AI agents), as
     everywhere else, with the section of the chosen plan open first. */
  const planLines = useMemo(() => categoriesOf(buyable as never), [buyable]);
  const [pickedLine, setPickedLine] = useState<ProductLine | null>(null);
  const openLine: ProductLine | null = pickedLine && planLines.includes(pickedLine) ? pickedLine : (categoryOf((plan as never) ?? null) ?? planLines[0] ?? null);
  const plansOfLine = useMemo(() => (openLine ? (plansIn(buyable as never, openLine) as unknown as PlanRow[]) : buyable), [buyable, openLine]);
  const stepParam = stepFromParam(params.get('step'));
  const [step, setStepRaw] = useState<StartStep>(() => {
    if (storedNumberIncomplete) return 'creating';
    if (storedIncomplete) return 'payment';
    if (resumeAfterPricing) return stepAfterPlanPicked({ skipOtp: true });
    /* Email / Google already proved, then picked a plan: skip identify. */
    if (planIdParam) {
      const asked = stepParam || saved?.step;
      const identityProved =
        skipOtpFromHandoff ||
        Boolean(saved?.verifiedEmail) ||
        Boolean(identityHandoff?.email);
      if (asked && asked !== 'welcome') {
        return safeStep(asked, {
          verifiedEmail: saved?.verifiedEmail || (identityProved ? identityHandoff?.email : '') || '',
          token: saved?.result?.token,
        });
      }
      return stepAfterPlanPicked({ skipOtp: identityProved });
    }
    if (googleHandoff && !planIdParam) return 'welcome';
    /* OTP done, abandoned pricing: welcome remount sends them back to plans. */
    if (pricingHandoff?.email && !planIdParam) return 'welcome';
    return saved ? resumeStep({ ...saved, step: stepParam || saved.step }) : 'welcome';
  });
  const [form, setForm] = useState<AccountForm>(() => {
    if (storedNumberIncomplete) return formFromIncompleteSignup(storedNumberIncomplete);
    if (storedIncomplete) return formFromIncompleteSignup(storedIncomplete);
    const base = saved?.form ? { ...EMPTY_FORM, ...saved.form } : { ...EMPTY_FORM };
    if (!identityHandoff) return base;
    const names = splitName(identityHandoff.name);
    return {
      ...base,
      email: identityHandoff.email || base.email,
      first_name: names.first_name || base.first_name,
      last_name: names.last_name || base.last_name,
    };
  });
  const [incompleteResume, setIncompleteResume] = useState<IncompleteSignupResume | null>(
    () => storedIncomplete,
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AccountField, string>>>({});
  const set = <K extends keyof AccountForm>(key: K, value: AccountForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };
  const [captchaToken, setCaptchaToken] = useState('');
  /* A human-check token is single-use at the verifier and dies after five
     minutes, so every call that carries one mints its own through the widget
     rather than sharing this. The state is kept because the later steps, where
     the widget is no longer on screen, have nothing else to send. */
  const [captchaKey, setCaptchaKey] = useState(0);
  const turnstileRef = useRef<TurnstileHandle>(null);
  /* True only while a token is being waited for: the button has to stay
     disabled across it, or a second press sends a second request. */
  const [gettingHuman, setGettingHuman] = useState(false);
  /* Guards the one silent retry below, so a check that keeps failing says so
     instead of looping. */
  const captchaRetried = useRef(false);
  /* The body of the last account check. A refused human check re-sends this
     one with a new token, so the person is not asked to press again. */
  const lastCheck = useRef<Record<string, unknown> | null>(null);

  /* A token to spend on the very next request.

     `force` re-runs the widget first, which is what a caller needs after
     another request has already spent one. Without it, a token nothing has
     used is handed straight back, and a person who pressed the button while
     the check was still running waits for it rather than sending nothing.

     It never throws: if the widget is gone, still loading, or waiting on a
     click, the call goes out without a token and the server's own answer is a
     better prompt than one invented here. */
  const humanToken = async (force = false): Promise<string> => {
    setGettingHuman(true);
    try {
      return await (turnstileRef.current?.getToken(force) ?? Promise.resolve(''));
    } catch {
      return '';
    } finally {
      setGettingHuman(false);
    }
  };
  const [exists, setExists] = useState<{ reason: ExistsReason; message: string } | null>(null);
  /* Unfinished signup (draft or paid-with-no-number) — continue vs start fresh. */
  const [draftPrompt, setDraftPrompt] = useState<SignupDraftPrompt | null>(null);
  const [draftIntent, setDraftIntent] = useState<'resume' | 'fresh' | null>(null);
  const [emailCheckedOk, setEmailCheckedOk] = useState(false);
  /* Once names+captcha have been shown, keep them mounted while the person
     edits the email — flipping emailCheckedOk alone used to unmount the block
     (and re-run Turnstile), which felt like the form reloading on every key. */
  const [identifyNamesUnlocked, setIdentifyNamesUnlocked] = useState(false);
  const checkMode = useRef<'auto' | 'submit' | 'reset'>('submit');
  const lastCheckedEmail = useRef('');
  /* Incomplete resume (no-number or unpaid): keep the payload across OTP, then
     apply it only after the code proves the address. */
  const pendingNumberResume = useRef<IncompleteSignupResume | null>(null);
  const pendingPaymentResume = useRef<IncompleteSignupResume | null>(null);
  const pendingCredentialsResume = useRef<IncompleteSignupResume | null>(null);
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [resentNote, setResentNote] = useState('');
  /* After Continue on identify: the code field opens in the same modal. */
  const [otpSent, setOtpSent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [verifiedEmail, setVerifiedEmail] = useState(
    () => storedNumberIncomplete?.email || storedIncomplete?.email || identityHandoff?.email || saved?.verifiedEmail || '',
  );
  /* Set only when the account step was reached via "Continue with Google":
     the email is already Google-verified, so the code step is skipped, and
     this rides along on the final sign-up call as proof of identity. */
  const [googleCredential, setGoogleCredential] = useState(() => identityHandoff?.credential || '');
  const [googleNote, setGoogleNote] = useState(() =>
    identityHandoff?.credential ? 'Verified with Google - just a few more details.' : identityHandoff ? 'Email verified - just a few more details.' : '',
  );
  /* Google or email OTP proved the address before pricing, so the rail has no
     identify step once verifiedEmail (or a Google credential) is set. */
  const emailProved =
    Boolean(googleCredential) ||
    Boolean(verifiedEmail && verifiedEmail.toLowerCase() === form.email.trim().toLowerCase());
  const stepOptions = {
    trialNeedsCard: trialNeedsCard(plan),
    skipOtp: Boolean(googleCredential) || Boolean(verifiedEmail),
  };
  /* Google's own button takes a pixel width, not a percentage; this tracks
     the wrapper so it fills the card on every screen size instead of the
     library's fixed default. */
  const googleBtnWrapRef = useRef<HTMLDivElement>(null);
  const [googleBtnWidth, setGoogleBtnWidth] = useState(320);
  useEffect(() => {
    if (step !== 'welcome') return;
    const el = googleBtnWrapRef.current;
    if (!el) return;
    /* The viewport is the second bound on purpose. The wrapper clips the
       button, so on the way down its own width is the honest number, but a
       resize can land between the browser laying out the page and the button
       being redrawn - and a button briefly wider than the screen pushes a
       centred card off both edges. 200px is Google's own lower limit. */
    const measure = () => {
      /* Leave a few px so the pill's border is not clipped by overflow:hidden. */
      const available = Math.min(el.clientWidth, document.documentElement.clientWidth - 32) - 8;
      setGoogleBtnWidth(Math.max(200, Math.min(400, Math.round(available))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [step]);
  const [team, setTeam] = useState<Record<string, string>>(saved?.team || { size: TEAM_SIZES[1], use: TEAM_USES[0], today: TEAM_TODAY[0] });
  /* Monthly is the plans-page default and the old sign-up's duration. A link
     from that page carries the cycle the visitor was looking at, and that
     beats a saved Annual left over from this step's old default. */
  const cycleFromLink: BillingCycle | null = params.get('cycle') === 'MONTHLY' || params.get('cycle') === 'YEARLY' ? params.get('cycle') as BillingCycle : null;
  const [cycle, setCycle] = useState<BillingCycle>(cycleFromLink || saved?.cycle || 'MONTHLY');
  const [seats, setSeats] = useState(storedNumberIncomplete?.licenses || saved?.seats || 1);
  const [seatText, setSeatText] = useState(String(storedNumberIncomplete?.licenses || saved?.seats || 1));
  const [seatNote, setSeatNote] = useState('');
  const [tax, setTax] = useState<any>(null);
  /* The sign-up quote carries no tax while the server has Stripe Tax off (tax_calculation_id NOTAX). */
  const noTax = tax?.tax_calculation_id === 'NOTAX';
  const [agreed, setAgreed] = useState(false);
  const [result, setResult] = useState<any>(
    storedNumberIncomplete ? resultFromNumberResume(storedNumberIncomplete) : saved?.result || null,
  );
  const [mainNumber, setMainNumber] = useState(() => String(saved?.mainNumber || ''));
  /* null = not known yet (before buy). Only `true` means the email went out. */
  const [credentialsSent, setCredentialsSent] = useState<boolean | null>(() =>
    typeof saved?.credentialsSent === 'boolean' ? saved.credentialsSent : null,
  );
  const [credentialsResendError, setCredentialsResendError] = useState('');
  /* Countdown on the done screen before Resend login details is allowed. */
  const [credentialsResendIn, setCredentialsResendIn] = useState(0);
  const credentialsCooldownStarted = useRef(false);
  const [resumedNote, setResumedNote] = useState(saved ? 'Welcome back. Carrying on where you left off.' : '');
  /* Every step change clears the previous step's toasts, so an old error
     never sits on top of a new screen. Field errors are submit-only: Back,
     close, or any other step change drops them so they do not linger when
     the same form is opened again. */
  const setStep = (next: StartStep) => {
    toast.dismiss();
    setResumedNote('');
    setFieldErrors({});
    setOtpError('');
    setStepRaw(next);
    /* Each step is a history entry, so the browser's Back goes to the
       previous step instead of leaving the flow. */
    const search = withStep(params.toString(), next);
    if (search !== window.location.search) navigate({ pathname: window.location.pathname, search });
  };

  /* Leave the identify modal without keeping submit errors on the form. */
  const dismissIdentify = () => {
    setFieldErrors({});
    setOtpError('');
    setIdentifyNamesUnlocked(false);
    if (planIdParam) navigate('/pricing');
    else setStep('welcome');
  };

  /** Jump straight to payment with the existing incomplete account + plan. */
  const applyIncompleteResume = (inc: IncompleteSignupResume, note?: string) => {
    saveIncompleteSignup(inc);
    clearNumberIncompleteSignup();
    clearDraftToken();
    setDraftToken('');
    setIncompleteResume(inc);
    setForm(formFromIncompleteSignup(inc));
    setPlanUuid(inc.plan_uuid);
    setVerifiedEmail(inc.email);
    if (inc.licenses) setSeats(inc.licenses);
    if (inc.token) {
      setResult({
        token: inc.token,
        auth: {
          uuid: inc.uuid,
          company_uuid: inc.company_uuid,
          plan_uuid: inc.plan_uuid,
          email: inc.email,
          first_name: inc.first_name,
          last_name: inc.last_name,
        },
        signup_payment_incomplete: true,
      });
      try {
        localStorage.setItem(SESSION_NAME, inc.token);
        localStorage.setItem(PAYMENT_REQUIRED_FLAG_KEY, 'true');
      } catch {
        /* private mode */
      }
    }
    handleAlert({
      text: note || 'Finish payment to open your account. Your plan and details are already saved.',
      type: 'error',
    });
    setStep('payment');
  };

  /** Paid account with no main number yet — resume on setting-up → number. */
  const applyNumberIncompleteResume = (inc: IncompleteSignupResume) => {
    clearIncompleteSignup();
    saveNumberIncompleteSignup(inc);
    setIncompleteResume(null);
    clearDraftToken();
    setDraftToken('');
    setExists(null);
    setDraftPrompt(null);
    setForm(formFromIncompleteSignup(inc));
    setPlanUuid(inc.plan_uuid);
    setVerifiedEmail(inc.email);
    if (inc.licenses) setSeats(inc.licenses);
    setResult(resultFromNumberResume(inc));
    try {
      localStorage.removeItem(PAYMENT_REQUIRED_FLAG_KEY);
    } catch {
      /* private mode */
    }
    setOtpSent(false);
    setStep('creating');
  };

  /** Main number exists but Login Credentials never emailed — land on done to resend. */
  const applyCredentialsIncompleteResume = (inc: IncompleteSignupResume) => {
    clearIncompleteSignup();
    setIncompleteResume(null);
    clearDraftToken();
    setDraftToken('');
    setExists(null);
    setDraftPrompt(null);
    setForm(formFromIncompleteSignup(inc));
    setPlanUuid(inc.plan_uuid);
    setVerifiedEmail(inc.email);
    if (inc.licenses) setSeats(inc.licenses);
    setResult({
      token: inc.token,
      auth: {
        uuid: inc.uuid,
        company_uuid: inc.company_uuid,
        plan_uuid: inc.plan_uuid,
        email: inc.email,
        first_name: inc.first_name,
        last_name: inc.last_name,
        phone: inc.phone,
        company_name: inc.company_name,
      },
    });
    try {
      localStorage.removeItem(PAYMENT_REQUIRED_FLAG_KEY);
    } catch {
      /* private mode */
    }
    setCredentialsSent(false);
    setOtpSent(false);
    setStep('done');
  };

  /** Restore mid-funnel progress from a server draft after OTP on this or another device. */
  const applySignupDraft = (draft: SignupDraftView, email: string, token: string) => {
    if (token) {
      saveDraftToken(token);
      setDraftToken(token);
    }
    setVerifiedEmail(email);
    setResumedPath(draft.path);
    setForm(formFromSignupDraft(draft, email));
    if (draft.payload?.planUuid) setPlanUuid(String(draft.payload.planUuid));
    if (draft.payload?.cycle) setCycle(String(draft.payload.cycle) as BillingCycle);
    if (draft.payload?.seats) setSeats(Number(draft.payload.seats) || 1);
    if (draft.payload?.team && typeof draft.payload.team === 'object') {
      setTeam((t) => ({ ...t, ...draft.payload.team }));
    }
    const next = safeStep(draft.step, { verifiedEmail: email });
    setStep(next);
  };

  /* Back or Forward changed the address: show the step it names, or the
     nearest one that is safe to show. */
  useEffect(() => {
    /* Pricing → get-started lands on details with no ?step= yet. Do not yank
       that back to welcome. Google brings a verified email; email sign-up
       brings only the plan id. */
    if (!stepParam && step !== 'welcome' && (verifiedEmail || planIdParam)) return;
    if (!stepParam && incompleteResume) return;
    const target = stepParam || 'welcome';
    if (target === step) return;
    toast.dismiss();
    setFieldErrors({});
    setOtpError('');
    setStepRaw(safeStep(target, {
      verifiedEmail,
      token: String(result?.token || ''),
      incompletePayment: Boolean(incompleteResume),
    }));
  }, [stepParam]);
  /* Put the post-pricing resume step in the address so Back/Forward stay honest. */
  useEffect(() => {
    if (resumeAfterPricing) {
      clearPricingHandoff();
      const search = withStep(params.toString(), stepAfterPlanPicked({ skipOtp: true }));
      if (search === window.location.search) return;
      navigate({ pathname: window.location.pathname, search }, { replace: true });
      return;
    }
    /* Plan deep link with no step yet: proved identity → account; otherwise
       leave welcome bare so Google / email signup can run with the plan kept. */
    if (storedIncomplete || !planIdParam || stepParam) return;
    const identityProved = skipOtpFromHandoff || Boolean(saved?.verifiedEmail);
    if (!identityProved) return;
    const search = withStep(params.toString(), stepAfterPlanPicked({ skipOtp: true }));
    if (search === window.location.search) return;
    navigate({ pathname: window.location.pathname, search }, { replace: true });
     
  }, []);
  const [companyHint, setCompanyHint] = useState('');
  const [polls, setPolls] = useState(0);
  const [status, setStatus] = useState<SignupStatus | null>(null);
  const paymentRef = useRef<any>(null);
  const websiteUuid = (() => {
    try {
      return localStorage.getItem('org_uuid') || '';
    } catch {
      return '';
    }
  })();

  useEffect(() => {
    if (plan) setSeats((s) => clampSeats(s, plan));
  }, [plan]);
  useEffect(() => setSeatText(String(seats)), [seats]);

  /* What is kept between reloads: the step, the form and the sign-up answer;
     never the code or a card. Cleared when the customer leaves for log in. */
  useEffect(() => {
    try {
      sessionStorage.setItem(FLOW_STORAGE_KEY, serializeFlow({ step, path, form, planUuid: plan?.uuid || planUuid, cycle, seats, team, verifiedEmail, result, mainNumber, credentialsSent }));
    } catch {
      /* storage unavailable: the flow still works, it just cannot survive a reload */
    }
  }, [step, path, form, planUuid, plan, cycle, seats, team, verifiedEmail, result, mainNumber, credentialsSent]);

  /* Cross-device draft: after OTP, push step/form to the server (debounced). */
  useEffect(() => {
    if (!draftToken || !verifiedEmail) return;
    if (isGateStep(step) || step === 'verify' || step === 'welcome' || step === 'exists' || step === 'creating' || step === 'number' || step === 'done') return;
    if (incompleteResume) return;
    const handle = window.setTimeout(() => {
      void putSignupDraft(
        buildSignupDraftBody({
          draftToken,
          step,
          path,
          form,
          planUuid: plan?.uuid || planUuid,
          cycle,
          seats,
          team,
        }),
      ).catch(() => {
        /* draft sync is best-effort; local sessionStorage still works */
      });
    }, 600);
    return () => window.clearTimeout(handle);
  }, [draftToken, verifiedEmail, step, path, form, planUuid, plan, cycle, seats, team, incompleteResume]);

  const leaveForLogin = () => {
    try {
      sessionStorage.removeItem(FLOW_STORAGE_KEY);
    } catch {
      /* nothing to clear */
    }
    clearIncompleteSignup();
    clearNumberIncompleteSignup();
    clearDraftToken();
    setDraftToken('');
    toast.dismiss();
    navigate('/', { state: { email: form.email.trim() } });
  };

  /* Address lookups, the same library the current sign-up uses. */
  const countries = useMemo(() => Country.getAllCountries(), []);
  const states = useMemo(() => (form.company_country ? State.getStatesOfCountry(form.company_country) : []), [form.company_country]);
  const cities = useMemo(
    () => (form.company_country && form.company_state ? City.getCitiesOfState(form.company_country, form.company_state) : []),
    [form.company_country, form.company_state],
  );
  const prevCountry = useRef(form.company_country);
  /* Zones for the country. Los Angeles is only injected when the US default needs it. */
  const zonesForCountry = useMemo(() => {
    const base =
      (countryListJson as any[])?.find((c) => c?.isoCode === form.company_country)?.timezones || [];
    const chosen = chooseSignupTimezone({
      browserZone: readBrowserZone(),
      countryIso: form.company_country,
      zones: base.map((z: { zoneName: string }) => z.zoneName),
    });
    return withPstOption(base, chosen);
  }, [form.company_country]);
  useEffect(() => {
    const changed = prevCountry.current !== form.company_country;
    const oldCode = Country.getCountryByCode(prevCountry.current)?.phonecode;
    const newCode = Country.getCountryByCode(form.company_country)?.phonecode;
    prevCountry.current = form.company_country;
    if (changed || !form.timezone) {
      const chosen = chooseSignupTimezone({
        browserZone: readBrowserZone(),
        countryIso: form.company_country,
        zones: zonesForCountry.map((z: { zoneName: string }) => z.zoneName),
      });
      set('timezone', chosen);
    }
    /* State/city are cleared only when the person picks a country in the
       select — not here. Clearing on every country change wiped restored
       draft values when applySignupDraft moved US → IN (etc.). */
    /* The dialling code is filled in and follows the country; typed digits are kept. */
    set('phone', phoneWithPrefix(form.phone, changed ? oldCode : newCode, newCode));
  }, [form.company_country]);
  const phoneCode = Country.getCountryByCode(form.company_country)?.phonecode;

  /* --- server calls, in the order the steps use them --- */
  const resending = useRef(false);
  const { mutate: sendOtp, isPending: sendingOtp } = useMutation({
    mutationFn: sendOtpForSignUPQuiet,
    onSuccess: () => {
      captchaRetried.current = false;
      if (resending.current) {
        resending.current = false;
        setResentNote(`A new code is on its way to ${form.email.trim()}.`);
        setResendIn(RESEND_COOLDOWN_SECONDS);
        handleAlert({ text: 'OTP sent successfully', type: 'success' });
        return;
      }
      /* Stay on identify: open the code field in the same form. */
      setOtpSent(true);
      setOtp('');
      setOtpError('');
      setResentNote('');
      setResendIn(RESEND_COOLDOWN_SECONDS);
      handleAlert({ text: 'OTP sent successfully', type: 'success' });
      focusField('otp', 'select');
    },
    onError: (error: any) => {
      const wasResending = resending.current;
      resending.current = false;
      const message = errorText(error, 'the request failed.');
      /* A refused human check is almost always a spent or expired token. Mint
         a new one and send it again, once. */
      if (/captcha/i.test(message)) {
        if (!captchaRetried.current) {
          captchaRetried.current = true;
          void humanToken(true).then((fresh) => {
            resending.current = wasResending;
            sendOtp(otpPayload(fresh));
          });
          return;
        }
        captchaRetried.current = false;
        setCaptchaToken('');
        setCaptchaKey((k) => k + 1);
        handleAlert({ text: 'The human check could not be completed. Finish the check on the form, then press Continue.', type: 'error' });
        return;
      }
      /* The first send happens on the details step, so a refused email belongs
         under that box. On the code step it is that step's own message. */
      if (step === 'account' || step === 'identify') {
        if (/email/i.test(message)) {
          setFieldErrors((e) => ({ ...e, email: accountServerError(message) }));
          focusField('email', 'select');
        } else handleAlert({ text: `The code could not be sent: ${message}`, type: 'error' });
        return;
      }
      setOtpError(`The code could not be sent: ${message}`);
    },
  });
  const otpPayload = (token?: string) => {
    const human = token ?? captchaToken;
    return { email: form.email.trim(), device_id: getDeviceId(), website_uuid: websiteUuid, name: `${form.first_name} ${form.last_name}`.trim(), ...(human ? { captchaToken: human } : {}) };
  };
  const resendCode = async () => {
    toast.dismiss();
    setOtp('');
    setOtpError('');
    setResentNote('');
    resending.current = true;
    /* The token the first send spent cannot be sent again. */
    sendOtp(otpPayload(await humanToken(true)));
    focusField('otp');
  };

  /* After identity is proved (Google on welcome, or email OTP): if they already
     picked a plan (pricing CTA / deep link), continue onboarding with it.
     Otherwise park identity and send them to /pricing. */
  const continueAfterIdentity = (opts: { email: string; name?: string; credential?: string }) => {
    const email = String(opts.email || '').trim();
    if (!email) return;
    setVerifiedEmail(email);
    if (opts.credential) {
      setGoogleCredential(opts.credential);
      setGoogleNote(
        planIdParam
          ? 'Verified with Google - just a few more details.'
          : 'Verified with Google - pick a plan to continue.',
      );
    } else {
      setGoogleNote(
        planIdParam
          ? 'Email verified - just a few more details.'
          : 'Email verified - pick a plan to continue.',
      );
    }
    if (planIdParam) {
      clearPricingHandoff();
      setStep(stepAfterPlanPicked({ skipOtp: true }));
      return;
    }
    savePricingHandoff({
      email,
      name: opts.name || `${form.first_name} ${form.last_name}`.trim(),
      credential: opts.credential || googleCredentialRef.current || '',
    });
    navigate('/pricing');
  };

  const beginGoogleSignup = (googleNew: { email: string; name: string; draftToken: string }) => {
    const [first, ...rest] = googleNew.name.split(/\s+/).filter(Boolean);
    setForm((f) => ({
      ...f,
      email: googleNew.email || f.email,
      first_name: first || f.first_name,
      last_name: rest.join(' ') || f.last_name,
    }));
    if (googleNew.draftToken) {
      saveDraftToken(googleNew.draftToken);
      setDraftToken(googleNew.draftToken);
    }
    continueAfterIdentity({
      email: googleNew.email,
      name: googleNew.name,
      credential: googleCredentialRef.current,
    });
  };

  /* Login Google handoff, or email OTP handoff without a plan yet — send them
     to Pricing the same way. */
  useEffect(() => {
    if (planIdParam || storedIncomplete) return;
    if (googleHandoff) {
      continueAfterIdentity({
        email: googleHandoff.email,
        name: googleHandoff.name,
        credential: googleHandoff.credential,
      });
      return;
    }
    if (pricingHandoff?.email) {
      continueAfterIdentity({
        email: pricingHandoff.email,
        name: pricingHandoff.name,
        credential: pricingHandoff.credential,
      });
    }
     
  }, []);

  const googleCredentialRef = useRef('');
  const { mutate: mutateGoogleLogin, isPending: googleChecking } = useMutation({
    mutationFn: googleLogin,
    onSuccess: (response: any) => {
      /* Same shapes verify-otp returns: unpaid resume, mid-funnel draft, or a
         finished account (send them to sign-in). A brand-new Google identity
         is SSO_NEW_USER — continue, do not toast "no account yet". */
      const googleNew = readGoogleNewSignup(response);
      if (googleNew) {
        beginGoogleSignup(googleNew);
        return;
      }
      const { draftToken: nextToken, draft, incomplete } = readSignupDraftFromVerify(response);
      if (incomplete) {
        if (googleCredentialRef.current) setGoogleCredential(googleCredentialRef.current);
        applyIncompleteResume(incomplete);
        return;
      }
      const numberIncomplete = readSignupNumberIncompletePayload(response);
      if (numberIncomplete) {
        applyNumberIncompleteResume(numberIncomplete);
        return;
      }
      if (draft) {
        const result = response?.data?.result ?? response?.data?.data?.result ?? {};
        const email = String(result?.email || form.email || '').trim();
        const name = String(result?.name || '').trim();
        if (googleCredentialRef.current) {
          setGoogleCredential(googleCredentialRef.current);
          setGoogleNote('Verified with Google — pick up where you left off.');
        }
        if (name) {
          const [first, ...rest] = name.split(/\s+/).filter(Boolean);
          setForm((f) => ({
            ...f,
            email: email || f.email,
            first_name: f.first_name || first || '',
            last_name: f.last_name || rest.join(' ') || '',
          }));
        }
        applySignupDraft(draft, email, nextToken);
        return;
      }
      handleAlert({ text: 'That Google account already has a sign-in. Continue there.', type: 'success' });
      navigate('/');
    },
    onError: (error: any) => {
      const incomplete = readIncompleteSignupPayload(error);
      if (incomplete) {
        if (googleCredentialRef.current) {
          setGoogleCredential(googleCredentialRef.current);
        }
        applyIncompleteResume(incomplete);
        return;
      }
      const googleNew = readGoogleNewSignup(error);
      if (googleNew) {
        beginGoogleSignup(googleNew);
        return;
      }
      const numberIncomplete = readSignupNumberIncompletePayload(error);
      if (numberIncomplete) {
        applyNumberIncompleteResume(numberIncomplete);
        return;
      }
      handleAlert({ text: errorText(error, 'Google sign-in failed.'), type: 'error' });
    },
  });
  const handleGoogleCredential = (credentialResponse: CredentialResponse) => {
    const credential = credentialResponse?.credential;
    if (!credential) {
      handleAlert({ text: 'Google sign-in was cancelled.', type: 'error' });
      return;
    }
    googleCredentialRef.current = credential;
    mutateGoogleLogin({
      credential,
      intent: 'signup',
      device_type: 'W',
      device_id: getDeviceId(),
      version: packageJson.version,
    });
  };

  /* The same server check serves both screens that can be refused: the
     identify modal asks it about the email alone, before a code is ever sent,
     and the company screen asks it again about the company and the mobile.
     Which screen asked decides what happens next and where the words land. */
  const { mutate: checkAccount, isPending: checking } = useMutation({
    mutationFn: validateAccountQuiet,
    onSuccess: (response: any) => {
      captchaRetried.current = false;
      /* Soft success: paid signup still needs a main number — same draft modal. */
      const numberIncomplete =
        readSignupNumberIncompletePayload(response) ||
        readSignupNumberIncompletePayload(response?.data) ||
        readSignupNumberIncompletePayload(response?.data?.data);
      if (numberIncomplete) {
        if (step === 'identify') {
          lastCheckedEmail.current = String(numberIncomplete.email || form.email || '')
            .trim()
            .toLowerCase();
          setEmailCheckedOk(false);
          setExists(null);
          setDraftPrompt(numberIncompleteAsDraftPrompt(numberIncomplete));
          return;
        }
        applyNumberIncompleteResume(numberIncomplete);
        return;
      }
      const credentialsIncomplete =
        readSignupCredentialsIncompletePayload(response) ||
        readSignupCredentialsIncompletePayload(response?.data) ||
        readSignupCredentialsIncompletePayload(response?.data?.data);
      if (credentialsIncomplete) {
        if (step === 'identify') {
          lastCheckedEmail.current = String(credentialsIncomplete.email || form.email || '')
            .trim()
            .toLowerCase();
          setEmailCheckedOk(false);
          setExists(null);
          setDraftPrompt(credentialsIncompleteAsDraftPrompt(credentialsIncomplete));
          return;
        }
        applyCredentialsIncompleteResume(credentialsIncomplete);
        return;
      }
      if (step === 'identify') {
        const email = form.email.trim().toLowerCase();
        lastCheckedEmail.current = email;
        setEmailCheckedOk(true);
        setIdentifyNamesUnlocked(true);
        setDraftPrompt(null);
        setExists(null);
        /* Create-new cleared the server draft — wipe local fields except email. */
        if (checkMode.current === 'reset') {
          setDraftIntent('fresh');
          setForm((f) => ({ ...EMPTY_FORM, email: f.email }));
          setFieldErrors({});
          return;
        }
        /* Auto-check only marks the address free; Continue still sends the code. */
        if (checkMode.current === 'auto') return;
        /* Submit after an email edit: require names before the code goes out. */
        const nameProblems = identifyProblems(form);
        if (Object.keys(nameProblems).length) {
          setFieldErrors(nameProblems);
          const first = Object.keys(nameProblems)[0];
          if (first) focusField(first);
          return;
        }
        if (googleCredential) {
          setVerifiedEmail(form.email.trim());
          if (!planIdParam) {
            continueAfterIdentity({
              email: form.email.trim(),
              name: `${form.first_name} ${form.last_name}`.trim(),
              credential: googleCredential,
            });
            return;
          }
          setStep(nextStep(path, 'identify', { ...stepOptions, skipOtp: true }) || 'account');
          return;
        }
        /* This check has just spent the token it was given; the verifier refuses
           a second use, so the code request mints its own. */
        void humanToken(true).then((fresh) => sendOtp(otpPayload(fresh)));
        return;
      }
      /* Company name/phone accepted: move on to the address step. */
      if (step === 'account') {
        setStep(nextStep(path, 'account', stepOptions) || 'company');
      }
    },
    onError: (error: any) => {
      const incomplete = readIncompleteSignupPayload(error);
      if (incomplete && step === 'identify') {
        captchaRetried.current = false;
        lastCheckedEmail.current = String(incomplete.email || '').trim().toLowerCase();
        setEmailCheckedOk(false);
        setExists(null);
        /* Same continue / start-fresh modal as a mid-funnel draft — OTP first. */
        setDraftPrompt(paymentIncompleteAsDraftPrompt(incomplete));
        return;
      }
      if (incomplete) {
        captchaRetried.current = false;
        applyIncompleteResume(incomplete);
        return;
      }
      const numberIncomplete = readSignupNumberIncompletePayload(error);
      if (numberIncomplete && step === 'identify') {
        captchaRetried.current = false;
        lastCheckedEmail.current = String(numberIncomplete.email || '').trim().toLowerCase();
        setEmailCheckedOk(false);
        setExists(null);
        /* Same continue / start-fresh modal as a mid-funnel draft. */
        setDraftPrompt(numberIncompleteAsDraftPrompt(numberIncomplete));
        return;
      }
      if (numberIncomplete) {
        captchaRetried.current = false;
        applyNumberIncompleteResume(numberIncomplete);
        return;
      }
      const credentialsIncomplete = readSignupCredentialsIncompletePayload(error);
      if (credentialsIncomplete && step === 'identify') {
        captchaRetried.current = false;
        lastCheckedEmail.current = String(credentialsIncomplete.email || '').trim().toLowerCase();
        setEmailCheckedOk(false);
        setExists(null);
        setDraftPrompt(credentialsIncompleteAsDraftPrompt(credentialsIncomplete));
        return;
      }
      if (credentialsIncomplete) {
        captchaRetried.current = false;
        applyCredentialsIncompleteResume(credentialsIncomplete);
        return;
      }
      const draftHit = readSignupDraftPrompt(error);
      if (draftHit && step === 'identify') {
        captchaRetried.current = false;
        lastCheckedEmail.current = draftHit.email;
        setEmailCheckedOk(false);
        setExists(null);
        setDraftPrompt(draftHit);
        return;
      }
      const message = errorText(error, 'That account could not be created.');
      /* A refused human check. The pop-up's call carries a Turnstile token now
         that the server asks a partial body for one, and that token is single
         use - so a second press, or one made before the widget had finished,
         is refused. Mint a new one and send the same check again, once, rather
         than making the person press the button twice to find that out. */
      if (/captcha/i.test(message)) {
        if (!captchaRetried.current && lastCheck.current) {
          captchaRetried.current = true;
          void runCheck(lastCheck.current, true);
          return;
        }
        /* The retry failed too, so the check itself wants attention. */
        captchaRetried.current = false;
        setCaptchaToken('');
        setCaptchaKey((k) => k + 1);
        handleAlert({ text: 'The human check could not be completed. Finish the check on the form, then press Continue.', type: 'error' });
        return;
      }
      const reason = existsReason(message);
      if (reason) {
        setDraftPrompt(null);
        setEmailCheckedOk(false);
        setExists({ reason, message });
        if (!isGateStep(step)) window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      /* A validation message lands under the field it is about, not in a toast. */
      const lower = message.toLowerCase();
      const field: AccountField | null = /phone|mobile/.test(lower) ? 'phone' : /email/.test(lower) ? 'email' : /company/.test(lower) ? 'company_name' : null;
      if (field) {
        const words = accountServerError(message);
        setFieldErrors((e) => ({ ...e, [field]: words }));
        focusField(field, 'select');
      } else handleAlert({ text: message, type: 'error' });
    },
  });

  const { mutate: verify, isPending: verifying } = useMutation({
    mutationFn: verifyOtpQuiet,
    onSuccess: (response: any) => {
      const email = form.email.trim();
      /* Incomplete continue: OTP first, then payment or pick-number. */
      if (pendingNumberResume.current) {
        const inc = pendingNumberResume.current;
        pendingNumberResume.current = null;
        pendingPaymentResume.current = null;
        pendingCredentialsResume.current = null;
        setDraftIntent(null);
        applyNumberIncompleteResume(inc);
        return;
      }
      if (pendingPaymentResume.current) {
        const inc = pendingPaymentResume.current;
        pendingPaymentResume.current = null;
        pendingCredentialsResume.current = null;
        setDraftIntent(null);
        applyIncompleteResume(inc);
        return;
      }
      if (pendingCredentialsResume.current) {
        const inc = pendingCredentialsResume.current;
        pendingCredentialsResume.current = null;
        setDraftIntent(null);
        applyCredentialsIncompleteResume(inc);
        return;
      }
      const { draftToken: nextToken, draft, incomplete, numberIncomplete } = readSignupDraftFromVerify(response);
      if (incomplete) {
        setDraftIntent(null);
        applyIncompleteResume(incomplete);
        return;
      }
      if (numberIncomplete) {
        setDraftIntent(null);
        applyNumberIncompleteResume(numberIncomplete);
        return;
      }
      if (nextToken) {
        saveDraftToken(nextToken);
        setDraftToken(nextToken);
      }
      /* Create-new: ignore any leftover draft and start on company name/phone
         (or pricing when no plan has been chosen yet). */
      if (draftIntent === 'fresh') {
        setDraftIntent(null);
        setVerifiedEmail(email);
        setOtpSent(false);
        if (!planIdParam) {
          continueAfterIdentity({
            email,
            name: `${form.first_name} ${form.last_name}`.trim(),
          });
          return;
        }
        setStep('account');
        return;
      }
      /* A draft saved on identify/details is the page they just left. Only a
         draft that is already further along (company, plan, payment) may resume
         there. Otherwise the code moves them forward to company details —
         or to pricing when identity came before a plan. */
      if (
        (draftIntent === 'resume' || draftIntent === null) &&
        draft &&
        draft.step !== 'account' &&
        draft.step !== 'verify' &&
        draft.step !== 'identify'
      ) {
        setDraftIntent(null);
        applySignupDraft(draft, email, nextToken);
        return;
      }
      setDraftIntent(null);
      setVerifiedEmail(email);
      setOtpSent(false);
      if (!planIdParam) {
        continueAfterIdentity({
          email,
          name: `${form.first_name} ${form.last_name}`.trim(),
        });
        return;
      }
      setStep('account');
    },
    onError: (error: any) => {
      setOtpError(otpErrorText(errorText(error, 'That code did not match.')));
      setOtp('');
      focusField('otp');
    },
  });
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  /* First minute on the done screen with no login email yet: Resend stays off. */
  useEffect(() => {
    if (step !== 'done' || credentialsSent === true) {
      if (step !== 'done') credentialsCooldownStarted.current = false;
      return;
    }
    if (credentialsCooldownStarted.current) return;
    credentialsCooldownStarted.current = true;
    setCredentialsResendIn(CREDENTIALS_RESEND_COOLDOWN_SECONDS);
  }, [step, credentialsSent]);

  useEffect(() => {
    if (credentialsResendIn <= 0) return;
    const t = window.setTimeout(() => setCredentialsResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [credentialsResendIn]);

  /* Auto-check the code once all six digits are in. */
  useEffect(() => {
    if (!otpSent || otp.length !== 6 || verifying) return;
    verify({ email: form.email.trim(), otp, device_id: getDeviceId() });
     
  }, [otp, otpSent]);

  const { mutateAsync: quote, isPending: quoting } = useMutation({ mutationFn: getTaxesAndFeesQuiet });

  /* A step change clears the toasts (so an old error never sits on a new screen), which also
     swallowed the success message of the step before it. Said just after the change instead. */
  const sayAfterStep = (text: string) => {
    window.setTimeout(() => handleAlert({ text, type: 'success' }), 450);
  };
  const onSignedUp = ({ data }: any) => {
    const res = data?.data?.result || {};
    if (res?.stripe_message) {
      handleAlert({ text: res.stripe_message, type: 'error' });
      /* Card declined after create: keep the incomplete account and stay on payment. */
      if (res?.auth?.uuid && res?.auth?.company_uuid) {
        const inc = parseIncompleteSignup({
          ...res.auth,
          plan_uuid: res.auth.plan_uuid || planUuid,
          token: res.token,
          is_trial: path === 'trial' ? 'Y' : 'N',
          licenses: seats,
          plan_duration: CYCLE_TO_DURATION[cycle],
        });
        if (inc) {
          saveIncompleteSignup(inc);
          setIncompleteResume(inc);
          setResult(res);
          try {
            if (res.token) {
              localStorage.setItem(SESSION_NAME, res.token);
              localStorage.setItem(PAYMENT_REQUIRED_FLAG_KEY, 'true');
            }
          } catch {
            /* private mode */
          }
        }
      }
      return;
    }
    clearIncompleteSignup();
    setIncompleteResume(null);
    clearDraftToken();
    setDraftToken('');
    try {
      localStorage.removeItem(PAYMENT_REQUIRED_FLAG_KEY);
    } catch {
      /* private mode */
    }
    setResult(res);
    if (res?.requires_action && paymentRef.current) {
      paymentRef.current?.handle3DSPayment(res.payment_intent);
      return;
    }
    sayAfterStep('Your account is created. We are setting up your workspace.');
    setStep('creating');
  };
  const onSignupError = (error: any) => {
    const incomplete = readIncompleteSignupPayload(error);
    if (incomplete) {
      applyIncompleteResume(incomplete);
      return;
    }
    if (/captcha/i.test(errorText(error, ''))) {
      setCaptchaToken('');
      setCaptchaKey((k) => k + 1);
    }
    handleAlert({ text: errorText(error, 'The account could not be created.'), type: 'error' });
  };
  /* The credential from "Continue with Google" rides along here as proof of
     identity, the same header the existing sign-up's payment step sends. */
  const signupConfig = useMemo(() => ({ ...QUIET, ...(googleCredential ? { headers: { 'x-google-credential': googleCredential } } : {}) }), [googleCredential]);
  const { mutate: createTrial, isPending: creatingTrial } = useMutation({ mutationFn: (p: any) => signupOnTrial(p, signupConfig), onSuccess: onSignedUp, onError: onSignupError });
  const { mutate: createPaid, isPending: creatingPaid } = useMutation({ mutationFn: (p: any) => signup(p, signupConfig), onSuccess: onSignedUp, onError: onSignupError });
  const { mutate: resumePayment, isPending: resumingPayment } = useMutation({
    mutationFn: (p: any) => resumeSignupPayment(p, signupConfig),
    onSuccess: onSignedUp,
    onError: onSignupError,
  });

  /* Setting things up: poll until the workspace exists, then hand over to the
     number screen. Stuck after PROVISION_MAX_POLLS; the retry button asks the
     server to try again. */
  const token = String(result?.token || '');
  const provision = provisionState(status, polls);
  const [pollError, setPollError] = useState('');
  /* The sign-up token lives two hours. When it runs out (its own exp, or the
     server answering SIGNUP_SESSION_EXPIRED) the setting-up and number
     screens give way to a calm "session expired" screen with a Log in
     button: the account exists, the number can be added under Numbers. */
  const [setupExpired, setSetupExpired] = useState(false);
  useEffect(() => {
    if (!token) return;
    const wait = msUntilExpiry(token);
    if (wait === null) return;
    if (wait <= 0) {
      setSetupExpired(true);
      return;
    }
    const id = window.setTimeout(() => setSetupExpired(true), wait);
    return () => window.clearTimeout(id);
  }, [token]);
  /** True (and the screen switched) when a failed call was the expired session. */
  const setupSessionEnded = (error: any) => {
    if (!isSignupSessionExpiredError(error)) return false;
    setSetupExpired(true);
    return true;
  };
  useQuery({
    queryKey: signupStatusQueryKey(token),
    queryFn: async () => {
      /* A failed read counts as a poll too, so a broken status route ends in
         the honest "taking longer than it should" state with the reason
         shown, instead of a spinner that never moves. */
      try {
        const res: any = await getSignupStatus(token);
        const s = res?.data?.data?.result || res?.data?.data || null;
        setStatus(s);
        setPollError('');
        return s;
      } catch (error: any) {
        if (!setupSessionEnded(error)) setPollError(errorText(error, 'The status could not be read.'));
        return null;
      } finally {
        setPolls((n) => n + 1);
      }
    },
    enabled:
      Boolean(token) &&
      !setupExpired &&
      ((step === 'creating' && provision === 'working') ||
        (step === 'done' && credentialsSent !== true)),
    refetchInterval: step === 'creating' ? PROVISION_POLL_MS : false,
  });
  const { mutate: retry, isPending: retrying } = useMutation({
    mutationFn: () => retrySignupProvision(token),
    onSuccess: () => setPolls(0),
    onError: (error: any) => {
      setupSessionEnded(error);
    },
  });
  /* A resumed flow whose number was already bought has nothing left to do. */
  useEffect(() => {
    if (step === 'creating' && Number(status?.numbers) > 0) {
      clearNumberIncompleteSignup();
      sayAfterStep('Your company is created and your number is active. Everything is done: you can log in now.');
      setStep('done');
    }
  }, [step, status?.numbers]);
  /* Done screen: never claim email went out unless the server says so. */
  useEffect(() => {
    if (step !== 'done' || credentialsSent === true) return;
    if (typeof (status as any)?.credentials_sent === 'boolean') {
      setCredentialsSent(Boolean((status as any).credentials_sent));
      return;
    }
    /* Buy already finished with no flag in memory (reload) — treat as not sent
       so Resend is offered instead of a false "emailed" claim. */
    if (credentialsSent === null && (mainNumber || Number(status?.numbers) > 0)) {
      setCredentialsSent(false);
    }
  }, [step, status, credentialsSent, mainNumber]);

  /* --- step submits --- */
  /* The pop-up: one box, one check. The server is asked about the email on
     its own, before any code is sent, so somebody who already has an account
     is pointed at log in rather than walked through a form they cannot
     finish - and so the address reaches us at the first press instead of
     after eleven fields. */
  /* Every account check goes through here so that exactly one place knows how
     to send it again: the body is remembered, and the token is minted for this
     send rather than shared with the last one. */
  const runCheck = async (body: Record<string, unknown>, force = false) => {
    lastCheck.current = body;
    const human = await humanToken(force);
    checkAccount({ ...body, ...(human ? { captchaToken: human } : {}) });
  };

  /** Auto-verify the email once it looks valid (and captcha is ready). */
  const autoCheckEmail = (rawEmail?: string) => {
    if (step !== 'identify' || otpSent || exists || draftPrompt) return;
    const email = String(rawEmail ?? form.email).trim().toLowerCase();
    if (identifyProblem(email)) return;
    if (lastCheckedEmail.current === email && (emailCheckedOk || draftPrompt)) return;
    if (checking || sendingOtp || gettingHuman) return;
    checkMode.current = 'auto';
    void runCheck(identifyCheckPayload(email));
  };

  /* When Turnstile finishes, re-check a typed email that was waiting on it. */
  useEffect(() => {
    if (step !== 'identify' || otpSent || !captchaToken) return;
    const email = form.email.trim().toLowerCase();
    if (!email || identifyProblem(email)) return;
    if (lastCheckedEmail.current === email) return;
    autoCheckEmail(email);
     
  }, [captchaToken, step, otpSent]);

  /* Continue an unfinished draft / unpaid / no-number signup.
     Always email a code first; incomplete resumes apply after verify. */
  const continueDraftSignup = () => {
    if (!draftPrompt) return;
    const prompt = draftPrompt;
    const incomplete =
      prompt.numberResume || prompt.paymentResume || prompt.credentialsResume || null;
    const nextForm = incomplete
      ? formFromIncompleteSignup(incomplete)
      : formFromSignupDraft(prompt.draft, prompt.email);
    pendingNumberResume.current = prompt.numberResume || null;
    pendingPaymentResume.current = prompt.paymentResume || null;
    pendingCredentialsResume.current = prompt.credentialsResume || null;
    setDraftIntent(incomplete ? null : 'resume');
    setForm(nextForm);
    setDraftPrompt(null);
    setEmailCheckedOk(true);
    setIdentifyNamesUnlocked(true);
    lastCheckedEmail.current = prompt.email;
    setFieldErrors({});
    void humanToken(true).then((fresh) =>
      sendOtp({
        email: prompt.email,
        device_id: getDeviceId(),
        website_uuid: websiteUuid,
        name: `${nextForm.first_name} ${nextForm.last_name}`.trim(),
        ...(fresh ? { captchaToken: fresh } : {}),
      }),
    );
  };

  /* Start fresh on the same email: clear the server draft, then name fields.
     Unpaid / no-number accounts cannot reuse the email — pick another. */
  const startFreshDraftSignup = () => {
    if (!draftPrompt) return;
    if (draftPrompt.numberResume || draftPrompt.paymentResume || draftPrompt.credentialsResume) {
      setDraftPrompt(null);
      pendingNumberResume.current = null;
      pendingPaymentResume.current = null;
      pendingCredentialsResume.current = null;
      lastCheckedEmail.current = '';
      setEmailCheckedOk(false);
      setIdentifyNamesUnlocked(false);
      set('email', '');
      focusField('email', 'select');
      return;
    }
    checkMode.current = 'reset';
    void runCheck({
      ...identifyCheckPayload(draftPrompt.email),
      reset_signup_draft: true,
    });
  };

  /* The identify modal: name + email, then the code in the same form. */
  const submitIdentify = () => {
    if (otpSent) {
      if (otp.length !== 6 || verifying) return;
      verify({ email: form.email.trim(), otp, device_id: getDeviceId() });
      return;
    }
    if (draftPrompt) return;
    const email = form.email.trim().toLowerCase();
    const problems = identifyProblems(form);
    if (Object.keys(problems).length) {
      setFieldErrors(problems);
      const first = Object.keys(problems)[0];
      if (first) focusField(first);
      return;
    }
    const emailReady = emailCheckedOk && lastCheckedEmail.current === email;
    setExists(null);
    setDraftPrompt(null);
    /* Email already cleared by auto-check — skip a second validator round-trip. */
    if (emailReady) {
      if (googleCredential) {
        setVerifiedEmail(form.email.trim());
        if (!planIdParam) {
          continueAfterIdentity({
            email: form.email.trim(),
            name: `${form.first_name} ${form.last_name}`.trim(),
            credential: googleCredential,
          });
          return;
        }
        setStep(nextStep(path, 'identify', { ...stepOptions, skipOtp: true }) || 'account');
        return;
      }
      void humanToken(true).then((fresh) => sendOtp(otpPayload(fresh)));
      return;
    }
    checkMode.current = 'submit';
    void runCheck(identifyCheckPayload(form.email));
  };

  const clearOtpGate = () => {
    setOtpSent(false);
    setOtp('');
    setOtpError('');
    setResentNote('');
    setResendIn(0);
    pendingNumberResume.current = null;
    pendingPaymentResume.current = null;
    pendingCredentialsResume.current = null;
  };

  const onEmailChange = (value: string) => {
    if (otpSent) clearOtpGate();
    const next = value.trim().toLowerCase();
    if (next !== lastCheckedEmail.current) {
      setEmailCheckedOk(false);
      setDraftPrompt(null);
      setExists(null);
      setDraftIntent(null);
      pendingNumberResume.current = null;
      pendingPaymentResume.current = null;
      pendingCredentialsResume.current = null;
    }
    set('email', value);
  };

  /* Company name + phone after OTP. Full uniqueness check runs here. */
  const submitAccount = () => {
    const problems = detailsProblems(form);
    setFieldErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      focusField(first);
      return;
    }
    setExists(null);
    void runCheck(accountCheckPayload(form, plan?.uuid || ''));
  };

  /* Street address only. Tax and emergency routing read this next. */
  const submitCompany = () => {
    const problems = addressProblems(form);
    setFieldErrors(problems);
    const first = Object.keys(problems)[0];
    if (first) {
      focusField(first);
      return;
    }
    setStep(nextStep(path, 'company', stepOptions) || 'plan');
  };
  const fieldErr = (key: AccountField) => (fieldErrors[key] ? <small className="gs-err" role="alert">{fieldErrors[key]}</small> : null);
  const fieldClass = (key: AccountField, extra = '') => `mcm-field${extra ? ` ${extra}` : ''}${fieldErrors[key] ? ' invalid' : ''}`;
  const setSeatCount = (value: unknown) => {
    const entry = seatEntry(value, plan);
    setSeats(entry.seats);
    setSeatText(String(entry.seats));
    setSeatNote(entry.note);
  };

  /* Trial charges $0 today. Tax is worked out when the paid plan starts, so a
     missing quote must not block Start my trial. The id is sent when Stripe
     has one, and left blank when it does not. */
  const submitTrial = async (paymentMethodId?: string) => {
    if (!plan) return;
    let taxCalculationId = taxCalculationIdOf(tax);
    if (!taxCalculationId) {
      try {
        const res: any = await quote(taxQuoteBody({
          planUuid: plan.uuid,
          licenses: 1,
          planDuration: CYCLE_TO_DURATION.MONTHLY,
          form,
          websiteUuid,
        }));
        const quoted = taxFromQuoteResponse(res);
        if (quoted) setTax(quoted);
        taxCalculationId = taxCalculationIdOf(quoted);
      } catch (error: any) {
        /* 695: /api/signup-on-trial validates with the same schema as a paid
           sign-up, which requires a non-empty tax_calculation_id
           (default-api validators/UserValidator.js signupUser). Sending ''
           would only come back as "not allowed to be empty", so the real
           reason the quote failed is shown instead. */
        handleAlert({ text: errorText(error, 'The tax could not be worked out.'), type: 'error' });
        return;
      }
    }
    if (!taxCalculationId) {
      handleAlert({
        text: 'Tax could not be worked out for this address. Check the company address and try again.',
        type: 'error',
      });
      return;
    }
    if (incompleteResume) {
      resumePayment({
        email: incompleteResume.email,
        uuid: incompleteResume.uuid,
        company_uuid: incompleteResume.company_uuid,
        is_trial: 'Y',
        licenses: 1,
        tax_calculation_id: taxCalculationId,
        payment: paymentMethodId ? { payment_method_id: paymentMethodId } : undefined,
        device_id: getDeviceId(),
      });
      return;
    }
    /* The check spent on the e-mail step is gone: the payment step carries its own widget. */
    const human = (await humanToken()) || captchaToken;
    createTrial({
      ...signupPayload({ form, planUuid: plan.uuid, seats: 1, cycle: 'MONTHLY', isTrial: true, taxCalculationId, paymentMethodId, deviceId: getDeviceId(), websiteUuid, captchaToken: human }),
      otp,
    });
  };

  const refreshQuote = async () => {
    if (!plan) return null;
    try {
      const res: any = await quote(taxQuoteBody({
        planUuid: plan.uuid,
        licenses: seats,
        planDuration: CYCLE_TO_DURATION[cycle],
        form,
        websiteUuid,
      }));
      const quoted = taxFromQuoteResponse(res);
      setTax(quoted);
      return quoted;
    } catch (error: any) {
      setTax(null);
      handleAlert({ text: errorText(error, 'The tax could not be worked out.'), type: 'error' });
      return null;
    }
  };
  /* A saved draft or an older session can arrive at payment with the company
     address half empty; the server refuses that at the very last click. Send
     the person back to the address screen with the gaps marked instead. An
     unpaid account being resumed already has its address on the server. */
  useEffect(() => {
    if (step !== 'payment' || incompleteResume) return;
    const problems = addressProblems(form);
    if (Object.keys(problems).length === 0) return;
    setFieldErrors(problems);
    setStep('company');
    handleAlert({ text: 'Please complete the company address (state and city) before paying.', type: 'error' });
  }, [step]);
  useEffect(() => {
    if (step === 'payment') refreshQuote();
  }, [step, seats, cycle]);

  const onCardReady = async (card: any) => {
    card?.setLoader?.(false);
    if (!plan || !agreed) {
      handleAlert({ text: 'Tick the agreement first.', type: 'error' });
      return;
    }
    if (path === 'trial') {
      submitTrial(card?.id);
      return;
    }
    let quoted = tax;
    let taxCalculationId = taxCalculationIdOf(quoted);
    if (!taxCalculationId) {
      quoted = await refreshQuote();
      taxCalculationId = taxCalculationIdOf(quoted);
    }
    if (!taxCalculationId) {
      handleAlert({
        text: 'Tax could not be worked out for this address. Check the company address and try again.',
        type: 'error',
      });
      return;
    }
    if (incompleteResume) {
      resumePayment({
        email: incompleteResume.email,
        uuid: incompleteResume.uuid,
        company_uuid: incompleteResume.company_uuid,
        is_trial: 'N',
        licenses: seats,
        tax_calculation_id: taxCalculationId,
        payment: { payment_method_id: card?.id },
        device_id: getDeviceId(),
      });
      return;
    }
    const human = (await humanToken()) || captchaToken;
    createPaid({
      ...signupPayload({
        form,
        planUuid: plan.uuid,
        seats,
        cycle,
        isTrial: false,
        taxCalculationId,
        amount: quoted?.total_amount || subtotal(plan, seats, cycle),
        paymentMethodId: card?.id,
        deviceId: getDeviceId(),
        websiteUuid,
        captchaToken: human,
      }),
      otp,
    });
  };

  /* --- the number step ---
     Picking a main number is mandatory. Numbers come from Free stock as
     the same five-tile picker as Add Number. There is no skip. Empty shelf
     blocks finish until stock is refilled. */
  const onNumberStep = step === 'number';
  const auth = useMemo(() => ({ headers: token ? { Authorization: `Bearer ${token}` } : undefined, hideToastOnError: true, allowUnauthorized: true }), [token]);
  const userUuid = String(result?.auth?.uuid || '');
  const companyUuid = String(result?.auth?.company_uuid || '');
  const [country, setCountry] = useState('');
  const [pickId, setPickId] = useState('');
  const [buyError, setBuyError] = useState('');
  const [deadline, setDeadline] = useState(0);
  const [clock, setClock] = useState(Date.now());

  const { data: planInfo, isLoading: planInfoLoading, error: planInfoError } = useQuery({
    queryKey: ['gsPlanInfo', plan?.uuid],
    queryFn: () => getPlanInfo(plan?.uuid || ''),
    select: (res: any) => res?.data?.data?.result,
    enabled: onNumberStep && Boolean(plan?.uuid),
  });
  const planCountries = useMemo(() => getPlanDidCountries(planInfo), [planInfo]);
  const { data: fallbackCountries = [], isLoading: fallbackLoading, error: fallbackError } = useQuery({
    queryKey: ['gsCountryList', token],
    queryFn: () => countryList(auth),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: onNumberStep && !planInfoLoading && planCountries.length === 0 && Boolean(token),
    retry: 1,
  });
  const countryOptions = useMemo(
    () => numberCountryOptions(planCountries, fallbackCountries),
    [planCountries, fallbackCountries],
  );
  const countriesLoading = planInfoLoading || fallbackLoading;
  useEffect(() => {
    if (!onNumberStep || country || !countryOptions.length) return;
    setCountry((countryOptions.find((c) => c.value === 'US') || countryOptions[0]).value);
  }, [onNumberStep, country, countryOptions]);

  const {
    data: stock,
    isFetching: stockLoading,
    error: stockError,
    refetch: refetchStock,
  } = useQuery({
    queryKey: ['gsStockNumbers', country],
    queryFn: async () => {
      const ask = (type: { label: string; value: string }) =>
        lookupInventory({ countryIso: country || 'US', numberType: type, regionName: null, noTypeMeans: 'local', limit: 5, config: auth });
      const local = await ask({ label: 'Local', value: 'local' });
      /* No local number on the shelf: offer toll-free ones rather than an empty list. */
      return local.rows.length ? local : ask({ label: 'Toll-free', value: 'tollfree' });
    },
    enabled: onNumberStep && Boolean(country) && Boolean(token),
  });
  const stockRows = stock?.source === 'inventory' ? stock.rows : [];
  const pick = stockRows.find((n) => String(n.id) === pickId) || null;
  const stockEmpty = onNumberStep && Boolean(country) && !stockLoading && stockRows.length === 0;

  useEffect(() => {
    if (!stockRows.length) return;
    setDeadline(Date.now() + PURCHASE_WINDOW_SECONDS * 1000);
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [stock]);
  const left = deadline ? secondsLeft(deadline, clock) : PURCHASE_WINDOW_SECONDS;
  useEffect(() => {
    if (!stockRows.length || left > 0) return;
    setPickId('');
    setDeadline(Date.now() + PURCHASE_WINDOW_SECONDS * 1000);
    refetchStock();
  }, [left]);

  const pickCountry = (iso: string) => {
    setCountry(iso);
    setPickId('');
    setBuyError('');
  };

  const { mutate: buyNumber, isPending: buying } = useMutation({
    mutationFn: (payload: any) => buyVirtualDID(payload, auth),
    onSuccess: (response: any) => {
      const payload = signupResultPayload(response);
      setMainNumber(String(pick?.number || ''));
      setCredentialsSent(credentialsSentFromBuyResult(payload));
      setCredentialsResendError('');
      clearNumberIncompleteSignup();
      sayAfterStep(`Your company is created and ${pick?.number ? `your number ${String(pick.number).trim()}` : 'your number'} is active. Everything is done: you can log in now.`);
      setStep('done');
    },
    onError: (error: any) => {
      if (!setupSessionEnded(error)) setBuyError(errorText(error, 'The number could not be added.'));
    },
  });
  const { mutate: resendCredentials, isPending: resendingCredentials } = useMutation({
    mutationFn: () => resendSignupCredentials(token),
    onSuccess: (response: any) => {
      const sent = credentialsSentFromBuyResult(signupResultPayload(response));
      if (sent) {
        setCredentialsSent(true);
        setCredentialsResendError('');
        setCredentialsResendIn(0);
      } else {
        setCredentialsResendError('We could not send your login details. Please try again.');
        setCredentialsResendIn(CREDENTIALS_RESEND_COOLDOWN_SECONDS);
      }
    },
    onError: (error: any) => {
      setCredentialsResendError(errorText(error, 'We could not send your login details. Please try again.'));
      setCredentialsResendIn(CREDENTIALS_RESEND_COOLDOWN_SECONDS);
    },
  });
  const submitNumber = () => {
    const input = { number: String(pick?.number || ''), didId: String(pick?.id || ''), userUuid, companyUuid };
    const problems = buyNumberProblems(input);
    if (problems.length) {
      setBuyError(`Cannot add the number yet: ${problems.join('; ')}.`);
      return;
    }
    setBuyError('');
    buyNumber(
      buyNumberPayload({
        ...input,
        deviceId: getDeviceId(),
        apiBase: getEnv().VITE_API_BASE_URL,
        features: pick?.features,
      }),
    );
  };
  const numberFault = (label: string, error: any) =>
    error ? <p className="gs-fault">{label}: {errorText(error, 'the request failed.')}</p> : null;

  /* --- rail --- */
  const showWelcome = step === 'welcome';

  const rail = railStepsFor(path, stepOptions);
  const railIndex = railIndexFor(path, step, stepOptions);
  const accountStepPrev = prevStep(path, 'account', stepOptions);

  const brand = (
    <a className="gs-brand" onClick={() => navigate('/')}>
      <img src={mainSiteInfo?.small_logo ? `${getEnv().VITE_API_BASE_URL}/${mainSiteInfo.small_logo}` : LogoIcon} alt="" />
    </a>
  );
  const help = (
    <span className="gs-help">
      Need help? <a href="/pricing">See plans</a> · <a onClick={leaveForLogin}>Log in</a>
    </span>
  );

  const busy = checking || sendingOtp || verifying || creatingTrial || creatingPaid || resumingPayment || gettingHuman;
  const showIdentify = step === 'identify' && !exists;
  /* Names + captcha stay once unlocked; only the "available" badge needs a
     fresh match so editing one digit does not collapse the form. */
  const emailStatusOk =
    emailCheckedOk && lastCheckedEmail.current === form.email.trim().toLowerCase();
  const identifyEmailReady = !identifyProblem(form.email.trim());
  const showRail = !showWelcome && !isGateStep(step);

  /* Do not open the identify form with a field already focused — blue ring only
     after the person clicks into an input. Only on modal open: tying this to
     showIdentifyNames used to blur the email mid-edit and re-trigger checks. */
  useEffect(() => {
    if (!showIdentify) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active) return;
    if (active.getAttribute('name')?.startsWith('gs-')) active.blur();
  }, [showIdentify]);

  useEffect(() => {
    if (step !== 'identify') setIdentifyNamesUnlocked(false);
  }, [step]);

  return (
    <div className={`mcm-page gs-page${showWelcome ? '' : ' gs-topbar-page'}`}>
      <McmIconSprite />
      {/* The header stays white on every step. After the welcome screen the
          step progress sits under it, directly above the form. */}
      <header className="gs-header">
        {brand}
        {help}
      </header>

      <main className={`gs-main${showWelcome ? ' gs-main-welcome' : ''}`}>
        {showRail && (
          <ol className="gs-rail" aria-label="Steps">
            {rail.map((s, i) => (
              <li key={s} className={i < railIndex ? 'done' : i === railIndex ? 'current' : ''}>
                <span className="gs-dot">{i < railIndex ? <Ic n="check" size={12} /> : i + 1}</span>
                {RAIL_LABELS[s]}
              </li>
            ))}
          </ol>
        )}

        {resumedNote && step !== 'identify' && !showWelcome ? <div className="gs-note gs-resumed">{resumedNote}</div> : null}

        {showWelcome && (
          <section className="gs-welcome">
            <div className="gs-welcome-left">
              <span className="gs-eyebrow">Smarter business communications</span>
              <h1>{path === 'trial' ? trialHeading(plan) : 'Create your account'}</h1>
              <p className="gs-sub gs-welcome-sub">
                Built-in AI transcribes calls, takes notes, and tracks action items - so your team works smarter, not harder.
              </p>
              {SHOW_GOOGLE_SIGNIN && (
                <div className="gs-oauth-wrap" ref={googleBtnWrapRef}>
                  <div className="gs-google-btn">
                    <div className="gs-google-btn-face" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.7-.4-3.5z" />
                        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 12 24 12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.7z" />
                        <path fill="#4CAF50" d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-1.1 3.2-3.5 5.8-6.4 7.5l6.3 5.3C38.9 37.3 44 31.5 44 24c0-1.3-.1-2.7-.4-3.5z" />
                      </svg>
                      Continue with Google
                    </div>
                    <div className="gs-google-btn-gis">
                      <GoogleLogin
                        onSuccess={handleGoogleCredential}
                        onError={() => handleAlert({ text: 'Google sign-in failed.', type: 'error' })}
                        theme="outline"
                        size="large"
                        shape="pill"
                        text="continue_with"
                        width={googleBtnWidth}
                        auto_select={false}
                        use_fedcm_for_button={false}
                      />
                    </div>
                  </div>
                  {googleChecking ? <p className="gs-sub gs-oauth-status">Checking your Google account…</p> : null}
                </div>
              )}
              <button
                type="button"
                className="gs-email-link"
                onClick={() => {
                  clearPricingHandoff();
                  setStep('identify');
                }}
              >
                Sign up with your email <Ic n="arrow-in" size={13} />
              </button>
              <p className="gs-fine gs-welcome-fine">
                By creating an account you agree to our <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms of Service</a> and{' '}
                <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy Policy</a>.
              </p>
            </div>
            <div className="gs-welcome-right" aria-hidden="true">
              <div className="gs-hero-panel">
                <div className="gs-hero-card gs-hero-dialer">
                  <div className="gs-hero-dial-display num">+1 415 805 1929</div>
                  <div className="gs-hero-keypad">
                    {[
                      ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
                      ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
                      ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
                      ['*', ''], ['0', '+'], ['#', ''],
                    ].map(([n, letters]) => (
                      <span className="gs-hero-key" key={n}>
                        {n}
                        {letters ? <small>{letters}</small> : null}
                      </span>
                    ))}
                  </div>
                  <span className="gs-hero-callbtn"><Ic n="phone" size={15} /></span>
                </div>
                <div className="gs-hero-card gs-hero-video">
                  <div className="gs-hero-live"><span className="gs-hero-dot" />Live</div>
                  <div className="gs-hero-vtile speaking">
                    <img className="gs-hero-vphoto" src={callerJasonPhoto} alt="" />
                    <span className="gs-hero-vname"><Ic n="mic" size={10} /> Jason Carter</span>
                  </div>
                  <div className="gs-hero-vtile">
                    <img className="gs-hero-vphoto" src={callerAmaraPhoto} alt="" />
                    <span className="gs-hero-vname"><Ic n="mic" size={10} /> Amara Lee</span>
                  </div>
                  <div className="gs-hero-controls">
                    <span><Ic n="mic" size={12} /></span>
                    <span><Ic n="video" size={12} /></span>
                    <span><Ic n="users" size={12} /></span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {showIdentify && (
          <div className="gs-gate" role="dialog" aria-modal="true" aria-labelledby="gs-identify-title">
            <div className="gs-gate-card gs-identify-card" tabIndex={-1}>
              <button
                type="button"
                className="gs-gate-x"
                aria-label={planIdParam ? 'Back to plans' : 'Back'}
                onClick={dismissIdentify}
              >
                <Ic n="x" size={16} />
              </button>
              {draftPrompt ? (
                <div className="gs-identify-resume">
                  <header className="gs-identify-head">
                    <h1 id="gs-identify-title">You already started signing up</h1>
                    <p className="gs-sub">
                      Unfinished signup for <strong>{draftPrompt.email}</strong>
                      {draftPrompt.draft ||
                      draftPrompt.numberResume ||
                      draftPrompt.paymentResume ||
                      draftPrompt.credentialsResume
                        ? ` · last at ${
                            draftPrompt.credentialsResume
                              ? 'sending login details'
                              : draftPrompt.numberResume
                                ? 'choosing your main number'
                                : draftPrompt.paymentResume
                                  ? 'payment'
                                  : draftResumeLabel(draftPrompt.draft)
                          }`
                        : ''}
                      .
                    </p>
                  </header>
                  <div className="gs-choice-list">
                    <button
                      type="button"
                      className="gs-choice gs-choice-primary"
                      disabled={busy}
                      onClick={() => continueDraftSignup()}
                    >
                      <strong>Continue where I left off</strong>
                      <span>
                        {draftPrompt.credentialsResume
                          ? 'We will email a code to prove this address, then send your login details.'
                          : draftPrompt.numberResume
                            ? 'We will email a code to prove this address, then you pick your main number.'
                            : draftPrompt.paymentResume
                              ? 'We will email a code to prove this address, then finish payment.'
                              : 'We will email a code to prove this address, then restore your saved progress.'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gs-choice gs-choice-secondary"
                      disabled={busy}
                      onClick={() => startFreshDraftSignup()}
                    >
                      <strong>Start fresh</strong>
                      <span>
                        {draftPrompt.numberResume ||
                        draftPrompt.paymentResume ||
                        draftPrompt.credentialsResume
                          ? 'This email already has a signup in progress. Use a different email to start over.'
                          : 'Clear the saved draft and enter new details for this email.'}
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    className="gs-identify-text-link"
                    onClick={() => {
                      setDraftPrompt(null);
                      lastCheckedEmail.current = '';
                      setEmailCheckedOk(false);
                      setIdentifyNamesUnlocked(false);
                    }}
                  >
                    Use a different email
                  </button>
                </div>
              ) : (
              <form
                className="gs-identify-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) void submitIdentify();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') {
                    e.preventDefault();
                    if (!busy) void submitIdentify();
                  }
                }}
              >
                <header className="gs-identify-head">
                  <h1 id="gs-identify-title">
                    {planIdParam
                      ? path === 'trial'
                        ? trialHeading(plan)
                        : 'Create your account'
                      : 'Create your account'}
                  </h1>
                  <p className="gs-sub">
                    {!planIdParam
                      ? 'Prove your work email with a code, then choose a plan.'
                      : path === 'trial'
                        ? trialNeedsCard(plan)
                          ? `${plan?.plan_name || 'Your plan'} · a card is asked for, nothing is charged until the trial ends · cancel any time.`
                          : `${plan?.plan_name || 'Your plan'} · no card needed today · cancel any time.`
                        : path === 'free'
                          ? `${plan?.plan_name || 'Your plan'} · no monthly fee · you pay for the numbers you keep and the calls you make.`
                          : `${plan?.plan_name || 'Your plan'} · you choose seats and pay on the next screens.`}
                  </p>
                </header>
                {planLinkNote(planIdParam, plans as PlanRow[], plan, linkPath) ? (
                  <p className="gs-warn">{planLinkNote(planIdParam, plans as PlanRow[], plan, linkPath)}</p>
                ) : null}

                <label className="gs-field gs-identify-email">
                  <span>Work email</span>
                  <input
                    name="gs-email"
                    className={`${fieldClass('email')} gs-identify-email-input`}
                    type="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={(e) => onEmailChange(e.target.value)}
                    onBlur={() => autoCheckEmail()}
                    readOnly={otpSent}
                  />
                  {fieldErr('email') ||
                    (otpSent ? (
                      <small className="gs-identify-status">
                        Code sent ·{' '}
                        <button
                          type="button"
                          className="gs-otp-resend"
                          onClick={() => {
                            clearOtpGate();
                          }}
                        >
                          Change email
                        </button>
                      </small>
                    ) : checking && checkMode.current === 'auto' ? (
                      <small className="gs-identify-status" role="status">Checking this email…</small>
                    ) : emailStatusOk ? (
                      <small className="gs-ok gs-identify-status" role="status">
                        This email is available — enter your name and continue.
                      </small>
                    ) : identifyNamesUnlocked && identifyEmailReady ? (
                      <small className="gs-identify-status" role="status">
                        Finish editing, then we will check this email again.
                      </small>
                    ) : identifyEmailReady ? (
                      <small className="gs-identify-status">We will send a 6-digit code to prove it is yours.</small>
                    ) : (
                      <small className="gs-identify-status">Use the work address where you want sign-in details.</small>
                    ))}
                </label>

                <div className="gs-identify-names">
                  <div className="gs-grid2">
                    <label className="gs-field">
                      <span>First name</span>
                      <input
                        name="gs-first_name"
                        className={fieldClass('first_name')}
                        value={form.first_name}
                        onChange={(e) => set('first_name', e.target.value)}
                        autoComplete="given-name"
                        readOnly={otpSent}
                      />
                      {fieldErr('first_name')}
                    </label>
                    <label className="gs-field">
                      <span>Last name</span>
                      <input
                        name="gs-last_name"
                        className={fieldClass('last_name')}
                        value={form.last_name}
                        onChange={(e) => set('last_name', e.target.value)}
                        autoComplete="family-name"
                        readOnly={otpSent}
                      />
                      {fieldErr('last_name')}
                    </label>
                  </div>
                  {!otpSent ? (
                    <div className="gs-captcha">
                      <Turnstile
                        ref={turnstileRef}
                        key={captchaKey}
                        action="signup"
                        onVerify={(token) => {
                          setCaptchaToken(token);
                        }}
                        onExpire={() => setCaptchaToken('')}
                      />
                    </div>
                  ) : null}
                </div>

                {otpSent ? (
                  <div className="gs-identify-otp">
                    <span className="gs-identify-otp-label">Verification code</span>
                    <div className="gs-otp-row">
                      <OtpInput
                        value={otp}
                        onChange={(value) => {
                          setOtp(otpDigits(value));
                          setOtpError('');
                        }}
                        numInputs={6}
                        inputType="tel"
                        shouldAutoFocus={false}
                        containerStyle="gs-otp-boxes"
                        inputStyle={`gs-otp-digit${otpError ? ' invalid' : ''}`}
                        skipDefaultStyles
                        renderInput={(props) => (
                          <input
                            {...props}
                            name="gs-otp"
                            disabled={verifying}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            style={{ ...(props.style || {}), width: undefined }}
                          />
                        )}
                      />
                    </div>
                    {otpError ? <small className="gs-err" role="alert">{otpError}</small> : null}
                    {resentNote ? <small className="gs-ok" role="status">{resentNote}</small> : null}
                    <p className="gs-fine gs-otp-hint">
                      {resendIn > 0 ? (
                        <>Resend available in <strong>{resendIn}s</strong></>
                      ) : (
                        <>
                          Nothing arrived?{' '}
                          <button
                            type="button"
                            className="gs-otp-resend"
                            onClick={() => {
                              void resendCode();
                            }}
                            disabled={sendingOtp || gettingHuman}
                          >
                            Resend code
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                ) : null}

                <div className="gs-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      if (otpSent) {
                        setFieldErrors({});
                        setOtpError('');
                        clearOtpGate();
                        return;
                      }
                      dismissIdentify();
                    }}
                  >
                    {otpSent ? 'Back' : planIdParam ? 'Change plan' : 'Back'}
                  </button>
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={busy || (otpSent && otp.length !== 6)}
                    aria-busy={checking || sendingOtp || verifying}
                  >
                    {otpSent
                      ? verifying
                        ? 'Checking…'
                        : 'Verify'
                      : checking
                        ? 'Checking…'
                        : sendingOtp || gettingHuman
                          ? 'Sending…'
                          : 'Submit'}{' '}
                    <Ic n="arrow-in" size={14} />
                  </button>
                </div>
                {!otpSent ? (
                  <p className="gs-fine">
                    By continuing you agree to the{' '}
                    <a href={TERMS_URL} target="_blank" rel="noreferrer">
                      Terms of Service
                    </a>{' '}
                    and{' '}
                    <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
                      Privacy Policy
                    </a>
                    . Already have an account? <a onClick={leaveForLogin}>Log in</a>
                  </p>
                ) : null}
              </form>
              )}
            </div>
          </div>
        )}

        {step === 'account' && !exists && (
          <form
            className="gs-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void submitAccount();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') {
                e.preventDefault();
                if (!busy) void submitAccount();
              }
            }}
          >
            <h1>A few details about your company</h1>
            <p className="gs-sub">
              Company name and a mobile number — your second sign-in factor.
              {emailProved ? (
                <>
                  {' '}
                  Signed up as <strong>{form.email.trim()}</strong>
                  {form.first_name.trim()
                    ? ` (${form.first_name.trim()}${form.last_name.trim() ? ` ${form.last_name.trim()}` : ''})`
                    : ''}
                  .
                </>
              ) : null}
            </p>
            {googleNote ? <p className="gs-ok">{googleNote}</p> : null}
            {emailProved ? (
              <div className="gs-verified">
                <span className="gs-verified-tick">
                  <Ic n="check" size={12} />
                </span>
                <span className="gs-verified-mail">{form.email.trim()}</span>
                {googleCredential ? <small>Verified with Google</small> : <small>Verified</small>}
                {googleCredential ? null : (
                  <button
                    type="button"
                    className="gs-verified-change"
                    onClick={() => {
                      setVerifiedEmail('');
                      clearOtpGate();
                      setStep('identify');
                    }}
                  >
                    Use a different email
                  </button>
                )}
              </div>
            ) : null}
            <label className="gs-field">
              <span>Company name</span>
              <input
                name="gs-company_name"
                className={fieldClass('company_name')}
                value={form.company_name}
                onChange={(e) => {
                  set('company_name', e.target.value);
                  setCompanyHint('');
                }}
                autoComplete="organization"
              />
              {fieldErr('company_name') ||
                (companyHint ? <small className="gs-hint">{companyHint}</small> : null)}
            </label>
            <div className="gs-grid2">
              <label className="gs-field">
                <span>Country</span>
                <select
                  name="gs-company_country"
                  className="mcm-field"
                  value={form.company_country}
                  onChange={(e) => {
                    const next = e.target.value;
                    setForm((f) => ({
                      ...f,
                      company_country: next,
                      company_state: '',
                      company_city: '',
                    }));
                  }}
                >
                  {countries.map((c) => (
                    <option key={c.isoCode} value={c.isoCode}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="gs-field">
                <span>Timezone</span>
                <select
                  name="gs-timezone"
                  className="mcm-field"
                  value={form.timezone}
                  onChange={(e) => set('timezone', e.target.value)}
                >
                  {zonesForCountry.map((z: { zoneName: string }) => (
                    <option key={z.zoneName} value={z.zoneName}>
                      {z.zoneName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="gs-field">
              <span>Mobile number</span>
              <input
                name="gs-phone"
                className={fieldClass('phone', 'num')}
                inputMode="tel"
                placeholder={phonePlaceholder(phoneCode)}
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                autoComplete="tel"
              />
              {fieldErr('phone') || (
                <small>A mobile, not a landline: it is your second sign-in factor.</small>
              )}
            </label>
            <div className="gs-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  if (accountStepPrev === 'identify') {
                    clearOtpGate();
                    setStep('identify');
                    return;
                  }
                  if (!accountStepPrev) {
                    navigate('/pricing');
                    return;
                  }
                  setStep(accountStepPrev);
                }}
              >
                {accountStepPrev === 'identify' ? 'Back' : 'Change plan'}
              </button>
              <button type="submit" className="btn primary" disabled={busy} aria-busy={checking}>
                {checking ? 'Checking…' : 'Continue'} <Ic n="arrow-in" size={14} />
              </button>
            </div>
          </form>
        )}

        {step === 'company' && !exists && (
          <form
            className="gs-card"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) submitCompany();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') {
                e.preventDefault();
                if (!busy) submitCompany();
              }
            }}
          >
            <h1>Where is {form.company_name.trim() || 'your company'} based?</h1>
            <p className="gs-sub">
              Where emergency calls from your numbers are sent, and what tax is worked out from. You
              can change it later under Company.
            </p>
            <label className="gs-field">
              <span>Street address</span>
              <input
                name="gs-company_address"
                className={fieldClass('company_address')}
                value={form.company_address}
                onChange={(e) => set('company_address', e.target.value)}
                autoComplete="street-address"
              />
              {fieldErr('company_address')}
            </label>
            <div className="gs-grid3">
              <label className="gs-field">
                <span>State or region</span>
                <select
                  name="gs-company_state"
                  className={fieldClass('company_state')}
                  value={form.company_state}
                  onChange={(e) => set('company_state', e.target.value)}
                >
                  <option value="">Choose</option>
                  {states.map((s) => (
                    <option key={s.isoCode} value={s.isoCode}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {fieldErr('company_state')}
              </label>
              <label className="gs-field">
                <span>City</span>
                <select
                  name="gs-company_city"
                  className="mcm-field"
                  value={form.company_city}
                  onChange={(e) => set('company_city', e.target.value)}
                  disabled={!form.company_state}
                >
                  <option value="">
                    {!form.company_state
                      ? 'Choose a state first'
                      : cities.length
                        ? 'Choose'
                        : 'Not needed'}
                  </option>
                  {cities.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="gs-field">
                <span>Postal code</span>
                <input
                  name="gs-company_postal_code"
                  className={fieldClass('company_postal_code', 'num')}
                  value={form.company_postal_code}
                  onChange={(e) => set('company_postal_code', e.target.value)}
                  autoComplete="postal-code"
                />
                {fieldErr('company_postal_code')}
              </label>
            </div>
            <p className="gs-sub">
              The country is the one on the last screen (
              {countries.find((c) => c.isoCode === form.company_country)?.name || form.company_country}
              ). Go back to change it.
            </p>
            <div className="gs-actions">
              <button type="button" className="btn ghost" onClick={() => setStep('account')}>
                Back
              </button>
              <button type="submit" className="btn primary" disabled={busy}>
                Continue <Ic n="arrow-in" size={14} />
              </button>
            </div>
          </form>
        )}

        {exists ? (
          <section className="gs-card">
            <h1>{exists?.reason ? EXISTS_COPY[exists.reason].title : 'That account could not be created'}</h1>
            <p className="gs-sub">{exists?.reason ? EXISTS_COPY[exists.reason].body : exists?.message}</p>
            <div className="gs-choice-list">
              <button type="button" className="gs-choice" onClick={leaveForLogin}><strong>That account is mine</strong><span>Log in instead, or reset the password. Your email is filled in for you.</span></button>
              {exists?.reason === 'company' ? (
                <button type="button" className="gs-choice" onClick={() => { setExists(null); setStep('account'); setCompanyHint(companyNameHint(form.company_name, form.company_city || states.find((x) => x.isoCode === form.company_state)?.name)); focusField('company_name', 'end'); }}><strong>This is a different company with the same name</strong><span>Carry on: add a word to the name so people can tell them apart.</span></button>
              ) : (
                <button type="button" className="gs-choice" onClick={() => { setExists(null); if (exists?.reason === 'phone') { setStep('account'); focusField('phone', 'select'); return; } setVerifiedEmail(''); clearOtpGate(); setStep('identify'); focusField('email', 'select'); }}><strong>Use different details</strong><span>Go back and change the {exists?.reason === 'phone' ? 'mobile number' : 'email'}.</span></button>
              )}
            </div>
          </section>
        ) : null}

        {step === 'team' && (
          <form className="gs-card" onSubmit={(e) => { e.preventDefault(); if (!plan) return; if (trialNeedsCard(plan)) setStep('payment'); else if (!(creatingTrial || quoting)) submitTrial(); }}>
            <h1>Tell us about your team</h1>
            <p className="gs-sub">Three quick answers so the trial starts on the right plan and setup skips what you do not need.</p>
            {[['How many people will use it?', TEAM_SIZES, 'size'], ['What will you mostly do?', TEAM_USES, 'use'], ['What do you use today?', TEAM_TODAY, 'today']].map(([q, options, key]) => (
              <div key={String(key)} className="gs-question">
                <div className="gs-q">{q as string}</div>
                <div className="gs-picks">
                  {(options as string[]).map((o) => (
                    <button type="button" key={o} className={`gs-pick${(team as any)[key as string] === o ? ' on' : ''}`} onClick={() => setTeam((t) => ({ ...t, [key as string]: o }))}>{o}</button>
                  ))}
                </div>
              </div>
            ))}
            <div className="gs-note">
              {trialNoun(plan)} starts on <strong>{plan?.plan_name || 'the trial plan'}</strong>{team.size === 'More than 50' ? '. For more than 50 people, talk to sales before the trial ends.' : '. Change plans any time from Billing.'}
            </div>
            <div className="gs-actions">
              <button type="button" className="btn ghost" onClick={() => setStep('company')}>Back</button>
              <button type="submit" className="btn primary" disabled={!plan || creatingTrial || quoting} aria-busy={!trialNeedsCard(plan) && (creatingTrial || quoting)}>
                {trialNeedsCard(plan) ? 'Continue: add a card' : creatingTrial || quoting ? 'Starting…' : 'Start my trial'} <Ic n="arrow-in" size={14} />
              </button>
            </div>
          </form>
        )}

        {step === 'plan' && (
          <form className="gs-card gs-wide" onSubmit={(e) => { e.preventDefault(); if (plan) setStep('payment'); }}>
            <h1>Choose your plan and seats</h1>
            <p className="gs-sub">Nothing is charged on this screen.</p>
            {planLines.length > 1 ? (
              <div role="tablist" aria-label="Plan sections" className="gs-tabs">
                {planLines.map((l) => (
                  <button key={l} type="button" role="tab" aria-selected={openLine === l} className={`gs-tab${openLine === l ? ' on' : ''}`} onClick={() => setPickedLine(l)}>
                    {categoryName(l)}
                    {plan && categoryOf(plan as never) === l ? <i className="gs-tab-dot" aria-label="Your choice is in this section" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
            {openLine && PRODUCT_BLURB[openLine] ? <p className="gs-blurb">{PRODUCT_BLURB[openLine]}</p> : null}
            <div className="gs-plans">
              {plansOfLine.map((p) => (
                <button type="button" key={p.uuid} className={`gs-plan${plan?.uuid === p.uuid ? ' on' : ''}`} onClick={() => setPlanUuid(p.uuid)}>
                  <strong>{p.plan_name}</strong>
                  <span className="num">{money(seatPricePerMonth(p, cycle))}</span>
                  <small>per user / month{seatCeiling(p) !== Infinity ? ` · up to ${seatCeiling(p)} seats` : ''}</small>
                </button>
              ))}
            </div>
            <SettingCard title="Billing cycle and seats" description="One seat per person who makes or takes calls. Add more any time; we only charge for seats you have bought.">
              <SettingRow label="Billing cycle" description="Annual is cheaper per month. Moving from monthly to annual later is pro-rated." control={
                <select className="mcm-field gs-cycle" value={cycle} onChange={(e) => setCycle(e.target.value as BillingCycle)} aria-label="Billing cycle">
                  {cyclesFor(plan).map((c) => <option key={c} value={c}>{CYCLE_LABELS[c]}</option>)}
                </select>
              } />
              <SettingRow label="How many people?" description={seatCeiling(plan) !== Infinity ? `This plan holds up to ${seatCeiling(plan)} seats.` : 'No limit on this plan.'} control={
                <span className="gs-stepper">
                  <button type="button" className="mini" onClick={() => setSeatCount(seats - 1)} aria-label="Fewer seats">–</button>
                  <input className="mcm-field num" inputMode="numeric" value={seatText} onChange={(e) => setSeatText(e.target.value)} onBlur={() => setSeatCount(seatText)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setSeatCount(seatText); } }} aria-label="Seats" />
                  <button type="button" className="mini" onClick={() => setSeatCount(seats + 1)} aria-label="More seats">+</button>
                </span>
              } />
            </SettingCard>
            {seatNote ? <p className="gs-warn">{seatNote}</p> : null}
            <div className="gs-total"><span>Subtotal before tax</span><strong className="num">{money(subtotal(plan, seats, cycle))}</strong></div>
            <div className="gs-actions">
              <button type="button" className="btn ghost" onClick={() => setStep('company')}>Back</button>
              <button type="submit" className="btn primary" disabled={!plan}>Continue to payment <Ic n="arrow-in" size={14} /></button>
            </div>
          </form>
        )}

        {step === 'payment' && path === 'trial' && (
          <section className="gs-card gs-wide">
            <div className="gs-title-row">
              <h1>Add a card to start your trial</h1>
              <button type="button" className="btn ghost" onClick={() => setStep('team')}>Back</button>
            </div>
            <p className="gs-sub">Nothing is charged today. The card is kept on file so your plan carries on by itself when the trial ends; cancel from Billing before then and it is never charged.</p>
            <div className="gs-order">
              <div><span>{plan?.plan_name} · {trialNoun(plan).replace(/^Your /, '')} · 1 seat</span><span className="num">{money(0)} today</span></div>
              <div><span>From {trialEndsOn(plan)}: {plan?.plan_name} monthly</span><span className="num">{money(seatPricePerMonth(plan, 'MONTHLY'))} per user / month</span></div>
              <small>{noTax ? 'Seats added later are pro-rated.' : 'Tax and regulatory fees are added when the plan starts, worked out from the company address you gave. Seats added later are pro-rated.'}</small>
            </div>
            <label className="gs-agree">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>I agree to the <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms of Service</a> and the <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy Policy</a>, and to the plan starting on {trialEndsOn(plan)} unless I cancel first.</span>
            </label>
            {!agreed ? <p className="gs-fine gs-left">Tick the agreement to enable Start my trial.</p> : null}
            <div className={`gs-stripe${agreed ? '' : ' locked'}`}>
              <PaymentScreen
                ref={paymentRef}
                onSuccessPayment={onCardReady}
                isSavedPaymentCard={true}
                onSuccess3dsPayment={() => setStep('creating')}
                onFailure3dsPayment={() => handleAlert({ text: 'The bank did not approve the card. Nothing was charged; try another card.', type: 'error' })}
                isApiLoad={creatingTrial || quoting || gettingHuman}
                submitButtonText={`Start my free trial · ${money(0)} today`}
                enableSaveCard={false}
                showIsSaveCard={false}
              />
            </div>
            <p className="gs-fine gs-secure"><Ic n="shield" size={14} /> Card details go straight to the payment provider. We never see or store the number.</p>
            <div className="gs-captcha">
              <Turnstile ref={turnstileRef} key={captchaKey} action="signup" onVerify={(token) => setCaptchaToken(token)} onExpire={() => setCaptchaToken('')} />
            </div>
          </section>
        )}

        {step === 'payment' && path !== 'trial' && (
          <section className="gs-card gs-wide">
            <div className="gs-title-row">
              <h1>Payment</h1>
              <button type="button" className="btn ghost" onClick={() => setStep('plan')}>Back to plan and seats</button>
            </div>
            <p className="gs-sub">Tax and fees are worked out from the company address you gave. One button charges the card, and it is the last one on this screen.</p>
            <div className="gs-order">
              <div><span>{plan?.plan_name} · {seats} seat{seats === 1 ? '' : 's'} · {CYCLE_LABELS[cycle]}</span><span className="num">{money(subtotal(plan, seats, cycle))}</span></div>
              {Number(tax?.discount_amount) > 0 ? <div><span>{CYCLE_LABELS[cycle]} saving</span><span className="num">−{money(tax.discount_amount)}</span></div> : null}
              {noTax ? null : <div><span>Tax and regulatory fees</span><span className="num">{quoting ? 'working out…' : tax ? money(tax?.tax_amount ?? Number(tax?.total_amount || 0) - subtotal(plan, seats, cycle)) : 'unavailable'}</span></div>}
              <div className="gs-order-total"><span>Total charged today</span><span className="num">{money(tax?.total_amount ?? subtotal(plan, seats, cycle))}</span></div>
              <small>Renews on this cycle at the same price unless you change the plan. Seats added later are pro-rated. Annual plans are not refunded.</small>
            </div>
            <label className="gs-agree">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>I agree to the <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms of Service</a>, the <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy Policy</a> and the no-refund rule on annual plans.</span>
            </label>
            {!agreed ? <p className="gs-fine gs-left">Tick the agreement to enable Place order.</p> : null}
            <div className={`gs-stripe${agreed ? '' : ' locked'}`}>
              <PaymentScreen
                ref={paymentRef}
                onSuccessPayment={onCardReady}
                isSavedPaymentCard={true}
                onSuccess3dsPayment={() => setStep('creating')}
                onFailure3dsPayment={() => handleAlert({ text: 'The bank did not approve the payment. Nothing was charged; try another card.', type: 'error' })}
                isApiLoad={creatingPaid || quoting || gettingHuman}
                submitButtonText={`Place order · ${money(tax?.total_amount ?? subtotal(plan, seats, cycle))}`}
                enableSaveCard={false}
                showIsSaveCard={false}
              />
            </div>
            <p className="gs-fine gs-secure"><Ic n="shield" size={14} /> Card details go straight to the payment provider. We never see or store the number.</p>
            <div className="gs-captcha">
              <Turnstile ref={turnstileRef} key={captchaKey} action="signup" onVerify={(token) => setCaptchaToken(token)} onExpire={() => setCaptchaToken('')} />
            </div>
          </section>
        )}

        {setupExpired && (step === 'creating' || step === 'number') && (
          <section className="gs-card gs-narrow" role="status">
            <h1>{SIGNUP_SESSION_EXPIRED_TEXT.title}</h1>
            <p className="gs-sub">{SIGNUP_SESSION_EXPIRED_TEXT.body}</p>
            <div className="gs-actions">
              <button type="button" className="btn primary" onClick={leaveForLogin}>{SIGNUP_SESSION_EXPIRED_TEXT.button} <Ic n="arrow-in" size={14} /></button>
            </div>
          </section>
        )}

        {step === 'creating' && !setupExpired && (
          <section className="gs-card gs-setup">
            <h1>{provision === 'ready' ? 'Your workspace is ready' : provision === 'stuck' ? 'This is taking longer than it should' : 'Setting things up'}</h1>
            <p className="gs-sub">
              {provision === 'ready'
                ? 'Now pick the number your customers will call.'
                : provision === 'stuck'
                  ? 'Your account and sign-in exist. The company workspace has not finished building. Try again below; if it still does not finish, we will email you with the exact step that stopped.'
                  : 'Your account is created. Building the company workspace takes about half a minute.'}
            </p>
            <ul className="gs-progress">
              <li className="done"><span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> Account and sign-in created</li>
              <li className={provision === 'ready' ? 'done' : provision === 'stuck' ? 'stuck' : 'busy'}>{provision === 'ready' ? <span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> : provision === 'working' ? <span className="gs-mini-spin" aria-hidden="true" /> : null} Company workspace {provision === 'ready' ? 'created' : provision === 'stuck' ? 'not finished' : `building… (${Math.round((Math.min(polls, PROVISION_MAX_POLLS) * PROVISION_POLL_MS) / 1000)}s)`}</li>
              <li className={status?.numbers ? 'done' : ''}>{status?.numbers ? <span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> : null} Main number {status?.numbers ? 'active' : 'next step'}</li>
            </ul>
            {pollError ? <p className="gs-fine" style={{ color: 'var(--crit)' }}>Last check: {pollError}</p> : null}
            <div className="gs-actions">
              {provision === 'stuck' ? <button type="button" className="btn ghost" disabled={retrying} aria-busy={retrying} onClick={() => retry()}>{retrying ? 'Trying…' : 'Try again'}</button> : null}
              <button type="button" className="btn primary" disabled={provision !== 'ready'} onClick={() => setStep('number')}>Choose my main number <Ic n="arrow-in" size={14} /></button>
            </div>
          </section>
        )}
        {step === 'number' && !setupExpired && (
          <form className="gs-card gs-wide" onSubmit={(e) => { e.preventDefault(); if (pick && !buying) submitNumber(); }}>
            <h1>Choose your main number</h1>
            <p className="gs-sub">Pick a number from our stock. It is required to finish set-up — the number your customers call and see.</p>
            {planCountries.length ? <p className="gs-sub gs-where">{numberCountriesLine(countryOptions.map((c) => c.label))}</p> : null}

            {countriesLoading ? <p className="gs-sub">Loading countries…</p> : null}
            {!countriesLoading && !countryOptions.length ? (
              <p className="gs-fault">No country to buy a number in: the plan lists none{fallbackError ? ` and the country list could not be read (${errorText(fallbackError, 'request failed')})` : planInfoError ? ` and the plan could not be read (${errorText(planInfoError, 'request failed')})` : ''}.</p>
            ) : null}
            {countryOptions.length > 1 ? (
              <label className="gs-field"><span>Country</span>
                <select className="mcm-field" value={country} onChange={(e) => pickCountry(e.target.value)}>
                  {countryOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
            ) : null}

            {country ? (
              <div>
                {numberFault('Stock could not be read', stockError)}
                {stockEmpty ? (
                  <div className="gs-stock-empty" role="status">
                    <strong>No numbers are free right now</strong>
                    <p>An administrator must refill Number Stock before you can finish set-up. Check again in a moment.</p>
                  </div>
                ) : (
                  <NumberPicker
                    loading={stockLoading}
                    numbers={stockRows.map((n) => ({
                      id: String(n.id),
                      number: String(n.number),
                      area_code: n.area_code ?? null,
                      area_name: n.area_name ?? null,
                      region_name: n.region_name ?? null,
                      from_inventory: true,
                      features: Array.isArray(n.features) ? n.features : null,
                    }))}
                    selectedId={pickId || null}
                    onSelect={(item) => {
                      setPickId(String(item.id));
                      setBuyError('');
                    }}
                    types={[{ label: 'Local', value: 'local' }]}
                    selectedType={{ label: 'Local', value: 'local' }}
                    refreshSeconds={stockRows.length ? left : null}
                    limit={5}
                    emptyMessage=""
                    finePrint="Choose one number to continue. You can add more later under Numbers."
                  />
                )}
              </div>
            ) : null}

            {buyError ? <p className="gs-fault">{buyError}</p> : null}
            <div className={`gs-actions${stockEmpty ? ' gs-actions-pair' : ''}`}>
              {stockEmpty ? (
                <button type="button" className="btn ghost" disabled={stockLoading} onClick={() => refetchStock()}>
                  Check stock again
                </button>
              ) : null}
              <button type="submit" className="btn primary" disabled={!pick || buying || stockEmpty} aria-busy={buying}>
                {buying ? 'Adding…' : pick ? `Add ${prettyNumber(pick.number)} as my main number` : 'Pick a number'} <Ic n="arrow-in" size={14} />
              </button>
            </div>
            <p className="gs-fine">A main number is required. Adding it switches your company on to the phone network. Nothing else is charged on this screen.</p>
          </form>
        )}

        {step === 'done' && (
          <section className="gs-card gs-narrow">
            <div className="gs-success-badge" aria-hidden="true">
              <span className="gs-success-ring" />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <i key={i} className="gs-spark" style={{ ['--i' as any]: i }} />
              ))}
              <svg className="gs-success-check" viewBox="0 0 52 52">
                <circle cx="26" cy="26" r="24" />
                <path d="M14 27l7 7 17-17" />
              </svg>
            </div>
            <h1>Your company is ready</h1>
            <p className="gs-sub"><strong>Everything is set up. You can log in now.</strong> Your main number is live, and calls to it reach you as soon as you log in.</p>
            {mainNumber ? <div className="gs-main-number num">{prettyNumber(mainNumber) || mainNumber}</div> : null}
            <ul className="gs-progress">
              <li className="done"><span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> Account and sign-in created</li>
              <li className="done"><span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> Company workspace created</li>
              <li className="done"><span className="gs-progress-tick" aria-hidden="true"><Ic n="check" size={12} /></span> Main number active</li>
            </ul>
            {credentialsSent === true ? (
              <p className="gs-sub">Your sign-in details were emailed to <strong>{form.email.trim()}</strong>. Use them to log in; you can change the password from your profile.</p>
            ) : (
              <>
                <p className="gs-sub">Your main number is ready, but we could not email your sign-in details to <strong>{form.email.trim()}</strong>. Resend them, or use Forgot password on the login screen.</p>
                {credentialsResendError ? <p className="gs-fault">{credentialsResendError}</p> : null}
              </>
            )}
            <div className="gs-actions">
              {credentialsSent !== true ? (
                <button
                  type="button"
                  className="btn ghost"
                  disabled={resendingCredentials || !token || credentialsResendIn > 0}
                  aria-busy={resendingCredentials}
                  onClick={() => {
                    setCredentialsResendError('');
                    resendCredentials();
                  }}
                >
                  {resendingCredentials
                    ? 'Sending…'
                    : credentialsResendIn > 0
                      ? `Resend in ${credentialsResendIn}s`
                      : 'Resend login details'}
                </button>
              ) : null}
              <button type="button" className="btn primary" onClick={leaveForLogin}>Log in <Ic n="arrow-in" size={14} /></button>
            </div>
          </section>
        )}

      </main>

      {plansPending ? <div className="gs-loading">Loading plans…</div> : null}
    </div>
  );
};

export default GetStarted;
