/* Subscription: the organization's one subscription seen as plans and people.
   Prices are hidden unless the snapshot says this role may see them; an Agent
   sees only their own plan. */

import { useState } from 'react';
import { Check, Plus } from 'lucide-react';

import { formatCents, seatPrice } from '@/lib/licensing/rules';
import {
  ROLE_LABEL,
  addonLines,
  billOf,
  canBuy,
  cycleOf,
  featuresOf,
  fmtDay,
  fmtDayShort,
  liveSeats,
  mainPlan,
  personOf,
  planName,
  planOf,
  plansInUse,
  seatSummary,
  trialLine,
} from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';

import type { TabProps } from '../tab-props';
import { Card, Chip, Initials, Kpi, Note, SectionLabel, Table, Td } from '../parts/ui';

export const subTabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'plans', label: 'Plans' },
  { id: 'people', label: 'Who has which plan' },
  { id: 'addons', label: 'Add-ons' },
  { id: 'charges', label: 'Monthly charges' },
];

const SWATCH = ['bg-blue-400', 'bg-orange-400', 'bg-blue-700', 'bg-emerald-500', 'bg-purple-500', 'bg-pink-500', 'bg-teal-500', 'bg-yellow-500'];
const swatch = (i: number) => SWATCH[i % SWATCH.length];

const status = (p: TabProps) =>
  p.s.subscription?.trial ? <Chip tone="acc">Free trial</Chip> : p.s.org.state === 'active' ? <Chip tone="ok">Active</Chip> : <Chip tone="warn">{p.s.org.state === 'hold' ? 'On hold' : p.s.org.state === 'restricted' ? 'Restricted' : p.s.org.state === 'suspended' ? 'Suspended' : p.s.org.state === 'closed' ? 'Closed' : 'Trial'}</Chip>;

const per = (c: 'MONTHLY' | 'YEARLY') => (c === 'YEARLY' ? 'year' : 'month');

/* ------------------------------------------------------------ an agent's own */

