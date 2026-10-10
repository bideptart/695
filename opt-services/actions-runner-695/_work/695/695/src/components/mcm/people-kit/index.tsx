/* The People area kit (see people-kit.css): the frame, header, stat strip and
 * notes every screen in Admin › People shares, in the look of the owner's
 * "Roles & Permissions" prototype (9 Oct 2026).
 *
 * Small on purpose. Each screen composes these with the plain `pk-*` classes
 * (pk-card, pk-tbl, pk-tag, pk-btn, pk-tabs, pk-seg, pk-toolbar …) rather than
 * a component for every element. Presentation only.
 */
import type { ReactNode } from 'react';
import { ChevronRight, Info } from 'lucide-react';
import '@/components/mcm/mcm-page.css';
import './people-kit.css';

/** The scrolling page body. `.mcm-page` gives the design variables. */
export const PkPage = ({
  children,
  className = '',
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) => (
  <div className="mcm-page" data-testid={testId}>
    <div className={`pk-scroll ${className}`.trim()}>{children}</div>
  </div>
);

/** Eyebrow, title, one paragraph, and the page's actions on the right. */
export const PkHead = ({
  eyebrow,
  title,
  sub,
  actions,
  titleExtra,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** Beside the title, e.g. an info tooltip. */
  titleExtra?: ReactNode;
}) => (
  <div className="pk-head">
    <div className="pk-head-text">
      {eyebrow ? <p className="pk-eyebrow">{eyebrow}</p> : null}
      <h1>
        {title}
        {titleExtra}
      </h1>
      {sub ? <p className="pk-sub">{sub}</p> : null}
    </div>
    {actions ? <div className="pk-head-actions">{actions}</div> : null}
  </div>
);

export interface PkKpi {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  testId?: string;
}

/** The four-up stat strip under the header. */
export const PkKpis = ({ items, label = 'Summary' }: { items: PkKpi[]; label?: string }) => (
  <div className="pk-kpis" role="group" aria-label={label}>
    {items.map((item, i) => (
      <div key={i} className="pk-kpi" data-testid={item.testId}>
        <span className="pk-kpi-label">{item.label}</span>
        <span className="pk-kpi-value">{item.value}</span>
        {item.note ? <span className="pk-kpi-note">{item.note}</span> : <span />}
      </div>
    ))}
  </div>
);

/** A coloured note. `tone` follows the prototype: info, warn, ok, bad, or plain. */
export const PkNote = ({
  tone,
  icon,
  children,
  testId,
}: {
  tone?: 'info' | 'warn' | 'ok' | 'bad';
  icon?: ReactNode;
  children: ReactNode;
  testId?: string;
}) => (
  <div className={`pk-note${tone ? ` ${tone}` : ''}`} role="note" data-testid={testId}>
    {icon ?? <Info aria-hidden="true" />}
    <div>{children}</div>
  </div>
);

/** A "Coming soon" chip, for anything the server does not act on yet. */
export const PkSoon = ({ children = 'Coming soon' }: { children?: ReactNode }) => (
  <span className="pk-ro soon">{children}</span>
);

/** A sortable table header cell, in the prototype's style. */
export const PkTh = ({
  label,
  active,
  desc,
  onSort,
  className,
}: {
  label: string;
  active: boolean;
  desc?: boolean;
  onSort: () => void;
  className?: string;
}) => (
  <th
    className={className}
    aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}
  >
    <button type="button" className={`pk-thsort${active ? ' on' : ''}`} onClick={onSort}>
      {label}
      <ChevronRight
        aria-hidden="true"
        style={{ transform: active ? `rotate(${desc ? 90 : -90}deg)` : 'rotate(90deg)' }}
      />
    </button>
  </th>
);
