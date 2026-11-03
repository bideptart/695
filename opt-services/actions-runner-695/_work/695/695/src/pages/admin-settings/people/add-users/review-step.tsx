/* Add people, last step before the invitations go out: who gets which plan, what
   is free and what is bought, and how it is paid. Nothing is charged until the
   button at the bottom is pressed. */

import { formatCents } from '@/lib/licensing/rules';
import type { ActionResult, LicensingApi, LicensingSnapshot } from '@/lib/licensing/types';
import { cycleOf, fmtDay, payState, planOf, ROLE_LABEL } from '@/lib/licensing/view';
import { PayBox, type ResumeNote } from '../../licensing/parts/pay-box';
import type { PayWith } from '@/lib/licensing/pay-with';
import { Chip, Note } from '../../licensing/parts/ui';
import { seatNeeds, planProblem, type PlanPerson } from './plan-step';

export interface ReviewPerson extends PlanPerson {
  role: string;
}

export const reviewBlocked = (s: LicensingSnapshot, picks: string[], payWith?: PayWith): string | null => {
  const needs = seatNeeds(s, picks);
  for (const r of needs.rows) {
    const why = planProblem(s, r.uuid, r.count);
    if (why) return why;
  }
  if (picks.some((p) => !p)) return 'Choose a plan for everyone.';
  if (needs.totalCents > 0 && payState(s, 'seat', needs.totalCents, payWith).blocked) return 'The wallet does not have enough credit for the seats. Add credits, or pay by card, to go on.';
  return null;
};

const ReviewStep = ({ s, api, apply, people, picks, payWith, onPayWith, cardId, onCardId, resume }: { s: LicensingSnapshot; api: LicensingApi; apply: (r: ActionResult) => void; people: ReviewPerson[]; picks: string[]; payWith: PayWith; onPayWith: (v: PayWith) => void; cardId: string | null; onCardId: (id: string) => void; resume: () => ResumeNote | null }) => {
  const needs = seatNeeds(s, picks);
  const cycle = cycleOf(s);
  const renewal = s.subscription?.renewal;
  const money = s.showPrices;
  /* Which of a plan's people take the free seats: the first ones. */
  const taken = new Map<string, number>();
  const rowFor = (i: number) => {
    const uuid = picks[i];
    const n = taken.get(uuid) ?? 0;
    taken.set(uuid, n + 1);
    const free = needs.rows.find((r) => r.uuid === uuid)?.free ?? 0;
    return { plan: planOf(s, uuid), free: n < free };
  };
  const why = reviewBlocked(s, picks, payWith);

  return (
    <div className="space-y-4 p-1">
      <div>
        <h3 className="text-base font-semibold text-gray-900">Review and add</h3>
        <p className="mt-0.5 text-sm text-gray-600">
          {people.length === 1 ? 'This person is' : `These ${people.length} people are`} created now and sent an invitation e-mail. They can sign in once they accept it.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2">Person</th>
              <th className="px-3 py-2">Role</th>
              <th className="px-3 py-2">Plan</th>
              <th className="px-3 py-2">Seat</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p, i) => {
              const r = rowFor(i);
              return (
                <tr key={`${p.email}-${i}`} className="border-t border-gray-100">
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-900">{p.name || p.email}</div>
                    <div className="text-xs text-gray-500">{p.email}</div>
                  </td>
                  <td className="px-3 py-2">{ROLE_LABEL[p.role] ?? p.role}</td>
                  <td className="px-3 py-2 font-medium">{r.plan?.plan_name ?? '—'}</td>
                  <td className="px-3 py-2">{r.free ? <Chip tone="ok">Free seat</Chip> : <Chip tone="acc">Bought now</Chip>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <dl className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
        <div className="flex justify-between gap-3 py-1">
          <dt className="text-gray-600">Free seats used</dt>
          <dd className="font-semibold">{needs.usedFree}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-gray-200 py-1">
          <dt className="text-gray-600">Seats bought now</dt>
          <dd className="font-semibold">{needs.toBuy}</dd>
        </div>
        {money && needs.toBuy > 0 ? (
          <>
            <div className="flex justify-between gap-3 border-t border-gray-200 py-1">
              <dt className="text-gray-600">Charged today (prorated to {fmtDay(renewal)})</dt>
              <dd className="font-semibold">{formatCents(needs.totalCents)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-gray-200 py-1">
              <dt className="text-gray-600">Added to each {cycle === 'YEARLY' ? 'yearly' : 'monthly'} bill from then</dt>
              <dd className="font-semibold">+{formatCents(needs.perPeriodCents)}</dd>
            </div>
          </>
        ) : null}
      </dl>

      {money && needs.totalCents > 0 ? <PayBox s={s} api={api} apply={apply} kind="seat" totalCents={needs.totalCents} what="prorated" payWith={payWith} onPayWith={onPayWith} cardId={cardId} onCardId={onCardId} resume={resume} /> : <Note>Nothing is charged: every person takes a free seat.</Note>}
      {why ? <Note tone="warn">{why}</Note> : null}
    </div>
  );
};

export default ReviewStep;
