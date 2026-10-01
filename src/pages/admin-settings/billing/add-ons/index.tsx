/* The extras you can have on top of your plan, and which you already have.
 *
 * An add-on here is a licence - bought per seat, per number or per account -
 * not a switch on this page. So this screen tells you what each one does, what
 * it saves you doing, and whether your plan already includes it, grouped the
 * way the bill groups them: per user licence, per number, and for the whole
 * account.
 *
 * Prices come from the add-on catalogue the pricing page reads, and for the
 * two AI agents from their plan records on the live plan list, so the three
 * screens cannot disagree. Where neither source has a price the card says
 * "Not available yet" rather than carrying a number invented here - a number
 * somebody would budget against.
 *
 * There is no purchase button. Not because of pricing - the licence endpoint
 * prices what it sells - but because there is still no self-serve flow for
 * add-ons in this UI: the only buying endpoint buys seats of the plan and takes
 * no add-on id. Until there is one, adding or removing an add-on goes through
 * your account manager, and the page says so.
 *
 * What IS real is the badge on each card. Whether your plan includes an add-on
 * is read from the plan the platform reports for your company, so it is the
 * truth about this account rather than a guess.
 */

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { ABSOLUTE } from '@/pages/admin-settings/billing/billing-sections';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useGetPlans } from '@/hooks/common';
import {
  allNumbersListQuiet,
  getAddonCatalogueQuiet,
  listCompanyAddonsQuiet,
  cancelAddon,
} from '@/services/api';
import { heldQty, type HeldAddon } from '@/lib/addon-purchase';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { getFullFormateDate, handleAlert } from '@/lib/utils';
import { AddonBuyDialog } from './buy-dialog';
import {
  GROUP_LABEL,
  GROUP_ORDER,
  STATE_LABEL,
  addOnState,
  addOnsInGroup,
  countByState,
  faxLineCount,
  faxLineCountText,
  priceLine,
  pricedAddOns,
  type AddOn,
  type AddOnState,
} from '@/lib/addons';

const PILL: Record<AddOnState, string> = {
  included: 'border-green-200 bg-green-50 text-green-800',
  'not-included': 'border-gray-200 bg-gray-50 text-gray-600',
  unknown: 'border-amber-200 bg-amber-50 text-amber-800',
  unavailable: 'border-gray-200 bg-gray-100 text-gray-500',
  'sold-elsewhere': 'border-primary/30 bg-primary/5 text-primary',
};

/* What the server's catalogue says about selling this add-on here. Undefined
   while the catalogue has not loaded (or the endpoint is not live yet), and
   then the card offers no purchase rather than a button that would fail. */
export interface SellInfo {
  purchasable: boolean;
  reason: string | null;
  max_qty: number;
}

