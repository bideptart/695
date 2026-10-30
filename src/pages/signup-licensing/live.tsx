/* The six steps against the REAL server (every production build). Each step
   calls the endpoint the existing sign-up (/get-started, /sign-up) calls, with
   the body those flows send (src/lib/licensing/signup-live.ts builds them), so
   a real company, owner, plan, licences, card and first number are created by
   the code that already creates them today. Nothing here is invented: no
   sample data, no made-up code, card, number or checklist. A failure shows
   the server's own words.

   docs/LICENSING-SIGNUP-WIRING.md has the step -> endpoint table. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Country, State, City } from 'country-state-city';
import {
  buyVirtualDID,
  countryList,
  getPlanInfo,
  getSignupStatus,
  getTaxesAndFeesQuiet,
  resendSignupCredentials,
  resumeSignupPayment,
  retrySignupProvision,
  sendOtpForSignUPQuiet,
  signup,
  signupOnTrial,
  validateAccountQuiet,
  verifyOtpQuiet,
} from '@/services/api';
import PaymentScreen from '@/components/payment';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import PaymentFailedPopup from '@/pages/signup/payment-failed-popup';
import { Turnstile, type TurnstileHandle } from '@/hooks/use-turnstile';
import { getDeviceId, getEnv } from '@/lib/utils';
import countryListJson from '@/lib/countries.json';
import { chooseSignupTimezone, readBrowserZone, withPstOption } from '@/lib/campaign-timezone';
import { getPlanDidCountries } from '@/lib/did-countries';
import { lookupInventory } from '@/lib/did-inventory';
import { SIGNUP_SESSION_EXPIRED_TEXT, isSignupSessionExpiredError, msUntilExpiry } from '@/lib/signup-session';
import {
  EXISTS_COPY,
  INCOMPLETE_SIGNUP_STORAGE_KEY,
  PROVISION_MAX_POLLS,
  PROVISION_POLL_MS,
  PURCHASE_WINDOW_SECONDS,
  RESEND_COOLDOWN_SECONDS,
  accountServerError,
  buyNumberPayload,
  buyNumberProblems,
  countdownLabel,
  credentialsSentFromBuyResult,
  existsReason,
  numberCountriesLine,
  numberCountryOptions,
  otpDigits,
  prettyNumber,
  provisionState,
  readIncompleteSignupPayload,
  readSignupDraftFromVerify,
  secondsLeft,
  signupResultPayload,
  signupStatusQueryKey,
  type AccountForm,
  type ExistsReason,
  type IncompleteSignupResume,
  type SignupStatus,
} from '@/lib/get-started-flow';
import { productOf, trialDays, type Cycle, type PricingPlan, type ProductLine } from '@/lib/pricing-cards';
import { formatCents } from '@/lib/licensing/rules';
import { MAX_SEATS, canBuyOnline, quoteSignUp, trialOffered, type FieldErrors } from '@/lib/licensing/signup';
import {
  EMPTY_LIVE_FORM, MY_PLANS_PATH, companyCheckBody, identifyBody, isCaptchaRefusal, liveChoice, liveCompanyErrors, liveDetailsErrors,
  liveErrorText, liveSeatLimit, liveSeatsError, liveSignupBody, otpSendPayload, otpVerifyPayload, readSignupOutcome, readTax, resumeBody,
  taxQuotePayload, trialNeedsCard, withCaptcha, type SignupOutcome,
} from '@/lib/licensing/signup-live';
import { fmtDay } from '@/lib/licensing/view';
import type { LicensingSettings } from '@/lib/licensing/types';
import { Actions, Callout, Card, Field, Note, Progress, Shell, TRow, Table, ghost, input, primary } from './ui';
import PlanPicker from './plan-picker';

interface Props {
  plans: PricingPlan[];
  settings: Pick<LicensingSettings, 'trialPlanUuids' | 'trialDays'>;
  today: string;
  initialPlanUuid: string;
  initialTrial: boolean;
  initialCycle: Cycle;
  onExit: () => void;
}

/* Every failure is shown on the card, so the API client's toast is off. */
const QUIET = { hideToastOnError: true } as const;
const dollars = (v: number | null | undefined) => (v === null || v === undefined ? '' : formatCents(Math.round(Number(v) * 100)));

const saveIncomplete = (inc: IncompleteSignupResume | null) => {
  try {
    if (inc) sessionStorage.setItem(INCOMPLETE_SIGNUP_STORAGE_KEY, JSON.stringify(inc));
    else sessionStorage.removeItem(INCOMPLETE_SIGNUP_STORAGE_KEY);
  } catch {
    /* private mode: the resume still works on this screen */
  }
};

