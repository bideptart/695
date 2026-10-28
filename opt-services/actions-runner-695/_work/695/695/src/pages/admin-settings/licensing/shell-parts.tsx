/* The parts of the Licensing frame: header, summary card, state banners, the
   "get started" state and the left menu. Presentation only. */

import type { ReactNode } from 'react';
import { BookOpen, ChevronRight, CreditCard, FileText, Info, Layers, ListChecks, MapPin, PieChart, PlayCircle, Tag, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LicensingSnapshot } from '@/lib/licensing/types';
import { ROLE_LABEL, fmtDay, mainPlan, personOf, plansInUse, seatSummary, trialLine } from '@/lib/licensing/view';
import { cn } from '@/lib/utils';

import { LICENSING_TABS } from './tab-props';
import { Chip, Note } from './parts/ui';

export const GUIDE_URL = 'https://695.mycountrymobile.com/licensing-guide/';

const ICONS: Record<string, ReactNode> = {
  'my-plans': <Tag className="size-4" />,
  subscription: <FileText className="size-4" />,
  locations: <MapPin className="size-4" />,
  'license-assignment': <Users className="size-4" />,
  'add-ons': <Layers className="size-4" />,
  usage: <PieChart className="size-4" />,
  'billing-orders': <CreditCard className="size-4" />,
};

const LOGIC: string[] = [
  'An organization has one subscription. Every person uses one seat and every seat has its own plan.',
  'All seats renew on the same day. A seat bought part-way through the cycle is charged only for the days left.',
  'The bill is the seats at their plan price, plus add-ons, plus tax.',
  'An upgrade made today is charged the full price of the new plan, and the plan changes at once.',
  'An upgrade chosen "from next month" charges nothing today and starts at the renewal.',
  'A downgrade never takes effect today and never charges: it starts at the next billing.',
  'On renewal day, scheduled changes are applied first, then the bill is taken the way your payment settings say.',
];

const KNOW: { t: string; d: string }[] = [
  { t: 'Seat', d: 'One licence. The organization owns it and one person holds it at a time.' },
  { t: 'Main plan', d: "The Account Owner's own plan. The add-ons on offer depend on it." },
  { t: 'Wallet', d: 'A prepaid balance used for small charges made while you work. Auto top-up refills it when a charge is not covered.' },
  { t: 'Order and payment', d: 'An order is what you bought. A payment is the money that paid for it.' },
];

const PopButton = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" size="sm" className="gap-1.5">
        {icon}
        {label}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[360px] max-w-[92vw] text-sm">
      {children}
    </PopoverContent>
  </Popover>
);

export function Header() {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Admin settings › Billing and Licensing</div>
        <h1 className="text-2xl font-bold text-gray-900">Billing and Licensing</h1>
        <p className="text-sm text-gray-500">Plans, seats and who holds them.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <a href={GUIDE_URL} target="_blank" rel="noreferrer">
            <BookOpen className="size-4" aria-hidden />
            User guide
          </a>
        </Button>
        <PopButton icon={<PlayCircle className="size-4" aria-hidden />} label="See the logic">
          <div className="mb-2 font-semibold text-gray-900">The rules behind this screen</div>
          <ol className="list-decimal space-y-1.5 pl-5 text-gray-700">
            {LOGIC.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </PopButton>
        <PopButton icon={<Info className="size-4" aria-hidden />} label="Know more">
          <div className="mb-2 font-semibold text-gray-900">In plain words</div>
          <dl className="space-y-2">
            {KNOW.map((k) => (
              <div key={k.t}>
                <dt className="font-semibold text-gray-900">{k.t}</dt>
                <dd className="text-gray-600">{k.d}</dd>
              </div>
            ))}
          </dl>
        </PopButton>
      </div>
    </header>
  );
}

const stateChip = (s: LicensingSnapshot) => {
  if (s.subscription?.trial) return <Chip tone="acc">Free trial</Chip>;
  switch (s.org.state) {
    case 'hold':
      return <Chip tone="warn">On hold</Chip>;
    case 'restricted':
      return <Chip tone="warn">Restricted</Chip>;
    case 'suspended':
      return <Chip tone="bad">Suspended</Chip>;
    case 'closed':
      return <Chip tone="bad">Closed</Chip>;
    case 'trial':
      return <Chip tone="acc">Trial</Chip>;
    default:
      return <Chip tone="ok">Active</Chip>;
  }
};

