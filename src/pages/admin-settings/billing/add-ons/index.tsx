/* The extras you can have on top of your plan, and which you already have.
 *
 * An add-on here is a licence - bought per seat, per number or per account -
 * not a switch on this page. So this screen tells you what each one does, what
 * it saves you doing, and whether you already have it, grouped the way the
 * bill groups them: per user licence, per number, and for the whole account.
 *
 * EVERY FIGURE ON THIS PAGE IS THE SERVER'S. Which add-ons there are, what
 * each is called, its price, what the price is charged against, its one-off
 * fee, whether it can be bought here and why not come from
 * `GET /api/company-addon/catalogue`; the two AI agents are priced by their
 * plan records on the live plan list. Nothing is filled in when the server
 * sends no figure - the card says "Price not set" - and an add-on the server
 * does not list has no card. The wording that is not a figure (what an add-on
 * is for) is kept in lib/addons.ts, keyed by the server's id.
 *
 * Fax is an ordinary card here: a licence per fax line, bought with a
 * quantity like any other. What is particular to it comes from
 * `POST /api/fax/licence` - how many licences are held, in use and spare, the
 * pages each line includes, the most pages in one fax - and the card can add a
 * line, which uses a spare licence (docs/FAX-LICENCE-MODEL.md).
 *
 * The badge on each card is read, not assumed: from what the company holds,
 * and from the plan the platform reports for it.
 */

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { ABSOLUTE } from '@/pages/admin-settings/billing/billing-sections';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useGetPlans } from '@/hooks/common';
import {
  getAddonCatalogueQuiet,
  getFaxLicence,
  listCompanyAddonsQuiet,
  cancelAddon,
} from '@/services/api';
import { heldNotOffered, heldQty, type HeldAddon } from '@/lib/addon-purchase';
import {
  FAX_ADDON_KEY,
  faxLicenceFacts,
  faxLineStep,
  licencesStillAllowed,
  readFaxLicence,
  type FaxFact,
  type FaxLineStep,
} from '@/lib/fax-licence';
import { getFullFormateDate, handleAlert } from '@/lib/utils';
import AddFaxLineDialog from '@/pages/directory/add-fax-line-dialog';
import { AddonBuyDialog } from './buy-dialog';
import {
  GROUP_LABEL,
  GROUP_ORDER,
  STATE_LABEL,
  addOnCards,
  addOnState,
  addOnsInGroup,
  countByState,
  priceLine,
  readCatalogue,
  type AddOn,
  type AddOnState,
} from '@/lib/addons';

const PILL: Record<AddOnState, string> = {
  included: 'border-green-200 bg-green-50 text-green-800',
  'not-included': 'border-gray-200 bg-gray-50 text-gray-600',
  unknown: 'border-amber-200 bg-amber-50 text-amber-800',
};

/* What the fax card shows on top of what every card shows. All of it is read
   off `POST /api/fax/licence`. */
interface FaxCardExtras {
  facts: FaxFact[];
  step: FaxLineStep;
  /* True while the licence has not answered yet. */
  loading: boolean;
  /* Null when no more licences may be bought is not known, or there is no
     limit; 0 when the account already holds as many as it may. */
  stillAllowed: number | null;
  mayAddLine: boolean;
  onAddLine: () => void;
}

/* What the "Fax lines" row says for each thing adding a line would do. */
/* "2 at $10 a number a month" - which purchase a Stop button, or the question
   that follows it, is about. The price is the one on the held row: what that
   purchase renews at, which need not be today's catalogue price. */
const heldRowLabel = (row: HeldAddon, includedWithPlan = false): string => {
  /* One the plan includes is not charged while the company is on that plan,
     whatever price its row carries - so that price is not what it is "at". */
  if (includedWithPlan) return `${row.qty}, included with your plan`;
  const unit = Number(row.unit_price);
  const price = Number.isFinite(unit) ? `$${unit}` : 'a price not shown';
  return `${row.qty} at ${price} a ${row.per} a month`;
};

/* Said beside what is held of an add-on that is not sold to this account any
   more. No figure in it: the price is on the Stop button's question. */
const HELD_STAYS_TEXT =
  'What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period.';

const faxLineSentence = (step: FaxLineStep, loading: boolean): string => {
  switch (step.kind) {
    case 'checking':
      return loading
        ? 'Checking your fax licences…'
        : 'Your fax licences could not be read just now, so a line cannot be added from here.';
    case 'spare':
    case 'buy':
      return step.note;
    default:
      return step.reason;
  }
};

