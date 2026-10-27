/* The six steps. All rules (validation, quote, trial, numbers) live in
   src/lib/licensing/signup.ts; this file only draws them. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PRODUCT_NAME, plansForProduct, productOf, publicTabName, trialDays, visibleProducts,
  type Cycle, type PricingPlan, type ProductLine,
} from '@/lib/pricing-cards';
import { formatCents, isSalesLed, seatPrice } from '@/lib/licensing/rules';
import {
  COMPANY_SIZES, COUNTRIES, STEP_NAMES, annualSavingPct, areaCodeError, canBuyOnline, cardDeclined, cardErrors, codeError,
  companyErrors, detailsErrors, newIdempotencyKey, numberOptions, promoError, quoteSignUp, seatsError, trialOffered,
  verificationCode, type FieldErrors,
} from '@/lib/licensing/signup';
import { fmtDay } from '@/lib/licensing/view';
import type { ActionResult, LicensingApi, LicensingSettings, Location } from '@/lib/licensing/types';

interface Props {
  api: LicensingApi;
  demo: boolean;
  plans: PricingPlan[];
  settings: Pick<LicensingSettings, 'trialPlanUuids' | 'trialDays'>;
  today: string;
  initialPlanUuid: string;
  initialTrial: boolean;
  initialCycle: Cycle;
  onExit: () => void;
}

const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary';
const btn = 'rounded-md px-4 py-2 text-sm font-semibold';
const primary = `${btn} bg-primary text-white hover:bg-primary/90 disabled:opacity-50`;
const ghost = `${btn} border border-gray-300 bg-white hover:bg-gray-50`;

const Field = ({ id, label, error, children, hint }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    {children}
    {hint && !error && <span className="text-xs text-gray-500">{hint}</span>}
    {error && <span id={`${id}-err`} role="alert" className="text-xs text-red-600">{error}</span>}
  </div>
);

const Note = ({ children, bad }: { children: ReactNode; bad?: boolean }) => (
  <div role={bad ? 'alert' : undefined} className={`rounded-md border px-3 py-2 text-sm ${bad ? 'border-red-300 bg-red-50 text-red-800' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>{children}</div>
);

const Row = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => (
  <div className={`flex justify-between gap-4 py-1 text-sm ${bold ? 'border-t border-gray-300 mt-1 pt-2 font-semibold' : ''}`}><span>{a}</span><span className="text-right">{b}</span></div>
);

const Progress = ({ step }: { step: number }) => (
  <div aria-label="Progress" className="mb-6">
    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuemin={1} aria-valuemax={6} aria-valuenow={step + 1}>
      <div className="h-full bg-primary transition-all" style={{ width: `${((step + 1) / 6) * 100}%` }} />
    </div>
    <ol className="mt-2 hidden justify-between text-xs sm:flex">
      {STEP_NAMES.map((n, i) => (
        <li key={n} className={i === step ? 'font-semibold text-primary' : i < step ? 'text-gray-700' : 'text-gray-400'} aria-current={i === step ? 'step' : undefined}>{i + 1}. {n}</li>
      ))}
    </ol>
    <p className="mt-2 text-xs text-gray-500 sm:hidden">Step {step + 1} of 6: {STEP_NAMES[step]}</p>
  </div>
);

const SignUpSteps = ({ api, demo, plans, settings, today, initialPlanUuid, initialTrial, initialCycle, onExit }: Props) => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  /* 1 */
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  /* 2 */
  const [company, setCompany] = useState('');
  const [country, setCountry] = useState('');
  const [size, setSize] = useState('');
  /* 3 */
  const startPlan = plans.find((p) => p.uuid === initialPlanUuid) ?? null;
  const [product, setProduct] = useState<ProductLine>(startPlan ? productOf(startPlan) : 'BUSINESS');
  const [planUuid, setPlanUuid] = useState<string>(startPlan && canBuyOnline(startPlan, initialCycle) ? startPlan.uuid : '');
  const [cycle, setCycle] = useState<Cycle>(initialCycle);
  const [seats, setSeats] = useState(1);
  const [trial, setTrial] = useState(initialTrial);
  /* 4 */
  const [promo, setPromo] = useState('');
  const [holder, setHolder] = useState('');
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [ack, setAck] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payErr, setPayErr] = useState('');
  const key = useRef(newIdempotencyKey());
  const [result, setResult] = useState<Extract<ActionResult, { ok: true }> | null>(null);
  /* 5, 6 */
  const [ready, setReady] = useState(0);
  const [areaCode, setAreaCode] = useState('415');
  const [chosen, setChosen] = useState('');
  const [finished, setFinished] = useState(false);

  const plan = plans.find((p) => p.uuid === planUuid) ?? null;
  const canTrial = plan ? trialOffered(plan, settings) : false;
  const useTrial = trial && canTrial;
  const days = plan ? trialDays(plan) || settings.trialDays : settings.trialDays;
  const quote = useMemo(
    () => (plan ? quoteSignUp({ plan, cycle, seats, trial: useTrial, today, taxRate: 0, trialDays: days }) : null),
    [plan, cycle, seats, useTrial, today, days],
  );
  const products = visibleProducts(plans);
  const buyable = plansForProduct(plans, product);

  const dErr = detailsErrors({ name, email, code, verified });
  const cErr = companyErrors({ company, country, size });
  const planErr: FieldErrors = {};
  if (!plan) planErr.plan = 'Choose a plan.';
  const sErr = seatsError(seats);
  if (sErr) planErr.seats = sErr;
  const card = { holder, number, expiry, cvc };
  const kErr = cardErrors(card, today);
  const pErr = promoError(promo);
  const numErr = areaCodeError(areaCode);

  /* Step 5: the checklist ticks itself; the account already exists. */
  const tasks = ['Organization and billing profile created', 'Subscription set up', 'Your own seat assigned to you', 'First location created'];
  useEffect(() => {
    if (step !== 4 || ready >= tasks.length) return undefined;
    const t = window.setTimeout(() => setReady((r) => r + 1), 450);
    return () => window.clearTimeout(t);
  }, [step, ready, tasks.length]);

  const next = (errs: FieldErrors | boolean) => {
    const bad = typeof errs === 'boolean' ? errs : Object.keys(errs).length > 0;
    setTouched(true);
    if (bad) return;
    setTouched(false);
    setStep((s) => s + 1);
  };
  const back = () => {
    setTouched(false);
    setPayErr('');
    setStep((s) => Math.max(0, s - 1));
  };
  const show = (e: string | undefined) => (touched ? e : undefined);

  const sendCode = () => {
    if (dErr.email || (!email.trim())) { setTouched(true); return; }
    setSent(true);
    setCodeErr(null);
  };
  const checkCode = () => {
    const e = codeError(email, code);
    setCodeErr(e);
    if (!e) setVerified(true);
  };
  const googleSignIn = () => {
    setName(name || 'Sam Rivera');
    setEmail('sam.rivera@gmail.com');
    setVerified(true);
    setSent(true);
  };

  const pay = async () => {
    setTouched(true);
    if (!plan || !quote || Object.keys(kErr).length || pErr || !ack) return;
    if (cardDeclined(number)) {
      setPayErr('The card was declined by the bank. Nothing was charged. Try another card.');
      return;
    }
    setPaying(true);
    setPayErr('');
    const r = await api.signUp({
      idempotencyKey: key.current, name, email, company, country, size, planUuid: plan.uuid, cycle, seats, trial: useTrial, promoCode: promo.trim(),
    });
    setPaying(false);
    if (!r.ok) { setPayErr(r.message); return; }
    setResult(r);
    setReady(0);
    setTouched(false);
    setStep(4);
  };

  const location: Location | undefined = result?.snapshot.locations[0];
  const orgName = result?.snapshot.org.name ?? company;
  const options = numberOptions(areaCode);

  const header = (
    <div className="mb-4 flex items-center justify-between">
      <button type="button" className="text-sm text-gray-600 underline" onClick={onExit}>All plans</button>
      <button type="button" className="text-sm text-gray-600 underline" onClick={() => navigate('/')}>Log in</button>
    </div>
  );

  if (finished) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-2xl font-semibold">You are all set, {name.split(' ')[0]}</h1>
        <p className="mt-2 text-sm text-gray-700">{result?.message}</p>
        <div className="mt-4 rounded-md border border-gray-200 p-4">
          <Row a="Organization" b={orgName} />
          <Row a="Plan" b={plan ? `${plan.plan_name}, ${seats} ${seats === 1 ? 'seat' : 'seats'}` : ''} />
          <Row a="First number" b={chosen} />
        </div>
        {demo && <Note>Preview: this organization exists only in this browser. Open Admin settings, then Licensing, to see it.</Note>}
        <div className="mt-4 flex gap-2">
          <button type="button" className={primary} onClick={() => navigate('/admin-settings/licensing?licensing-demo=1')}>Go to Licensing</button>
          <button type="button" className={ghost} onClick={onExit}>Back to plans</button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      {header}
      <Progress step={step} />
      <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
        <div className="flex flex-col gap-4">
          {step === 0 && (
            <>
              <h2 className="text-xl font-semibold">Your details</h2>
              <button type="button" className={ghost} onClick={googleSignIn}>Continue with Google (simulated)</button>
              <Field id="su-name" label="Full name" error={show(dErr.name)}>
                <input id="su-name" className={input} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field id="su-email" label="Work e-mail" error={show(dErr.email)}>
                <input id="su-email" type="email" className={input} value={email} autoComplete="email" disabled={verified}
                  onChange={(e) => { setEmail(e.target.value); setSent(false); setVerified(false); setCode(''); }} />
              </Field>
              {verified ? (
                <Note>Verified: {email}</Note>
              ) : (
                <>
                  {!sent ? (
                    <button type="button" className={ghost} onClick={sendCode}>Send me a code</button>
                  ) : (
                    <>
                      <Note>Simulated: no e-mail is sent. Your code is <b>{verificationCode(email)}</b>.</Note>
                      <Field id="su-code" label="6-digit code" error={codeErr ?? show(dErr.code)}>
                        <input id="su-code" inputMode="numeric" maxLength={6} className={input} value={code} onChange={(e) => setCode(e.target.value)} />
                      </Field>
                      <div className="flex gap-2">
                        <button type="button" className={primary} onClick={checkCode}>Verify</button>
                        <button type="button" className={ghost} onClick={sendCode}>Send again</button>
                      </div>
                    </>
                  )}
                  {!sent && show(dErr.code) && <span role="alert" className="text-xs text-red-600">{dErr.code}</span>}
                </>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-xl font-semibold">Your company</h2>
              <Field id="su-company" label="Company name" error={show(cErr.company)}>
                <input id="su-company" className={input} value={company} autoComplete="organization" onChange={(e) => setCompany(e.target.value)} />
              </Field>
              <Field id="su-country" label="Country" error={show(cErr.country)}>
                <select id="su-country" className={input} value={country} onChange={(e) => setCountry(e.target.value)}>
                  <option value="">Choose a country</option>
                  {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field id="su-size" label="Company size" error={show(cErr.size)}>
                <select id="su-size" className={input} value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="">Choose a size</option>
                  {COMPANY_SIZES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="text-xl font-semibold">Choose your plan</h2>
              <div role="tablist" aria-label="Category" className="flex flex-wrap gap-2">
                {products.map((p) => (
                  <button key={p} type="button" role="tab" aria-selected={p === product} className={`${btn} border ${p === product ? 'border-primary text-primary' : 'border-gray-300'}`}
                    onClick={() => setProduct(p)}>{publicTabName(p)}</button>
                ))}
              </div>
              <div role="radiogroup" aria-label="Plan" className="flex flex-col gap-2">
                {buyable.map((p) => {
                  const sp = seatPrice(p, cycle);
                  const sales = isSalesLed(p) || !sp;
                  return (
                    <label key={p.uuid} className={`flex items-center justify-between gap-3 rounded-md border p-3 text-sm ${planUuid === p.uuid ? 'border-primary bg-blue-50' : 'border-gray-300'} ${sales ? 'opacity-70' : 'cursor-pointer'}`}>
                      <span className="flex items-center gap-2">
                        <input type="radio" name="su-plan" disabled={sales} checked={planUuid === p.uuid} onChange={() => { setPlanUuid(p.uuid); setTrial(trialOffered(p, settings) && trial); }} />
                        <b>{p.plan_name}</b>
                      </span>
                      <span>{sales ? 'Talk to sales' : `${formatCents(sp.perMonthCents)} per person per month`}</span>
                    </label>
                  );
                })}
              </div>
              {show(planErr.plan) && <span role="alert" className="text-xs text-red-600">{planErr.plan}</span>}
              {plan && annualSavingPct(plan) !== null && cycle === 'MONTHLY' && <Note>Pay annually and save {annualSavingPct(plan)}%.</Note>}
              <div role="radiogroup" aria-label="Billing" className="flex gap-2">
                {(['MONTHLY', 'YEARLY'] as Cycle[]).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={cycle === c} className={`${btn} border ${cycle === c ? 'border-primary text-primary' : 'border-gray-300'}`} onClick={() => setCycle(c)}>
                    {c === 'MONTHLY' ? 'Monthly' : 'Annual'}
                  </button>
                ))}
              </div>
              <Field id="su-seats" label="How many people?" error={show(planErr.seats)} hint="You count as one. You can add people later.">
                <input id="su-seats" type="number" min={1} className={`${input} max-w-[8rem]`} value={Number.isNaN(seats) ? '' : seats}
                  onChange={(e) => setSeats(e.target.value === '' ? NaN : Number(e.target.value))} />
              </Field>
              {plan && canTrial && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />
                  Start with a free trial of {days} days
                </label>
              )}
              {plan && !canTrial && <p className="text-xs text-gray-500">No free trial on this plan.</p>}
            </>
          )}

          {step === 3 && quote && plan && (
            <>
              <h2 className="text-xl font-semibold">{useTrial ? 'Start your free trial' : 'Review and pay'}</h2>
              <Field id="su-promo" label="Promo code" error={show(pErr ?? undefined)} hint="Optional. The code is checked when the order is placed.">
                <input id="su-promo" className={`${input} max-w-xs`} value={promo} onChange={(e) => setPromo(e.target.value)} />
              </Field>
              <Note>Simulated card: nothing is sent to a bank. Use 4242 4242 4242 4242 with any future date; 4000 0000 0000 0002 is declined.</Note>
              <Field id="su-holder" label="Name on card" error={show(kErr.holder)}><input id="su-holder" className={input} value={holder} autoComplete="cc-name" onChange={(e) => setHolder(e.target.value)} /></Field>
              <Field id="su-card" label="Card number" error={show(kErr.number)}><input id="su-card" inputMode="numeric" className={input} value={number} autoComplete="cc-number" onChange={(e) => setNumber(e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="su-exp" label="Expiry (MM/YY)" error={show(kErr.expiry)}><input id="su-exp" className={input} value={expiry} autoComplete="cc-exp" onChange={(e) => setExpiry(e.target.value)} /></Field>
                <Field id="su-cvc" label="Security code" error={show(kErr.cvc)}><input id="su-cvc" inputMode="numeric" className={input} value={cvc} autoComplete="cc-csc" onChange={(e) => setCvc(e.target.value)} /></Field>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>
                  {useTrial
                    ? `I understand ${formatCents(quote.periodTotalCents)} is charged from ${fmtDay(quote.firstBill)} unless I cancel before then.`
                    : `I confirm this order: ${formatCents(quote.dueTodayCents)} due now.`}
                </span>
              </label>
              {touched && !ack && <span role="alert" className="text-xs text-red-600">Tick the box to confirm the order.</span>}
              {payErr && <Note bad>{payErr}</Note>}
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="text-xl font-semibold">Setting up {orgName}</h2>
              <ul className="flex flex-col gap-2 text-sm" aria-live="polite">
                {tasks.map((t, i) => (
                  <li key={t} className={i < ready ? 'text-gray-900' : 'text-gray-400'}>
                    {i < ready ? 'Done: ' : 'Working: '}{i === 3 && location ? `First location created (${location.name})` : t}
                  </li>
                ))}
              </ul>
              <Note>Simulated: in production this runs in the background for a few seconds. Nothing more to do here.</Note>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="text-xl font-semibold">Choose your first number</h2>
              <Field id="su-ac" label="Area code" error={numErr && touched ? numErr : undefined}>
                <input id="su-ac" inputMode="numeric" maxLength={3} className={`${input} max-w-[8rem]`} value={areaCode} onChange={(e) => { setAreaCode(e.target.value); setChosen(''); }} />
              </Field>
              <div role="radiogroup" aria-label="Available numbers" className="flex flex-col gap-2">
                {options.map((n) => (
                  <label key={n} className={`flex items-center gap-2 rounded-md border p-3 text-sm cursor-pointer ${chosen === n ? 'border-primary bg-blue-50' : 'border-gray-300'}`}>
                    <input type="radio" name="su-num" checked={chosen === n} onChange={() => setChosen(n)} /> <b>{n}</b>
                  </label>
                ))}
              </div>
              <Note>Simulated: no carrier is contacted and no number is reserved.</Note>
              {touched && !chosen && <span role="alert" className="text-xs text-red-600">Choose a number to finish.</span>}
            </>
          )}

          <div className="mt-2 flex gap-2">
            {step > 0 && step < 4 && <button type="button" className={ghost} onClick={back} disabled={paying}>Back</button>}
            {step === 0 && <button type="button" className={primary} onClick={() => next(dErr)}>Next</button>}
            {step === 1 && <button type="button" className={primary} onClick={() => next(cErr)}>Next</button>}
            {step === 2 && <button type="button" className={primary} onClick={() => next(planErr)}>Next</button>}
            {step === 3 && <button type="button" className={primary} onClick={pay} disabled={paying}>{paying ? 'Working...' : useTrial ? 'Start free trial' : 'Pay and activate'}</button>}
            {step === 4 && <button type="button" className={primary} disabled={ready < tasks.length} onClick={() => setStep(5)}>Continue</button>}
            {step === 5 && <button type="button" className={primary} onClick={() => { setTouched(true); if (chosen && !numErr) setFinished(true); }}>Finish setup</button>}
          </div>
        </div>

        {plan && quote && step >= 2 && step < 5 && (
          <aside aria-label="Order summary" className="h-fit rounded-md border border-gray-200 p-4">
            <p className="mb-2 text-sm font-semibold">Order summary</p>
            <Row a="Plan" b={<b>{plan.plan_name}</b>} />
            <Row a="Billing" b={cycle === 'YEARLY' ? 'Annual' : 'Monthly'} />
            <Row a={quote.formula} b="" />
            <Row a="Tax" b={quote.taxCents ? formatCents(quote.taxCents) : 'Added at checkout where due'} />
            <Row a={useTrial ? 'Due today' : 'Total due now'} b={formatCents(quote.dueTodayCents)} bold />
            <Row a={`${cycle === 'YEARLY' ? 'Then every year' : 'Then every month'} from ${fmtDay(quote.firstBill)}`} b={formatCents(quote.periodTotalCents)} />
            {quote.trial && <Row a={`Free until ${fmtDay(quote.trial.end)}`} b="" />}
          </aside>
        )}
      </div>
      {demo && <p className="mt-6 text-xs text-gray-500">Preview mode ({PRODUCT_NAME[product]}): data stays in this browser.</p>}
    </div>
  );
};

export default SignUpSteps;
