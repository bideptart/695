/* The cards beside the charts: the plan mix, the number stock, what needs
 * attention, and the ways into the rest of the back office.
 */
import {
  BadgeDollarSign,
  BellRing,
  Boxes,
  Building2,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Clock3,
  LayoutGrid,
  Package,
  PauseCircle,
  PhoneCall,
  Printer,
  Video,
  ChevronRight,
  SearchCheck,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { StateNotice } from "../../BackOffice/Notice";
import { Pill } from "../../BackOffice/Pill";
import type { StockLevels } from "../../DIDInventory/stock";
import { Bone, CardLink, DashCard } from "../parts/Card";
import { sectionState } from "../parts/sectionState";
import { countText, moneyText, type AttentionItem, type AttentionTone, type PlanMix } from "../dashboard";
import { STOCK_PERMISSION, type Section } from "../useDashboardData";

const ListSkeleton = ({ rows = 5 }: { rows?: number }) => (
  <div className="flex flex-col gap-4 pt-1">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Bone className="mb-2 h-3" />
          <Bone className="h-1.5" />
        </div>
        <Bone className="h-4 w-10" />
      </div>
    ))}
  </div>
);

/* ---- plan mix ------------------------------------------------------------------------ */

const PLAN_ROWS = 5;

export const PlanMixCard = ({ section, className = "" }: { section: Section<PlanMix>; className?: string }) => {
  const waiting = sectionState(section, { what: "plans", skeleton: <ListSkeleton rows={PLAN_ROWS} /> });
  const mix = section.data;
  const top = mix ? mix.rows.slice(0, PLAN_ROWS) : [];
  const most = Math.max(1, ...top.map((row) => row.companies ?? 0));
  return (
    <DashCard
      id="plans"
      icon={ClipboardList}
      title="Plan mix"
      subtitle={mix ? `${countText(mix.plansActive)} active · ${countText(mix.plansOnPricingPage)} on the pricing page` : "Companies on each plan"}
      action={<CardLink to="/plans">Plans</CardLink>}
      className={className}
    >
      {waiting ?? (
        <div className={`flex min-h-0 flex-1 flex-col ${section.updating ? "opacity-70" : ""}`}>
          {!mix || mix.rows.length === 0 ? (
            <StateNotice tone="empty" title="No plans yet" compact>
              The server sent no plans.
            </StateNotice>
          ) : (
            <>
              {!mix.countsSent ? (
                <StateNotice tone="update" title="Companies per plan not counted" compact>
                  The admin API on this server does not count the companies on each plan yet. The plans are listed without a figure rather than with a guess.
                </StateNotice>
              ) : null}
              <ol className="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1" data-testid="plan-mix">
                {top.map((row) => (
                  <li key={row.id} className="flex min-w-0 items-center gap-3 rounded-lg py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="min-w-[4.5rem] truncate text-[13px] font-medium text-secondary" title={`${row.name} · ${row.line}`}>
                          {row.name}
                        </span>
                        {/* The product line gives way first when the row is short of room, and to the Deactivated pill. */}
                        {row.active ? (
                          <span className="min-w-0 shrink-[4] truncate text-[11.5px] text-grey-700" title={row.line}>
                            {row.line}
                          </span>
                        ) : null}
                        {!row.active ? <span className="shrink-0"><Pill tone="slate" dense>Deactivated</Pill></span> : null}
                      </div>
                      {mix.countsSent ? (
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#eef3f8]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out motion-reduce:transition-none"
                            style={{ width: `${row.companies ? Math.max(3, (row.companies / most) * 100) : 0}%` }}
                          />
                        </div>
                      ) : null}
                    </div>
                    {mix.countsSent ? (
                      <div className="w-[76px] shrink-0 text-right" title={row.companies === null ? "The server could not count the companies on this plan" : undefined}>
                        <div className="text-[14px] font-semibold leading-5 tabular-nums text-secondary">{row.companies === null ? "—" : countText(row.companies)}</div>
                        <div className="truncate text-[11.5px] leading-4 text-grey-700">
                          {row.companies === null ? "not counted" : row.activeCompanies === null ? (row.companies === 1 ? "company" : "companies") : `${countText(row.activeCompanies)} active`}
                        </div>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ol>
              <div className="mt-2 flex min-w-0 items-center justify-between gap-3 border-t border-[#eef1f5] pt-3 text-[12.5px] text-grey-700">
                <span className="truncate">
                  {mix.companiesOnPlans !== null ? `${countText(mix.companiesOnPlans)} companies on ${countText(mix.rows.length)} plans` : `${countText(mix.rows.length)} plans`}
                </span>
                {mix.rows.length > PLAN_ROWS ? <span className="shrink-0">{countText(mix.rows.length - PLAN_ROWS)} more in Plans</span> : null}
              </div>
            </>
          )}
        </div>
      )}
    </DashCard>
  );
};

/* ---- number stock ----------------------------------------------------------------------- */

const STOCK_PARTS: { key: "inUse" | "notInUse" | "expired" | "released"; label: string; note: string; colour: string }[] = [
  { key: "inUse", label: "Sold, in use", note: "routed to a person or a call flow", colour: "#009fc9" },
  { key: "notInUse", label: "Not in use", note: "on the shelf, held, or routed to nobody", colour: "#9ad8ea" },
  { key: "expired", label: "Expired", note: "not on sale", colour: "#ff9500" },
  { key: "released", label: "Released", note: "not on sale", colour: "#d0d5dd" },
];

export const StockCard = ({ section, className = "" }: { section: Section<StockLevels>; className?: string }) => {
  const waiting = sectionState(section, { what: "number stock", permission: STOCK_PERMISSION, skeleton: <ListSkeleton rows={4} /> });
  const totals = section.data?.totals ?? null;
  const known = totals ? STOCK_PARTS.reduce((sum, part) => sum + (totals[part.key] ?? 0), 0) : 0;
  /* A whole only when every part was sent: shares of a part-total would mislead. */
  const whole = totals !== null && STOCK_PARTS.every((part) => totals[part.key] !== null);
  const dry = section.data?.runDry ?? [];
  return (
    <DashCard
      id="stock"
      icon={Boxes}
      title="Number stock"
      subtitle={whole && known > 0 ? `${countText(known)} numbers held` : "Every number the platform holds"}
      action={<CardLink to="/did-inventory">Stock</CardLink>}
      className={className}
    >
      {waiting ?? (
        <div className={`flex min-h-0 flex-1 flex-col gap-4 ${section.updating ? "opacity-70" : ""}`}>
          {!totals || known === 0 ? (
            <StateNotice tone="empty" title="No numbers in stock" compact>
              The stock levels came back empty.
            </StateNotice>
          ) : (
            <>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#eef3f8]" role="img" aria-label={STOCK_PARTS.map((part) => `${part.label}: ${totals[part.key] ?? "not sent"}`).join(", ")} data-testid="stock-meter">
                {STOCK_PARTS.map((part) => {
                  const value = totals[part.key];
                  if (!value) return null;
                  return <span key={part.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(value / known) * 100}%`, background: part.colour }} />;
                })}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                {STOCK_PARTS.map((part) => {
                  const value = totals[part.key];
                  return (
                    <div key={part.key} className="min-w-0" title={`${part.label}: ${part.note}`}>
                      <dt className="flex min-w-0 items-center gap-1.5 text-[12px] text-grey-700">
                        <i aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: part.colour }} />
                        <span className="truncate">{part.label}</span>
                      </dt>
                      <dd className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="text-[17px] font-semibold leading-6 tabular-nums text-secondary">{value === null ? "—" : countText(value)}</span>
                        {value === null ? <span className="text-[11.5px] text-grey-700">not sent</span> : whole ? <span className="text-[11.5px] tabular-nums text-grey-700">{Math.round((value / known) * 100)}%</span> : null}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <StockByPlace levels={section.data!.levels} />
              <div className="mt-auto flex flex-col gap-2 border-t border-[#eef1f5] pt-3">
                <div className="flex min-w-0 items-baseline justify-between gap-3 text-[12.5px]">
                  <span className="truncate text-grey-700">Carrier cost, a month</span>
                  <span className="shrink-0 font-semibold tabular-nums text-secondary" data-testid="stock-monthly">
                    {totals.monthly === null ? "Not sent" : moneyText(totals.monthly)}
                  </span>
                </div>
                {dry.length ? (
                  <div className="flex min-w-0 items-center gap-2 text-[12.5px]">
                    <Pill tone="amber" dense>
                      Run out
                    </Pill>
                    <span className="truncate text-grey-800" title={dry.join(", ")}>
                      {dry.slice(0, 2).join(", ")}
                      {dry.length > 2 ? ` and ${dry.length - 2} more` : ""}
                    </span>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      )}
    </DashCard>
  );
};

/* Where the stock is: the regions and types holding the most numbers, each with how much of it is in use. */
const StockByPlace = ({ levels }: { levels: StockLevels["levels"] }) => {
  const rows = levels
    .filter((level) => level.total !== null && level.total > 0)
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  if (!rows.length) return null;
  const shown = rows.slice(0, 6);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5" data-testid="stock-by-place">
      <div className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-grey-700">Most held</div>
      <ul className="-mr-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
        {shown.map((level) => {
          const share = level.inUse !== null && level.total ? Math.min(100, (level.inUse / level.total) * 100) : 0;
          return (
            <li key={level.key} className="min-w-0">
              <div className="flex min-w-0 items-baseline justify-between gap-3 text-[12.5px]">
                <span className="min-w-0 truncate text-secondary" title={`${level.region} · ${level.type}`}>
                  {level.region} <span className="text-grey-700">· {level.type}</span>
                </span>
                <span className="shrink-0 tabular-nums text-grey-800">
                  {level.inUse === null ? "—" : countText(level.inUse)} <span className="text-grey-700">of {countText(level.total as number)} in use</span>
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#eef3f8]" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > shown.length ? <div className="text-[12px] text-grey-700">{countText(rows.length - shown.length)} more in Number stock</div> : null}
    </div>
  );
};

/* ---- what needs attention --------------------------------------------------------------------- */

const TONE: Record<AttentionTone, { icon: LucideIcon; chip: string }> = {
  red: { icon: CircleAlert, chip: "bg-[#fdf1f0] text-[#b42318]" },
  amber: { icon: Clock3, chip: "bg-[#fbf3e2] text-[#8a5f0b]" },
  slate: { icon: PauseCircle, chip: "bg-[#eef1f5] text-[#475467]" },
};

export const AttentionCard = ({
  items,
  loading,
  unchecked,
  className = "",
}: {
  items: AttentionItem[];
  loading: boolean;
  /** What could not be looked at, in words ("companies", "number stock"). */
  unchecked: string[];
  className?: string;
}) => (
  <DashCard
    id="attention"
    icon={BellRing}
    title="Needs attention"
    subtitle={loading ? "Checking…" : items.length ? `${countText(items.length)} ${items.length === 1 ? "thing" : "things"} to look at` : "From what the server sent"}
    className={className}
  >
    {loading ? (
      <ListSkeleton rows={4} />
    ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        {items.length ? (
          <ul className="-mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-0" data-testid="attention-list">
            {items.map((item) => {
              const tone = TONE[item.tone];
              const Icon = tone.icon;
              return (
                <li key={item.key}>
                  <Link
                    to={item.to}
                    className="group flex min-w-0 items-start gap-3 rounded-xl px-2 py-2.5 outline-none transition-colors hover:bg-[#f6f9fc] focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
                    data-testid={`attention-${item.key}`}
                  >
                    <span className={`mt-px grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tone.chip}`}>
                      <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium leading-5 text-secondary">{item.title}</span>
                      <span className="block truncate text-[12px] leading-[17px] text-grey-700" title={item.detail}>
                        {item.detail}
                      </span>
                    </span>
                    <ChevronRight className="mt-1.5 h-4 w-4 shrink-0 text-grey-400 transition-transform group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center" data-testid={unchecked.length ? "attention-partial" : "attention-clear"}>
            {/* The tick only when everything was looked at: a part that could not be checked is not a clean bill. */}
            {unchecked.length ? (
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#eef1f5] text-[#475467]">
                <SearchCheck className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
              </span>
            ) : (
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#e7f4ef] text-[#0b6b4c]">
                <CheckCircle2 className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
              </span>
            )}
            <div className="text-[14px] font-semibold text-secondary">{unchecked.length ? "Nothing found in what could be checked" : "Nothing needs attention"}</div>
            <div className="max-w-[260px] text-[12.5px] leading-[18px] text-grey-700">
              {unchecked.length ? "Some parts could not be checked, so this is not a clean bill." : "No expired plans, failed payments, stalled sign-ups or empty stock in what the server sent."}
            </div>
          </div>
        )}
        {unchecked.length ? (
          <div className="mt-2 border-t border-[#eef1f5] pt-2.5 text-[12px] leading-[17px] text-grey-700" data-testid="attention-unchecked">
            Not checked: {unchecked.join(", ")} - see the card{unchecked.length === 1 ? "" : "s"} below.
          </div>
        ) : null}
      </div>
    )}
  </DashCard>
);

/* ---- the way in to the rest ---------------------------------------------------------------------- */

const LINKS: { to: string; label: string; note: string; icon: LucideIcon }[] = [
  { to: "/companies", label: "Companies", note: "Accounts, plans, status", icon: Building2 },
  { to: "/plans", label: "Plans", note: "Prices and the pricing page", icon: ClipboardList },
  { to: "/add-ons", label: "Add-ons", note: "What each plan sells", icon: Package },
  { to: "/did-inventory", label: "Number stock", note: "Every number held", icon: Boxes },
  { to: "/fax-lines", label: "Fax lines", note: "Lines and their licences", icon: Printer },
  { to: "/billing", label: "Payments", note: "Every billing record", icon: BadgeDollarSign },
  { to: "/call-history", label: "Call analytics", note: "Calls across companies", icon: PhoneCall },
  { to: "/company-meetings", label: "Video meetings", note: "Meetings by company", icon: Video },
];

export const QuickLinks = ({ className = "", visible }: { className?: string; visible: (to: string) => boolean }) => (
  <DashCard id="shortcuts" icon={LayoutGrid} title="Go to" subtitle="The screens behind these figures" className={className}>
    <nav aria-label="Back-office screens" className="grid grid-cols-2 content-start gap-2 @min-[60rem]/dash:grid-cols-4">
      {LINKS.filter((link) => visible(link.to)).map((link) => {
        const Icon = link.icon;
        return (
          <Link
            key={link.to}
            to={link.to}
            className="group flex min-w-0 items-center gap-2.5 rounded-xl border border-[#edf1f6] bg-[#fbfcfe] px-2.5 py-2 outline-none transition-[border-color,background-color] hover:border-[#c9e6f0] hover:bg-primary-600 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-primary ring-1 ring-inset ring-[#e4e9f1] group-hover:ring-[#c9e6f0]">
              <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium leading-[18px] text-secondary">{link.label}</span>
              <span className="block truncate text-[11.5px] leading-4 text-grey-700">{link.note}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  </DashCard>
);
