/* The parts of the Licensing frame: header, summary card, state banners, the
   "get started" state and the left menu. Presentation only. */

import type { ReactNode } from 'react';
import { ChevronRight, Coins, CreditCard, FileText, Layers, ListChecks, MapPin, PieChart, Tag, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LicensingSnapshot } from '@/lib/licensing/types';
import { ROLE_LABEL, fmtDay, mainPlan, personOf, plansInUse, seatSummary, trialLine } from '@/lib/licensing/view';
import { cn } from '@/lib/utils';

import { LICENSING_TABS } from './tab-props';
import { Chip, Note } from './parts/ui';


const ICONS: Record<string, ReactNode> = {
  'my-plans': <Tag className="size-4" />,
  subscription: <FileText className="size-4" />,
  locations: <MapPin className="size-4" />,
  'license-assignment': <Users className="size-4" />,
  'add-ons': <Layers className="size-4" />,
  usage: <PieChart className="size-4" />,
  'billing-orders': <CreditCard className="size-4" />,
  'cost-centres': <Coins className="size-4" />,
};




/* The page head every Admin screen has: the area as a small label, the screen's
   own name as the title, and one line saying what it is for. No guide, logic or
   "know more" buttons: the screens explain themselves in place. */
export function Header({ title, info }: { title: string; info?: ReactNode }) {
  return (
    <div className="mcm-adminpage-head">
      <div className="mcm-adminpage-title">
        <div className="mcm-adminpage-eyebrow">Billing</div>
        <h1 className={info ? 'inline-flex items-center gap-2' : undefined}>
          {title}
          {info}
        </h1>
        <p>Plans, seats and who holds them.</p>
      </div>
    </div>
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
