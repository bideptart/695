/* A company's plan: Companies -> a company -> Plan Details.
 *
 * What the company is on and its terms; what it holds; what it will be billed
 * next; a plan change or cancellation that is waiting; its fax lines; and the
 * last things administrators did to it. Read-only: changing the plan is done
 * from Manage, on the Companies list.
 *
 * Everything shown is the server's. overview.ts reads the answer, decides the
 * words and has the tests; nothing is added up here and no figure is supplied.
 * "Not set" and "Could not be worked out" are said in words, never as 0 - the
 * tab this replaces printed "$0 / mo" for every company, from a field the
 * server does not send.
 *
 * A server that does not have the overview yet still has the company record
 * and the administrator actions. Then the page shows those, and says ONCE, at
 * the top, what waits for the server update - not a box per missing part.
 */
import { useCallback, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { AccessDenied, FailureNotice, StateNotice } from "../BackOffice/Notice";
import { Pill, type PillTone } from "../BackOffice/Pill";
import { NEEDS_UPDATE_TITLE, readFailure } from "../BackOffice/failure";
import { useAccess } from "../BackOffice/useAccess";
import FaxLinesPanel from "../FaxLines/FaxLinesPanel";
import { getCompanyHistory, getCompanyOverview } from "./action";
import {
  BEFORE_TAX,
  CANCELLING_TEXT,
  MISSING_WITHOUT_OVERVIEW,
  heldAddonRows,
  historyFromOpsRows,
  historyRows,
  nextBillLines,
  overviewFromCompanyRecord,
  pendingWords,
  planTerms,
  readOverview,
  type HistoryRow,
  type Term,
} from "./overview";

const PERMISSION = "company.view";

const TONE: Record<Term["tone"], PillTone | null> = { plain: null, good: "green", warn: "amber", bad: "red" };

const Card = ({ title, aside, children, testId }: { title: string; aside?: ReactNode; children: ReactNode; testId?: string }) => (
  <section className="min-w-0 shrink-0 rounded-xl border border-grey-300 bg-white" data-testid={testId}>
    <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-grey-300 px-4 py-2.5">
      <h2 className="text-[14px]! font-semibold leading-5 text-secondary">{title}</h2>
      {aside ? <span className="text-[12px] leading-4 text-grey-700">{aside}</span> : null}
    </header>
    {children}
  </section>
);

const Quiet = ({ children }: { children: ReactNode }) => <div className="px-4 py-4 text-[13px] leading-5 text-grey-800">{children}</div>;

const Skeleton = ({ rows }: { rows: number }) => (
  <div className="px-4 py-3" aria-hidden="true">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex h-9 items-center justify-between gap-6 border-b border-grey-300 last:border-b-0">
        <span className="h-3 w-28 animate-pulse rounded bg-[#eef1f5]" />
        <span className="h-3 w-24 animate-pulse rounded bg-[#eef1f5]" />
      </div>
    ))}
  </div>
);

const Terms = ({ terms }: { terms: Term[] }) => (
  <dl className="grid grid-cols-1 gap-x-8 px-4 py-1 md:grid-cols-2">
    {terms.map((term) => {
      const tone = TONE[term.tone];
      return (
        <div key={term.key} className="flex min-w-0 items-start justify-between gap-4 border-b border-grey-300 py-2.5 last:border-b-0 md:[&:nth-last-child(-n+2)]:border-b-0"
          data-term={term.key}
        >
          <dt className="shrink-0 text-[13px] leading-5 text-grey-800">{term.label}</dt>
          <dd className="min-w-0 text-right text-[13px] leading-5">
            {tone ? (
              <Pill tone={tone}>{term.value}</Pill>
            ) : (
              <span className={`break-words ${term.inWords ? "text-grey-700" : "font-medium text-secondary"}`}>{term.value}</span>
            )}
            {term.detail ? <span className="mt-0.5 block text-[12px] leading-4 text-grey-700">{term.detail}</span> : null}
          </dd>
        </div>
      );
    })}
  </dl>
);

const ADDON_TONE = { good: "green", warn: "amber", plain: "slate" } as const;

const History = ({ rows }: { rows: HistoryRow[] }) => (
  <ul className="max-h-[340px] overflow-y-auto">
    {rows.map((row) => (
      <li key={row.key} className="border-b border-grey-300 px-4 py-2.5 last:border-b-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <span className="text-[13px] font-semibold leading-5 text-secondary">{row.action}</span>
          <span className="text-[12px] leading-4 tabular-nums text-grey-700">{row.when}</span>
        </div>
        {row.detail ? <div className="mt-0.5 break-words text-[13px] leading-5 text-grey-800">{row.detail}</div> : null}
        <div className="mt-0.5 break-words text-[12px] leading-4 text-grey-700">{row.who}</div>
      </li>
    ))}
  </ul>
);

interface CompanyContext {
  companyInfo?: unknown;
  companyUUID?: string;
}

