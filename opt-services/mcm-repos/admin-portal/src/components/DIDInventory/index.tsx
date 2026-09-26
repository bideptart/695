//@ts-nocheck
/* Number stock.
 *
 * Numbers bought ahead of demand so sign-up and Add Number hand one over
 * instantly instead of ordering from the carrier mid-checkout. This is the
 * operator's view of that shelf: how much is left, where, and what it costs to
 * keep sitting there.
 *
 * COLOUR. One rule, because the first version broke it: colour here means
 * stock state and nothing else. Free is green, reserved is amber, sold is
 * slate, an empty shelf is red. There is no decorative accent, no tinted
 * cards, no gradient band - a screen whose four summary figures were four
 * different colours read as four unrelated boxes and made the one colour that
 * matters, an empty state, impossible to spot.
 *
 * It shows sold stock as well as free. "Where did that number go" is the
 * question an operator actually arrives with, and a screen listing only what is
 * left answers it with silence.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getInventoryLevels, getInventoryList } from "./action";

/* The only colours on the page. Tied to meaning, not to brand. */
const FREE = "#12805c";
const HELD = "#b07d18";
const SOLD = "#64748b";
const EMPTY = "#b42318";

const money = (n: number) =>
  `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n: number) => Number(n || 0).toLocaleString("en-US");

const TYPE_LABEL: Record<string, string> = { local: "Local", tollfree: "Toll-free" };

const STATUS_PILL: Record<string, { bg: string; fg: string; label: string }> = {
  free: { bg: "#e7f4ef", fg: FREE, label: "free" },
  held: { bg: "#fbf3e2", fg: HELD, label: "reserved" },
  sold: { bg: "#eef1f5", fg: SOLD, label: "sold" },
  failed: { bg: "#fbeaea", fg: EMPTY, label: "failed" },
  released: { bg: "#eef1f5", fg: SOLD, label: "released" },
  ordering: { bg: "#eef1f5", fg: SOLD, label: "ordering" },
};

const DIDInventory = () => {
  const [status, setStatus] = useState("");
  const [region, setRegion] = useState("");
  const [search, setSearch] = useState("");

  const { data: levelsRes, isLoading: levelsLoading } = useQuery({
    queryKey: ["didInventoryLevels"],
    queryFn: getInventoryLevels,
    refetchInterval: 60000,
  });

  const { data: listRes, isLoading: listLoading } = useQuery({
    queryKey: ["didInventoryList", status, region, search],
    queryFn: () =>
      getInventoryList({
        limit: 200,
        ...(status ? { status } : {}),
        ...(region ? { region_name: region } : {}),
        ...(search ? { search } : {}),
      }),
  });

  /* This portal's axios interceptor returns `response.data` - the body itself,
     not the axios envelope - so the payload sits one level shallower than in the
     tenant app. Both shapes accepted so a change there cannot blank the screen. */
  const levels = useMemo(
    () => levelsRes?.data?.result ?? levelsRes?.data?.data?.result ?? [],
    [levelsRes],
  );
  const rows = useMemo(
    () => listRes?.data?.result?.rows ?? listRes?.data?.data?.result?.rows ?? [],
    [listRes],
  );

  const totals = useMemo(() => {
    const t = { free: 0, held: 0, sold: 0, failed: 0, monthly: 0 };
    for (const l of levels) {
      t.free += Number(l.free || 0);
      t.held += Number(l.held || 0);
      t.sold += Number(l.sold || 0);
      t.failed += Number(l.failed || 0);
      t.monthly += Number(l.monthly_cost || 0);
    }
    return t;
  }, [levels]);

  const regions = useMemo(
    () => [...new Set(levels.map((l: any) => l.region).filter((r: string) => r && r !== "national"))].sort(),
    [levels],
  );

  const emptyBuckets = useMemo(() => levels.filter((l: any) => Number(l.free || 0) === 0), [levels]);

  const summary = [
    { label: "On the shelf", value: count(totals.free), note: "ready to sell", tone: totals.free ? FREE : EMPTY },
    { label: "Reserved", value: count(totals.held), note: "in a checkout now", tone: null },
    { label: "Sold", value: count(totals.sold), note: "taken by a customer", tone: null },
    { label: "Carrier cost", value: money(totals.monthly), note: "per month, before margin", tone: null },
  ];

  return (
    <section className="min-h-full w-full bg-canvas">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-6 sm:px-6">
        {/* A title, not a banner. The old gradient block took a third of the
            screen to say what one line says. */}
        <header>
          <h1 className="text-[24px] font-semibold tracking-tight text-secondary">Number stock</h1>
          <p className="mt-1 max-w-[70ch] text-[13px] text-grey-700">
            Numbers bought ahead of demand. Sign-up and Add Number hand these out instantly;
            the carrier is only called when a state runs dry.
          </p>
        </header>

        {/* One band, hairline-divided. Four separately tinted cards read as four
            unrelated things; these are four views of one shelf. */}
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-hairline bg-white shadow-[var(--shadow-card)] lg:grid-cols-4">
          {summary.map((s, i) => (
            <div
              key={s.label}
              className={`px-5 py-4 ${i % 2 === 1 ? "border-l border-hairline" : ""} ${
                i >= 2 ? "border-t border-hairline lg:border-t-0" : ""
              } ${i === 2 ? "lg:border-l" : ""} ${i === 3 ? "lg:border-l" : ""}`}
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-grey-600">{s.label}</p>
              <p
                className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight tabular-nums"
                style={{ color: s.tone || "#101828" }}
              >
                {s.value}
              </p>
              <p className="mt-1.5 text-[11px] text-grey-600">{s.note}</p>
            </div>
          ))}
        </div>

        {/* The one thing worth interrupting for. */}
        {!levelsLoading && emptyBuckets.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-4 py-3 text-[13px]"
            style={{ borderColor: "#f1c4c0", background: "#fdf4f3", color: "#7a2420" }}
          >
            <strong className="font-semibold">Out of stock:</strong>
            <span>
              {emptyBuckets
                .map((l: any) => (l.region === "national" ? "Toll-free" : l.region))
                .join(", ")}
            </span>
            <span className="text-[12px] opacity-80">
              — customers buying there fall back to the carrier, which is slower.
            </span>
          </div>
        )}

        <section className="rounded-xl border border-hairline bg-white shadow-[var(--shadow-card)]">
          <div className="flex items-baseline justify-between gap-3 border-b border-hairline px-5 py-4">
            <h2 className="text-[15px] font-semibold text-secondary">Stock by state</h2>
            <div className="flex items-center gap-4 text-[11px] text-grey-600">
              {[
                ["free", FREE],
                ["reserved", HELD],
                ["sold", SOLD],
              ].map(([label, c]) => (
                <span key={label} className="flex items-center gap-1.5">
                  <i className="h-2 w-2 rounded-full" style={{ background: c as string }} />
                  {label}
                </span>
              ))}
            </div>
          </div>

          {levelsLoading ? (
            <p className="px-5 py-6 text-[13px] text-grey-600">Loading…</p>
          ) : !levels.length ? (
            <p className="px-5 py-6 text-[13px] text-grey-700">Nothing in stock yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {levels.map((l: any) => {
                const free = Number(l.free || 0);
                const held = Number(l.held || 0);
                const sold = Number(l.sold || 0);
                const total = Math.max(1, Number(l.total || 0));
                return (
                  <div key={`${l.did_type}-${l.region}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <span className="w-44 shrink-0 text-[13px] font-medium text-secondary">
                      {l.region === "national" ? "Toll-free" : l.region}
                      <span className="ml-2 text-[11px] font-normal text-grey-600">
                        {l.region === "national" ? "national" : TYPE_LABEL[l.did_type] || l.did_type}
                      </span>
                    </span>

                    <div className="flex h-2 min-w-[120px] flex-1 overflow-hidden rounded-full" style={{ background: "#eef1f5" }}>
                      <span style={{ width: `${(free / total) * 100}%`, background: FREE }} />
                      <span style={{ width: `${(held / total) * 100}%`, background: HELD }} />
                      <span style={{ width: `${(sold / total) * 100}%`, background: SOLD }} />
                    </div>

                    <span className="w-[190px] shrink-0 text-right text-[12px] tabular-nums text-grey-700">
                      <strong className="text-[13px]" style={{ color: free ? FREE : EMPTY }}>
                        {free}
                      </strong>{" "}
                      free
                      {held ? <> · {held} reserved</> : null}
                      {sold ? <> · {sold} sold</> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-hairline bg-white shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
            <h2 className="text-[15px] font-semibold text-secondary">
              Every number
              <span className="ml-2 text-[12px] font-normal text-grey-600">{count(rows.length)} shown</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="inv-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Number, area code or city"
                className="h-9 w-60 rounded-lg border border-hairline px-3 text-[13px] outline-none focus:border-primary"
              />
              <select
                id="inv-region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-white px-2 text-[13px] outline-none focus:border-primary"
              >
                <option value="">All states</option>
                {regions.map((r: string) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <select
                id="inv-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-9 rounded-lg border border-hairline bg-white px-2 text-[13px] outline-none focus:border-primary"
              >
                <option value="">Any status</option>
                <option value="free">Free</option>
                <option value="held">Reserved</option>
                <option value="sold">Sold</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-grey-600">
                  <th className="border-b border-hairline px-5 py-2.5 font-medium">Number</th>
                  <th className="border-b border-hairline px-3 py-2.5 font-medium">Type</th>
                  <th className="border-b border-hairline px-3 py-2.5 font-medium">Where</th>
                  <th className="border-b border-hairline px-3 py-2.5 text-right font-medium">Per month</th>
                  <th className="border-b border-hairline px-3 py-2.5 font-medium">Status</th>
                  <th className="border-b border-hairline px-5 py-2.5 font-medium">Routing</th>
                </tr>
              </thead>
              <tbody>
                {listLoading ? (
                  <tr><td colSpan={6} className="px-5 py-8 text-center text-[13px] text-grey-600">Loading…</td></tr>
                ) : !rows.length ? (
                  <tr><td colSpan={6} className="px-5 py-8 text-center text-[13px] text-grey-700">Nothing matches that filter.</td></tr>
                ) : (
                  rows.map((r: any) => {
                    const pill = STATUS_PILL[r.status] || STATUS_PILL.sold;
                    return (
                      <tr key={r.uuid} className="border-b border-hairline last:border-0 hover:bg-[#f8fafc]">
                        <td className="px-5 py-2.5 font-medium tabular-nums text-secondary">+{r.did_number}</td>
                        <td className="px-3 py-2.5 text-grey-800">{TYPE_LABEL[r.did_type] || r.did_type}</td>
                        <td className="px-3 py-2.5 text-grey-800">
                          {r.area_code ? <span className="tabular-nums text-grey-600">({r.area_code}) </span> : null}
                          {r.area_name || r.region_name || "—"}
                          {r.region_name && r.area_name ? (
                            <span className="text-grey-600">, {r.region_name}</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-grey-800">{money(r.monthly_cost)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className="inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{ background: pill.bg, color: pill.fg }}
                          >
                            {pill.label}
                          </span>
                        </td>
                        <td className="px-5 py-2.5">
                          {r.trunk_attached ? (
                            <span className="text-[12px] text-grey-600">trunk attached</span>
                          ) : (
                            <span
                              className="text-[12px] font-semibold"
                              style={{ color: EMPTY }}
                              title="Calls to this number would not reach us"
                            >
                              no trunk
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </section>
  );
};

export default DIDInventory;