const OwnOnly = (p: TabProps) => {
  const { s } = p;
  const mine = liveSeats(s).find((x) => x.personId === s.me.personId);
  const plan = planOf(s, mine?.planUuid);
  const sub = s.subscription;
  if (!mine || !plan) {
    return (
      <Card title="Your plan">
        <p className="text-sm text-gray-600">You do not hold a seat yet. Ask the Account Owner to give you one.</p>
      </Card>
    );
  }
  const held = mine.addonIds.map((id) => s.addonCatalogue.find((a) => a.id === id)?.name ?? id);
  return (
    <Card title="Your plan" right={status(p)}>
      <h3 className="text-xl font-bold text-gray-900">{plan.plan_name}</h3>
      <div className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <div className="text-gray-500">Your seat</div>
          <b>{mine.status === 'assigned' ? 'In use' : mine.status}</b>
        </div>
        <div>
          <div className="text-gray-500">Renews</div>
          <b>{sub ? fmtDay(sub.renewal) : 'No renewal date'}</b>
        </div>
        <div>
          <div className="text-gray-500">Your add-ons</div>
          <b>{held.length ? held.join(', ') : 'None'}</b>
        </div>
      </div>
      {mine.scheduled ? (
        <Note className="mt-3">
          Moves to {planName(s, mine.scheduled.toPlanUuid)} on {fmtDay(mine.scheduled.effective)}.
        </Note>
      ) : null}
      <SectionLabel>Included in your plan</SectionLabel>
      <ul className="mt-2 grid gap-x-8 gap-y-1.5 text-sm text-gray-700 md:grid-cols-2">
        {featuresOf(plan).map((f) => (
          <li key={f} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};

/* ---------------------------------------------------------------- overview */

const Overview = (p: TabProps) => {
  const { s } = p;
  const sub = s.subscription;
  if (!sub) {
    return (
      <Card title="Current subscription">
        <p className="text-sm text-gray-600">This organization has no subscription yet.</p>
      </Card>
    );
  }
  const cycle = cycleOf(s);
  const sm = seatSummary(s);
  const use = plansInUse(s);
  const main = mainPlan(s);
  const bill = billOf(s);
  const owner = canBuy(s);
  const money = s.showPrices;
  const trial = trialLine(s);
  const mainPrice = main ? seatPrice(main, cycle) : null;

  return (
    <Card title="Current subscription" right={status(p)}>
      {trial ? <Note className="mb-4">{trial}</Note> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Main plan" value={<span title={main?.plan_name}>{main?.plan_name ?? '—'}</span>} sub={money && mainPrice ? `your own plan · ${formatCents(mainPrice.perMonthCents)}` : 'your own plan'} />
        <Kpi label="Seats in use" value={`${sm.used} of ${sm.total}`} sub={`${sm.available} free · ${sm.pending} pending`} />
        <Kpi label="Plans in use" value={use.length} sub={use[0] ? `${use[0].plan.plan_name}${use.length > 1 ? ` +${use.length - 1}` : ''}` : ''} />
        {money ? <Kpi label={`${cycle === 'YEARLY' ? 'Yearly' : 'Monthly'} total`} value={formatCents(bill.totalCents)} sub="tax included" /> : null}
        {money ? <Kpi label="Wallet" value={formatCents(s.wallet.balanceCents)} sub={`auto top-up ${s.wallet.autoTopUp.on ? 'on' : 'off'}`} /> : null}
        <Kpi label="Renews" value={fmtDay(sub.renewal)} sub={cycle === 'YEARLY' ? 'Annual' : 'Monthly'} />
      </div>

      <div className="mt-5">
        <SectionLabel>Seats by plan</SectionLabel>
        <div className="flex h-3 overflow-hidden rounded-full bg-gray-100" role="img" aria-label="Seats by plan">
          {use.map((u, i) => (
            <i key={u.plan.uuid} className={swatch(i)} style={{ width: `${(u.seats.length / Math.max(1, sm.total)) * 100}%` }} title={`${u.plan.plan_name}: ${u.seats.length}`} />
          ))}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
          {use.map((u, i) => (
            <li key={u.plan.uuid} className="flex items-center gap-1.5">
              <span className={`inline-block size-2.5 rounded-sm ${swatch(i)}`} />
              <b className="text-gray-900">{u.plan.plan_name}</b> {u.seats.length} seat{u.seats.length === 1 ? '' : 's'} · {u.assigned + u.invited} used · {u.free} free
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5">
        <SectionLabel>Licences by tier</SectionLabel>
        <Table head={['Tier', 'Licensed users', 'Unassigned seats', 'Seats', ...(money ? ['Price', `${cycle === 'YEARLY' ? 'Yearly' : 'Monthly'} cost`] : [])]}>
          {use.map((u, i) => {
            const price = seatPrice(u.plan, cycle);
            return (
              <tr key={u.plan.uuid}>
                <Td>
                  <span className={`mr-2 inline-block size-2.5 rounded-sm ${swatch(i)}`} />
                  <b>{u.plan.plan_name}</b>
                  {u.plan.uuid === main?.uuid ? <span className="text-xs text-gray-500"> (your plan)</span> : null}
                </Td>
                <Td>
                  {u.assigned + u.invited}
                  {u.invited ? <span className="text-xs text-gray-500"> ({u.invited} invited)</span> : null}
                </Td>
                <Td>{u.free}</Td>
                <Td>{u.seats.length}</Td>
                {money ? <Td>{price ? `${formatCents(price.periodCents)}/user/${cycle === 'YEARLY' ? 'yr' : 'mo'}` : 'Quote'}</Td> : null}
                {money ? <Td>{price ? formatCents(price.periodCents * u.seats.length) : '—'}</Td> : null}
              </tr>
            );
          })}
          <tr className="font-bold">
            <Td>Total</Td>
            <Td>{sm.used}</Td>
            <Td>{sm.available}</Td>
            <Td>{sm.total}</Td>
            {money ? <Td /> : null}
            {money ? <Td>{formatCents(bill.lines.filter((l) => l.kind === 'plan').reduce((n, l) => n + l.amountCents, 0))}</Td> : null}
          </tr>
        </Table>
        {money ? <p className="mt-2 text-xs text-gray-500">Seats per plan × price = the {per(cycle)}ly figure before tax and add-ons. Unassigned seats are billed too. Every location shares this one billing account; moving a person between locations never adds a charge.</p> : null}
      </div>

      <div className="mt-5">
        <SectionLabel>Details</SectionLabel>
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-1 text-sm">
          {[
            ['Subscription ID', sub.id],
            ['Started', fmtDay(s.org.createdAt.slice(0, 10))],
            ['Renews', fmtDay(sub.renewal)],
            ['Billing frequency', cycle === 'YEARLY' ? 'Annual' : 'Monthly'],
            ['Organization seats', `${sm.total} (your seat + ${sm.others} for others) · ${sm.used} used · ${sm.available} free`],
            ...(money && s.payments[0] ? [['Last payment', `${s.payments[0].id} · ${formatCents(s.payments[0].amountCents)} · ${s.payments[0].status === 'paid' ? 'Paid (simulated)' : s.payments[0].status}`]] : []),
          ].map(([k, v], i) => (
            <div key={k} className={`flex justify-between gap-4 py-2 ${i ? 'border-t border-gray-200' : ''}`}>
              <span className="text-gray-600">{k}</span>
              <b className="text-right">{v}</b>
            </div>
          ))}
          {money ? (
            <div className="flex justify-between gap-4 border-t border-gray-200 py-2">
              <span className="text-gray-600">Wallet</span>
              <span className="text-right">
                <b>{formatCents(s.wallet.balanceCents)}</b> · pays for seats when you invite people{' '}
                <button type="button" className="text-primary underline" onClick={() => p.go('billing-orders', 'wallet')}>
                  Open wallet
                </button>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {owner ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="primary" onClick={() => p.go('my-plans', 'change-plan')}>
            Change my plan
          </Button>
          <Button type="button" variant="outline" onClick={() => p.openDialog({ type: 'buy-seats' })}>
            Buy another plan
          </Button>
          <Button type="button" variant="outline" onClick={() => p.openDialog({ type: 'buy-seats' })}>
            Buy seats
          </Button>
          <Button type="button" variant="outline" onClick={() => p.openDialog({ type: 'invite' })}>
            Invite people
          </Button>
        </div>
      ) : null}
    </Card>
  );
};

/* ------------------------------------------------------------------ plans */

const Plans = (p: TabProps) => {
  const { s } = p;
  const cycle = cycleOf(s);
  const main = mainPlan(s);
  const owner = canBuy(s);
  /* The main plan first, then the others in the order they are held. */
  const use = plansInUse(s)
    .map((u, i) => ({ u, i }))
    .sort((x, y) => Number(y.u.plan.uuid === main?.uuid) - Number(x.u.plan.uuid === main?.uuid) || x.i - y.i);
  return (
    <Card
      title="Plans in this subscription"
      right={
        owner ? (
          <Button type="button" variant="primary" size="sm" onClick={() => p.openDialog({ type: 'buy-seats' })}>
            <Plus className="size-4" /> Buy another plan
          </Button>
        ) : null
      }
    >
      {use.length === 0 ? <p className="text-sm text-gray-600">No seats are held yet.</p> : null}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {use.map(({ u, i }) => {
          const price = seatPrice(u.plan, cycle);
          const isMain = u.plan.uuid === main?.uuid;
          const inUse = u.assigned + u.invited;
          const pct = Math.round((inUse / Math.max(1, u.seats.length)) * 100);
          const others = price ? price.periodCents * Math.max(0, u.seats.length - 1) : 0;
          return (
            <article key={u.plan.uuid} data-plan={u.plan.uuid} className={`flex flex-col rounded-xl border p-4 ${isMain ? 'border-2 border-primary' : 'border-gray-200'}`}>
              <div className="flex items-start justify-between gap-2">
                <h4 className="flex items-start gap-2 text-sm font-bold leading-snug text-gray-900">
                  <span className={`mt-1 inline-block size-2.5 shrink-0 rounded-sm ${swatch(i)}`} />
                  {u.plan.plan_name}
                </h4>
                <Chip tone={isMain ? 'acc' : 'mute'}>{isMain ? 'Main plan' : 'Additional'}</Chip>
              </div>
              {s.showPrices ? (
                <div className="mt-3">
                  <div className="text-2xl font-extrabold text-gray-900">{price ? formatCents(price.periodCents) : 'Quote'}</div>
                  <div className="text-xs text-gray-500">per seat / {per(cycle)}</div>
                </div>
              ) : null}
              <div className="mt-3 flex items-baseline justify-between gap-2 text-xs text-gray-600">
                <span>
                  <b className="text-gray-900">{inUse}</b> of {u.seats.length} in use
                </span>
                <span>
                  {u.free} free{u.invited ? ` · ${u.invited} pending` : ''}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${inUse} of ${u.seats.length} seats in use`}>
                <i className="block h-full bg-emerald-600" style={{ width: `${pct}%` }} />
              </div>
              {s.showPrices && price ? (
                <div className="mt-3 border-t border-gray-100 pt-3 text-sm">
                  <div className="flex items-baseline justify-between">
                    <span className="text-gray-600">Per {per(cycle)}</span>
                    <b className="text-base">{formatCents(price.periodCents * u.seats.length)}</b>
                  </div>
                  {isMain ? (
                    <div className="mt-1 text-xs text-gray-600">
                      {formatCents(price.periodCents)} your seat + {formatCents(others)} others
                    </div>
                  ) : null}
                </div>
              ) : null}
              <ul className="mt-3 space-y-1 text-xs text-gray-600">
                {featuresOf(u.plan)
                  .slice(0, 3)
                  .map((f) => (
                    <li key={f} className="flex gap-1.5">
                      <span aria-hidden>•</span>
                      <span>{f}</span>
                    </li>
                  ))}
              </ul>
              <div className="mt-auto flex items-center gap-3 pt-4">
                {owner ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => p.openDialog({ type: 'buy-seats', planUuid: u.plan.uuid })}>
                    Buy more
                  </Button>
                ) : null}
                <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => p.setSub('people')}>
                  See people
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-gray-500">
        One subscription, one bill, priced per seat. Your own plan is the main plan; you can buy any plan, in any product line, for anyone else. Change a person’s plan with <b>Change plan</b> in Who has which plan.
      </p>
    </Card>
  );
};

/* ----------------------------------------------------------------- people */

const People = (p: TabProps) => {
  const { s } = p;
  const [filter, setFilter] = useState('');
  const main = mainPlan(s);
  const use = plansInUse(s);
  const may = s.me.role !== 'agent';
  const rows = liveSeats(s)
    .filter((x) => x.personId || x.invitedEmail)
    .filter((x) => !filter || x.planUuid === filter);
  const nPeople = rows.filter((x) => x.status === 'assigned' || x.status === 'suspended').length;
  const nPending = rows.filter((x) => x.status === 'invited').length;

  return (
    <Card
      title="Who has which plan"
      right={
        <>
          <span className="text-xs text-gray-500">
            {nPeople + nPending} people · {nPending} pending
          </span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by plan" className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm">
            <option value="">All plans</option>
            {use.map((u) => (
              <option key={u.plan.uuid} value={u.plan.uuid}>
                {u.plan.plan_name}
              </option>
            ))}
          </select>
        </>
      }
    >
      <Table head={['Person', 'Plan', 'Role', 'Where', 'Status', 'Since', 'Add-ons', '']}>
        {rows.map((x) => {
          const person = personOf(s, x.personId);
          const name = person?.name ?? x.invitedEmail ?? 'Invited';
          const loc = s.locations.find((l) => l.id === person?.locationId)?.name;
          const grp = s.groups.find((g) => g.id === person?.groupId)?.name;
          const isOwner = person?.id === s.org.ownerPersonId;
          const addons = x.addonIds.map((id) => s.addonCatalogue.find((a) => a.id === id)?.name ?? id);
          return (
            <tr key={x.id}>
              <Td className="min-w-[120px]">
                <div className="flex items-center gap-2.5">
                  <Initials name={name} />
                  <div className="min-w-0">
                    <b className="block truncate text-gray-900">{name}</b>
                    <span className="block max-w-[100px] truncate text-xs text-gray-500">{person?.email ?? x.invitedEmail}</span>
                  </div>
                </div>
              </Td>
              <Td>
                <b>{planName(s, x.planUuid)}</b>
                {x.planUuid !== main?.uuid ? (
                  <div className="mt-1">
                    <Chip tone="acc">Additional</Chip>
                  </div>
                ) : null}
                {x.scheduled ? (
                  <div className="mt-1">
                    <Chip tone="warn">
                      Moves to {planName(s, x.scheduled.toPlanUuid)} on {fmtDayShort(x.scheduled.effective)}
                    </Chip>
                  </div>
                ) : null}
              </Td>
              <Td>{person ? <Chip>{ROLE_LABEL[person.role]}</Chip> : <Chip>Invited</Chip>}</Td>
              <Td className="text-xs text-gray-600">{[loc, grp].filter(Boolean).join(' · ') || '—'}</Td>
              <Td>
                <div className="flex flex-col items-start gap-1">
                  {x.status === 'invited' ? (
                    <>
                      <Chip tone="warn">Invited</Chip>
                      <Chip tone="warn">Pending</Chip>
                    </>
                  ) : x.status === 'suspended' ? (
                    <Chip tone="bad">Suspended</Chip>
                  ) : (
                    <>
                      <Chip tone="ok">Seat in use</Chip>
                      <Chip tone="ok">Active</Chip>
                    </>
                  )}
                </div>
              </Td>
              <Td className="whitespace-nowrap text-gray-600">{fmtDay((x.assignedAt ?? x.boughtAt).slice(0, 10))}</Td>
              <Td className="text-xs text-gray-600">{addons.length ? addons.join(', ') : 'None'}</Td>
              <Td className="text-right">
                {may && !isOwner ? (
                  <Button type="button" size="sm" variant="outline" className="whitespace-nowrap" onClick={() => p.openDialog({ type: 'change-person-plan', seatId: x.id })}>
                    Change plan
                  </Button>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </Table>
      {rows.length === 0 ? <p className="mt-3 text-sm text-gray-600">Nobody holds a seat on this plan.</p> : null}
    </Card>
  );
};

/* ----------------------------------------------------------------- add-ons */

const Addons = (p: TabProps) => {
  const { s } = p;
  const money = s.showPrices;
  return (
    <Card title="Add-ons" right={<button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => p.go('add-ons')}>All add-ons</button>}>
      {s.heldAddons.length ? (
        <Table head={['Add-on', 'Status', 'Quantity', 'Assigned', ...(money ? ['Price', 'Per month'] : []), 'Who']}>
          {s.heldAddons.map((h) => {
            const row = s.addonCatalogue.find((a) => a.id === h.addonId);
            const who = h.assignedPersonIds.map((id) => personOf(s, id)?.name).filter(Boolean) as string[];
            return (
              <tr key={h.addonId}>
                <Td>
                  <b className="block">{row?.name ?? h.addonId}</b>
                  {row?.description ? <span className="block max-w-[260px] text-xs text-gray-500">{row.description}</span> : null}
                </Td>
                <Td>
                  <Chip tone="ok">Active</Chip>
                </Td>
                <Td>{h.qty}</Td>
                <Td>{h.assignedPersonIds.length}</Td>
                {money ? <Td className="whitespace-nowrap">{row?.priceCents != null ? formatCents(row.priceCents) : 'Contact sales'}</Td> : null}
                {money ? <Td className="whitespace-nowrap">{row?.priceCents != null ? formatCents(row.priceCents * h.qty) : 'Contact sales'}</Td> : null}
                <Td>
                  <span className="text-gray-700">{who.slice(0, 3).join(', ')}{who.length > 3 ? ` +${who.length - 3}` : ''}</span>{' '}
                  <button type="button" className="font-semibold text-primary hover:underline" onClick={() => p.openDialog({ type: 'see-people', addonId: h.addonId })}>
                    See people
                  </button>
                </Td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <p className="text-sm text-gray-600">No add-ons are held yet.</p>
      )}
    </Card>
  );
};

/* ---------------------------------------------------------------- charges */

const Charges = (p: TabProps) => {
  const { s } = p;
  const cycle = cycleOf(s);
  if (!s.showPrices) {
    return (
      <Card title="Charges">
        <Note>Prices are shown to the Account Owner. Ask them what the next bill adds up to.</Note>
      </Card>
    );
  }
  const bill = billOf(s);
  const hasAddonPrice = addonLines(s).length;
  const mainName = mainPlan(s)?.plan_name;
  const rows: { key: string; label: string; amount: string; strong?: boolean }[] = [];
  /* The owner's own seat first, then the seats for others by plan, then add-ons. */
  const planLines = bill.lines.filter((l) => l.kind === 'plan');
  const mainLine = planLines.find((l) => l.label === mainName);
  if (mainLine) rows.push({ key: 'own', label: `Your seat (${mainLine.label})`, amount: formatCents(mainLine.unitCents) });
  for (const l of planLines) {
    const qty = l === mainLine ? l.qty - 1 : l.qty;
    if (qty > 0) rows.push({ key: l.label, label: `${qty} × ${l.label} seat${qty === 1 ? '' : 's'} for others`, amount: formatCents(l.unitCents * qty) });
  }
  for (const l of bill.lines.filter((x) => x.kind === 'addon')) rows.push({ key: `a-${l.label}`, label: `${l.label} × ${l.qty}`, amount: formatCents(l.amountCents) });
  rows.push({ key: 'sub', label: 'Subtotal', amount: formatCents(bill.subtotalCents) });
  rows.push({ key: 'tax', label: `Tax at ${Math.round(s.org.taxRate * 1000) / 10}%`, amount: formatCents(bill.taxCents) });
  rows.push({ key: 'tot', label: `Total per ${cycle === 'YEARLY' ? 'year' : 'month'}`, amount: formatCents(bill.totalCents), strong: true });
  rows.push({ key: 'next', label: 'Next charge', amount: s.subscription ? fmtDay(s.subscription.renewal) : 'None scheduled' });
  return (
    <Card title={`${cycle === 'YEARLY' ? 'Yearly' : 'Monthly'} charges`} right={<span className="text-xs text-gray-500">Estimate, simulated</span>}>
      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-1 text-sm" role="table" aria-label="Charges">
        {rows.map((r, i) => (
          <div role="row" key={r.key} className={`flex justify-between gap-4 py-2 ${i ? 'border-t border-gray-200' : ''} ${r.strong ? 'font-bold text-gray-900' : 'text-gray-700'}`}>
            <span role="cell">{r.label}</span>
            <span role="cell" className="font-mono">{r.amount}</span>
          </div>
        ))}
      </div>
      {bill.unpriced.length ? <Note tone="warn" className="mt-3">{bill.unpriced.length} seat{bill.unpriced.length === 1 ? ' has' : 's have'} a plan with no price and {bill.unpriced.length === 1 ? 'is' : 'are'} not in this total. Ask support to check the plan.</Note> : null}
      <p className="mt-3 text-xs text-gray-500">
        Changes scheduled for the renewal apply first, then the renewal is charged.{hasAddonPrice ? ' Add-ons are billed with the seats.' : ''} Invoices and payments are in{' '}
        <button type="button" className="font-semibold text-primary hover:underline" onClick={() => p.go('billing-orders', 'invoices')}>
          Billing &amp; Orders
        </button>
        .
      </p>
    </Card>
  );
};

const Subscription = (p: TabProps) => {
  if (p.s.me.role === 'agent') return <OwnOnly {...p} />;
  const sub = p.sub && subTabs.some((t) => t.id === p.sub) ? p.sub : 'overview';
  if (sub === 'plans') return <Plans {...p} />;
  if (sub === 'people') return <People {...p} />;
  if (sub === 'addons') return <Addons {...p} />;
  if (sub === 'charges') return <Charges {...p} />;
  return <Overview {...p} />;
};

export default Subscription;
