import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useGetMyPlanDetails, useGetPlans } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import Loader from '@/components/custom/loader';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { ABSOLUTE } from '@/pages/admin-settings/billing/billing-sections';
import LicenseManagement from '@/pages/admin-settings/billing/plan/license-management';
import DIDList from '@/pages/admin-settings/billing/plan/dids-list';
import Storage from '@/pages/admin-settings/billing/plan/storage';
import AgentCosting from '@/pages/admin-settings/billing/plan/agent-costing';
import FaxUsage from '@/pages/admin-settings/billing/plan/fax-usage';
import { moneyOrUnavailable } from '@/lib/billing-money';
import { userLicenceView, type LicenceLine } from '@/lib/addons';
import { useQuery } from '@tanstack/react-query';
import { getAddonCatalogueQuiet, listCompanyAddonsQuiet } from '@/services/api';
import { readCatalogue } from '@/lib/addons';
import { heldLicenceLines, heldMonthlyTotal, includedAddonIds } from '@/lib/addon-purchase';
import { getFullFormateDate } from '@/lib/utils';
import '@/components/mcm/mcm-page.css';

/**
 * Billing ▸ Licences & resources.
 *
 * Reads as the "User licences" view of a phone-system bill: the plan's seats
 * as one licence line - quantity × the per-seat monthly rate from the plan
 * record - with what each seat includes nested under it, and the add-ons that
 * belong to the licence underneath that. The arithmetic is `userLicenceView`
 * in `lib/addons.ts`, tested there; this file prints it.
 *
 * The add-ons are the company's own rows from `POST /api/company-addon/list`:
 * one line each, quantity × the price that purchase renews at. One the
 * company's plan includes at no charge (the server's catalogue says so for
 * this plan) is printed as included, not at the price its row carries. Where
 * the rows cannot be read the line says so, rather than listing none.
 *
 * Below the licence view the live tabs: who holds each seat (assign, remove,
 * restore), the numbers on the account, storage, AI seat costs, and the fax
 * lines with the pages each has used of what it includes this month. They
 * read live data and are not built from the plan record.
 */