const LiveSignUpSteps = ({ plans, settings, today, initialPlanUuid, initialTrial, initialCycle, onExit }: Props) => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [form, setForm] = useState<AccountForm>(EMPTY_LIVE_FORM);
  const [serverErr, setServerErr] = useState<FieldErrors>({});
  const set = <K extends keyof AccountForm>(k: K, v: AccountForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setServerErr((e) => (e[k] ? { ...e, [k]: '' } : e));
  };
  const [busy, setBusy] = useState('');
  const [exists, setExists] = useState<{ reason: ExistsReason; message: string } | null>(null);
  const [stepErr, setStepErr] = useState('');

  /* Human check (Cloudflare Turnstile), as the existing sign-up: a token is
     single use, so each request mints its own, and a refused check is retried
     once with a fresh one. Steps 1, 2 and 4 each draw the widget. */
  const turnstileRef = useRef<TurnstileHandle>(null);
  const [captchaToken, setCaptchaToken] = useState('');
  const humanToken = async (force = false): Promise<string> => {
    try {
      return await (turnstileRef.current?.getToken(force) ?? Promise.resolve(''));
    } catch {
      return '';
    }
  };
  const websiteUuid = (() => {
    try {
      return localStorage.getItem('org_uuid') || '';
    } catch {
      return '';
    }
  })();

  /* 1 */
  const [codeSent, setCodeSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpErr, setOtpErr] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const verified = Boolean(verifiedEmail) && verifiedEmail === form.email.trim();

  /* 3 */
  const startPlan = plans.find((p) => p.uuid === initialPlanUuid) ?? null;
  const [product, setProduct] = useState<ProductLine>(startPlan ? productOf(startPlan) : 'BUSINESS');
  const [planUuid, setPlanUuid] = useState<string>(startPlan && canBuyOnline(startPlan, initialCycle) ? startPlan.uuid : '');
  const [cycleRaw, setCycle] = useState<Cycle>(initialCycle);
  const [seatsRaw, setSeats] = useState(1);
  const [trial, setTrial] = useState(initialTrial);
  const plan = plans.find((p) => p.uuid === planUuid) ?? null;
  const canTrial = plan ? trialOffered(plan, settings) : false;
  const useTrial = trial && canTrial;
  const { cycle, seats } = liveChoice({ trial: useTrial, cycle: cycleRaw, seats: seatsRaw });
  const days = plan ? trialDays(plan) || settings.trialDays : settings.trialDays;
  const quote = useMemo(
    () => (plan ? quoteSignUp({ plan, cycle, seats, trial: useTrial, today, taxRate: 0, trialDays: days }) : null),
    [plan, cycle, seats, useTrial, today, days],
  );
  const planErr: FieldErrors = {};
  if (!plan) planErr.plan = 'Choose a plan.';
  else if (!canBuyOnline(plan, cycle)) planErr.plan = `${plan.plan_name} is sold through sales on this billing cycle. Talk to sales.`;
  const sErr = liveSeatsError(seats, plan);
  if (sErr) planErr.seats = sErr;

  /* 4 */
  const [ack, setAck] = useState(false);
  const [tax, setTax] = useState<ReturnType<typeof readTax> | null>(null);
  const [payErr, setPayErr] = useState('');
  const [failedOpen, setFailedOpen] = useState(false);
  const [incomplete, setIncomplete] = useState<IncompleteSignupResume | null>(null);
  const [result, setResult] = useState<any>(null);
  const paymentRef = useRef<any>(null);
  const needsCard = !useTrial || trialNeedsCard(plan);

  /* 5 */
  const token = String(result?.token || '');
  const [status, setStatus] = useState<SignupStatus | null>(null);
  const [polls, setPolls] = useState(0);
  const [pollErr, setPollErr] = useState('');
  const [expired, setExpired] = useState(false);
  const provision = provisionState(status, polls);

  /* 6 */
  const [country, setCountry] = useState('');
  const [pickId, setPickId] = useState('');
  const [buyErr, setBuyErr] = useState('');
  const [deadline, setDeadline] = useState(0);
  const [mainNumber, setMainNumber] = useState('');
  const [credentialsSent, setCredentialsSent] = useState<boolean | null>(null);

  /* ------------------------------------------------ address lookups */
  const countries = useMemo(() => Country.getAllCountries(), []);
  const states = useMemo(() => (form.company_country ? State.getStatesOfCountry(form.company_country) : []), [form.company_country]);
  const cities = useMemo(
    () => (form.company_country && form.company_state ? City.getCitiesOfState(form.company_country, form.company_state) : []),
    [form.company_country, form.company_state],
  );
  const zones = useMemo(() => {
    const base = (countryListJson as any[])?.find((c) => c?.isoCode === form.company_country)?.timezones || [];
    const chosen = chooseSignupTimezone({ browserZone: readBrowserZone(), zones: base.map((z: { zoneName: string }) => z.zoneName) });
    return { list: withPstOption(base, chosen) as { zoneName: string }[], chosen };
  }, [form.company_country]);
  useEffect(() => {
    setForm((f) => ({ ...f, timezone: zones.chosen || '', company_state: '', company_city: '' }));
  }, [zones]);

  /* ------------------------------------------------------ requests */

  /** POST /api/validator/account, with one silent retry on a refused human check. */
  const accountCheck = async (body: Record<string, unknown>, retried = false): Promise<{ ok: true } | { ok: false; message: string }> => {
    const human = await humanToken(retried);
    try {
      await validateAccountQuiet(withCaptcha(body, human));
      return { ok: true };
    } catch (error: any) {
      const inc = readIncompleteSignupPayload(error);
      if (inc) {
        resumeUnpaid(inc);
        return { ok: false, message: '' };
      }
      const message = liveErrorText(error, 'That account could not be checked.');
      if (isCaptchaRefusal(message) && !retried) return accountCheck(body, true);
      return { ok: false, message };
    }
  };

  /* An account whose first payment never finished already exists for this
     e-mail. The existing flow resumes it (payment step of /get-started reads
     this record), so it is handed over rather than started twice. */
  const resumeUnpaid = (inc: IncompleteSignupResume) => {
    saveIncomplete(inc);
    navigate('/get-started?step=payment');
  };

  const refused = (message: string, where: 'email' | 'company') => {
    const reason = existsReason(message);
    if (reason) {
      setExists({ reason, message });
      return;
    }
    const lower = message.toLowerCase();
    const field = where === 'email' ? 'email' : /phone|mobile/.test(lower) ? 'phone' : /company/.test(lower) ? 'company_name' : /email/.test(lower) ? 'email' : null;
    if (field) setServerErr((e) => ({ ...e, [field]: accountServerError(message) }));
    else setStepErr(message);
  };

  const sendOtp = async (retried = false): Promise<boolean> => {
    const human = await humanToken(true);
    try {
      await sendOtpForSignUPQuiet(otpSendPayload({ form, deviceId: getDeviceId(), websiteUuid, captchaToken: human }));
      return true;
    } catch (error: any) {
      const message = liveErrorText(error, 'The code could not be sent.');
      if (isCaptchaRefusal(message) && !retried) return sendOtp(true);
      setOtpErr(`The code could not be sent: ${message}`);
      return false;
    }
  };

  /* Step 1: account check on the e-mail alone, then the code (both carry a token). */
  const sendCode = async () => {
    setTouched(true);
    const errs = liveDetailsErrors(form);
    if (Object.keys(errs).length) return;
    setExists(null);
    setStepErr('');
    setOtpErr('');
    setBusy('code');
    try {
      const check = await accountCheck(identifyBody(form.email));
      if (!check.ok) {
        if (check.message) refused(check.message, 'email');
        return;
      }
      if (await sendOtp()) {
        setCodeSent(true);
        setOtp('');
        setResendAt(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
      }
    } finally {
      setBusy('');
    }
  };
  const resend = async () => {
    setOtpErr('');
    setBusy('code');
    try {
      if (await sendOtp()) setResendAt(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
    } finally {
      setBusy('');
    }
  };
  const verifyCode = async () => {
    const code = otpDigits(otp);
    if (code.length !== 6) {
      setOtpErr('Enter the 6-digit code from the e-mail.');
      return;
    }
    setBusy('verify');
    setOtpErr('');
    try {
      const response = await verifyOtpQuiet(otpVerifyPayload({ email: form.email, otp: code, deviceId: getDeviceId() }));
      const { incomplete: inc } = readSignupDraftFromVerify(response);
      if (inc) {
        resumeUnpaid(inc);
        return;
      }
      setVerifiedEmail(form.email.trim());
    } catch (error: any) {
      setOtpErr(liveErrorText(error, 'That code did not match.'));
      setOtp('');
    } finally {
      setBusy('');
    }
  };
  useEffect(() => {
    if (resendAt <= Date.now()) return undefined;
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [resendAt]);
  const resendWait = secondsLeft(resendAt, clock);

  /* Step 2: the full account check (company name and mobile), as the existing details screen. */
  const submitCompany = async () => {
    setTouched(true);
    if (Object.keys(liveCompanyErrors(form)).length) return;
    setExists(null);
    setStepErr('');
    setBusy('company');
    try {
      const check = await accountCheck(companyCheckBody(form, planUuid || initialPlanUuid));
      if (!check.ok) {
        if (check.message) refused(check.message, 'company');
        return;
      }
      setTouched(false);
      setStep(2);
    } finally {
      setBusy('');
    }
  };

  /* Step 4: the tax quote (POST /api/plan/calculate-tax) gives the
     tax_calculation_id the sign-up API insists on, and the total it charges. */
  const refreshQuote = async () => {
    if (!plan) return null;
    try {
      const t = readTax(await getTaxesAndFeesQuiet(taxQuotePayload({ form, planUuid: plan.uuid, seats, cycle })));
      setTax(t);
      return t;
    } catch (error: any) {
      setTax(null);
      setPayErr(liveErrorText(error, 'The price could not be worked out for this address.'));
      return null;
    }
  };
  useEffect(() => {
    if (step === 3) void refreshQuote();
  }, [step, planUuid, cycle, seats, useTrial]);

  const toSetup = () => {
    saveIncomplete(null);
    setIncomplete(null);
    setTouched(false);
    setPolls(0);
    setStep(4);
  };

  const onOutcome = (o: SignupOutcome) => {
    if (o.kind === 'declined') {
      paymentRef.current?.resetPaymentState?.();
      setPayErr(`${o.message} Nothing was charged. Your account is kept; try the card again or another card.`);
      if (o.incomplete) {
        setIncomplete(o.incomplete);
        saveIncomplete(o.incomplete);
      }
      setResult(o.result);
      return;
    }
    setResult(o.result);
    if (o.kind === 'verify') {
      paymentRef.current?.handle3DSPayment?.(o.paymentIntent);
      return;
    }
    toSetup();
  };

  /* POST /api/signup, /api/signup-on-trial or /api/signup/resume-payment. */
  const placeOrder = async (paymentMethodId?: string, retried = false): Promise<void> => {
    if (!plan) return;
    setPayErr('');
    if (!ack) {
      setTouched(true);
      return;
    }
    const t = tax?.taxCalculationId ? tax : await refreshQuote();
    if (!t?.taxCalculationId) {
      setPayErr('Tax could not be worked out for this address yet. Check the company address on step 2, then try again.');
      return;
    }
    const human = (await humanToken(retried)) || captchaToken;
    const ctx = { planUuid: plan.uuid, trial: useTrial, seats, cycle };
    setBusy('pay');
    try {
      const res = incomplete
        ? await resumeSignupPayment(resumeBody({ incomplete, trial: useTrial, seats, taxCalculationId: t.taxCalculationId, paymentMethodId, deviceId: getDeviceId() }), QUIET)
        : await (useTrial ? signupOnTrial : signup)(
          liveSignupBody({
            form, planUuid: plan.uuid, seats, cycle, trial: useTrial, taxCalculationId: t.taxCalculationId,
            amount: t.totalAmount ?? 0, paymentMethodId, deviceId: getDeviceId(), websiteUuid, captchaToken: human, otp: otpDigits(otp),
          }),
          QUIET,
        );
      onOutcome(readSignupOutcome(res, ctx));
    } catch (error: any) {
      const inc = readIncompleteSignupPayload(error);
      if (inc) {
        setIncomplete(inc);
        saveIncomplete(inc);
        setPayErr('Your account exists but its first payment did not finish. Enter the card again to finish it.');
        return;
      }
      const message = liveErrorText(error, 'The account could not be created.');
      if (isCaptchaRefusal(message) && !retried) {
        setBusy('');
        return placeOrder(paymentMethodId, true);
      }
      setPayErr(message);
    } finally {
      setBusy('');
    }
  };
  const onCard = (card: any) => {
    card?.setLoader?.(false);
    void placeOrder(card?.id);
  };

  /* Step 5: GET /api/get-started/status until the workspace exists. */
  useEffect(() => {
    if (!token) return undefined;
    const wait = msUntilExpiry(token);
    if (wait === null) return undefined;
    if (wait <= 0) {
      setExpired(true);
      return undefined;
    }
    const id = window.setTimeout(() => setExpired(true), wait);
    return () => window.clearTimeout(id);
  }, [token]);
  useQuery({
    queryKey: signupStatusQueryKey(token),
    queryFn: async () => {
      try {
        const res: any = await getSignupStatus(token);
        const s = res?.data?.data?.result || res?.data?.data || null;
        setStatus(s);
        setPollErr('');
        return s;
      } catch (error: any) {
        if (isSignupSessionExpiredError(error)) setExpired(true);
        else setPollErr(liveErrorText(error, 'The status could not be read.'));
        return null;
      } finally {
        setPolls((n) => n + 1);
      }
    },
    enabled: Boolean(token) && !expired && step === 4 && provision === 'working',
    refetchInterval: step === 4 ? PROVISION_POLL_MS : false,
  });
  const retryProvision = async () => {
    setBusy('retry');
    try {
      await retrySignupProvision(token);
      setPolls(0);
    } catch (error: any) {
      if (isSignupSessionExpiredError(error)) setExpired(true);
      else setPollErr(liveErrorText(error, 'The set-up could not be restarted.'));
    } finally {
      setBusy('');
    }
  };

  /* Step 6: the existing number choice (stock shelf + buy-virtual-did with the sign-up token). */
  const onNumber = step === 5 && !expired;
  const auth = useMemo(() => ({ headers: token ? { Authorization: `Bearer ${token}` } : undefined, hideToastOnError: true, allowUnauthorized: true }), [token]);
  const { data: planInfo, isLoading: planInfoLoading } = useQuery({
    queryKey: ['suLicPlanInfo', plan?.uuid],
    queryFn: () => getPlanInfo(plan?.uuid || ''),
    select: (res: any) => res?.data?.data?.result,
    enabled: onNumber && Boolean(plan?.uuid),
  });
  const planCountries = useMemo(() => getPlanDidCountries(planInfo), [planInfo]);
  const { data: fallbackCountries = [], isLoading: fallbackLoading } = useQuery({
    queryKey: ['suLicCountryList', token],
    queryFn: () => countryList(auth),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: onNumber && !planInfoLoading && planCountries.length === 0 && Boolean(token),
    retry: 1,
  });
  const countryOptions = useMemo(() => numberCountryOptions(planCountries, fallbackCountries), [planCountries, fallbackCountries]);
  useEffect(() => {
    if (!onNumber || country || !countryOptions.length) return;
    setCountry((countryOptions.find((c) => c.value === 'US') || countryOptions[0]).value);
  }, [onNumber, country, countryOptions]);
  const { data: stock, isFetching: stockLoading, error: stockError, refetch: refetchStock } = useQuery({
    queryKey: ['suLicStock', country],
    queryFn: () => lookupInventory({ countryIso: country || 'US', numberType: { label: 'Local', value: 'local' }, regionName: null, noTypeMeans: 'local', limit: 50, config: auth }),
    enabled: onNumber && Boolean(country) && Boolean(token),
  });
  const stockRows = stock?.source === 'inventory' ? stock.rows : [];
  const pick = stockRows.find((n) => String(n.id) === pickId) || null;
  const stockEmpty = onNumber && Boolean(country) && !stockLoading && stockRows.length === 0;
  useEffect(() => {
    if (!stockRows.length) return undefined;
    setDeadline(Date.now() + PURCHASE_WINDOW_SECONDS * 1000);
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [stock]);
  const left = deadline ? secondsLeft(deadline, clock) : PURCHASE_WINDOW_SECONDS;
  useEffect(() => {
    if (!stockRows.length || left > 0) return;
    setPickId('');
    setDeadline(Date.now() + PURCHASE_WINDOW_SECONDS * 1000);
    void refetchStock();
  }, [left]);

  const finish = async () => {
    setTouched(true);
    const numberInput = { number: String(pick?.number || ''), didId: String(pick?.id || ''), userUuid: String(result?.auth?.uuid || ''), companyUuid: String(result?.auth?.company_uuid || '') };
    const problems = buyNumberProblems(numberInput);
    if (problems.length) {
      setBuyErr(`Cannot add the number yet: ${problems.join('; ')}.`);
      return;
    }
    setBuyErr('');
    setBusy('buy');
    try {
      const response = await buyVirtualDID(buyNumberPayload({ ...numberInput, deviceId: getDeviceId(), apiBase: getEnv().VITE_API_BASE_URL, features: pick?.features }), auth);
      const sent = credentialsSentFromBuyResult(signupResultPayload(response));
      setMainNumber(numberInput.number);
      setCredentialsSent(sent);
      /* The sign-in details are in the inbox: Billing > My plans asks for them. */
      if (sent) navigate(MY_PLANS_PATH, { state: { email: form.email.trim() } });
    } catch (error: any) {
      if (isSignupSessionExpiredError(error)) setExpired(true);
      else setBuyErr(liveErrorText(error, 'The number could not be added.'));
    } finally {
      setBusy('');
    }
  };
  const resendCredentials = async () => {
    setBusy('resend');
    setBuyErr('');
    try {
      const sent = credentialsSentFromBuyResult(signupResultPayload(await resendSignupCredentials(token)));
      setCredentialsSent(sent);
      if (!sent) setBuyErr('We could not send your sign-in details. Try again, or use Forgot password on the log-in screen.');
    } catch (error: any) {
      setBuyErr(liveErrorText(error, 'We could not send your sign-in details.'));
    } finally {
      setBusy('');
    }
  };

  const next = (errs: FieldErrors) => {
    setTouched(true);
    if (Object.keys(errs).length) return;
    setTouched(false);
    setStep((s) => s + 1);
  };
  const back = () => {
    setTouched(false);
    setPayErr('');
    setStepErr('');
    setExists(null);
    setStep((s) => Math.max(0, s - 1));
  };
  const logIn = () => navigate('/', { state: { email: form.email.trim() } });

  const dErr = { ...liveDetailsErrors(form) };
  const cErr = { ...liveCompanyErrors(form) };
  const show = (local: string | undefined, key: string) => serverErr[key] || (touched ? local : undefined);
  const perWord = cycle === 'YEARLY' ? 'year' : 'month';
  const totalDue = useTrial ? 0 : tax?.totalAmount ?? null;
  const exitsNote = exists && (
    <Note bad>
      <b>{exists.reason ? EXISTS_COPY[exists.reason].title : 'That account could not be created'}.</b> {exists.reason ? EXISTS_COPY[exists.reason].body : exists.message}{' '}
      <button type="button" className="font-semibold underline" onClick={logIn}>Log in</button>
    </Note>
  );

  /* Number bought but the sign-in e-mail did not go out: offer it again before leaving. */
  if (mainNumber && credentialsSent === false) {
    return (
      <Shell onExit={onExit}>
        <Card narrow>
          <h1 className="text-2xl font-bold">Your number is live</h1>
          <p className="mt-2 text-sm text-gray-700">{prettyNumber(mainNumber)} is your main number. We could not e-mail your sign-in details to {form.email.trim()}. Send them again, or use Forgot password on the log-in screen.</p>
          {buyErr && <div className="mt-3"><Note bad>{buyErr}</Note></div>}
          <div className="mt-4 flex gap-2">
            <button type="button" className={ghost} disabled={busy === 'resend'} onClick={resendCredentials}>{busy === 'resend' ? 'Sending...' : 'Send sign-in details again'}</button>
            <button type="button" className={primary} onClick={() => navigate(MY_PLANS_PATH, { state: { email: form.email.trim() } })}>Go to My plans</button>
          </div>
        </Card>
      </Shell>
    );
  }

  return (
    <Shell onExit={onExit}>
      <Progress step={step} />
      <Card narrow={step !== 2}>
        <div className="flex flex-col gap-4">
          {step === 0 && (
            <>
              <h2 className="text-2xl font-bold">A few details about you</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="su-first" label="First name" error={show(dErr.first_name, 'first_name')}>
                  <input id="su-first" className={input} value={form.first_name} autoComplete="given-name" onChange={(e) => set('first_name', e.target.value)} />
                </Field>
                <Field id="su-last" label="Last name" error={show(dErr.last_name, 'last_name')}>
                  <input id="su-last" className={input} value={form.last_name} autoComplete="family-name" onChange={(e) => set('last_name', e.target.value)} />
                </Field>
              </div>
              <Field id="su-email" label="Work e-mail" error={show(dErr.email, 'email')} hint="Your code and your sign-in details are sent here.">
                <input id="su-email" type="email" className={input} value={form.email} autoComplete="email" disabled={verified}
                  onChange={(e) => { set('email', e.target.value); setCodeSent(false); setOtp(''); setOtpErr(''); }} />
              </Field>
              {exitsNote}
              {stepErr && <Note bad>{stepErr}</Note>}
              {verified ? (
                <Note>Verified: {form.email.trim()}</Note>
              ) : (
                <>
                  {!codeSent && <Turnstile ref={turnstileRef} action="signup" onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} onError={() => setCaptchaToken('')} />}
                  {!codeSent ? (
                    <button type="button" className={ghost} disabled={busy === 'code'} onClick={sendCode}>{busy === 'code' ? 'Sending...' : 'Send me a code'}</button>
                  ) : (
                    <>
                      <Note>We sent a 6-digit code to <b>{form.email.trim()}</b>. Check the spam folder if it does not arrive.</Note>
                      <Field id="su-code" label="6-digit code" error={otpErr || undefined}>
                        <input id="su-code" inputMode="numeric" maxLength={6} className={input} value={otp} autoComplete="one-time-code" onChange={(e) => { setOtp(otpDigits(e.target.value)); setOtpErr(''); }} />
                      </Field>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={primary} disabled={busy === 'verify'} onClick={verifyCode}>{busy === 'verify' ? 'Checking...' : 'Verify'}</button>
                        <button type="button" className={ghost} disabled={resendWait > 0 || busy === 'code'} onClick={resend}>{resendWait > 0 ? `Send again in ${resendWait} s` : 'Send again'}</button>
                      </div>
                      {/* The re-send mints a fresh human-check token too. */}
                      <Turnstile ref={turnstileRef} action="signup" onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} onError={() => setCaptchaToken('')} />
                    </>
                  )}
                  {!codeSent && otpErr && <Note bad>{otpErr}</Note>}
                  {touched && !Object.keys(dErr).length && <span role="alert" className="text-xs text-red-600">{codeSent ? 'Confirm your e-mail with the code we sent you.' : 'Press Send me a code to confirm your e-mail.'}</span>}
                </>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-2xl font-bold">Tell us about your company</h2>
              <Field id="su-company" label="Company name" error={show(cErr.company_name, 'company_name')}>
                <input id="su-company" className={input} value={form.company_name} autoComplete="organization" onChange={(e) => set('company_name', e.target.value)} />
              </Field>
              <Field id="su-mobile" label="Mobile number" error={show(cErr.phone, 'phone')} hint="A mobile, not a landline: it is your second sign-in factor.">
                <input id="su-mobile" type="tel" className={input} value={form.phone} autoComplete="tel" onChange={(e) => set('phone', e.target.value)} />
              </Field>
              <Field id="su-address" label="Street address" error={show(cErr.company_address, 'company_address')} hint="Emergency calls and tax use this address.">
                <input id="su-address" className={input} value={form.company_address} autoComplete="street-address" onChange={(e) => set('company_address', e.target.value)} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="su-country" label="Country">
                  <select id="su-country" className={input} value={form.company_country} onChange={(e) => set('company_country', e.target.value)}>
                    {countries.map((c) => <option key={c.isoCode} value={c.isoCode}>{c.name}</option>)}
                  </select>
                </Field>
                <Field id="su-state" label="State or region" error={show(cErr.company_state, 'company_state')}>
                  <select id="su-state" className={input} value={form.company_state} onChange={(e) => { set('company_state', e.target.value); set('company_city', ''); }}>
                    <option value="">Choose</option>
                    {states.map((s) => <option key={s.isoCode} value={s.isoCode}>{s.name}</option>)}
                  </select>
                </Field>
                <Field id="su-city" label="City" error={show(cErr.company_city, 'company_city')}>
                  {cities.length ? (
                    <select id="su-city" className={input} value={form.company_city} onChange={(e) => set('company_city', e.target.value)}>
                      <option value="">Choose</option>
                      {cities.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  ) : (
                    <input id="su-city" className={input} value={form.company_city} autoComplete="address-level2" onChange={(e) => set('company_city', e.target.value)} />
                  )}
                </Field>
                <Field id="su-postal" label="Postal code" error={show(cErr.company_postal_code, 'company_postal_code')}>
                  <input id="su-postal" className={input} value={form.company_postal_code} autoComplete="postal-code" onChange={(e) => set('company_postal_code', e.target.value)} />
                </Field>
              </div>
              <Field id="su-tz" label="Time zone" error={show(cErr.timezone, 'timezone')}>
                <select id="su-tz" className={input} value={form.timezone} onChange={(e) => set('timezone', e.target.value)}>
                  <option value="">Choose</option>
                  {zones.list.map((z) => <option key={z.zoneName} value={z.zoneName}>{z.zoneName}</option>)}
                </select>
              </Field>
              <Turnstile ref={turnstileRef} action="signup" onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} onError={() => setCaptchaToken('')} />
              {exitsNote}
              {stepErr && <Note bad>{stepErr}</Note>}
            </>
          )}

          {step === 2 && (
            <PlanPicker
              plans={plans} product={product} onProduct={setProduct} plan={plan}
              onPick={(p) => { setPlanUuid(p.uuid); setTrial(trialOffered(p, settings) && trial); }}
              cycle={cycle} onCycle={setCycle} seats={seats} onSeats={setSeats} trial={trial} onTrial={setTrial} canTrial={canTrial} days={days}
              quote={quote} touched={touched} planErr={planErr} maxSeats={liveSeatLimit(plan)} trialLocks
              seatsNote={plan && !useTrial && liveSeatLimit(plan) < MAX_SEATS ? `Up to ${liveSeatLimit(plan)} people can be bought online on ${plan.plan_name}.` : undefined}
            />
          )}

          {step === 3 && plan && quote && (
            <>
              <h2 className="text-2xl font-bold">{useTrial ? 'Start your free trial' : 'Review and pay'}</h2>
              <Table>
                <TRow a="Plan" b={`${plan.plan_name} · Per seat`} />
                <TRow a={`${quote.formula.split(' = ')[0].replace(' x ', ' × ')}, ${cycle === 'YEARLY' ? 'annual' : 'monthly'}`} b={formatCents(quote.subtotalCents)} />
                {useTrial ? (
                  <>
                    <TRow a="Free trial" b={`${days} days, until ${fmtDay(quote.trial?.end)}`} />
                    <TRow a="Due today" b={formatCents(0)} bold />
                    <TRow a={`First bill on ${fmtDay(quote.firstBill)}`} b={`${formatCents(quote.periodTotalCents)}, then every ${perWord}`} />
                  </>
                ) : (
                  <>
                    {tax && tax.taxAmount > 0 ? <TRow a="Tax and fees" b={dollars(tax.taxAmount)} /> : null}
                    <TRow a="Total due now" b={!tax ? 'Working out...' : dollars(totalDue)} bold />
                    <TRow a={`Renews every ${perWord}, from`} b={fmtDay(quote.firstBill)} />
                  </>
                )}
              </Table>
              {!useTrial && tax?.subTotal !== null && tax?.subTotal !== undefined && Math.round(tax.subTotal * 100) !== quote.subtotalCents && (
                <Callout warm>The server priced this order at {dollars(tax.subTotal)} before tax; the amount charged is the server&apos;s total above.</Callout>
              )}
              <label className="flex items-start gap-2 rounded-xl bg-orange-50 px-3.5 py-3 text-sm">
                <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>
                  {useTrial
                    ? `I understand ${formatCents(quote.periodTotalCents)} a ${perWord} is charged from ${fmtDay(quote.firstBill)} unless I cancel before then.`
                    : `I confirm this order: ${plan.plan_name}, ${tax ? dollars(totalDue) : 'the total above'} due now, renewing every ${perWord}.`}
                </span>
              </label>
              {touched && !ack && <span role="alert" className="text-xs text-red-600">Tick the box to confirm the order.</span>}
              <Turnstile ref={turnstileRef} action="signup" onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} onError={() => setCaptchaToken('')} />
              {incomplete && <Note>Your account exists. Finishing the payment opens it; nothing is created twice.</Note>}
              {payErr && <Note bad>{payErr}</Note>}
              {needsCard ? (
                <div className={`rounded-xl border border-gray-200 p-3 ${ack ? '' : 'pointer-events-none opacity-50'}`} aria-disabled={!ack}>
                  <PaymentScreen
                    ref={paymentRef}
                    onSuccessPayment={onCard}
                    isSavedPaymentCard={true}
                    onSuccess3dsPayment={toSetup}
                    onFailure3dsPayment={() => setFailedOpen(true)}
                    isApiLoad={busy === 'pay'}
                    submitButtonText={useTrial ? 'Start free trial' : `Pay ${tax ? dollars(totalDue) : ''}`.trim()}
                    enableSaveCard={false}
                    showIsSaveCard={false}
                  />
                  {useTrial && <p className="mt-2 text-xs text-gray-500">Your card is saved, not charged. Cancel from Billing before {fmtDay(quote.firstBill)} and nothing is charged.</p>}
                </div>
              ) : (
                <button type="button" className={primary} disabled={busy === 'pay'} onClick={() => placeOrder()}>{busy === 'pay' ? 'Working...' : 'Start free trial'}</button>
              )}
              <p className="text-xs text-gray-500">Card details go straight to the payment provider (Stripe). We never see or store the number.</p>
              <Actions>
                <button type="button" className={ghost} onClick={back} disabled={busy === 'pay' || Boolean(incomplete)}>Back</button>
              </Actions>
              <Dialog open={failedOpen} onOpenChange={setFailedOpen}>
                <DialogContent className="w-full lg:w-2/5 p-3" showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
                  <PaymentFailedPopup handleClose={() => setFailedOpen(false)} isLogin={false} />
                </DialogContent>
              </Dialog>
            </>
          )}

          {(step === 4 || step === 5) && expired && (
            <>
              <h2 className="text-2xl font-bold">{SIGNUP_SESSION_EXPIRED_TEXT.title}</h2>
              <p className="text-sm text-gray-700">{SIGNUP_SESSION_EXPIRED_TEXT.body}</p>
              <Actions><button type="button" className={`${primary} flex-1`} onClick={logIn}>{SIGNUP_SESSION_EXPIRED_TEXT.button}</button></Actions>
            </>
          )}

          {step === 4 && !expired && (
            <>
              <h2 className="text-2xl font-bold">{provision === 'ready' ? 'Your workspace is ready' : provision === 'stuck' ? 'This is taking longer than it should' : `Setting up ${form.company_name.trim()}`}</h2>
              <ul className="flex flex-col gap-2 text-sm" aria-live="polite">
                <li className="text-gray-900">Done: account and sign-in created</li>
                <li className={provision === 'ready' ? 'text-gray-900' : 'text-gray-500'}>
                  {provision === 'ready' ? 'Done: company workspace created' : provision === 'stuck' ? 'Not finished: company workspace' : `Working: company workspace (${Math.round((Math.min(polls, PROVISION_MAX_POLLS) * PROVISION_POLL_MS) / 1000)} s)`}
                </li>
                <li className={Number(status?.numbers) > 0 ? 'text-gray-900' : 'text-gray-500'}>{Number(status?.numbers) > 0 ? 'Done: main number active' : 'Next step: your main number'}</li>
              </ul>
              <Callout>{plan ? `${seats} ${seats === 1 ? 'seat' : 'seats'} of ${plan.plan_name}, ${cycle === 'YEARLY' ? 'annual' : 'monthly'}${useTrial ? ', free trial' : ''}. They appear under Billing > My plans the first time you open it.` : ''}</Callout>
              {pollErr && <Note bad>Last check: {pollErr}</Note>}
              <Actions>
                {provision === 'stuck' && <button type="button" className={ghost} disabled={busy === 'retry'} onClick={retryProvision}>{busy === 'retry' ? 'Trying...' : 'Try again'}</button>}
                <button type="button" className={`${primary} flex-1`} disabled={provision !== 'ready'} onClick={() => { setTouched(false); setStep(5); }}>Continue</button>
              </Actions>
            </>
          )}

          {step === 5 && !expired && (
            <>
              <h2 className="text-2xl font-bold">Choose your first number</h2>
              {planCountries.length ? <p className="text-sm text-gray-600">{numberCountriesLine(countryOptions.map((c) => c.label))}</p> : null}
              {(planInfoLoading || fallbackLoading) && <p className="text-sm text-gray-500">Loading countries...</p>}
              {countryOptions.length > 1 && (
                <Field id="su-ncountry" label="Country">
                  <select id="su-ncountry" className={input} value={country} onChange={(e) => { setCountry(e.target.value); setPickId(''); setBuyErr(''); }}>
                    {countryOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </Field>
              )}
              {stockLoading && <p className="text-sm text-gray-500">Loading numbers from stock...</p>}
              {stockError ? <Note bad>Stock could not be read: {liveErrorText(stockError, 'the request failed.')}</Note> : null}
              {stockEmpty && <Note bad>No numbers are free in stock right now. An administrator must refill Number Stock before you can finish. Try again in a moment.</Note>}
              {stockRows.length > 0 && (
                <div role="radiogroup" aria-label="Available numbers" className="flex max-h-[320px] flex-col gap-2 overflow-auto">
                  {stockRows.map((n) => {
                    const place = [n.area_name, n.region_name].filter(Boolean).join(', ');
                    return (
                      <label key={`${n.id}-${n.number}`} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm ${pickId === String(n.id) ? 'border-primary bg-blue-50' : 'border-gray-200'}`}>
                        <input type="radio" name="su-num" checked={pickId === String(n.id)} onChange={() => { setPickId(String(n.id)); setBuyErr(''); }} />
                        <b className="font-mono">{prettyNumber(n.number)}</b>{place ? <span className="text-gray-500">{place}</span> : null}
                      </label>
                    );
                  })}
                </div>
              )}
              {stockRows.length > 0 && <p className="text-xs text-gray-500">The list refreshes in {countdownLabel(left)}. You can add more numbers later under Numbers.</p>}
              {touched && !pick && <span role="alert" className="text-xs text-red-600">Choose a number to finish.</span>}
              {buyErr && <Note bad>{buyErr}</Note>}
            </>
          )}

          {(step === 0 || step === 1 || step === 2 || (step === 5 && !expired)) && (
            <Actions>
              {step > 0 && step !== 5 && <button type="button" className={ghost} onClick={back}>Back</button>}
              {step === 0 && <button type="button" className={`${primary} flex-1`} onClick={() => next(verified ? {} : { ...dErr, code: 'verify' })}>Continue</button>}
              {step === 1 && <button type="button" className={`${primary} flex-1`} disabled={busy === 'company'} onClick={submitCompany}>{busy === 'company' ? 'Checking...' : 'Continue'}</button>}
              {step === 2 && <button type="button" className={`${primary} flex-1`} onClick={() => next(planErr)}>Continue to payment</button>}
              {step === 5 && stockEmpty && <button type="button" className={ghost} disabled={stockLoading} onClick={() => refetchStock()}>Check stock again</button>}
              {step === 5 && <button type="button" className={`${primary} flex-1`} disabled={busy === 'buy' || !pick} onClick={finish}>{busy === 'buy' ? 'Adding...' : 'Finish setup'}</button>}
            </Actions>
          )}
        </div>
      </Card>
    </Shell>
  );
};

export default LiveSignUpSteps;
