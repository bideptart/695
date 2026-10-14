/* Settings › Payment mode (Stripe): which companies of this organisation pay
 * in Stripe test mode and which in live, and moving them.
 *
 *   - At the top: the mode new companies start in, how many companies are in
 *     each, and whether each key set is complete (Stripe settings opens the
 *     keys).
 *   - The companies: search, All / Test / Live, a Test or Live tag on every
 *     row, its cards, automatic top-up and extra storage (what a switch warns
 *     about). Tick some, then Move to live / Move to test; or one row's own
 *     button. The switch opens in the drawer: what it would mean, the
 *     confirmation, the result.
 *   - The history: every key save, default change and switch, who and why.
 *
 * It works on the organisation opened with View (Organisations). On a server
 * without the update (apply-stripe-modes.sh) it says so.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useDispatch } from "react-redux";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, CreditCard, History, RefreshCw, Settings2 } from "lucide-react";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { ask } from "../BackOffice/quietClient";
import { readFailure } from "../BackOffice/failure";
import { Pill } from "../BackOffice/Pill";
import { FailureNotice, StateNotice } from "../BackOffice/Notice";
import SearchBox from "../BackOffice/SearchBox";
import Pager from "../BackOffice/Pager";
import { useBoxWidth } from "../BackOffice/useBoxWidth";
import SwitchCompaniesDrawer from "./SwitchCompaniesDrawer";
import StripeSettingsDrawer from "./StripeSettingsDrawer";
import { MODE_WORD, STRIPE_MODE_KEYS, readCompanies, readHistory, readOrganisation, type CompanyModeRow, type Mode } from "./paymentModes";

const ModeTag = ({ mode }: { mode: Mode | null }) => (mode ? <Pill tone={mode === "live" ? "green" : "amber"}>{MODE_WORD[mode]}</Pill> : <Pill tone="slate">Not set</Pill>);

const Figure = ({ label, value, testId }: { label: string; value: ReactNode; testId?: string }) => (
  <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[#e4e9f1] bg-white px-3 py-2.5" data-testid={testId}>
    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{label}</span>
    <span className="text-[14px] font-semibold text-secondary">{value}</span>
  </div>
);

const FILTERS: { key: "" | Mode; label: string }[] = [
  { key: "", label: "All" },
  { key: "test", label: "Test" },
  { key: "live", label: "Live" },
];

const facts = (row: CompanyModeRow) => {
  const out: string[] = [];
  out.push(`${row.cards} card${row.cards === 1 ? "" : "s"}${row.parkedCards ? `, ${row.parkedCards} kept aside` : ""}`);
  if (row.autoRechargeUsers) out.push("automatic top-up on");
  if (row.extraStorageGb) out.push(`${row.extraStorageGb} GB extra storage`);
  return out.join(" · ");
};

const PaymentModes = () => {
  const dispatch = useDispatch();
  const orgUuid = (typeof window !== "undefined" && window.localStorage.getItem("organisation_uuid")) || "";
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"" | Mode>("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [selected, setSelected] = useState<string[]>([]);
  const [box, width] = useBoxWidth<HTMLDivElement>();
  const asCards = width !== null && width < 900;

  const orgQuery = useQuery({
    queryKey: STRIPE_MODE_KEYS.org(orgUuid),
    queryFn: () => ask({ method: "POST", url: "admin/stripe-modes/organisation", data: { uuid: orgUuid } }),
    select: readOrganisation,
    enabled: Boolean(orgUuid),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const listQuery = useQuery({
    queryKey: [...STRIPE_MODE_KEYS.companies(orgUuid), search, filter, page, limit],
    queryFn: () => ask({ method: "POST", url: "admin/stripe-modes/companies", data: { uuid: orgUuid, search: search || undefined, mode: filter || undefined, page, limit } }),
    select: readCompanies,
    enabled: Boolean(orgUuid) && orgQuery.isSuccess,
    retry: false,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });
  const historyQuery = useQuery({
    queryKey: STRIPE_MODE_KEYS.history(orgUuid),
    queryFn: () => ask({ method: "POST", url: "admin/stripe-modes/audit", data: { uuid: orgUuid, limit: 50 } }),
    select: readHistory,
    enabled: Boolean(orgUuid) && orgQuery.isSuccess,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const org = orgQuery.data ?? null;
  const failure = orgQuery.isError ? readFailure(orgQuery.error) : null;
  const list = listQuery.data ?? null;
  const rows = useMemo(() => list?.rows ?? [], [list]);

  const openSwitch = (uuids: string[], to: Mode) =>
    dispatch(
      setOpenDrawer({
        content: (
          <SwitchCompaniesDrawer
            key={`${to}-${uuids.join(",")}`}
            orgUuid={orgUuid}
            companyUuids={uuids}
            to={to}
            drawerConfig={{ title: `Move ${uuids.length === 1 ? "a company" : `${uuids.length} companies`} to ${MODE_WORD[to].toLowerCase()}`, width: "min(calc(100vw - 1rem), max(40%, 36rem))", closeOnEsc: true }}
          />
        ),
        header: true,
      }),
    );
  const openSettings = () =>
    dispatch(
      setOpenDrawer({
        content: <StripeSettingsDrawer key={orgUuid} initialData={{ uuid: orgUuid }} drawerConfig={{ title: "Stripe settings (test and live)", width: "min(calc(100vw - 1rem), max(40%, 36rem))", closeOnEsc: true }} />,
        header: true,
      }),
    );

  const toggle = (uuid: string) => setSelected((was) => (was.includes(uuid) ? was.filter((u) => u !== uuid) : [...was, uuid]));
  const allOnPage = rows.length > 0 && rows.every((row) => selected.includes(row.uuid));

  if (!orgUuid) {
    return (
      <section className="flex h-full w-full min-w-0 items-start justify-center overflow-y-auto bg-white">
        <StateNotice tone="empty" title="Open an organisation first">
          Payment mode works on one organisation at a time. Go to Organisations and choose View on the one you want.
        </StateNotice>
      </section>
    );
  }

  return (
    <section className="flex h-full w-full min-w-0 flex-col gap-3 overflow-y-auto bg-[#f4f7fb] p-3 sm:p-4" data-testid="payment-modes">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-600 text-primary ring-1 ring-inset ring-[#d7eef6]">
            <CreditCard className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-[18px]! font-semibold leading-6 text-secondary">Payment mode (Stripe)</h1>
            <p className="text-[12.5px]! leading-[18px] text-grey-700">Which companies pay in Stripe test mode, and which for real.</p>
          </div>
        </div>
        <button type="button" onClick={openSettings} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-[#d5e3ec] bg-white px-3 text-[13px] font-medium text-secondary hover:border-primary hover:text-primary-500">
          <Settings2 className="h-4 w-4" aria-hidden="true" /> Stripe settings
        </button>
      </header>

      {failure ? (
        failure.kind === "needs-update" ? (
          <StateNotice tone="update" title="Payment modes come with a server update" testId="payment-modes-needs-update">
            Until apply-stripe-modes.sh is installed every company pays with the organisation's one key set, and companies cannot be moved between test and live.
          </StateNotice>
        ) : (
          <FailureNotice failure={failure} what="the payment modes" onRetry={() => orgQuery.refetch()} />
        )
      ) : null}

      {org ? (
        <div className="grid min-w-0 grid-cols-2 gap-2 md:grid-cols-4" data-testid="payment-mode-figures">
          <Figure label="New companies start in" value={<ModeTag mode={org.defaultMode} />} testId="figure-default" />
          <Figure label="Companies in test" value={org.companies.test} testId="figure-test" />
          <Figure label="Companies in live" value={org.companies.live} testId="figure-live" />
          <Figure
            label="Keys"
            testId="figure-keys"
            value={
              <span className="flex flex-wrap gap-1.5">
                <Pill tone={org.sets.test.complete ? "green" : "amber"}>Test {org.sets.test.complete ? "ready" : "missing"}</Pill>
                <Pill tone={org.sets.live.complete ? "green" : "amber"}>Live {org.sets.live.complete ? "ready" : "missing"}</Pill>
              </span>
            }
          />
        </div>
      ) : null}

      {org ? (
        <div ref={box} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-[#e4e9f1] bg-white p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <SearchBox id="payment-modes-search" label="Search companies" placeholder="Search a company or a user's e-mail" onSearch={(text) => { setSearch(text); setPage(1); }} className="min-w-[12rem] flex-1" />
            <div role="tablist" aria-label="Show companies in" className="inline-flex rounded-xl border border-[#e4e9f1] bg-[#f8fbfd] p-0.5">
              {FILTERS.map((f) => (
                <button key={f.label} type="button" role="tab" aria-selected={filter === f.key} onClick={() => { setFilter(f.key); setPage(1); setSelected([]); }} className={`h-8 rounded-lg px-3 text-[12.5px] font-semibold ${filter === f.key ? "bg-white text-secondary shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-grey-700"}`}>
                  {f.label}
                </button>
              ))}
            </div>
            <button type="button" aria-label="Refresh" title="Refresh" onClick={() => { orgQuery.refetch(); listQuery.refetch(); historyQuery.refetch(); }} className="grid h-9 w-9 place-items-center rounded-xl border border-[#d5e3ec] bg-white text-secondary hover:border-primary">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {selected.length ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-[#cfe9f2] bg-[#f0f9fc] px-3 py-2" data-testid="selection-bar">
              <span className="mr-auto text-[13px] font-semibold text-secondary">{selected.length} selected</span>
              <button type="button" onClick={() => openSwitch(selected, "live")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-[12.5px] font-semibold text-white hover:bg-primary-500">
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" /> Move to live
              </button>
              <button type="button" onClick={() => openSwitch(selected, "test")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary bg-white px-3 text-[12.5px] font-semibold text-primary-500 hover:bg-primary-600">
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" /> Move to test
              </button>
              <button type="button" onClick={() => setSelected([])} className="text-[12.5px] font-medium text-grey-800 hover:text-primary-500">
                Clear
              </button>
            </div>
          ) : null}

          {listQuery.isError ? (
            <FailureNotice failure={readFailure(listQuery.error)} what="the companies" onRetry={() => listQuery.refetch()} compact />
          ) : listQuery.isPending ? (
            <div className="py-6 text-center text-[13px] text-grey-700">Loading the companies…</div>
          ) : !rows.length ? (
            <StateNotice tone="empty" title={search || filter ? "No company matches" : "No companies yet"} compact />
          ) : asCards ? (
            <ul aria-label="Companies and their payment mode" className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2" data-testid="mode-cards">
              {rows.map((row) => (
                <li key={row.uuid} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-[#e4e9f1] p-3" data-row-card>
                  <div className="flex min-w-0 items-start gap-2">
                    <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.uuid)} onChange={() => toggle(row.uuid)} className="mt-1 h-4 w-4 shrink-0 accent-[#009fc9]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold text-secondary">{row.name || "No name"}</div>
                      {row.firstUserEmail ? <div className="truncate text-[12px] text-grey-700">{row.firstUserEmail}</div> : null}
                    </div>
                    <ModeTag mode={row.mode} />
                  </div>
                  <span className="text-[12px] text-grey-700">{facts(row)}{row.followsDefault ? " · follows the default" : ""}</span>
                  <button type="button" onClick={() => openSwitch([row.uuid], row.mode === "live" ? "test" : "live")} className="inline-flex h-8 w-fit items-center gap-1.5 rounded-lg border border-[#d5e3ec] px-3 text-[12.5px] font-semibold text-secondary hover:border-primary hover:text-primary-500">
                    Move to {row.mode === "live" ? "test" : "live"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-xl border border-[#e4e9f1]">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-left" aria-label="Companies and their payment mode" data-testid="mode-table">
                <colgroup>
                  <col style={{ width: 44 }} />
                  <col />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 280 }} />
                  <col style={{ width: 140 }} />
                </colgroup>
                <thead>
                  <tr className="bg-[#f8fafc] text-[11.5px] font-semibold uppercase tracking-[0.05em] text-grey-700">
                    <th className="px-3 py-2">
                      <input type="checkbox" aria-label="Select every company on this page" checked={allOnPage} onChange={() => setSelected(allOnPage ? selected.filter((u) => !rows.some((r) => r.uuid === u)) : Array.from(new Set([...selected, ...rows.map((r) => r.uuid)])))} className="h-4 w-4 accent-[#009fc9]" />
                    </th>
                    <th className="px-3 py-2">Company</th>
                    <th className="px-3 py-2">Mode</th>
                    <th className="px-3 py-2">What a switch looks at</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.uuid} className="border-t border-[#eef1f5] hover:bg-[#f8fbfd]">
                      <td className="px-3 py-2.5 align-middle">
                        <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.uuid)} onChange={() => toggle(row.uuid)} className="h-4 w-4 accent-[#009fc9]" />
                      </td>
                      <td className="min-w-0 px-3 py-2.5 align-middle">
                        <div className="truncate text-[13px] font-semibold text-secondary" title={row.name}>{row.name || "No name"}</div>
                        {row.firstUserEmail ? <div className="truncate text-[12px] text-grey-700" title={row.firstUserEmail}>{row.firstUserEmail}</div> : null}
                      </td>
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-col items-start gap-0.5">
                          <ModeTag mode={row.mode} />
                          {row.followsDefault ? <span className="text-[11px] text-grey-700">follows the default</span> : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-middle text-[12.5px] text-grey-800">{facts(row)}</td>
                      <td className="px-3 py-2.5 text-right align-middle">
                        <button type="button" onClick={() => openSwitch([row.uuid], row.mode === "live" ? "test" : "live")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d5e3ec] px-3 text-[12.5px] font-semibold text-secondary hover:border-primary hover:text-primary-500">
                          Move to {row.mode === "live" ? "test" : "live"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list ? (
            <Pager noun="companies" page={page} limit={limit} total={list.total} shown={rows.length} busy={listQuery.isFetching} onPage={setPage} onLimit={(next) => { setLimit(next); setPage(1); }} />
          ) : null}
        </div>
      ) : null}

      {org ? (
        <details className="min-w-0 rounded-2xl border border-[#e4e9f1] bg-white p-3" data-testid="mode-history">
          <summary className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-secondary">
            <History className="h-4 w-4" aria-hidden="true" /> History
          </summary>
          {historyQuery.data && historyQuery.data.length ? (
            <ul className="mt-3 flex min-w-0 flex-col">
              {historyQuery.data.map((h, index) => (
                <li key={`${h.at}-${index}`} className="flex min-w-0 flex-col gap-0.5 border-t border-[#eef1f5] py-2 first:border-t-0">
                  <span className="text-[12.5px] font-semibold text-secondary">
                    {h.action}
                    {h.companyName ? ` · ${h.companyName}` : ""}
                    {h.from || h.to ? ` · ${h.from ?? "?"} → ${h.to ?? "?"}` : h.mode ? ` · ${h.mode}` : ""}
                  </span>
                  <span className="text-[12px] text-grey-700">
                    {h.at ? new Date(h.at).toLocaleString() : ""}
                    {h.by ? ` · ${h.by}` : ""}
                    {h.reason ? ` · "${h.reason}"` : ""}
                    {h.detail ? ` · ${h.detail}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[12.5px]! text-grey-700">Nothing yet.</p>
          )}
        </details>
      ) : null}
    </section>
  );
};

export default PaymentModes;
