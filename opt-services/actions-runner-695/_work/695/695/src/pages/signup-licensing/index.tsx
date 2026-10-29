/* /sign-up/licensing: the six-step Licensing sign-up. Public. A separate flow
   beside the live /sign-up, which it never touches. Available in a development
   build, or in production only when VITE_LICENSING_ENABLED=1.

   Without ?planId= it shows the public Pricing view; a plan button sends the
   visitor here with ?planId= (and &isTrial=true) and the steps begin.

   Which steps: a production build ALWAYS draws live.tsx, which creates the
   real account through the existing sign-up endpoints. The preview steps
   (steps.tsx, in-memory driver, simulated code/card/numbers) exist only in a
   dev or preview build: the import below is behind a build-time constant, so
   a production bundle does not contain them. */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useGetPlans } from '@/hooks/common';
import { loadDriver, usesDemoDriver, type Driver } from '@/pages/admin-settings/licensing/driver';
import PlanCards from '@/pages/pricing/plan-cards';
import '@/pages/pricing/pricing.css';
import { initialProduct, orderPlans, publicTabSlug, visibleProducts, TALK_TO_SALES_PATH, type Cycle, type PricingPlan, type ProductLine } from '@/lib/pricing-cards';
import { signupEnabled } from '@/lib/licensing/signup';
import type { LicensingSettings } from '@/lib/licensing/types';
import LiveSignUpSteps from './live';

const PreviewSteps = import.meta.env.MODE !== 'production' ? lazy(() => import('./steps')) : null;

export const SIGNUP_PATH = '/sign-up/licensing';

interface Source {
  plans: PricingPlan[];
  settings: Pick<LicensingSettings, 'trialPlanUuids' | 'trialDays'>;
  today: string;
}

const SignUpLicensing = () => {
  const enabled = usesDemoDriver() || signupEnabled(import.meta.env);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [demoPlans, setDemoPlans] = useState<Source | null>(null);
  const [cycle, setCycle] = useState<Cycle>('MONTHLY');
  /* The preview driver carries its own plans; do not ask the live server for them. */
  const live = useGetPlans(!usesDemoDriver());

  useEffect(() => {
    /* The real sign-up needs no driver: it talks to the sign-up endpoints. */
    if (!enabled || !usesDemoDriver()) return;
    let alive = true;
    loadDriver().then(async (d) => {
      if (!alive) return;
      setDriver(d);
      if (d.demo) {
        const s = await d.api.load();
        if (alive) setDemoPlans({ plans: s.plans, settings: s.settings, today: s.today });
      }
    });
    return () => {
      alive = false;
    };
  }, [enabled]);

  const source: Source | null = useMemo(() => {
    if (demoPlans) return demoPlans;
    const list = (live.data as PricingPlan[] | undefined) || [];
    if (!list.length) return null;
    return {
      plans: list,
      /* Production: a trial may start on every plan whose record has a trial period. */
      settings: { trialPlanUuids: list.filter((p) => Number(p.trial_period) > 0).map((p) => p.uuid), trialDays: 14 },
      today: new Date().toISOString().slice(0, 10),
    };
  }, [demoPlans, live.data]);

  if (!enabled) return <Navigate to="/pricing" replace />;

  const plans = orderPlans(source?.plans ?? []);
  const planId = params.get('planId');
  const starting = Boolean(planId) && planId !== 'custom';

  const stepProps = {
    plans,
    today: source?.today ?? '',
    initialPlanUuid: planId ?? '',
    initialTrial: params.get('isTrial') === 'true',
    initialCycle: cycle,
    onExit: () => setParams({}, { replace: true }),
  };
  if (starting && source && PreviewSteps && driver?.demo) {
    return (
      <Suspense fallback={null}>
        <PreviewSteps api={driver.api} demo settings={source.settings} {...stepProps} />
      </Suspense>
    );
  }
  if (starting && source && !usesDemoDriver()) {
    return <LiveSignUpSteps settings={source.settings} {...stepProps} />;
  }

  const product = initialProduct(params.get('product'), null, plans);
  const openProduct = (next: ProductLine) => {
    const merged = new URLSearchParams(params);
    merged.set('product', publicTabSlug(next));
    setParams(merged);
  };
  return (
    <div className="w-full bg-white pricing-page">
      <div className="mx-auto w-full px-8 py-6 flex items-center justify-between">
        <a className="text-sm font-semibold cursor-pointer" onClick={() => navigate('/')}>
          Log in
        </a>
        <a className="text-sm font-semibold cursor-pointer" onClick={() => navigate(TALK_TO_SALES_PATH)}>
          Talk to sales
        </a>
      </div>
      <div className="mx-auto max-w-[1200px] px-4 pb-16">
        <PlanCards
          plans={plans}
          isLoading={!source}
          cycle={cycle}
          onCycle={setCycle}
          product={product}
          products={visibleProducts(plans)}
          onProduct={openProduct}
          signupBase={SIGNUP_PATH}
          onCompare={() => navigate('/pricing')}
        />
      </div>
    </div>
  );
};

export default SignUpLicensing;
