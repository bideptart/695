import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { getAddonCatalogueQuiet, getInvoice } from '@/services/api';
import { readCatalogue } from '@/lib/addons';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { useGetMyPlanDetails, useGetPlans } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import { useCompanyFeatures } from '@/hooks/rbac';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { buildStatement, exampleStatement, type Statement } from '@/lib/statement';
import { AllowanceMeter, BillSectionTable } from './bill-sections';
import '@/components/mcm/mcm-page.css';

/**
 * Billing ▸ Statement of account.
 *
 * Laid out the way a phone-system bill is expected to read: a billing summary on
 * top (what is due, when, credit applied, total tax), then user licences with
 * their add-ons nested under the licence they belong to, other services and
 * credits, usage beyond the plan, mid-cycle changes, taxes and fees, payments —
 * and, because this is a prepaid, allowance-based plan, what the plan includes
 * and how much of it is used. The arithmetic lives in `lib/statement.ts` and is
 * tested there; this file only prints it.
 *
 * Nothing on the real statement is estimated: where the platform does not count
 * something yet, the line says so.
 *
 * THE EXAMPLE. Administrators can switch to a sample statement built from the
 * live plan records and the add-on catalogue — the richest plan on sale, every
 * add-on, invented quantities — so every section can be reviewed before real
 * charges exist. While an account has no charges this period the example is
 * what an administrator sees first, watermarked on the page; one click returns
 * to the real, empty statement. Nobody but an administrator ever sees it.
 */

