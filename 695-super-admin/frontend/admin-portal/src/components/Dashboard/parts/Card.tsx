/* The dashboard's card: a heading with its icon, an optional link or control
 * on the right, and a body that is always the same height whatever state it is
 * in - loading, failed, refused, empty or full - so nothing on the page moves
 * when an answer lands.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";

export const CARD =
  "flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-[#e4e9f1] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_10px_28px_rgba(15,23,42,0.04)]";

export const DashCard = ({
  id,
  icon: Icon,
  title,
  subtitle,
  action,
  children,
  className = "",
  bodyClassName = "",
  testId,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  testId?: string;
}) => (
  <section aria-labelledby={`${id}-title`} className={`${CARD} ${className}`} data-testid={testId ?? `dash-${id}`} data-dash-card>
    <header className="flex min-h-[60px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-4 sm:px-5">
      <div className="flex min-w-0 grow basis-[13rem] items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-600 text-primary ring-1 ring-inset ring-[#d7eef6]">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="truncate text-[15px]! font-semibold leading-5 tracking-[-0.01em] text-secondary">
            {title}
          </h2>
          {subtitle ? (
            <div className="truncate text-[12.5px] leading-[18px] text-grey-700" title={typeof subtitle === "string" ? subtitle : undefined}>
              {subtitle}
            </div>
          ) : null}
        </div>
      </div>
      {action ? <div className="flex min-w-0 shrink-0 items-center">{action}</div> : null}
    </header>
    <div className={`flex min-h-0 min-w-0 flex-1 flex-col px-4 pb-4 pt-3 sm:px-5 sm:pb-5 ${bodyClassName}`}>{children}</div>
  </section>
);

/** "Open Plans ↗" - the screen a card's figures come from. */
export const CardLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="group inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-primary-500 outline-none transition-colors hover:bg-primary-600 hover:text-primary-900 focus-visible:ring-2 focus-visible:ring-primary/40"
  >
    <span className="whitespace-nowrap">{children}</span>
    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-px group-hover:translate-x-px motion-reduce:transition-none" aria-hidden="true" />
  </Link>
);

/** A grey bar where a figure will be. */
export const Bone = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`block animate-pulse rounded-md bg-[#eef1f5] motion-reduce:animate-none ${className}`} />
);