const AddOnCard = ({
  addOn,
  state,
  pricePending,
  sell,
  held,
  owned,
  onAdd,
  onStop,
}: {
  addOn: AddOn;
  state: AddOnState;
  pricePending: boolean;
  sell?: SellInfo;
  held: HeldAddon[];
  /* For an add-on bought on another screen: what the company already has of
     it, counted from where it lives rather than from the add-on rows. */
  owned?: { label: string; value: string };
  onAdd?: () => void;
  onStop?: (row: HeldAddon) => void;
}) => {
  const [open, setOpen] = useState(false);
  const holding = heldQty(held, addOn.id);

  /* What the price line prints is decided in lib/addons.ts (`priceLine`), where
     it is tested: a figure only for a real, positive price on something sold
     from this list. A catalogue price of 0 is an unset price, and an add-on
     bought on another screen is priced there - both are said in words. */
  const line = priceLine(addOn, pricePending);
  const price =
    line.kind === 'money' ? (
      <span className="text-sm font-semibold tabular-nums text-gray-900">
        {moneyOrUnavailable(line.amount)}
        <span className="ml-1 text-xs font-normal text-gray-500">per {line.per}</span>
      </span>
    ) : (
      <span className="text-xs text-gray-500" data-testid="addon-price-words">
        {line.text}
      </span>
    );

  return (
    <SettingCard
      title={addOn.name}
      description={addOn.summary}
      aside={
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${PILL[state]}`}>
          {STATE_LABEL[state]}
        </span>
      }
    >
      <SettingRow label="What it saves you" description={addOn.replaces} />
      <SettingRow
        label="How it is charged"
        description={
          addOn.available
            ? addOn.billing
            : (addOn.soldElsewhere ?? 'Not built yet, so it cannot be bought or charged.')
        }
        control={price}
      />

      {/* Bought on another screen. Three things, each of them true whether or
          not the server's catalogue has loaded: how many the company has, how
          to get one, and a button that goes there. The server's own reason
          for not selling it here is added underneath when it sends one. */}
      {addOn.soldAt ? (
        <>
          <SettingRow
            label={owned ? `${owned.label}: ${owned.value}` : 'Where it is bought'}
            description={addOn.soldAt.how}
            control={
              <Link to={addOn.soldAt.to}>
                <Button type="button" variant="outline">
                  {addOn.soldAt.label}
                </Button>
              </Link>
            }
          />
          {sell?.reason ? (
            <SettingRow label="Why it is not added on this page" description={sell.reason} />
          ) : null}
        </>
      ) : null}

      {sell && addOn.available ? (
        <SettingRow
          label={holding > 0 ? `On your plan: ${holding}` : 'Add to your plan'}
          description={
            !sell.purchasable
              ? sell.reason ?? 'Not sold from this screen.'
              : holding > 0
                ? 'Bought and paid for this period. Add more, or stop one; a stopped add-on ends with the period.'
                : 'Charged today for the rest of this period, then on the plan bill each month.'
          }
          control={
            sell.purchasable ? (
              <div className="flex items-center gap-2">
                {held
                  .filter((r) => r.addon_id === addOn.id && r.status === 'ACTIVE')
                  .slice(0, 1)
                  .map((r) => (
                    <Button key={r.uuid} type="button" variant="outline" size="sm" onClick={() => onStop?.(r)}>
                      Stop
                    </Button>
                  ))}
                {sell.max_qty === 1 && holding > 0 ? null : (
                  <Button type="button" size="sm" onClick={onAdd}>
                    Add
                  </Button>
                )}
              </div>
            ) : undefined
          }
        />
      ) : null}
      {held.some((r) => r.addon_id === addOn.id && r.status === 'CANCELLED' && r.ends_at) ? (
        <p className="text-[11px] text-gray-500">
          Stopping: {held.filter((r) => r.addon_id === addOn.id && r.status === 'CANCELLED').map((r) => `${r.qty} end${r.qty === 1 ? 's' : ''} ${getFullFormateDate(r.ends_at)}`).join(', ')}.
        </p>
      ) : null}

      {addOn.included !== undefined ? (
        <SettingRow
          label="What that includes"
          description={`${addOn.included.toLocaleString()} ${addOn.includedUnit ?? ''} each month. Unused ones do not carry over.`.trim()}
          control={
            addOn.overageRate !== undefined ? (
              <span className="text-xs text-gray-600 tabular-nums">
                then {moneyOrUnavailable(addOn.overageRate)} per {(addOn.includedUnit ?? 'unit').replace(/s$/, '')}
              </span>
            ) : undefined
          }
        />
      ) : null}

      {addOn.detail?.length ? (
        <>
          <button
            type="button"
            className="mt-1 self-start text-xs font-medium text-primary hover:underline"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Hide detail' : 'How it works'}
          </button>
          {open ? (
            <ul className="mt-2 flex flex-col gap-1.5">
              {addOn.detail.map((line) => (
                <li key={line} className="text-xs leading-relaxed text-gray-600">
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </SettingCard>
  );
};

const AddOns = () => {
  /* The COMPANY's plan, deliberately - not `features`, which for a non-admin is
     narrowed to what their own role exposes. This page answers "what does this
     company have", and a role that hides a feature does not mean the company is
     not paying for it. */
  const { companyPlanFeatures } = useCompanyFeatures();
  const planFeatures = companyPlanFeatures;

  /* The plan list prices the AI agents; the catalogue prices everything else. */
  const { data: planRows = [], isPending: plansPending } = useGetPlans();
  const addOns = useMemo(() => pricedAddOns(planRows), [planRows]);

  /* The server's say on what can be sold here. If the endpoint is not live
     yet the query fails quietly and the page shows no purchase controls. */
  const { data: sellable } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: (d) => {
      const rows: any[] = d?.data?.data?.result?.addons ?? [];
      const map: Record<string, SellInfo> = {};
      for (const r of rows) map[String(r.id)] = { purchasable: Boolean(r.purchasable), reason: r.reason ?? null, max_qty: Number(r.max_qty) || 0 };
      return map;
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
  const { data: held = [] } = useQuery({
    queryKey: ['companyAddons'],
    queryFn: () => listCompanyAddonsQuiet({}),
    select: (d) => (d?.data?.data?.result?.addons ?? []) as HeldAddon[],
    retry: false,
  });
  const [buying, setBuying] = useState<AddOn | null>(null);
  const queryClient = useQueryClient();
  const { mutate: stop } = useMutation({
    mutationFn: cancelAddon,
    onSuccess: ({ data }) => {
      handleAlert({ text: data?.data?.message || 'The add-on will end with the current plan period.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['companyAddons'] });
    },
  });
  const shopOpen = Boolean(sellable);

  /* How many fax lines the company has. A fax line is a number, so it is
     counted off the numbers list - every page of it, because a first page that
     happens to hold no fax line would read as "None yet". Keyed under the
     numbers lists so buying or releasing a line marks it stale with them.
     Failing or still loading, the card says so; it never says nought. */
  const {
    data: allNumbers,
    isPending: numbersPending,
    isError: numbersFailed,
  } = useQuery({
    queryKey: ['allNumbersList', 'faxLineCount'],
    queryFn: () => fetchAllPages(allNumbersListQuiet),
    retry: false,
    staleTime: 60_000,
  });
  const faxLines = faxLineCountText(
    faxLineCount(numbersFailed ? undefined : allNumbers),
    numbersPending,
  );

  const counts = useMemo(() => countByState(planFeatures, addOns), [planFeatures, addOns]);
  /* "On your plan already" is a statement about plan features, so the cards it
     is counted over are the ones a plan feature can answer for: not the
     unbuilt, and not the ones bought on another screen. */
  const built = addOns.length - counts.unavailable - counts.soldElsewhere;
  const unreadable = counts.unknown === built;

  return (
    <AdminPage
      section="Billing"
      title="Add-ons"
      description="Extras you can have on top of your plan, and which ones you already have."
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
        <SettingCard
          title="What this page can and cannot tell you"
          description={
            unreadable
              ? 'Your plan could not be read just now, so none of the cards below can say whether you have that add-on.'
              : `${counts.included} of ${built} are on your plan already.${counts.unavailable ? ` ${counts.unavailable} more are not built yet.` : ''}`
          }
          status="coming-soon"
          note={
            shopOpen
              ? 'Where a price is shown it is the current monthly list price. Add-ons are bought here per seat, per number or per account, charged today for the rest of the period and then on the plan bill. Numbers and storage have their own pages.'
              : 'Where a price is shown it is the current monthly list price. Add-ons cannot be added or removed from this screen just now, so speak to your account manager. They take effect as licences on your plan.'
          }
        >
          <SettingRow
            label="An add-on is a licence, not a switch"
            description="Each one is bought per seat, per number or per account, the same way your plan is. Adding one is a change to your bill, not a setting you turn on."
          />
          <SettingRow
            label="Looking for the modules your plan already includes?"
            description="Campaigns, monitoring, reports and the other parts of the product come with the plan rather than as add-ons. Modules & access shows which of them this account has."
            control={
              <Link to={ABSOLUTE('modules')}>
                <Button type="button" variant="outline">
                  Modules & access
                </Button>
              </Link>
            }
          />
          <SettingRow
            label="Looking for what a call abroad costs?"
            description="The full price list, country by country, is on the destinations page — that is live today and does not depend on any add-on."
            control={
              <Link to="/admin-settings/calling-rates/destinations">
                <Button type="button" variant="outline">
                  Destinations and rates
                </Button>
              </Link>
            }
          />
        </SettingCard>

        {/* Grouped the way the bill nests them, so what is read here matches
            what is charged there. */}
        {GROUP_ORDER.map((group) => {
          const members = addOnsInGroup(addOns, group);
          if (!members.length) return null;
          return (
            <section key={group} className="mt-2">
              <div className="px-1 pb-2 pt-3">
                <h2 className="text-sm font-bold text-gray-900">{GROUP_LABEL[group].title}</h2>
                <p className="text-xs text-gray-600">{GROUP_LABEL[group].blurb}</p>
              </div>
              {members.map((addOn) => (
                <AddOnCard
                  key={addOn.id}
                  addOn={addOn}
                  state={addOnState(planFeatures, addOn)}
                  pricePending={plansPending}
                  sell={sellable?.[addOn.id]}
                  held={held}
                  owned={
                    addOn.id === 'fax'
                      ? { label: 'Fax lines on this account', value: faxLines }
                      : undefined
                  }
                  onAdd={() => setBuying(addOn)}
                  onStop={(row) => stop({ uuid: row.uuid })}
                />
              ))}
            </section>
          );
        })}
      </div>
      <AddonBuyDialog addOn={buying} maxQty={buying ? (sellable?.[buying.id]?.max_qty ?? 1) : 1} onClose={() => setBuying(null)} />
    </AdminPage>
  );
};

export default AddOns;
