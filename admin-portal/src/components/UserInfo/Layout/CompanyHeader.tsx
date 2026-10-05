/* The top of every page of one company: which company this is, and the way
 * to its other pages.
 *
 * THE HEADER: back to Companies; the company's name and its status in the
 * words every screen uses (companyStatus - statusWords, with the days overdue);
 * who holds the account and their e-mail (the same answer the Manage drawer
 * reads - useCompanyOwner, asked once and kept); the plan, when it ends and
 * the wallet; and Manage, which opens the same drawer as the Companies list.
 *
 * THE TABS: one row that scrolls sideways on a narrow window and never
 * wraps; the page in view is marked and scrolled into sight.
 *
 * What the server did not send is said in words, never as 0.
 */
import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { NavLink, useLocation } from "react-router";
import { ArrowLeft, Mail, Settings2 } from "lucide-react";
import { COMPANY_TABS, HIDDEN_TABS } from "./companyTabs";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { Pill } from "../../BackOffice/Pill";
import { idInPath } from "../../BackOffice/words";
import { companyStatus } from "../../Company/companyStatus";
import { initialsOf } from "../../Company/companyIdentity";
import { moneyOf, periodOf } from "../../Company/companyRow";
import { useCompanyOwner } from "../../Company/useCompanyOwner";
import ManageCompanyDrawerTyped from "../../Company/ManageCompanyDrawer";

/* The shared SideDrawer reads its title and width from the content's own
   `drawerConfig` prop, which the drawer's props type does not name. */
const ManageCompanyDrawer = ManageCompanyDrawerTyped as unknown as React.ComponentType<Record<string, unknown>>;

type Record_ = Record<string, unknown>;

