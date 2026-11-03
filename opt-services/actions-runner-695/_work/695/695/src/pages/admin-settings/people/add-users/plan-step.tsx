/* Add people, step 2: the plan each person gets. Every person uses one seat of
   the plan chosen for them; a free seat of that plan is used first and the rest
   are bought on the review step. One plan for everyone, or a plan per person.
   Everything shown comes from the Licensing snapshot (plans, prices, free
   seats), so it cannot disagree with Billing. */

import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import { formatCents, isSalesLed, isSelfServe, quoteSeats } from '@/lib/licensing/rules';
import type { LicensingSnapshot } from '@/lib/licensing/types';
import { canBuy, cycleOf, freeSeatsOf, planOf, policyOf } from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';
import { PlanPicker } from '../../licensing/parts/plan-picker';
import { Chip, Note, PillTabs } from '../../licensing/parts/ui';
import { PlanDetailsDialog } from '../../licensing/parts/plan-details-dialog';

export interface PlanPerson {
  name: string;
  email: string;
}

/* The plan shown first: the company's main plan when it can be bought on a
   screen, else the plan of a free seat, else nothing (the person must choose). */
export const defaultPlanFor = (s: LicensingSnapshot): string => {
  const cycle = cycleOf(s);
  const main = planOf(s, s.subscription?.mainPlanUuid);
  if (main && isSelfServe(main, cycle)) return main.uuid;
  const free = s.seats.find((x) => x.status === 'unassigned' && x.planUuid);
  return free?.planUuid ?? '';
};

/* How many seats of each plan this set of choices needs, how many are free, and
   what buying the rest costs. */
export const seatNeeds = (s: LicensingSnapshot, picks: string[]) => {
  const cycle = cycleOf(s);
  const sub = s.subscription;
  const byPlan = new Map<string, number>();
  for (const u of picks) if (u) byPlan.set(u, (byPlan.get(u) ?? 0) + 1);
  const rows = Array.from(byPlan, ([uuid, count]) => {
    const plan = planOf(s, uuid);
    const free = freeSeatsOf(s, uuid);
    const toBuy = Math.max(0, count - free);
    const quote = plan && sub && toBuy > 0 ? quoteSeats(plan, toBuy, cycle, s.today, sub.renewal, policyOf(s)) : null;
    return { uuid, plan, count, free, used: Math.min(count, free), toBuy, quote };
  });
  const totalCents = rows.reduce((n, r) => n + (r.quote?.charge.totalCents ?? 0), 0);
  const perPeriodCents = rows.reduce((n, r) => n + (r.quote?.perPeriodCents ?? 0), 0);
  const toBuy = rows.reduce((n, r) => n + r.toBuy, 0);
  return { rows, totalCents, perPeriodCents, toBuy, usedFree: rows.reduce((n, r) => n + r.used, 0) };
};

/* Why this plan cannot be taken by this many people, or null. */
export const planProblem = (s: LicensingSnapshot, uuid: string, count: number): string | null => {
  const plan = planOf(s, uuid);
  if (!plan) return 'Choose a plan.';
  if (isSalesLed(plan)) return `${plan.plan_name} is sold through Sales and cannot be chosen here.`;
  const free = freeSeatsOf(s, uuid);
  if (count > free) {
    if (!canBuy(s)) return `Only ${free} free ${plan.plan_name} seat${free === 1 ? '' : 's'} for ${count}. Only the Account Owner can buy more.`;
    if (!isSelfServe(plan, cycleOf(s))) return `${plan.plan_name} has no price on a screen, so no seat can be bought. Only ${free} free.`;
  }
  return null;
};