const StatementOfAccount = () => {
  const { user } = useUser();
  const { IS_ADMIN } = useCompanyFeatures();

  const { data: planData = {}, isPending: isPlanPending, isError: isPlanError } = useGetMyPlanDetails(undefined, true);
  /* Walks every page: the list endpoints cap `limit` at 200 and reject a larger
     request rather than truncating it. A statement that quietly omitted older
     transactions would understate what has been charged. */
  const { data: transactions = [], isPending: isTxnPending, isError: isTxnError } = useQuery({
    queryKey: ['billingList', 'statement'],
    queryFn: () => fetchAllPages(getInvoice),
  });
  /* The plan list carries this company's own plan (even one taken off sale) and
     every plan on sale — the example is built from those same records. */
  const { data: planRows = [] } = useGetPlans();

  const planDetail = (planData as any)?.current_plan_details || {};
  const licenceDetail = (planData as any)?.license_detail || {};
  const nextBilling = (planData as any)?.next_billing_details || {};
  const ownPlanUuid = planDetail?.plan_uuid || (user as any)?.company_info?.plan_uuid;
  const rows = useMemo(() => (Array.isArray(planRows) ? (planRows as any[]) : []), [planRows]);
  const planRecord = useMemo(() => rows.find((row) => row?.uuid === ownPlanUuid), [rows, ownPlanUuid]);

  const real = useMemo<Statement>(
    () => buildStatement({ planDetail, licenceDetail, nextBilling, planRecord, transactions: transactions as any[], wallet: (user as any)?.company_info?.amount }),
    [planDetail, licenceDetail, nextBilling, planRecord, transactions, user],
  );
  const nothingCharged = real.sections.every((s) => s.lines.length === 0);

  /* Off by default for everyone; an administrator with nothing on the real
     statement yet lands on the example first, since an empty page reviews
     nothing. Their choice is remembered for the session. */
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

  const statement = useMemo<Statement>(
    () => (exampleOn ? exampleStatement(rows, new Date(), addonCatalogue) : real),
    [exampleOn, rows, real, addonCatalogue],
  );

  if (isPlanPending || isTxnPending) {
    return (
      <div className="flex h-full w-full items-center justify-center p-5">
        <Loader variant="blue" size="lg" />
      </div>
    );
  }

  /* A statement that could not be loaded must say so. Rendering the page
     anyway would fill every figure with a zero and tell somebody they had been
     charged nothing and had no allowances — both untrue. */
  if (isPlanError || isTxnError) {
    return (
      <AdminPage section="Billing" title="Statement of account" description="Everything charged and consumed on this account so far.">
        <div className="mcm-soa">
          <section className="mcm-soa-card">
            <div className="mcm-soa-card-h">
              <div>
                <h2>Your statement could not be loaded</h2>
                <p>Nothing is wrong with your account and no payment has been affected. Reload the page — if it keeps happening, the Invoices screen lists the same charges.</p>
              </div>
            </div>
          </section>
        </div>
      </AdminPage>
    );
  }

  const start = statement.period.start ? moment(statement.period.start) : null;
  const end = statement.period.end ? moment(statement.period.end) : null;
  const due = statement.summary.dueDate ? moment(statement.summary.dueDate) : null;

  return (
    <AdminPage
      section="Billing"
      title="Statement of account"
      description={start && end ? `Billing period ${start.format('D MMM')} – ${end.format('D MMM YYYY')}.` : 'Everything charged and consumed on this account so far.'}
      actions={
        IS_ADMIN ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setShowExample(!exampleOn)}>
            {exampleOn ? 'Show my real statement' : 'Show an example statement'}
          </Button>
        ) : undefined
      }
    >
      <div className="mcm-soa">
        {statement.example ? (
          <div className="mcm-soa-example" role="status">
            <strong>Example only.</strong> A sample bill for an {statement.plan.seats}-seat {statement.plan.name} account with every add-on, priced from the real plans and catalogue with invented quantities. Not your charges.
          </div>
        ) : null}

        <section className="mcm-soa-card">
          <div className="mcm-soa-card-h">
            <div>
              <h2>Billing summary</h2>
              <p>
                {statement.plan.name}
                {statement.plan.seats !== null ? ` · ${statement.plan.seats} seats` : ''}
                {statement.plan.price !== null ? ` · ${moneyOrUnavailable(statement.plan.price)} a seat per ${statement.plan.per}` : ''}
                {statement.plan.trial ? ' · trial' : ''}
              </p>
            </div>
          </div>
          <div className="mcm-soa-figures">
            <div className={`mcm-soa-fig${(statement.summary.totalDue ?? 0) > 0 ? ' warn' : ''}`}>
              <span className="mcm-soa-fig-l">Total balance due</span>
              <span className="mcm-soa-fig-v">{statement.summary.totalDue === null ? '$0.00' : moneyOrUnavailable(statement.summary.totalDue)}</span>
              <span className="mcm-soa-fig-s">{(statement.summary.totalDue ?? 0) > 0 ? 'Raised, not yet taken' : 'Nothing owing'}</span>
            </div>
            <div className="mcm-soa-fig">
              <span className="mcm-soa-fig-l">Due date</span>
              <span className="mcm-soa-fig-v">{due ? due.format('D MMM YYYY') : '—'}</span>
              <span className="mcm-soa-fig-s">Next billing date</span>
            </div>
            <div className="mcm-soa-fig">
              <span className="mcm-soa-fig-l">Credits applied</span>
              <span className="mcm-soa-fig-v">{moneyOrUnavailable(statement.summary.creditsApplied)}</span>
              <span className="mcm-soa-fig-s">Top-ups, refunds, promotions</span>
            </div>
            <div className="mcm-soa-fig">
              <span className="mcm-soa-fig-l">Total tax</span>
              <span className="mcm-soa-fig-v">{moneyOrUnavailable(statement.summary.totalTax)}</span>
              <span className="mcm-soa-fig-s">Included in the charges</span>
            </div>
          </div>
          {/* The wallet and any failed payment sit under the four figures rather
              than among them: the reference prints four, and a prepaid balance
              is context for the bill, not a line of it. */}
          <p className="mcm-soa-note">
            Wallet balance {moneyOrUnavailable(statement.summary.wallet)} available
            {(statement.summary.pending ?? 0) > 0 ? ` · ${moneyOrUnavailable(statement.summary.pending)} still processing` : ''}
            {(statement.summary.failed ?? 0) > 0 ? ` · ${moneyOrUnavailable(statement.summary.failed)} in failed payments needs another attempt` : ''}
          </p>
        </section>

        {statement.sections.map((section) => (
          <BillSectionTable key={section.id} section={section} />
        ))}

        <section className="mcm-soa-card">
          <div className="mcm-soa-card-h">
            <div>
              <h2>Included in the plan, and how much is used</h2>
              <p>What the plan bundles this period. Anything beyond these is charged in "Usage beyond the plan".</p>
            </div>
          </div>
          <div className="mcm-soa-meters">
            {statement.allowances.map((line) => (
              <AllowanceMeter key={line.label} line={line} />
            ))}
          </div>
        </section>
      </div>
    </AdminPage>
  );
};

export default StatementOfAccount;