const TABS = [
  { key: 'licence', label: 'Licences' },
  { key: 'numbers', label: 'Numbers' },
  { key: 'storage', label: 'Storage' },
  { key: 'ai', label: 'AI' },
  { key: 'fax', label: 'Fax' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const LicenceRow = ({ line }: { line: LicenceLine }) => (
  <tr className={line.nested ? 'mcm-soa-nested' : undefined}>
    <td>
      <span className={line.nested ? 'mcm-soa-nested-l' : 'font-medium'}>{line.label}</span>
      {line.detail ? <span className="block text-xs text-gray-600">{line.detail}</span> : null}
    </td>
    <td className="num">
      {line.qty !== undefined && line.qty !== null && line.rate !== undefined && line.rate !== null
        ? `${line.qty} × ${moneyOrUnavailable(line.rate)}`
        : ''}
    </td>
    {/* "Included" is what a line with no charge of its own says: an allowance
        that comes with the seat, or an add-on the plan includes. A held add-on
        that IS charged prints its amount - it used to say "Included" too,
        beside its own quantity × rate, because every nested line did. */}
    <td className="num">{line.nested && line.amount === null ? 'Included' : moneyOrUnavailable(line.amount)}</td>
  </tr>
);

const BillingResources = () => {
  const [tab, setTab] = useState<TabKey>('licence');
  const { user } = useUser();
  const { data: planData = {}, isPending, isError } = useGetMyPlanDetails(undefined, true);
  /* The plan list always carries this company's own plan, even one taken off
     sale, so the seat rate can be read from its MONTHLY cost row. */
  const { data: planRows = [] } = useGetPlans();

  const planStatus = (user as any)?.company_info?.plan_status;
  const restrictPlan = planStatus === 'EXPIRED';

  const planDetail = (planData as any)?.current_plan_details || {};
  const licenceDetail = (planData as any)?.license_detail || {};
  const ownPlanUuid = planDetail?.plan_uuid || (user as any)?.company_info?.plan_uuid;
  const planRecord = useMemo(
    () => (Array.isArray(planRows) ? (planRows as any[]) : []).find((row) => row?.uuid === ownPlanUuid) ?? null,
    [planRows, ownPlanUuid],
  );

  /* The add-ons this company holds, from the add-on purchase API. Fails
     quietly where the endpoint is not live yet; the line then says so. */
  const { data: heldRows, isError: heldUnavailable } = useQuery({
    queryKey: ['companyAddons'],
    queryFn: () => listCompanyAddonsQuiet({}),
    select: (d) => (d?.data?.data?.result?.addons ?? []) as any[],
    retry: false,
  });
  /* Which add-ons this company's plan includes at no charge: the server's
     catalogue, as the company's plan sells it - the same rows, and the same
     cache entry, as the Add-ons page. Not read: nothing is claimed included. */
  const { data: addonCatalogue } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: readCatalogue,
    retry: false,
    staleTime: 60_000,
  });
  const includedIds = useMemo(() => includedAddonIds(addonCatalogue), [addonCatalogue]);
  const heldLines = useMemo(
    () => heldLicenceLines(heldRows, (d) => getFullFormateDate(d), includedIds),
    [heldRows, includedIds],
  );
  const heldTotal = useMemo(() => heldMonthlyTotal(heldRows, includedIds), [heldRows, includedIds]);

  const licences = useMemo(
    () =>
      userLicenceView({
        planRecord,
        planDetail,
        seats: licenceDetail?.total_licenses ?? planDetail?.licenses,
      }),
    [planRecord, planDetail, licenceDetail],
  );

  if (isPending) {
    return (
      <div className="flex h-full w-full items-center justify-center p-5">
        <Loader variant="blue" size="lg" />
      </div>
    );
  }

  /* Every tab below is built from the plan. Rendering them without it would show
     a company with no seats, no allowances and nothing on the bill — an account
     that looks cancelled. Better to say the read failed. */
  if (isError) {
    return (
      <AdminPage
        section="Billing"
        title="Licences & resources"
        description="What this account holds — seats, numbers, storage and AI usage — and who is using them."
      >
        <div className="p-3">
          <p className="text-sm font-semibold text-gray-900">Your plan details could not be loaded</p>
          <p className="mt-1 text-xs text-gray-600">
            Nothing about your account has changed and no seat has been affected. Reload the page —
            if it keeps happening, the Plan screen shows the same figures.
          </p>
        </div>
      </AdminPage>
    );
  }

  return (
    <AdminPage
      section="Billing"
      title="Licences & resources"
      description="What this account holds — seats, numbers, storage and AI usage — and who is using them."
      filters={
        <div className="ptabstrip">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={tab === entry.key ? 'on' : ''}
              onClick={() => setTab(entry.key)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'licence' ? (
        <>
          <div className="mcm-soa p-3 pb-0">
            <section className="mcm-soa-card">
              <div className="mcm-soa-card-h">
                <div>
                  <h2>User licences</h2>
                  <p>The plan seats this account holds, what each seat includes, and the add-ons that belong to the licence.</p>
                </div>
                <div className="mcm-soa-period">
                  <span className="mcm-soa-fig-l">Seats, a month</span>
                  <span className="mcm-soa-period-v">{moneyOrUnavailable(licences.monthly)}</span>
                </div>
              </div>
              <div className="tbl-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Licence</th>
                      <th className="num">Quantity × rate</th>
                      <th className="num">A month</th>
                    </tr>
                  </thead>
                  <tbody>
                    {licences.lines.map((line, i) => (
                      <LicenceRow key={`${line.label}-${i}`} line={line} />
                    ))}
                    {/* The add-on lines the reference bill nests under the
                        licence: one per add-on the company has bought, from the
                        add-on purchase API. Where that API is not live the line
                        says so instead of listing any. */}
                    {heldLines.length ? (
                      heldLines.map((line, i) => <LicenceRow key={`addon-${i}`} line={line} />)
                    ) : (
                      <tr className="mcm-soa-nested">
                        <td colSpan={2}>
                          <span className="mcm-soa-nested-l">Add-on licences</span>
                          <span className="block text-xs text-gray-600">
                            {heldUnavailable
                              ? 'Not itemised just now — the add-on record could not be read.'
                              : 'None on this plan yet.'}{' '}
                            <Link to={ABSOLUTE('add-ons')} className="font-medium text-primary hover:underline">
                              See what can be added
                            </Link>
                            .
                          </span>
                        </td>
                        <td className="num">{moneyOrUnavailable(heldUnavailable ? null : 0)}</td>
                      </tr>
                    )}
                    {heldLines.length ? (
                      <tr className="mcm-soa-subtotal">
                        <td colSpan={2}>Add-ons, a month</td>
                        <td className="num">{moneyOrUnavailable(heldTotal)}</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              {licences.rateNote || licences.billedYearly ? (
                <p className="mcm-soa-note px-[18px] pb-3">
                  {licences.rateNote ? `${licences.rateNote} ` : ''}
                  {licences.billedYearly
                    ? 'This account is billed yearly; the rate shown is the monthly list price, and the yearly charge is on the Statement.'
                    : ''}
                </p>
              ) : null}
            </section>
          </div>
          <LicenseManagement dataGetMyPlanDetails={planData} restrictPlan={restrictPlan} />
        </>
      ) : null}
      {tab === 'numbers' ? <DIDList /> : null}
      {tab === 'storage' ? <Storage /> : null}
      {tab === 'ai' ? <AgentCosting /> : null}
      {tab === 'fax' ? <FaxUsage /> : null}
    </AdminPage>
  );
};

export default BillingResources;