const Fact = ({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) => (
  <div className="min-w-0" title={title}>
    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{label}</dt>
    <dd className="truncate text-[13px] font-medium leading-5 text-secondary max-sm:whitespace-normal max-sm:break-words">{children}</dd>
  </div>
);

export const CompanyHeader = ({ uuid, info, loading }: { uuid: string; info: Record_ | null; loading: boolean }) => {
  const dispatch = useDispatch();
  const owner = useCompanyOwner(uuid || null);
  const name = typeof info?.name === "string" && info.name.trim() ? info.name : loading ? "" : "Company";
  const status = info ? companyStatus(info) : null;
  const plan = info?.plan && typeof info.plan === "object" ? (info.plan as Record_) : null;
  const period = info ? periodOf(info) : null;
  const wallet = info ? moneyOf(info.amount) : null;
  const person = owner.data && owner.data.state === "found" ? owner.data.owner : null;

  const manage = () => {
    if (!info) return;
    dispatch(
      setOpenDrawer({
        content: <ManageCompanyDrawer key={uuid} drawerConfig={{ title: "Manage Company", width: "min(calc(100vw - 1rem), max(44%, 40rem))", closeOnEsc: true }} initialData={info} />,
        header: true,
      }),
    );
  };

  return (
    <header className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-[#e4e9f1] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]" data-testid="company-header">
      <div className="flex min-w-0 flex-1 basis-[18rem] items-center gap-3">
        <NavLink
          to="/companies"
          aria-label="Back to Companies"
          title="Back to Companies"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#dfe7f0] text-grey-800 transition-colors hover:border-primary hover:text-primary-500 motion-reduce:transition-none"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </NavLink>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-600 text-[14px] font-semibold text-primary-900 ring-1 ring-inset ring-[#d7eef6]" aria-hidden="true">
          {initialsOf(name) ?? "·"}
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {loading && !info ? (
              <span aria-hidden="true" className="block h-5 w-40 animate-pulse rounded bg-[#eef1f5] motion-reduce:animate-none" />
            ) : (
              <h1 className="min-w-0 truncate text-[18px]! font-semibold leading-6 tracking-[-0.01em] text-secondary" title={name}>
                {name}
              </h1>
            )}
            {status ? (
              <span data-testid="company-header-status">
                <Pill tone={status.tone} title={status.title}>
                  {status.text}
                </Pill>
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-[12.5px] leading-5 text-grey-700" data-testid="company-header-owner">
            {owner.isPending ? (
              <span aria-hidden="true" className="block h-3 w-48 animate-pulse rounded bg-[#eef1f5] motion-reduce:animate-none" />
            ) : person ? (
              <>
                <span className="min-w-0 truncate font-medium text-grey-900" title={owner.data && owner.data.state === "found" ? owner.data.owner.why : undefined}>
                  {person.person.name ?? "Name not set"}
                </span>
                {person.person.email ? (
                  <a href={`mailto:${person.person.email}`} className="inline-flex min-w-0 items-center gap-1 text-primary-500 hover:underline" title={person.person.email}>
                    <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{person.person.email}</span>
                  </a>
                ) : null}
              </>
            ) : owner.data && owner.data.state === "none" ? (
              <span>No users on record</span>
            ) : (
              <span>Account owner: not available</span>
            )}
          </div>
        </div>
      </div>

      <dl className="grid min-w-0 grid-cols-3 gap-x-5 gap-y-1 max-sm:w-full">
        <Fact label="Plan" title={typeof plan?.plan_name === "string" ? plan.plan_name : undefined}>
          {typeof plan?.plan_name === "string" ? plan.plan_name : <span className="font-normal text-grey-700">Not available</span>}
        </Fact>
        <Fact label="Ends" title={period?.started ?? undefined}>
          {period?.ends ? (
            <>
              {period.ends.replace(/^Ends /, "")}
              {period.left ? (
                <span className={`ml-1 text-[11.5px] font-normal ${period.tone === "over" ? "text-[#b42318]" : period.tone === "soon" ? "text-[#8a5f0b]" : "text-grey-700"}`}>{period.left}</span>
              ) : null}
            </>
          ) : (
            <span className="font-normal text-grey-700">Not available</span>
          )}
        </Fact>
        <Fact label="Wallet">{wallet ?? <span className="font-normal text-grey-700">Not available</span>}</Fact>
      </dl>

      <button
        type="button"
        onClick={manage}
        disabled={!info}
        className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(16,24,40,0.08)] transition-colors hover:bg-primary-500 disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none max-sm:w-full max-sm:justify-center"
      >
        <Settings2 className="h-4 w-4" aria-hidden="true" />
        Manage
      </button>
    </header>
  );
};

/** The company's pages, one row; it scrolls sideways where it does not fit, and the page in view is kept in sight. */
export const CompanyTabs = ({ uuid }: { uuid: string }) => {
  const { pathname } = useLocation();
  const strip = useRef<HTMLElement | null>(null);
  const base = `/company-info/${idInPath(uuid)}`;
  const current = pathname.split("/")[3] ?? "";
  const extra = HIDDEN_TABS[current];

  useEffect(() => {
    const row = strip.current;
    if (!row) return;
    /* Only the row moves, never the page. Done again once the web font has
       loaded and whenever the row is resized: both change where the tabs sit,
       and the first measurement is taken before either. */
    const reveal = () => {
      const active = row.querySelector<HTMLElement>("[aria-current='page']");
      if (!active) return;
      const edge = 4; /* the row's own padding */
      const rowBox = row.getBoundingClientRect();
      const tabBox = active.getBoundingClientRect();
      const left = tabBox.left - rowBox.left + row.scrollLeft - edge;
      const right = tabBox.right - rowBox.left + row.scrollLeft + edge;
      if (left < row.scrollLeft) row.scrollLeft = left;
      else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
    };
    reveal();
    let mounted = true;
    document.fonts?.ready.then(() => {
      if (mounted) reveal();
    });
    const resized = typeof ResizeObserver === "function" ? new ResizeObserver(reveal) : null;
    resized?.observe(row);
    return () => {
      mounted = false;
      resized?.disconnect();
    };
  }, [current]);

  return (
    <nav
      ref={strip}
      aria-label="Company pages"
      className="flex min-w-0 shrink-0 items-stretch gap-1 overflow-x-auto overflow-y-hidden rounded-2xl border border-[#e4e9f1] bg-white p-1 shadow-[0_1px_2px_rgba(16,24,40,0.04)] [scrollbar-width:thin]"
      data-testid="company-tabs"
    >
      {COMPANY_TABS.map(({ path, label, icon: Icon }) => (
        <NavLink
          key={path}
          to={`${base}/${path}`}
          className={({ isActive }) =>
            `inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none ${
              isActive ? "bg-primary text-white shadow-[0_1px_2px_rgba(16,24,40,0.1)]" : "text-grey-800 hover:bg-primary-600 hover:text-primary-900"
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {label}
        </NavLink>
      ))}
      {extra ? (
        <span aria-current="page" className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-xl bg-primary px-3 text-[13px] font-medium text-white">
          {extra}
        </span>
      ) : null}
    </nav>
  );
};
