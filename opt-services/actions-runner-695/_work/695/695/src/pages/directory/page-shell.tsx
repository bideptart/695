import type { ReactNode } from 'react';
import { Check, ChevronDown, Info } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Ic, McmIconSprite } from '@/components/mcm/icons';

/**
 * The shape every Directory page takes.
 *
 * People, Groups and External are three views of the same idea — a filtered
 * list of records you act on — so they are laid out by one component rather
 * than three hand-built pages. That is what stops them drifting apart: a change
 * to the header, the filter bar or the empty state lands on all of them at once
 * and none of them can quietly end up looking like a different product.
 *
 * Create and edit flows use `DirectoryDrawer` below for the same reason.
 */

/** The (i) beside a page heading. Hover or focus it and the app's dark tip
    says the rest, in the same skin as every other tip in the product. */
export const InfoTip = ({ label, children }: { label: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger className="page-infotip" aria-label={label}>
      <Info aria-hidden="true" />
    </TooltipTrigger>
    <TooltipContent side="bottom" align="start" sideOffset={6} className="mcm-infotip">
      {children}
    </TooltipContent>
  </Tooltip>
);

export const DirectoryPage = ({
  title,
  description,
  note,
  info,
  aside,
  pager,
  actions,
  filters,
  children,
}: {
  title: string;
  description: string;
  /* An honest caveat about how far this screen really reaches, shown under the
     description. Optional, so every page that does not need one is unchanged. */
  note?: ReactNode;
  /* Something that belongs to the page but not to the table - the setup guide
     on People. Passed as a child it landed inside the table's own card and the
     two read as one merged panel. */
  aside?: ReactNode;
  /* The bar under the table: rows per page, the count, and the way through the
     pages. Below the card, not inside it, so it reads as a control of the list
     rather than a row of it. */
  pager?: ReactNode;
  /* The same kind of caveat, but folded behind an (i) next to the heading.
     A paragraph that long sitting open under every heading pushed the table
     down the page and was read once and then skipped; here it is one click
     away for whoever wants it and out of the way for everybody else. */
  info?: ReactNode;
  actions?: ReactNode;
  filters?: ReactNode;
  children: ReactNode;
}) => (
  <div className="page">
    <McmIconSprite />
    <div className="page-head">
      <div>
        <h1 className="page-title-row">
          <span>{title}</span>
          {info ? <InfoTip label={`About ${title}`}>{info}</InfoTip> : null}
        </h1>
        <p>{description}</p>
      </div>
      {actions}
    </div>
    {note ? <div className="page-caveat">{note}</div> : null}
    {filters ? <div className="tbar">{filters}</div> : null}
    {aside ? <div className="page-aside">{aside}</div> : null}
    <div className="panel-card">
      <div className="tbl-wrap">{children}</div>
    </div>
    {pager}
  </div>
);

/** A filter chip that wraps a native control, so the chip is the whole hit area. */
/* A filter as a chip that opens a proper menu. It was a native <select>, so
   the list that opened was the operating system's - a plain box with a
   bright blue highlight that matched nothing else on the page. Same props,
   same values handed back; only the list is ours now: right under the chip,
   a tick on the current choice, and a scroll when there are many. */
export const FilterChip = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) => (
  <DropdownMenu modal={false}>
    <DropdownMenuTrigger className="fchip mcm-filterchip" aria-label={`${label}: ${value}`}>
      <span className="mcm-filterchip-label">{label}:</span>
      <span className="mcm-filterchip-value">{value}</span>
      <ChevronDown className="mcm-filterchip-chev" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="start"
      sideOffset={6}
      collisionPadding={16}
      className="max-h-[min(18rem,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]"
    >
      {options.map((option) => {
        const active = option === value;
        return (
          <DropdownMenuItem
            key={option}
            onSelect={() => onChange(option)}
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-[13px] ${
              active
                ? /* A light blue fill, dark enough to spot at a glance but far
                     lighter than the primary button. */
                  'bg-primary/15 font-semibold text-primary'
                : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            <span className="truncate">{option}</span>
            {active ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuContent>
  </DropdownMenu>
);

export const SearchChip = ({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) => (
  <label className="fchip" style={{ flex: '1 1 220px', maxWidth: 320 }}>
    <Ic n="search" size={13} />
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      style={{ border: 0, background: 'transparent', width: '100%', outline: 'none' }}
    />
  </label>
);

/** The row every Directory list falls back to, so empty never looks broken. */
export const EmptyRow = ({ span, message }: { span: number; message: string }) => (
  <tr>
    <td colSpan={span}>
      <div className="empty">
        <Ic n="users" size={30} />
        <p>{message}</p>
      </div>
    </td>
  </tr>
);

/**
 * Create / edit surface.
 *
 * The platform opens these in its own SideDrawer with app styling; inside a
 * console page they use the console's drawer shape instead, so saving a record
 * looks like the page you saved it from.
 */
export const DirectoryDrawer = ({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <>
    <div className="scrim" onClick={onClose} aria-hidden />
    <aside className="drw" role="dialog" aria-label={title}>
      <div className="drw-h">
        <h2>{title}</h2>
        <button type="button" className="mini" onClick={onClose} aria-label="Close">
          <Ic n="x" size={12} />
        </button>
      </div>
      <div className="drw-b">{children}</div>
      {footer ? <div className="drw-f">{footer}</div> : null}
    </aside>
  </>
);

export default DirectoryPage;