const PlanStep = ({ s, people, picks, setPicks, onSales }: { s: LicensingSnapshot; people: PlanPerson[]; picks: string[]; setPicks: (p: string[]) => void; onSales: (uuid: string) => void }) => {
  const cycle = cycleOf(s);
  const [mode, setMode] = useState<'same' | 'each'>(people.length > 1 && new Set(picks).size > 1 ? 'each' : 'same');
  const [who, setWho] = useState('0');
  /* "Know more": the plan's details open in a pop-up, so nothing typed is lost. */
  const [details, setDetails] = useState<string | null>(null);
  const needs = useMemo(() => seatNeeds(s, picks), [s, picks]);
  const may = canBuy(s);

  const setAll = (uuid: string) => setPicks(people.map(() => uuid));
  const setOne = (i: number, uuid: string) => setPicks(people.map((_, k) => (k === i ? uuid : picks[k] ?? '')));
  const current = picks[Number(who)] ?? '';
  const label = (p: PlanPerson, i: number) => `${i + 1} · ${p.name || p.email || `Person ${i + 1}`}`.slice(0, 28);

  return (
    <div className="space-y-4 p-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Choose a plan{people.length > 1 ? ' for each person' : ''}</h3>
          <p className="mt-0.5 text-sm text-gray-600">
            Every person uses one seat on the plan you pick. Free seats are used first; any others are bought on the last step{may ? '' : ', by the Account Owner'}.
          </p>
        </div>
        <a href="/pricing" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          Compare all plans in detail <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>

      {people.length > 1 ? (
        <div role="radiogroup" aria-label="How to choose" className="inline-flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-medium">
          {([['same', 'Same plan for everyone'], ['each', 'A plan for each person']] as const).map(([k, text]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              className={`rounded-md px-3 py-1.5 ${mode === k ? 'bg-white text-primary shadow-xs' : 'text-gray-600'}`}
              onClick={() => {
                setMode(k);
                if (k === 'same') setAll(picks[0] || defaultPlanFor(s));
              }}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}

      {mode === 'each' && people.length > 1 ? (
        <div className="space-y-2">
          <PillTabs label="Person" items={people.map((p, i) => ({ id: String(i), label: label(p, i) }))} value={who} onChange={setWho} dot={null} />
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <span>
              Plan for <b>{people[Number(who)]?.name || people[Number(who)]?.email}</b>: {planOf(s, current)?.plan_name ?? 'not chosen yet'}
            </span>
            {current ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setAll(current)}>
                Use this plan for everyone
              </Button>
            ) : null}
          </div>
          <PlanPicker s={s} cycle={cycle} value={current || null} onChange={(u) => setOne(Number(who), u)} onSales={onSales} showFree markUuid={s.subscription?.mainPlanUuid} onKnowMore={setDetails} name={`add-plan-${who}`} />
        </div>
      ) : (
        <PlanPicker s={s} cycle={cycle} value={picks[0] || null} onChange={setAll} onSales={onSales} showFree markUuid={s.subscription?.mainPlanUuid} onKnowMore={setDetails} name="add-plan-all" />
      )}

      <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Seats this uses</div>
        {needs.rows.length ? (
          <ul className="space-y-1">
            {needs.rows.map((r) => (
              <li key={r.uuid} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b>{r.plan?.plan_name ?? 'Plan'}</b> × {r.count}
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {r.used ? <Chip tone="ok">{r.used} free seat{r.used === 1 ? '' : 's'} used</Chip> : null}
                  {r.toBuy ? <Chip tone="acc">{r.toBuy} to buy{s.showPrices && r.quote ? ` · ${formatCents(r.quote.charge.totalCents)} today` : ''}</Chip> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-gray-600">Pick a plan above to see the seats it uses.</span>
        )}
      </div>
      <PlanDetailsDialog
        plan={planOf(s, details)}
        cycle={cycle}
        showPrices={s.showPrices}
        open={details !== null}
        onClose={() => setDetails(null)}
        onChoose={(uuid) => (mode === 'each' && people.length > 1 ? setOne(Number(who), uuid) : setAll(uuid))}
      />
      {needs.rows.map((r) => {
        const why = planProblem(s, r.uuid, r.count);
        return why ? (
          <Note key={r.uuid} tone="bad">
            {why}
          </Note>
        ) : null;
      })}
    </div>
  );
};

export default PlanStep;