const AddOnCard = ({
  addOn,
  state,
  pricePending,
  held,
  fax,
  onAdd,
  onStop,
}: {
  addOn: AddOn;
  state: AddOnState;
  pricePending: boolean;
  /* The company's add-on rows, or undefined while they are not known. */
  held: HeldAddon[] | undefined;
  fax?: FaxCardExtras;
  onAdd?: () => void;
  onStop?: (row: HeldAddon) => void;
}) => {
  const [open, setOpen] = useState(false);
  const rows = held ?? [];
  const holding = heldQty(rows, addOn.id);
  const activeRows = rows.filter((r) => r.addon_id === addOn.id && r.status === 'ACTIVE');

  /* What the price line prints is decided in lib/addons.ts (`priceLine`), where
     it is tested: a figure only for a real, positive price from the server. A
     price the server has not set is said in words, and nothing stands in for
     it. */
  const line = priceLine(addOn, pricePending);
  const price =
    line.kind === 'money' ? (
      <span className="text-sm font-semibold tabular-nums text-gray-900" data-testid="addon-price">
        {moneyOrUnavailable(line.amount)}
        <span className="ml-1 text-xs font-normal text-gray-500">per {line.per}</span>
      </span>
    ) : (
      <span className="text-xs text-gray-500" data-testid="addon-price-words">
        {line.text}
      </span>
    );

  /* For fax the ceiling is on licences held, so what may still be bought is
     the server's `max_lines` less what is held already. */
  const atFaxLimit = fax?.stillAllowed === 0;
  const purchasable = addOn.purchasable && addOn.source.kind === 'catalogue';
  const showPurchase = addOn.source.kind === 'catalogue' && held !== undefined;
  /* Buying more and stopping what is held are two questions. "Not sold here"
     - switched off in the back office, not sold on this plan, no price yet -
     stops new purchases; what the company already holds goes on renewing with
     the plan, so it can still be stopped. The Stop button used to be drawn
     only where the add-on could also be bought. */
  const mayAdd = purchasable && !((addOn.maxQty === 1 && holding > 0) || atFaxLimit);

  return (
    <SettingCard
      title={addOn.name}
      description={addOn.summary || undefined}
      aside={
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${PILL[state]}`}>
          {STATE_LABEL[state]}
        </span>
      }
    >
      {addOn.replaces ? <SettingRow label="What it saves you" description={addOn.replaces} /> : null}
      <SettingRow label="How it is charged" description={addOn.billing} control={price} />
      {addOn.setupFee !== undefined ? (
        <SettingRow
          label="One-off fee"
          description="Charged once for each one, when it is bought."
          control={
            <span className="text-sm font-semibold tabular-nums text-gray-900" data-testid="addon-setup-fee">
              {moneyOrUnavailable(addOn.setupFee)}
            </span>
          }
        />
      ) : null}
      {(addOn.grants ?? []).map((grant) => (
        <SettingRow key={grant.label} label={grant.label} description={grant.text} />
      ))}

      {/* The fax licence, as the server reports it: how many are held, in use
          and spare, and what each line includes. */}
      {fax
        ? fax.facts.map((fact) => (
            <SettingRow
              key={fact.label}
              label={fact.label}
              description={<span data-testid={`fax-fact-${fact.label}`}>{fact.value}</span>}
            />
          ))
        : null}

      {showPurchase ? (
        <SettingRow
          label={holding > 0 ? `On your plan: ${holding}` : 'Add to your plan'}
          description={
            !purchasable
              ? `${addOn.reason ?? 'Not sold from this screen.'}${activeRows.length ? ` ${HELD_STAYS_TEXT}` : ''}`
              : atFaxLimit
                ? 'This account already holds as many fax licences as it may.'
                : addOn.includedWithPlan
                  ? 'Included with your plan, so adding it costs nothing.'
                  : holding > 0
                    ? 'Bought and paid for this period. Add more, or stop one; a stopped add-on ends with the period.'
                    : 'Charged today for the rest of this period, then on the plan bill each month.'
          }
          control={
            activeRows.length || mayAdd ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {/* One button per purchase still running. A company can hold
                    the same add-on from several purchases, at different
                    prices; a single Stop that quietly took the first of them
                    left nobody able to say which one was ending. */}
                {activeRows.map((r) => (
                  <Button key={r.uuid} type="button" variant="outline" size="sm" onClick={() => onStop?.(r)}>
                    {activeRows.length > 1 ? `Stop ${heldRowLabel(r, addOn.includedWithPlan)}` : 'Stop'}
                  </Button>
                ))}
                {mayAdd ? (
                  <Button type="button" size="sm" onClick={onAdd}>
                    {fax ? 'Buy licences' : 'Add'}
                  </Button>
                ) : null}
              </div>
            ) : undefined
          }
        />
      ) : null}
      {rows.some((r) => r.addon_id === addOn.id && r.status === 'CANCELLED' && r.ends_at) ? (
        <p className="text-[11px] text-gray-500">
          Stopping: {rows.filter((r) => r.addon_id === addOn.id && r.status === 'CANCELLED').map((r) => `${r.qty} end${r.qty === 1 ? 's' : ''} ${getFullFormateDate(r.ends_at)}`).join(', ')}.
        </p>
      ) : null}

      {/* Adding a line uses a spare licence; with none spare the same dialog
          sells one first. Either way the sentence says which before anything
          is pressed. */}
      {fax ? (
        <SettingRow
          label="Fax lines"
          description={<span data-testid="fax-line-note">{faxLineSentence(fax.step, fax.loading)}</span>}
          control={
            fax.mayAddLine && (fax.step.kind === 'spare' || fax.step.kind === 'buy') ? (
              <Button type="button" variant="outline" size="sm" onClick={fax.onAddLine}>
                Add a fax line
              </Button>
            ) : undefined
          }
        />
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
  const { companyPlanFeatures, features } = useCompanyFeatures();
  const planFeatures = companyPlanFeatures;
  /* Adding a fax line orders a number and gives it to somebody, so it takes
     the two permissions the server asks for: buy, and assign a number. */
  const numberAccess = features?.plan_features?.virtual_numbers?.action;
  const mayAddFaxLine = Boolean(numberAccess?.buy && numberAccess?.assign_number);

  /* The plan list prices the AI agents; the add-on catalogue everything else. */
  const { data: planRows = [], isPending: plansPending } = useGetPlans();

  /* The server's add-on catalogue: what is on offer, at what price. While it
     has not answered, and if it cannot be read, there are no cards - not a
     list from memory. */
  const {
    data: catalogue,
    isPending: cataloguePending,
    isError: catalogueFailed,
  } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: readCatalogue,
    retry: false,
    staleTime: 60_000,
  });
  const addOns = useMemo(() => addOnCards(catalogue, planRows), [catalogue, planRows]);

  const { data: held } = useQuery({
    queryKey: ['companyAddons'],
    queryFn: () => listCompanyAddonsQuiet({}),
    select: (d) => (d?.data?.data?.result?.addons ?? []) as HeldAddon[],
    retry: false,
  });

  /* The fax licence, asked for only when the server offers fax at all. */
  const hasFaxCard = addOns.some((addOn) => addOn.id === FAX_ADDON_KEY);
  const { data: licence, isPending: licencePending } = useQuery({
    queryKey: ['faxLicence'],
    queryFn: () => getFaxLicence({}),
    select: readFaxLicence,
    enabled: hasFaxCard,
    retry: false,
  });

  const [buying, setBuying] = useState<AddOn | null>(null);
  const [stopping, setStopping] = useState<{ row: HeldAddon; name: string; included?: boolean } | null>(null);
  const [addingFaxLine, setAddingFaxLine] = useState(false);
  const queryClient = useQueryClient();
  /* A refusal is said by the request itself, in the server's words - for a fax
     licence that is in use, "Release a fax line first." */
  const { mutate: stop } = useMutation({
    mutationFn: cancelAddon,
    onSuccess: ({ data }) => {
      handleAlert({ text: data?.data?.message || 'The add-on will end with the current plan period.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['companyAddons'] });
      queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
    },
  });

  const heldOf = (id: string): number | null => {
    if (id === FAX_ADDON_KEY && licence && licence.held !== null) return licence.held;
    return held ? heldQty(held, id) : null;
  };
  /* Counted afresh on each render: a dozen cards, and `heldOf` reads the
     holdings and the licence as they stand now. */
  const counts = countByState(planFeatures, addOns, heldOf);
  const unreadable = addOns.length > 0 && counts.unknown === addOns.length;

  const faxExtras: FaxCardExtras = {
    facts: faxLicenceFacts(licence, licencePending),
    step: faxLineStep(licence),
    loading: licencePending,
    stillAllowed: licencesStillAllowed(licence),
    mayAddLine: mayAddFaxLine,
    onAddLine: () => setAddingFaxLine(true),
  };

  /* What the company holds of add-ons the catalogue no longer lists - switched
     off in the back office. They have no card above, and they go on renewing
     with the plan, so they are shown here with a way to stop them. Only once
     the catalogue has answered: while it has not, "not on offer" is not known. */
  const notOffered = useMemo(
    () => (Array.isArray(catalogue) && held ? heldNotOffered(held, catalogue.map((row) => row.id)) : []),
    [catalogue, held],
  );

  const buyingCeiling = buying
    ? buying.id === FAX_ADDON_KEY
      ? licencesStillAllowed(licence)
      : buying.maxQty
    : null;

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
            cataloguePending
              ? 'Reading the add-ons on offer…'
              : !addOns.length
                ? 'No add-ons are listed for your account just now.'
                : unreadable
                  ? 'Your plan could not be read just now, so none of the cards below can say whether you have that add-on.'
                  : `${counts.included} of ${addOns.length} are on your plan already.`
          }
          note="Every price shown is the current monthly price for your plan. Add-ons are bought here per seat, per number or per account, charged today for the rest of the period and then on the plan bill. Where no price has been set, the card says so instead of showing one."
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

        {/* The list is the server's or it is nothing. A list kept here to fall
            back on would show yesterday's prices as today's. */}
        {catalogueFailed || (!cataloguePending && catalogue === null) ? (
          <p
            className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900"
            data-testid="addons-unreadable"
          >
            The add-ons on offer could not be read just now, so none are shown. Nothing on your
            plan has changed. Reload the page to try again.
          </p>
        ) : null}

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
                  state={addOnState(planFeatures, addOn, heldOf(addOn.id))}
                  pricePending={plansPending}
                  held={held}
                  fax={addOn.id === FAX_ADDON_KEY ? faxExtras : undefined}
                  onAdd={() => setBuying(addOn)}
                  onStop={(row) => setStopping({ row, name: addOn.name, included: addOn.includedWithPlan })}
                />
              ))}
            </section>
          );
        })}

        {notOffered.length ? (
          <section className="mt-2" data-testid="addons-not-offered">
            <div className="px-1 pb-2 pt-3">
              <h2 className="text-sm font-bold text-gray-900">On your plan, and no longer on offer</h2>
              <p className="text-xs text-gray-600">
                These are not sold any more, so they have no card above. {HELD_STAYS_TEXT}
              </p>
            </div>
            {notOffered.map((group) => (
              <SettingCard key={group.addon_id} title={group.name}>
                {group.rows.map((row) => (
                  <SettingRow
                    key={row.uuid}
                    label={heldRowLabel(row)}
                    description={
                      row.status === 'CANCELLED'
                        ? row.ends_at
                          ? `Stopping: ends ${getFullFormateDate(row.ends_at)}.`
                          : 'Stopping: ends with the current plan period.'
                        : 'Renews with your plan.'
                    }
                    control={
                      row.status === 'ACTIVE' ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setStopping({ row, name: group.name })}
                        >
                          Stop
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
              </SettingCard>
            ))}
          </section>
        ) : null}
      </div>
      <AddonBuyDialog addOn={buying} maxQty={buyingCeiling} onClose={() => setBuying(null)} />
      {/* Stopping is asked about first. It cannot be taken back from this
          screen, and it used to happen on one press of a small button. */}
      <Dialog open={Boolean(stopping)} onOpenChange={(open) => { if (!open) setStopping(null); }}>
        <DialogContent className="max-w-md" data-testid="stop-addon">
          <h2 className="text-base font-bold text-gray-900">Stop {stopping?.name}?</h2>
          <p className="mt-2 text-sm text-gray-700">
            {stopping ? heldRowLabel(stopping.row, stopping.included) : ''} stays on your plan until the end of the
            current plan period and is not charged again after it. Nothing is refunded for the
            time left.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setStopping(null)}>
              Keep it
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (stopping) stop({ uuid: stopping.row.uuid });
                setStopping(null);
              }}
            >
              Stop at the end of the period
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Nobody is named here, so the dialog asks who the line is for. */}
      <AddFaxLineDialog open={addingFaxLine} person={null} onClose={() => setAddingFaxLine(false)} />
    </AdminPage>
  );
};

export default AddOns;
