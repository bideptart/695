/* The six steps. All rules (validation, quote, trial, numbers) live in
   src/lib/licensing/signup.ts; this file only draws them. */
import LogoIcon from '@/assets/images/LogoIcon.svg';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PRODUCT_NAME, minSeatsLine, plansForProduct, productOf, publicTabName, seatLine, tierBadge, trialDays, visibleProducts, TALK_TO_SALES_PATH,
  type Cycle, type PricingPlan, type ProductLine,
} from '@/lib/pricing-cards';
import { formatCents, isSalesLed, seatPrice } from '@/lib/licensing/rules';
import {
  COMPANY_SIZES, COUNTRIES, MAX_SEATS, STEP_NAMES, annualSavingPct, areaCodeError, canBuyOnline, cardDeclined, cardErrors, codeError,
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

const Check = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/* The stepper of the prototype: a circle per step (a tick once passed), joined by a line. */
const Progress = ({ step }: { step: number }) => (
  <nav aria-label="Progress" className="mx-auto mb-6 flex max-w-[760px] items-center justify-center gap-1 px-2 text-[13px]">
    <span className="sr-only" role="progressbar" aria-valuemin={1} aria-valuemax={6} aria-valuenow={step + 1}>Step {step + 1} of 6</span>
    {STEP_NAMES.map((n, i) => {
      const done = i < step;
      const now = i === step;
      return (
        <span key={n} className="flex items-center gap-1" aria-current={now ? 'step' : undefined}>
          <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border ${done ? 'border-green-600 text-green-600' : now ? 'border-primary' : 'border-gray-300'}`}>
            {done && <Check />}
          </span>
          <span className={`${done ? 'text-green-700' : now ? 'font-semibold text-primary' : 'text-gray-400'} ${now ? '' : 'hidden sm:inline'}`}>{n}</span>
          {i < STEP_NAMES.length - 1 && <span className={`mx-1 h-px w-5 sm:w-9 ${done ? 'bg-green-600' : 'bg-gray-300'}`} aria-hidden="true" />}
        </span>
      );
    })}
  </nav>
);

const Table = ({ children }: { children: ReactNode }) => (
  <div className="rounded-xl border border-gray-200 bg-slate-50 px-3.5 py-1 text-sm [&>div+div]:border-t [&>div+div]:border-gray-200">{children}</div>
);
const TRow = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => (
  <div className={`flex items-baseline justify-between gap-4 py-2 ${bold ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
    <span>{a}</span>
    <span className="text-right font-mono text-[13px] font-semibold text-gray-900">{b}</span>
  </div>
);

const Callout = ({ children, warm }: { children: ReactNode; warm?: boolean }) => (
  <div className={`rounded-xl px-3.5 py-3 text-sm ${warm ? 'bg-orange-50 text-gray-900' : 'border border-gray-200 bg-slate-50 text-gray-600'}`}>{children}</div>
);

const Shell = ({ onExit, children }: { onExit: () => void; children: ReactNode }) => {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-[#eef2f8]">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-8 py-4">
        <span className="flex items-center gap-2 text-base font-bold text-primary"><img src={LogoIcon} alt="" className="h-8 w-8" />695</span>
        <span className="text-sm text-gray-600">
          Need help? <button type="button" className="font-semibold text-primary" onClick={onExit}>See plans</button> · <button type="button" className="font-semibold text-primary" onClick={() => navigate('/')}>Log in</button>
        </span>
      </header>
      <main className="px-4 pb-10 pt-8">{children}</main>
    </div>
  );
};
const Card = ({ narrow, children }: { narrow: boolean; children: ReactNode }) => (
  <div className={`mx-auto w-full rounded-2xl bg-white p-6 shadow-[0_6px_24px_rgba(20,30,60,0.08)] sm:p-8 ${narrow ? 'max-w-[640px]' : 'max-w-[1040px]'}`}>{children}</div>
);
const Actions = ({ children }: { children: ReactNode }) => (
  <div className="sticky bottom-0 -mx-1 mt-2 flex gap-2 bg-white px-1 py-3">{children}</div>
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
  const [address, setAddress] = useState('');
  const [mobile, setMobile] = useState('');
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

  const finish = async () => {
    setTouched(true);
    if (!chosen || numErr) return;
    /* The same key as the order: the server already knows it, this only adds the chosen number. */
    if (plan) await api.signUp({ idempotencyKey: key.current, name, email, company, country, size, planUuid: plan.uuid, cycle, seats, trial: useTrial, promoCode: promo.trim(), number: chosen });
    setFinished(true);
  };

  if (finished) {
    return (
      <Shell onExit={onExit}>
        <Card narrow={step !== 2}>
          <h1 className="text-2xl font-bold">You are all set, {name.split(' ')[0]}</h1>
          <p className="mt-2 text-sm text-gray-700">{result?.message}</p>
          <div className="mt-4"><Table>
            <TRow a="Organization" b={orgName} />
            <TRow a="Plan" b={plan ? `${plan.plan_name}, ${seats} ${seats === 1 ? 'seat' : 'seats'}` : ''} />
            <TRow a="First number" b={chosen} />
          </Table></div>
          {demo && <div className="mt-4"><Callout>Preview: this organization exists only in this browser. Open Admin settings, then Licensing, to see it.</Callout></div>}
          <div className="mt-4 flex gap-2">
            <button type="button" className={primary} onClick={() => navigate('/admin-settings/licensing?licensing-demo=1')}>Go to Licensing</button>
            <button type="button" className={ghost} onClick={onExit}>Back to plans</button>
          </div>
        </Card>
      </Shell>
    );
  }

  const perWord = cycle === 'YEARLY' ? 'year' : 'month';
  const selSeat = plan ? seatPrice(plan, cycle) : null;

  return (
    <Shell onExit={onExit}>
      <Progress step={step} />
      <Card narrow={step !== 2}>
        <div className="flex flex-col gap-4">
          {step === 0 && (
            <>
              <h2 className="text-2xl font-bold">A few details about you</h2>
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
              <h2 className="text-2xl font-bold">Tell us about your company</h2>
              <Field id="su-company" label="Company name" error={show(cErr.company)}>
                <input id="su-company" className={input} value={company} autoComplete="organization" onChange={(e) => setCompany(e.target.value)} />
              </Field>
              <Field id="su-address" label="Company address (optional)">
                <input id="su-address" className={input} value={address} autoComplete="street-address" onChange={(e) => setAddress(e.target.value)} />
              </Field>
              <Field id="su-mobile" label="Mobile number (optional)">
                <input id="su-mobile" type="tel" className={input} value={mobile} autoComplete="tel" onChange={(e) => setMobile(e.target.value)} />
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
              <h2 className="text-2xl font-bold">Choose your plan and seats</h2>
              <p className="-mt-3 text-sm text-gray-500">Nothing is charged on this screen.</p>
              <div role="tablist" aria-label="Category" className="flex flex-wrap gap-1 rounded-full border border-gray-200 px-3 py-2">
                {products.map((p) => (
                  <button key={p} type="button" role="tab" aria-selected={p === product} className={`rounded-full px-4 py-1.5 text-sm font-medium ${p === product ? 'bg-blue-50 text-primary' : 'text-gray-600'}`}
                    onClick={() => setProduct(p)}>{publicTabName(p)}</button>
                ))}
              </div>
              <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {buyable.map((p) => {
                  const sp = seatPrice(p, cycle);
                  const sales = isSalesLed(p) || !sp;
                  const on = planUuid === p.uuid;
                  const badge = tierBadge(p);
                  return (
                    <label key={p.uuid} className={`flex flex-col gap-1 rounded-xl border p-3.5 text-sm ${on ? 'border-2 border-primary bg-blue-50' : sales ? 'border-gray-200 bg-slate-50' : 'border-gray-200'} ${sales ? 'cursor-default' : 'cursor-pointer'}`}>
                      <input type="radio" name="su-plan" className="sr-only" aria-label={p.plan_name} disabled={sales} checked={on} onChange={() => { setPlanUuid(p.uuid); setTrial(trialOffered(p, settings) && trial); }} />
                      <b>{p.plan_name}</b>
                      {badge && <span className="text-[11px] font-semibold text-primary">{badge}</span>}
                      <span className="mt-1 font-mono text-xl font-bold">{sales ? 'Let\u2019s talk' : formatCents(sp!.perMonthCents)}</span>
                      <span className="text-xs text-gray-500">{sales ? 'priced for your team, on a quote' : 'per seat / month'}</span>
                      <span className="text-xs text-gray-500">{sales ? <a className="font-semibold text-primary" href={TALK_TO_SALES_PATH}>Talk to sales</a> : [minSeatsLine(p), seatLine(p)].filter(Boolean).join(' \u00b7 ')}</span>
                    </label>
                  );
                })}
              </div>
              {show(planErr.plan) && <span role="alert" className="text-xs text-red-600">{planErr.plan}</span>}
              {plan && canTrial && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />
                  <span><b>Start with a {days}-day free trial.</b> Nothing is charged today; the first bill is on {fmtDay(quote?.firstBill)}. Cancel before then and you pay nothing.</span>
                </label>
              )}
              {plan && !canTrial && <p className="text-xs text-gray-500">No free trial on this plan.</p>}
              {plan && (
                <div className="rounded-xl border border-gray-200 text-sm [&>div+div]:border-t [&>div+div]:border-gray-200">
                  <div className="px-4 py-3">
                    <b>Billing cycle and seats</b>
                    <p className="mt-1 text-xs text-gray-500">{plan.plan_name} is sold per seat: one seat per person who uses it, you included. You can add seats, or seats of other plans, any time.</p>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <div>
                      <b>Billing cycle</b>
                      <p className="text-xs text-gray-500">{cycle === 'YEARLY' ? 'Annual: paid once a year.' : 'Monthly: paid every month.'}{annualSavingPct(plan) !== null && cycle === 'MONTHLY' ? ` Pay annually and save ${annualSavingPct(plan)}%.` : ''}</p>
                    </div>
                    <div role="radiogroup" aria-label="Billing" className="flex gap-1 rounded-full border border-gray-200 p-1">
                      {(['MONTHLY', 'YEARLY'] as Cycle[]).map((c) => (
                        <button key={c} type="button" role="radio" aria-checked={cycle === c} className={`rounded-full px-4 py-1.5 text-sm font-medium ${cycle === c ? 'bg-blue-50 text-primary ring-1 ring-primary' : 'text-gray-600'}`} onClick={() => setCycle(c)}>
                          {c === 'MONTHLY' ? 'Monthly' : 'Annual'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <div>
                      <label htmlFor="su-seats" className="font-bold">How many people?</label>
                      <p className="text-xs text-gray-500">{planErr.seats && touched ? <span role="alert" className="text-red-600">{planErr.seats}</span> : quote ? `Your seat + ${Math.max(0, seats - 1)} more, ${quote.formula.split(' = ')[0].replace(' x ', ' \u00d7 ')} a ${perWord}.` : 'You count as one. You can add people later.'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" aria-label="Fewer people" className="h-8 w-8 rounded-md border border-gray-300" onClick={() => setSeats(Math.max(1, (Number.isNaN(seats) ? 1 : seats) - 1))}>-</button>
                      <input id="su-seats" type="number" min={1} className={`${input} w-24 text-right`} value={Number.isNaN(seats) ? '' : seats}
                        onChange={(e) => setSeats(e.target.value === '' ? NaN : Number(e.target.value))} />
                      <button type="button" aria-label="More people" className="h-8 w-8 rounded-md border border-gray-300" onClick={() => setSeats(Math.min(MAX_SEATS, (Number.isNaN(seats) ? 0 : seats) + 1))}>+</button>
                    </div>
                  </div>
                </div>
              )}
              {quote && selSeat && (
                <div className="flex items-baseline justify-between px-1 text-sm">
                  <span>Subtotal before tax, per {perWord}</span>
                  <span className="font-mono text-xl font-bold">{formatCents(quote.subtotalCents)}</span>
                </div>
              )}
            </>
          )}

          {step === 3 && quote && plan && (
            <>
              <h2 className="text-2xl font-bold">{useTrial ? 'Start your free trial' : 'Review and pay'}</h2>
              {!useTrial && <p className="-mb-2 -mt-2 px-4 text-[11px] font-bold uppercase tracking-wide text-gray-500">Order summary</p>}
              <Table>
                <TRow a="Plan" b={`${plan.plan_name} \u00b7 Per seat`} />
                {useTrial ? (
                  <>
                    <TRow a="Seats" b={`${seats} ${seats === 1 ? 'seat' : 'seats'}`} />
                    <TRow a="Free trial" b={`${days} days, until ${fmtDay(quote.trial?.end)}`} />
                    <TRow a="Due today" b={formatCents(0)} bold />
                    <TRow a={`First bill on ${fmtDay(quote.firstBill)}`} b={`${formatCents(quote.periodTotalCents)} incl. tax, then every ${perWord}`} />
                  </>
                ) : (
                  <>
                    <TRow a={seats === 1 ? `Your own seat: ${plan.plan_name}, ${cycle === 'YEARLY' ? 'annual' : 'monthly'}` : `${quote.formula.split(' = ')[0].replace(' x ', ' \u00d7 ')}: ${plan.plan_name}, ${cycle === 'YEARLY' ? 'annual' : 'monthly'}`} b={formatCents(quote.subtotalCents)} />
                    <TRow a="Subtotal" b={formatCents(quote.subtotalCents)} />
                    <TRow a="Tax" b={quote.taxCents ? formatCents(quote.taxCents) : 'Added at checkout where due'} />
                    <TRow a="Total due now" b={formatCents(quote.dueTodayCents)} bold />
                    <TRow a={`Then every ${perWord}, from ${fmtDay(quote.firstBill)}`} b={`${formatCents(quote.periodTotalCents)} incl. tax`} />
                    <TRow a="Billing frequency" b={cycle === 'YEARLY' ? 'Annual' : 'Monthly'} />
                    <TRow a="Effective" b={`Today, ${fmtDay(today)}`} />
                    <TRow a="Renews" b={fmtDay(quote.firstBill)} />
                  </>
                )}
              </Table>
              <Field id="su-promo" label="Promo code" error={show(pErr ?? undefined)}>
                <input id="su-promo" placeholder="Optional" className={`${input} max-w-xs`} value={promo} onChange={(e) => setPromo(e.target.value)} />
              </Field>
              <Callout>Simulated card: nothing is sent to a bank. Use 4242 4242 4242 4242 with any future date; 4000 0000 0000 0002 is declined.</Callout>
              <Field id="su-holder" label="Name on card" error={show(kErr.holder)}><input id="su-holder" className={input} value={holder} autoComplete="cc-name" onChange={(e) => setHolder(e.target.value)} /></Field>
              <Field id="su-card" label="Card number" error={show(kErr.number)}><input id="su-card" inputMode="numeric" className={input} value={number} autoComplete="cc-number" onChange={(e) => setNumber(e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="su-exp" label="Expiry (MM/YY)" error={show(kErr.expiry)}><input id="su-exp" className={input} value={expiry} autoComplete="cc-exp" onChange={(e) => setExpiry(e.target.value)} /></Field>
                <Field id="su-cvc" label="Security code" error={show(kErr.cvc)}><input id="su-cvc" inputMode="numeric" className={input} value={cvc} autoComplete="cc-csc" onChange={(e) => setCvc(e.target.value)} /></Field>
              </div>
              {useTrial && <Callout>Your card is saved but not charged. Cancel from Billing before {fmtDay(quote.firstBill)} and nothing is charged.</Callout>}
              <label className="flex items-start gap-2 rounded-xl bg-orange-50 px-3.5 py-3 text-sm">
                <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>
                  {useTrial
                    ? `I understand ${formatCents(quote.periodTotalCents)} a ${perWord} is charged from ${fmtDay(quote.firstBill)} unless I cancel before then.`
                    : `I confirm this order: ${plan.plan_name}, ${formatCents(quote.dueTodayCents)} due now and ${formatCents(quote.periodTotalCents)} a ${perWord} from ${fmtDay(quote.firstBill)}.`}
                </span>
              </label>
              {touched && !ack && <span role="alert" className="text-xs text-red-600">Tick the box to confirm the order.</span>}
              {payErr && <Note bad>{payErr}</Note>}
              <Actions>
                <button type="button" className={ghost} onClick={back} disabled={paying}>Back</button>
                <button type="button" className={primary} onClick={pay} disabled={paying}>{paying ? 'Working...' : useTrial ? 'Start free trial' : 'Pay and activate'}</button>
              </Actions>
              <Callout>Simulated. Nothing is charged and no purchase is processed.</Callout>
              {!useTrial && <Callout><b>Terms.</b> {plan.plan_name} is a {cycle === 'YEARLY' ? 'yearly' : 'monthly'} subscription that renews automatically each {perWord}. You get your own seat; invite people after you log in, each one is a seat. Cancel from Billing before the renewal date.</Callout>}
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="text-2xl font-bold">Setting up {orgName}</h2>
              <ul className="flex flex-col gap-2 text-sm" aria-live="polite">
                {tasks.map((t, i) => (
                  <li key={t} className={i < ready ? 'text-gray-900' : 'text-gray-400'}>
                    {i < ready ? 'Done: ' : 'Working: '}{i === 3 && location ? `First location created (${location.name})` : t}
                  </li>
                ))}
              </ul>
              <Callout>Simulated: in production this runs in the background for a few seconds. Nothing more to do here.</Callout>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="text-2xl font-bold">Choose your first number</h2>
              <Field id="su-ac" label="Area code" error={numErr && touched ? numErr : undefined}>
                <input id="su-ac" inputMode="numeric" maxLength={3} className={`${input} max-w-[8rem]`} value={areaCode} onChange={(e) => { setAreaCode(e.target.value); setChosen(''); }} />
              </Field>
              <div role="radiogroup" aria-label="Available numbers" className="flex flex-col gap-2">
                {options.map((n) => (
                  <label key={n} className={`flex items-center gap-2 rounded-xl border p-3 text-sm cursor-pointer ${chosen === n ? 'border-primary bg-blue-50' : 'border-gray-200'}`}>
                    <input type="radio" name="su-num" checked={chosen === n} onChange={() => setChosen(n)} /> <b className="font-mono">{n}</b>
                  </label>
                ))}
              </div>
              <Callout>Simulated: no carrier is contacted and no number is reserved.</Callout>
              {touched && !chosen && <span role="alert" className="text-xs text-red-600">Choose a number to finish.</span>}
            </>
          )}

          {(step === 0 || step === 1 || step === 2 || step === 4 || step === 5) && (
            <Actions>
              {step > 0 && step !== 4 && <button type="button" className={ghost} onClick={back}>Back</button>}
              {step === 0 && <button type="button" className={`${primary} flex-1`} onClick={() => next(dErr)}>Continue</button>}
              {step === 1 && <button type="button" className={`${primary} flex-1`} onClick={() => next(cErr)}>Continue</button>}
              {step === 2 && <button type="button" className={`${primary} flex-1`} onClick={() => next(planErr)}>Continue to payment</button>}
              {step === 4 && <button type="button" className={`${primary} flex-1`} disabled={ready < tasks.length} onClick={() => setStep(5)}>Continue</button>}
              {step === 5 && <button type="button" className={`${primary} flex-1`} onClick={finish}>Finish setup</button>}
            </Actions>
          )}
        </div>
      </Card>
      {demo && <p className="mt-6 text-center text-xs text-gray-500">Preview mode ({PRODUCT_NAME[product]}): data stays in this browser.</p>}
    </Shell>
  );
};

export default SignUpSteps;
