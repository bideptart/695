import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getAddonCatalogueQuiet, getInvoice, listCompanyAddonsQuiet } from '@/services/api';
import { readCatalogue } from '@/lib/addons';
import { heldAddonsNote } from '@/lib/addon-purchase';
import {
  NEXT_BILL_CANCELLING_SHORT,
  NEXT_BILL_CANCELLING_TEXT,
  nextBillBreakdown,
  nextBillLines,
  readNextBill,
} from '@/lib/next-bill';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { useGetMyPlanDetails, useGetPlans, useGetSavedCards } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import { useCompanyFeatures } from '@/hooks/rbac';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { UNAVAILABLE, dateOrUnavailable, moneyOrUnavailable } from '@/lib/billing-money';
import { billingAlert } from '@/lib/billing-alerts';
import { buildStatement, exampleStatement, type BillLine, type Statement } from '@/lib/statement';
import {
  examplePaymentMethodOf,
  invoiceRowsFromStatement,
  invoiceRowsOf,
  paymentMethodOf,
  summaryOf,
  type InvoiceRow,
  type PaymentMethod,
} from '@/lib/billing-summary';
import { ABSOLUTE } from '../billing-sections';
import '@/components/mcm/mcm-page.css';

/**
 * Billing ▸ Summary.
 *
 * Two tabs, the way a phone-system billing summary is expected to read:
 *
 *   Current billing   the plan (name, seats, price a seat per period), the
 *                     billing period, the next bill date and estimate, the
 *                     licences, the add-ons on the plan, and the card on file
 *                     with a way to change it.
 *   Invoice history   one row per ledger row — date, amount, Paid / Owing /
 *                     Failed, description, reference — opening to Invoices.
 *
 * Nothing here is a new figure. The plan card is the same `Statement` the
 * Statement of account prints, the history is the same ledger the Invoices
 * page lists, and the card comes through the same `useGetSavedCards` hook the
 * Credit & payment screen uses — same query key, so adding a card there
 * refreshes this page too. The shaping lives in `lib/billing-summary.ts` and
 * is tested there; this file only prints it.
 *
 * Where a figure has no source the screen says "Not available yet" rather than
 * printing a zero. On a billing page a zero is not a neutral placeholder — it
 * is a claim the customer will plan around, and then ask for a refund over.
 *
 * THE EXAMPLE. Administrators can switch to a sample built from the live plan
 * records and the add-on catalogue, watermarked on the page. While an account
 * has no charges this period the example is what an administrator sees first.
 * On the example, every figure — licences, next bill, the card — comes from
 * the sample bill alone; the real plan detail and cards are not consulted.
 */

const TAB_CURRENT = 'current';
const TAB_HISTORY = 'history';

const TABS = [
  { value: TAB_CURRENT, label: 'Current billing' },
  { value: TAB_HISTORY, label: 'Invoice history' },
];

/* Same tab strip as Credit & payment, so the two billing screens with tabs
   look like the same product. The accent literal is the fallback for screens
   rendered outside the themed scope. */
const TAB_TRIGGER =
  'data-[state=active]:border-b-2 data-[state=active]:!border-b-[var(--accent,#2563eb)] data-[state=active]:bg-transparent data-[state=active]:!text-[var(--accent,#2563eb)] border-b-2 border-b-transparent px-6 text-gray-700 cursor-pointer h-full rounded-none relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs';

const badge = (status: InvoiceRow['status']) =>
  status === 'Paid' ? 'tag pos' : status === 'Failed' ? 'tag neg' : status === 'Owing' ? 'tag warn' : 'tag';

/* Today as a plain calendar date, for the "is this card about to expire"
   check in the alert. */
const isoToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const AddOnRow = ({ line }: { line: BillLine }) => (
  <tr>
    <td>
      <span className="font-medium">{line.label}</span>
      {line.detail ? <span className="block text-xs text-gray-600">{line.detail}</span> : null}
    </td>
    <td className="num">
      {line.qty !== undefined && line.qty !== null && line.rate !== undefined && line.rate !== null
        ? `${line.qty} × ${moneyOrUnavailable(line.rate)}`
        : ''}
    </td>
    <td className="num">{moneyOrUnavailable(line.amount)}</td>
  </tr>
);