const CompanyPlan = () => {
  const { can } = useAccess();
  const allowed = can(PERMISSION);
  const { companyInfo, companyUUID } = (useOutletContext() as CompanyContext | null) ?? {};
  /* The company's id is an opaque key: taken from the address as the router
     read it, and sent on exactly so - never checked against the shape of a GUID. */
  const { id: idInAddress } = useParams();
  const uuid = idInAddress ?? companyUUID ?? "";
  const [faxNeedsUpdate, setFaxNeedsUpdate] = useState(false);
  const onFaxLacksIt = useCallback(() => setFaxNeedsUpdate(true), []);

  const overviewQuery = useQuery({
    queryKey: ["companyPlanTab", "overview", uuid],
    queryFn: async () => readOverview(await getCompanyOverview(uuid)),
    enabled: Boolean(uuid) && allowed,
  });

  const failure = overviewQuery.error ? readFailure(overviewQuery.error) : null;
  const overviewLacking = failure?.kind === "needs-update";
  const fromOverview = overviewQuery.data ?? null;
  /* Without the overview - not there yet, or it failed - the company record still says the plan and its dates. */
  const overview = fromOverview ?? (failure ? overviewFromCompanyRecord(companyInfo) : null);

  /* The administrator actions come with the overview; a server without it has them on their own route. */
  const historyQuery = useQuery({
    queryKey: ["companyPlanTab", "history", uuid],
    queryFn: async () => historyFromOpsRows(await getCompanyHistory(uuid)),
    enabled: Boolean(uuid) && allowed && Boolean(failure) && failure?.kind !== "refused",
  });

  if (!allowed) return <AccessDenied permission={PERMISSION} />;

  const loading = overviewQuery.isPending && Boolean(uuid);
  const refused = failure?.kind === "refused";
  const waiting = overview && overview.pending !== undefined ? pendingWords(overview.pending, overview.pendingUnread) : null;
  const bill = overview?.nextBill ?? null;
  /* No seat count beside the plan line: the bill is for the seats the renewal
     will charge, which is fewer than the company's seats while some are being
     given up, and the overview does not carry that figure. */
  const billLines = bill ? nextBillLines(bill, { planName: overview?.plan.name }) : null;
  const held = overview?.addons ? heldAddonRows(overview.addons) : null;
  const history: HistoryRow[] | null = fromOverview?.history ? historyRows(fromOverview.history) : (historyQuery.data ?? null);
  const historyFailure = historyQuery.error ? readFailure(historyQuery.error) : null;
  const historyLoading = Boolean(failure) && !refused && historyQuery.isPending;

  const missing = [overviewLacking ? MISSING_WITHOUT_OVERVIEW : null, faxNeedsUpdate ? "its fax lines" : null].filter(Boolean) as string[];

  return (
    <section
      className="flex h-full w-[calc(100%_-_13rem)] min-w-0 flex-col gap-4 overflow-y-auto overflow-x-hidden rounded-lg border border-grey-300 bg-white p-3 sm:p-4"
      data-testid="company-plan"
    >
      <header className="min-w-0 shrink-0">
        <h2 className="text-[18px]! font-semibold leading-6 tracking-tight text-secondary">Plan details</h2>
        <div className="mt-0.5 break-words text-[13px] leading-5 text-grey-800">
          What this company is on, what it holds and what it will be billed next. To change its plan, use Manage at the top of this page.
        </div>
      </header>

      {loading ? (
        /* One block while the first answer is on its way: the cards it will
           become are not known yet (a server without the overview shows
           fewer), so none of them is drawn early and then moved. */
        <div key="loading" className="flex shrink-0 flex-col gap-4" role="status" aria-label="Loading the plan details" data-testid="company-plan-loading">
          <Card title="The plan and its terms">
            <Skeleton rows={4} />
          </Card>
          <Card title="What it holds">
            <Skeleton rows={3} />
          </Card>
          <Card title="Next bill">
            <Skeleton rows={3} />
          </Card>
        </div>
      ) : null}

      {missing.length > 0 ? (
        <div className="shrink-0 rounded-xl border border-[#c9dcf7] bg-[#f3f8ff] px-4" data-testid="company-plan-needs-update">
          <StateNotice tone="update" title={NEEDS_UPDATE_TITLE} compact>
            This server&rsquo;s admin API does not have these parts yet, so they are not shown: {missing.join("; and ")}. They arrive with the
            server update. Everything below is what the server has today.
          </StateNotice>
        </div>
      ) : null}

      {failure && !overviewLacking ? (
        <div className="shrink-0 rounded-xl border border-grey-300 px-4">
          <FailureNotice compact failure={failure} what="what this company is on and holds" permission={PERMISSION} onRetry={() => void overviewQuery.refetch()} />
        </div>
      ) : null}

      {refused || loading ? null : (
        <>
          <Card title="The plan and its terms" testId="company-plan-terms">
            {overview ? <Terms terms={planTerms(overview)} /> : <Quiet>The company record has not loaded.</Quiet>}
          </Card>

          {waiting ? (
            <Card title="Waiting" testId="company-plan-waiting">
              {waiting.waiting ? (
                <div className="flex items-start gap-3 px-4 py-3">
                  <Pill tone="amber">{waiting.cancellation ? "Cancellation" : "Plan change"}</Pill>
                  <div className="min-w-0 text-[13px] leading-5">
                    <div className="break-words font-medium text-secondary">{waiting.headline}</div>
                    {waiting.detail ? <div className="text-grey-800">{waiting.detail}</div> : null}
                  </div>
                </div>
              ) : waiting.unread ? (
                /* Not "nothing is waiting": the server could not read it, and a cancellation may be. */
                <div className="px-4 py-3 text-[13px] leading-5" data-testid="company-plan-waiting-unread">
                  <div className="font-medium text-grey-800">{waiting.headline}</div>
                  <div className="text-grey-700">{waiting.detail}</div>
                </div>
              ) : (
                <Quiet>{waiting.headline}</Quiet>
              )}
            </Card>
          ) : null}

          {fromOverview && !held ? (
            <Card title="What it holds" testId="company-plan-holds">
              <Quiet>The server could not say what this company holds. This is not the same as holding nothing.</Quiet>
            </Card>
          ) : null}

          {held ? (
            <Card title="What it holds" aside={`${held.length} ${held.length === 1 ? "add-on" : "add-ons"}`} testId="company-plan-holds">
              {held.length > 0 ? (
                <div>
                  <div className="hidden grid-cols-[minmax(0,2fr)_70px_minmax(0,1.6fr)_110px_120px] gap-3 border-b border-grey-300 bg-[#f8fafc] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700 md:grid">
                    <span>Add-on</span>
                    <span className="text-right">Quantity</span>
                    <span>Price</span>
                    <span>Status</span>
                    <span>Ends on</span>
                  </div>
                  {held.map((addon) => (
                    <div
                      key={addon.key}
                      className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-grey-300 px-4 py-2.5 text-[13px] leading-5 last:border-b-0 md:grid-cols-[minmax(0,2fr)_70px_minmax(0,1.6fr)_110px_120px] md:items-center"
                      data-addon={addon.key}
                    >
                      <span className="col-span-2 min-w-0 break-words font-medium text-secondary md:col-span-1">{addon.name}</span>
                      <span className="tabular-nums text-grey-800 md:text-right">
                        <span className="text-grey-700 md:hidden">Quantity </span>
                        {addon.quantity}
                      </span>
                      <span className={`min-w-0 break-words ${addon.priceInWords ? "text-grey-700" : "text-grey-800"}`}>{addon.price}</span>
                      <span>
                        <Pill tone={ADDON_TONE[addon.tone]}>{addon.status}</Pill>
                      </span>
                      <span className="text-grey-800">
                        <span className="text-grey-700 md:hidden">Ends on </span>
                        {addon.endsOn}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <Quiet>This company holds no add-ons.</Quiet>
              )}
            </Card>
          ) : null}

          {fromOverview ? (
            <Card title="Next bill" aside={BEFORE_TAX} testId="company-plan-next-bill">
              {billLines ? (
                <div>
                  {waiting?.cancellation ? <div className="border-b border-grey-300 px-4 py-2.5 text-[13px] leading-5 text-[#8a5f0b]">{CANCELLING_TEXT}</div> : null}
                  {billLines.map((line) => (
                    <div
                      key={line.key}
                      className={`flex items-start justify-between gap-4 border-b border-grey-300 px-4 py-2.5 text-[13px] leading-5 last:border-b-0 ${
                        line.kind === "total" ? "bg-[#f8fafc] font-semibold text-secondary" : ""
                      }`}
                      data-bill-line={line.kind}
                    >
                      <span className="min-w-0">
                        <span className="block break-words text-secondary">{line.label}</span>
                        {line.detail ? <span className="block text-[12px] font-normal leading-4 text-grey-700">{line.detail}</span> : null}
                      </span>
                      <span className={`shrink-0 text-right tabular-nums ${line.inWords ? "max-w-[50%] font-normal text-grey-700" : "text-secondary"}`}>
                        {line.value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <Quiet>The server sent no next bill for this company.</Quiet>
              )}
            </Card>
          ) : null}

          <Card title="Recent administrator actions" testId="company-plan-history">
            {historyLoading ? (
              <Skeleton rows={3} />
            ) : historyFailure ? (
              <div className="px-4">
                <FailureNotice compact failure={historyFailure} what="the administrator actions" permission={PERMISSION} onRetry={() => void historyQuery.refetch()} />
              </div>
            ) : history && history.length > 0 ? (
              <History rows={history} />
            ) : (
              <Quiet>
                {history
                  ? "No administrator has acted on this company yet."
                  : "The server could not read the administrator actions. This is not the same as there being none."}
              </Quiet>
            )}
          </Card>

          {/* Last, because it is the one part that loads on its own: when its rows land, nothing under it moves. */}
          {uuid ? (
            <div className={faxNeedsUpdate ? "hidden" : "flex min-w-0 shrink-0 flex-col gap-2"} data-testid="company-plan-fax">
              <h2 className="text-[14px]! font-semibold leading-5 text-secondary">Fax lines</h2>
              <FaxLinesPanel companyUuid={uuid} embedded onServerLacksIt={onFaxLacksIt} />
            </div>
          ) : null}
        </>
      )}
    </section>
  );
};

export default CompanyPlan;