export function SummaryCard({ s }: { s: LicensingSnapshot }) {
  const me = personOf(s, s.me.personId);
  const main = mainPlan(s);
  const inUse = plansInUse(s);
  const others = inUse.filter((p) => p.plan.uuid !== main?.uuid);
  const sum = seatSummary(s);
  const role = s.me.role;
  const scope =
    role === 'owner' || role === 'super_admin'
      ? 'Organization, all locations'
      : role === 'location_admin'
        ? (s.locations[0]?.name ?? 'Your location')
        : role === 'group_admin'
          ? (s.groups[0]?.name ?? 'Your group')
          : 'Your seat';
  return (
    <section className="mb-4 grid gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-xs md:grid-cols-[1.1fr_1.3fr_1fr]" aria-label="Summary">
      <div className="min-w-0">
        <div className="truncate text-base font-bold text-gray-900">{s.org.name}</div>
        <div className="truncate text-sm text-gray-600">
          {me?.name ?? 'Signed in'} · {ROLE_LABEL[role] ?? role}
        </div>
      </div>
      <div className="min-w-0 md:border-l md:border-gray-200 md:pl-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Main plan</div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-bold text-gray-900">{main?.plan_name ?? 'No plan yet'}</span>
          {stateChip(s)}
        </div>
        <div className="text-sm text-gray-600">695 · {s.subscription?.cycle === 'YEARLY' ? 'Annual' : 'Monthly'} subscription</div>
        {others.length > 0 ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="mt-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-semibold text-gray-700">
                +{others.length} more plan{others.length === 1 ? '' : 's'}
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <ul className="space-y-0.5">
                {others.map((p) => (
                  <li key={p.plan.uuid}>
                    {p.plan.plan_name}: {p.seats.length} seat{p.seats.length === 1 ? '' : 's'}
                  </li>
                ))}
              </ul>
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <div className="min-w-0 md:border-l md:border-gray-200 md:pl-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{scope}</div>
        {role === 'agent' ? (
          <div className="text-base font-bold text-gray-900">{inUse[0]?.plan.plan_name ?? 'No seat'}</div>
        ) : (
          <>
            <div className="text-base font-bold text-gray-900">
              {sum.used} of {sum.total} seats used
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={sum.pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${sum.pct}%` }} />
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export function Banner({ s, go }: { s: LicensingSnapshot; go: (tab: string, sub?: string) => void }) {
  const owner = s.me.role === 'owner';
  const line = trialLine(s);
  if (line) {
    return (
      <Note className="mb-4 border-blue-200 bg-blue-50 text-blue-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{line}</span>
          {owner ? (
            <Button size="sm" onClick={() => go('my-plans', 'change-plan')}>
              Upgrade now
            </Button>
          ) : null}
        </div>
      </Note>
    );
  }
  if (s.org.state === 'hold') {
    return (
      <Note tone="warn" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <b>Payment failed.</b> Calls keep working while we retry. Update the card or top up the wallet to clear the hold.
          </span>
          {owner ? (
            <Button size="sm" variant="outline" onClick={() => go('billing-orders')}>
              Open Billing &amp; Orders
            </Button>
          ) : null}
        </div>
      </Note>
    );
  }
  if (s.org.state === 'restricted') {
    const next = s.lifecycle?.next;
    return (
      <Note tone="warn" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <b>{s.subscription?.trial ? 'The free trial has ended.' : 'The account is restricted.'}</b>{' '}
            {s.subscription?.trial
              ? 'Calling has stopped. Buy a plan to continue.'
              : 'Incoming calls and voicemail keep working; outgoing calls, new users, buying numbers and campaigns are paused until the payment is made.'}
            {next ? ` Next step: ${next.state} on ${fmtDay(next.on)}.` : ''}
          </span>
          {owner ? (
            <Button size="sm" variant="outline" onClick={() => go('billing-orders')}>
              Pay now
            </Button>
          ) : null}
        </div>
      </Note>
    );
  }
  if (s.org.state === 'closed') {
    return (
      <Note tone="bad" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <b>This account is closed.</b> Your numbers are held for you and your data can be exported. Contact support to reopen it.
          </span>
        </div>
      </Note>
    );
  }
  if (s.org.state === 'suspended') {
    return (
      <Note tone="bad" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <b>This account is suspended.</b> Buying and changing plans is closed until the payment is made
            {s.subscription?.cancelAtRenewal ? `. The subscription ended on ${fmtDay(s.subscription.renewal)}` : ''}.
          </span>
          {owner ? (
            <Button size="sm" variant="outline" onClick={() => go('billing-orders')}>
              Open Billing &amp; Orders
            </Button>
          ) : null}
        </div>
      </Note>
    );
  }
  return null;
}

export function GetStarted({ s }: { s: LicensingSnapshot }) {
  const owner = s.me.role === 'owner';
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-8 text-center shadow-xs" aria-label="Get started">
      <ListChecks className="mx-auto mb-3 size-8 text-primary" aria-hidden />
      <h2 className="text-xl font-bold text-gray-900">Get started</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">
        {owner
          ? `${s.org.name} has not chosen a plan yet. Pick a plan, buy the seats you need and invite your people.`
          : `${s.org.name} has not chosen a plan yet. Ask the Account Owner to pick one.`}
      </p>
      {owner ? (
        <Button asChild className="mt-4">
          <a href="/admin-settings/billing/plans-pricing">See plans and pricing</a>
        </Button>
      ) : null}
    </section>
  );
}

export function SideMenu({ tabs, active, onPick }: { tabs: { id: string; label: string }[]; active: string; onPick: (id: string) => void }) {
  return (
    <nav aria-label="Licensing" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onPick(t.id)}
          aria-current={active === t.id ? 'page' : undefined}
          className={cn(
            'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors',
            active === t.id ? 'bg-blue-50 text-primary' : 'text-gray-700 hover:bg-gray-100',
          )}
        >
          {ICONS[t.id] ?? <ChevronRight className="size-4" />}
          <span className="whitespace-nowrap">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

export const ALL_TABS = LICENSING_TABS;