const BillingSummary = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const { IS_ADMIN } = useCompanyFeatures();
  const [tab, setTab] = useState(TAB_CURRENT);

  const { data: planData = {}, isPending: isPlanPending, isError: isPlanError } = useGetMyPlanDetails(undefined, true);
  /* Walks every page: the list endpoints cap `limit` at 200 and reject a larger
     request rather than truncating it. A history that quietly omitted older
     invoices would understate what has been paid. Same key as the Statement,
     so the two screens share one fetch. */
  const { data: transactions = [], isPending: isTxnPending, isError: isTxnError } = useQuery({
    queryKey: ['billingList', 'statement'],
    queryFn: () => fetchAllPages(getInvoice),
  });
  /* The plan list carries this company's own plan (even one taken off sale) and
     every plan on sale — the example is built from those same records. */
  const { data: planRows = [] } = useGetPlans();
  const { data: cards = [], isPending: isCardsPending, isError: isCardsError } = useGetSavedCards();

  const planDetail = (planData as any)?.current_plan_details || {};
  const licenceDetail = (planData as any)?.license_detail || {};
  const nextBilling = (planData as any)?.next_billing_details || {};
  /* The next bill as the server will charge it - plan, each held add-on and
     the total, before tax - where the plan detail carries it. Null on a server
     that does not send it: the screen then shows what it showed before. */
  const nextBill = useMemo(() => readNextBill(planData), [planData]);
  const ownPlanUuid = planDetail?.plan_uuid || (user as any)?.company_info?.plan_uuid;
  const rows = useMemo(() => (Array.isArray(planRows) ? (planRows as any[]) : []), [planRows]);
  const planRecord = useMemo(() => rows.find((row) => row?.uuid === ownPlanUuid), [rows, ownPlanUuid]);

  const real = useMemo<Statement>(
    () => buildStatement({ planDetail, licenceDetail, nextBilling, planRecord, transactions: transactions as any[], wallet: (user as any)?.company_info?.amount }),
    [planDetail, licenceDetail, nextBilling, planRecord, transactions, user],
  );
  const nothingCharged = real.sections.every((s) => s.lines.length === 0);

  /* Off by default for everyone; an administrator with nothing charged this
     period lands on the example first, since an empty page reviews nothing.
     Their choice is remembered for the session. */
  const [showExample, setShowExample] = useState<boolean | null>(null);
  useEffect(() => {
    if (showExample === null && !isPlanPending && !isTxnPending) setShowExample(IS_ADMIN && nothingCharged);
  }, [showExample, isPlanPending, isTxnPending, IS_ADMIN, nothingCharged]);
  const exampleOn = IS_ADMIN && showExample === true;

  /* The example's add-on lines are priced from the server's add-on catalogue,
     asked for only when the example is showing. Without it the example has no
     add-on figures and says so (lib/statement.ts). */
  const { data: addonCatalogue } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: readCatalogue,
    enabled: exampleOn,
    retry: false,
    staleTime: 60_000,
  });

  /* What the company holds, from the add-on rows themselves - the same request,
     and the same cache entry, as the Add-ons and Licences pages. The ledger
     below shows what was CHARGED this period; an add-on bought earlier, or one
     that costs nothing, is held without a row there. Not asked for on the
     example, which is nobody's account. */
  const { data: heldAddonRows } = useQuery({
    queryKey: ['companyAddons'],
    queryFn: () => listCompanyAddonsQuiet({}),
    select: (d) => (d?.data?.data?.result?.addons ?? []) as any[],
    enabled: !exampleOn,
    retry: false,
  });
  /* Said only where the estimate is the seats alone. With the server's own
     next bill the add-ons are in it, line by line, and the sentence would be
     untrue. */
  const heldNote = useMemo(
    () => (exampleOn || nextBill ? null : heldAddonsNote(heldAddonRows)),
    [exampleOn, nextBill, heldAddonRows],
  );

  const statement = useMemo<Statement>(
    () => (exampleOn ? exampleStatement(rows, new Date(), addonCatalogue) : real),
    [exampleOn, rows, real, addonCatalogue],
  );

  /* The summary ignores `nextBilling` and `licenceDetail` when the statement is
     the example — see lib/billing-summary — so real figures cannot leak in. */
  const summary = useMemo(
    () => summaryOf(statement, { nextBilling, licenceDetail, nextBill }),
    [statement, nextBilling, licenceDetail, nextBill],
  );
  /* Which plan the next bill is for: the one a pending request moves the
     company to, when there is one, and the current one otherwise. A requested
     plan the list does not name is left unnamed. */
  const planRequest = (user as any)?.plan_info?.plan_requests;
  /* A cancellation is pending: the server's next bill is then all zeros,
     because nothing will be charged. Said as that, rather than as "$0.00". */
  const cancelling = Boolean(summary.nextBill) && planRequest?.action_type === 'CANCEL';
  const nextPlanName =
    planRequest && planRequest?.action_type !== 'CANCEL'
      ? rows.find((row) => row?.uuid === planRequest?.plan_uuid)?.plan_name ?? null
      : statement.plan.name;
  const nextBillRows = useMemo(
    () => (summary.nextBill ? nextBillLines(summary.nextBill, { planName: nextPlanName, seats: summary.licences.billed }) : []),
    [summary, nextPlanName],
  );
  const history = useMemo<InvoiceRow[]>(
    () => (statement.example ? invoiceRowsFromStatement(statement) : invoiceRowsOf(transactions as any[])),
    [statement, transactions],
  );
  const method = useMemo<PaymentMethod | null>(
    () => (statement.example ? examplePaymentMethodOf(statement) : paymentMethodOf(cards)),
    [statement, cards],
  );

  /* One banner, only when something is actually wrong, and it names the
     consequence rather than the status. Real view only: the sample bill has
     nothing to warn about, and a real warning on the example would be a mix. */
  const alert = useMemo(() => {
    if (statement.example || isPlanPending || isCardsPending) return null;
    const list = Array.isArray(cards) ? (cards as any[]) : [];
    const primary = list.find((c) => c?.is_primary === 'Y' || c?.is_primary === true) ?? list[0];
    return billingAlert({
      planStatus: planDetail?.plan_status,
      isTrial: planDetail?.is_trial,
      planExpiryISO: planDetail?.plan_expiration_date,
      lastPaymentStatus: (planData as any)?.last_billing?.status,
      hasPaymentMethod: Boolean(primary),
      cardExpMonth: primary?.exp_month,
      cardExpYear: primary?.exp_year,
      todayISO: isoToday(),
    });
  }, [statement.example, isPlanPending, isCardsPending, cards, planDetail, planData]);

  if (isPlanPending || isTxnPending) {
    return (
      <div className="flex h-full w-full items-center justify-center p-5">
        <Loader variant="blue" size="lg" />
      </div>
    );
  }

  /* A summary that could not be loaded must say so. Rendering the page anyway
     would fill every figure with "Not available yet" and read as though the
     account had no plan and no invoices — both untrue. */
  if (isPlanError || isTxnError) {
    return (
      <AdminPage section="Billing" title="Billing summary" description="What you are paying for, what is due next, and what you have paid before.">
        <div className="mcm-soa">
          <section className="mcm-soa-card">
            <div className="mcm-soa-card-h">
              <div>
                <h2>Your billing summary could not be loaded</h2>
                <p>Nothing is wrong with your account and no payment has been affected. Reload the page — if it keeps happening, the Plan and Invoices screens show the same details.</p>
              </div>
            </div>
          </section>
        </div>
      </AdminPage>
    );
  }

  const expired = String(planDetail?.plan_status ?? '').toUpperCase() === 'EXPIRED' && !statement.example;
  const { plan, period, licences } = summary;
  const periodText =
    period.start && period.end ? `${dateOrUnavailable(period.start)} – ${dateOrUnavailable(period.end)}` : UNAVAILABLE;

  return (
    <AdminPage
      section="Billing"
      title="Billing summary"
      description="What you are paying for, what is due next, and what you have paid before."
      actions={
        IS_ADMIN ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setShowExample(!exampleOn)}>
            {exampleOn ? 'Show my real billing' : 'Show an example'}
          </Button>
        ) : undefined
      }
    >
      <div className="mcm-soa">
        {statement.example ? (
          <div className="mcm-soa-example" role="status">
            <strong>Example only.</strong> A sample account: {plan.seats} seats of {plan.name} with every add-on, priced from the real plans and catalogue with invented quantities. Not your charges, and not your card.
          </div>
        ) : null}

        <Tabs value={tab} onValueChange={setTab} className="flex w-full flex-col">
          <div className="border-b border-gray-200 w-full">
            <TabsList className="flex text-sm font-semibold text-center p-0 rounded-none min-h-10 bg-transparent">
              {TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value} className={TAB_TRIGGER}>
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value={TAB_CURRENT}>
            <div className="mcm-soa pt-3">
              {alert ? (
                <div
                  role="status"
                  className={`flex flex-wrap items-start gap-3 rounded-lg border p-3.5 ${alert.tone === 'danger' ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}`}
                >
                  <div className="min-w-[16rem] flex-1">
                    <p className={`text-sm font-semibold ${alert.tone === 'danger' ? 'text-red-800' : 'text-amber-900'}`}>{alert.title}</p>
                    <p className={`mt-0.5 text-xs ${alert.tone === 'danger' ? 'text-red-700' : 'text-amber-800'}`}>{alert.detail}</p>
                  </div>
                  <Link to={alert.actionHref}>
                    <Button type="button" variant="outline">
                      {alert.actionLabel}
                    </Button>
                  </Link>
                </div>
              ) : null}

              {/* The plan, and the four figures that answer "what am I paying,
                  and when" before a single click. */}
              <section className="mcm-soa-card">
                <div className="mcm-soa-card-h">
                  <div>
                    <h2>Current plan</h2>
                    <p>
                      {plan.name}
                      {plan.seats !== null ? ` · ${plan.seats} seats` : ''}
                      {plan.price !== null ? ` · ${moneyOrUnavailable(plan.price)} a seat per ${plan.per}` : ''}
                      {plan.trial ? ' · trial' : ''}
                      {expired ? ' · expired' : ''}
                    </p>
                  </div>
                  <Link to={ABSOLUTE('plan')}>
                    <Button type="button" variant="outline" size="sm">
                      {expired || plan.trial ? 'Choose a plan' : 'Change plan'}
                    </Button>
                  </Link>
                </div>
                <div className="mcm-soa-figures">
                  <div className={`mcm-soa-fig${(summary.totalDue ?? 0) > 0 ? ' warn' : ''}`}>
                    <span className="mcm-soa-fig-l">Next bill estimate</span>
                    <span className="mcm-soa-fig-v" data-testid="next-bill-estimate">
                      {expired ? UNAVAILABLE : cancelling ? NEXT_BILL_CANCELLING_SHORT : moneyOrUnavailable(summary.nextBillEstimate)}
                    </span>
                    <span className="mcm-soa-fig-s">
                      {expired
                        ? 'Nothing is scheduled while the plan is expired'
                        : cancelling
                          ? NEXT_BILL_CANCELLING_TEXT
                        : summary.nextBill
                          ? /* The server's own parts: nothing is multiplied here. */
                            nextBillBreakdown(summary.nextBill)
                        : summary.nextBillPerSeat !== null && summary.licences?.billed
                          ? `${summary.licences.billed} seats × ${moneyOrUnavailable(summary.nextBillPerSeat)} a seat`
                          : summary.nextBillPerSeat !== null
                            ? `${moneyOrUnavailable(summary.nextBillPerSeat)} a seat`
                            : statement.example
                              ? 'Licences and add-ons; usage beyond the plan comes off your credit'
                              : /* The real figure is the server's, and it is the
                                   seats: add-ons renew as a charge of their own. */
                                'The seats on the plan; usage beyond the plan comes off your credit'}
                    </span>
                  </div>
                  <div className="mcm-soa-fig">
                    <span className="mcm-soa-fig-l">Next bill date</span>
                    <span className="mcm-soa-fig-v">{expired ? UNAVAILABLE : dateOrUnavailable(summary.nextBillDate)}</span>
                    <span className="mcm-soa-fig-s">When the card on file is charged</span>
                  </div>
                  <div className="mcm-soa-fig">
                    <span className="mcm-soa-fig-l">Billing period</span>
                    <span className="mcm-soa-fig-v" style={{ fontSize: 15 }}>{periodText}</span>
                    <span className="mcm-soa-fig-s">Billed every {plan.per}</span>
                  </div>
                  <div className="mcm-soa-fig">
                    <span className="mcm-soa-fig-l">Licences</span>
                    <span className="mcm-soa-fig-v">
                      {licences.purchased === null || licences.assigned === null ? UNAVAILABLE : `${licences.assigned} of ${licences.purchased}`}
                    </span>
                    <span className="mcm-soa-fig-s">
                      {licences.spare === null
                        ? 'Assigned, of those bought'
                        : licences.spare === 0
                          ? 'Assigned; none spare'
                          : `Assigned; ${licences.spare} spare`}
                      {licences.billed !== null ? ` · ${licences.billed} on the bill` : ''}
                      {/* The switch allows one call per licence bought, plus one
                          spare, capped at 500 (channel_limit.py on the switch).
                          It was never stated anywhere a customer or support
                          could see, so a busy tone could not be explained. A
                          licence bought a moment ago takes up to a minute to
                          count. This is the inbound figure; campaign lines are
                          governed by the campaign's own ceiling. */}
                      {licences.purchased !== null
                        ? ` · up to ${Math.min(Number(licences.purchased) + 1, 500)} incoming calls at the same time`
                        : ''}
                    </span>
                  </div>
                </div>
                {/* The next bill, part by part, as the server will charge it:
                    the plan, each add-on the account holds, and the total. An
                    add-on the plan includes says so and shows no charge; a
                    part the server could not work out says so in words. */}
                {nextBillRows.length && !expired && !cancelling ? (
                  <div className="tbl-wrap" style={{ padding: '0 18px 10px' }} data-testid="next-bill">
                    <table>
                      <thead>
                        <tr>
                          <th>Next bill</th>
                          <th className="num">Amount, before tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {nextBillRows.map((line) => (
                          <tr key={line.key} className={line.kind === 'total' ? 'mcm-soa-subtotal' : undefined} data-testid={`next-bill-${line.kind}`}>
                            <td>
                              <span className={line.kind === 'addon' ? undefined : 'font-medium'}>{line.label}</span>
                              {line.detail ? <span className="block text-xs text-gray-600">{line.detail}</span> : null}
                            </td>
                            <td className="num">{line.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {/* The wallet and anything still owing sit under the figures
                    rather than among them: a prepaid balance is context for the
                    bill, not a line of it. */}
                <p className="mcm-soa-note" style={{ padding: '0 18px 14px' }}>
                  Credit balance {moneyOrUnavailable(summary.wallet)} available, shared across the company
                  {(summary.pending ?? 0) > 0 ? ` · ${moneyOrUnavailable(summary.pending)} still processing` : ''}
                  {(summary.failed ?? 0) > 0 ? ` · ${moneyOrUnavailable(summary.failed)} in failed payments needs another attempt` : ''}
                </p>
              </section>

              {/* Add-ons: what hangs off the licences, and the services not tied
                  to one. On the real view these are the ledger's add-on rows
                  this period, so an add-on the ledger has not billed yet does
                  not appear — the Add-ons screen lists what can be bought. */}
              <section className="mcm-soa-card">
                <div className="mcm-soa-card-h">
                  <div>
                    <h2>Add-ons on the plan</h2>
                    <p>Charged this period alongside the licences. Numbers, storage, AI and per-seat extras.</p>
                  </div>
                  <Link to={ABSOLUTE('add-ons')}>
                    <Button type="button" variant="outline" size="sm">
                      Add-ons
                    </Button>
                  </Link>
                </div>
                <div className="tbl-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Add-on</th>
                        <th className="num">Quantity × rate</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.addOns.length ? (
                        summary.addOns.map((line, i) => <AddOnRow key={`${line.ref ?? 'a'}-${i}`} line={line} />)
                      ) : (
                        <tr>
                          <td colSpan={3}>
                            <p className="mcm-soa-note">No add-ons have been charged on this plan this period.</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {heldNote ? (
                  <p className="mcm-soa-note" style={{ padding: '0 18px 14px' }} data-testid="summary-held-addons">
                    {heldNote}{' '}
                    <Link to={ABSOLUTE('resources')} className="font-medium text-primary hover:underline">
                      Licences &amp; resources
                    </Link>{' '}
                    lists what each one costs.
                  </p>
                ) : null}
              </section>

              {/* Read-only: brand, last four and expiry, nothing more. Changing
                  the card happens on Credit & payment, which is where the
                  card-entry form and its safeguards live. */}
              <section className="mcm-soa-card">
                <div className="mcm-soa-card-h">
                  <div>
                    <h2>Payment details</h2>
                    {statement.example ? (
                      <p>{method ? `${method.summary} · a sample card, not yours` : 'No card on the sample bill.'}</p>
                    ) : isCardsPending ? (
                      <p>Checking the card on file…</p>
                    ) : isCardsError ? (
                      <p>Your saved cards could not be read just now. Nothing about your account has changed.</p>
                    ) : method ? (
                      <p>
                        {method.summary} · expires {method.expiry ?? UNAVAILABLE}
                        {method.others > 0 ? ` · ${method.others} other ${method.others === 1 ? 'card is' : 'cards are'} saved` : ''}
                        . This is the card that gets charged.
                      </p>
                    ) : (
                      /* Said plainly rather than left blank: no card means a
                         renewal will fail, and that is worth knowing before it
                         happens rather than after the calls stop. */
                      <p>No card saved. Add one so your plan can renew and numbers can be bought without interruption.</p>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => navigate(ABSOLUTE('purchase'))}>
                    Edit payment details
                  </Button>
                </div>
              </section>
            </div>
          </TabsContent>

          <TabsContent value={TAB_HISTORY}>
            <div className="mcm-soa pt-3">
              <section className="mcm-soa-card">
                <div className="mcm-soa-card-h">
                  <div>
                    <h2>Invoice history</h2>
                    <p>
                      Every charge and payment on the account, newest first.
                      {statement.example ? ' Sample rows do not open.' : ' Open a row for the full invoice.'}
                    </p>
                  </div>
                  <Link to={ABSOLUTE('invoices')}>
                    <Button type="button" variant="outline" size="sm">
                      Invoices
                    </Button>
                  </Link>
                </div>
                <div className="tbl-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th className="num">Amount</th>
                        <th>Status</th>
                        <th>Description</th>
                        <th>Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.length ? (
                        history.map((row) => (
                          /* The detail lives on Invoices; a row is a doorway to
                             it. Example rows stay put — the Invoices page shows
                             real data, and opening it from a sample would mix
                             the two. */
                          <tr
                            key={row.id}
                            tabIndex={statement.example ? undefined : 0}
                            style={statement.example ? undefined : { cursor: 'pointer' }}
                            onClick={statement.example ? undefined : () => navigate(ABSOLUTE('invoices'))}
                            onKeyDown={
                              statement.example
                                ? undefined
                                : (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      navigate(ABSOLUTE('invoices'));
                                    }
                                  }
                            }
                          >
                            <td>{dateOrUnavailable(row.date)}</td>
                            <td className="num">{moneyOrUnavailable(row.amount)}</td>
                            <td>
                              <span className={badge(row.status)}>{row.status ?? '—'}</span>
                            </td>
                            <td>{row.description}</td>
                            <td className="num">{row.reference ?? '—'}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5}>
                            <p className="mcm-soa-note">No invoices yet. Charges appear here once your first payment goes through.</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </AdminPage>
  );
};

export default BillingSummary;
