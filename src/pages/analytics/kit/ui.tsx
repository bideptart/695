import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { handleAlert } from '@/lib/utils';
import { Ic, type McmIconName } from '@/components/mcm/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import DateDropdown from '@/components/custom/date-dropdown';
import { useAnalyticsAccess } from '../access';
import { libraryLabelFor } from '../shared/library-catalogue';
import { newId, useAnalyticsStore } from '../shared/analytics-store';
import { useAnalyticsRange } from './range';
import { useViewerLevel } from '../reach';
import { goalTone, useAnalyticsTargets } from '../data/targets';
import { ExportButton, FavouriteButton, isReportPath } from './head-actions';

/* The building blocks every Analytics page is made of. Kept in one place so
   a tile, a panel or a status pill looks and behaves the same on every page. */

/* The reach the server applies wins over the role's: a group admin who runs
   no group is cut to their own calls, and the chip says so. */
export const ScopeChip = () => {
  const { level, text } = useViewerLevel();
  const dot = level === 'own' ? 'self' : level;
  return (
    <span className="ab-scope" title="Figures on this page are cut to what your role can see" data-testid="scope-chip">
      <span className={`ab-scope-dot r-${dot}`} aria-hidden="true" />
      {text}
    </span>
  );
};

export const LiveChip = ({ text = 'Live' }: { text?: string }) => (
  <span className="ab-live">
    <i aria-hidden="true" />
    {text}
  </span>
);

/** Saves the page as it is now - its address and filters - under a name, on the person's account. */
const SaveViewButton = () => {
  const { pathname, search } = useLocation();
  const store = useAnalyticsStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const { isAgent } = useAnalyticsAccess();
  const label = libraryLabelFor(pathname, search, isAgent);

  const save = async () => {
    setBusy(true);
    try {
      await store.addView({
        id: newId('view'),
        name: name.trim() || label,
        path: pathname,
        query: search.replace(/^\?/, ''),
        savedAt: new Date().toISOString(),
      });
      handleAlert({ text: 'View saved. Find it under Library, My saved views.', type: 'success' });
      setOpen(false);
    } catch (error: any) {
      handleAlert({ text: error?.message || 'The view could not be saved.', type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="ab-sv">
      <button
        type="button"
        className="ab-btn"
        aria-expanded={open}
        onClick={() => {
          setName(label);
          setOpen((v) => !v);
        }}
      >
        <Ic n="star" size={13} />
        Save view
      </button>
      {open ? (
        <span className="ab-sv-pop" role="dialog" aria-label="Save this view">
          <label>
            <span>Name</span>
            <input value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          </label>
          <small>Saves this page with the filters it shows now.</small>
          <span className="ab-sv-act">
            <button type="button" className="ab-btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="ab-btn pri sm" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save'}</button>
          </span>
        </span>
      ) : null}
    </span>
  );
};

export const PageHead = ({
  title,
  sub,
  actions,
  live,
  back,
  tag,
  saveView,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  live?: boolean | string;
  back?: { to: string; label: string };
  tag?: ReactNode;
  /** Offers "Save view": keeps this page and its filters under a name. */
  saveView?: boolean;
}) => (
  <div className="ab-ph">
    {back ? (
      <div className="ab-ph-top">
        <Link to={back.to} className="ab-back">
          <Ic n="chev" size={12} />
          Back to {back.label}
        </Link>
      </div>
    ) : null}
    <div className="ab-ph-main">
      <div className="ab-ph-t">
        <h1>
          {title} {tag}
          {live ? <LiveChip text={typeof live === 'string' ? live : 'Live · updates every few seconds'} /> : null}
        </h1>
        {sub ? <div className="ab-ph-sub">{sub}</div> : null}
      </div>
      <HeadActions saveView={saveView}>{actions}</HeadActions>
    </div>
  </div>
);

/* As the prototype: scope, Save view, Favourite, then Export (no Copy link, by the owner's choice). */
const HeadActions = ({ saveView, children }: { saveView?: boolean; children?: ReactNode }) => {
  const { pathname } = useLocation();
  const report = isReportPath(pathname);
  return (
    <div className="ab-ph-acts">
      <ScopeChip />
      {saveView ? <SaveViewButton /> : null}
      {report ? <FavouriteButton /> : null}
      {children}
      <ExportButton />
    </div>
  );
};

/** Date range (+ optional interval, queue and compare), bound to the address. */
export const FilterBar = ({
  interval = true,
  compare = false,
  queues,
  extra,
  note,
  defaultRange,
}: {
  interval?: boolean;
  compare?: boolean;
  queues?: { uuid: string; name: string }[];
  extra?: ReactNode;
  note?: ReactNode;
  /** The range shown while the address names none; the page must read the same default. */
  defaultRange?: string;
}) => {
  const range = useAnalyticsRange(defaultRange);
  return (
    <div className="ab-fbar">
      <div className="ab-fbar-box">
        <div className="ab-fld ab-fld-date">
          <span>Date</span>
          <DateDropdown dropdownVal={range.dropdownVal} setDropdownVal={range.setDropdownVal} />
        </div>
        {interval && !range.isShort ? (
          <label className="ab-fld">
            <span>Interval</span>
            <select value={range.interval} onChange={(e) => range.setInterval(e.target.value as 'hour' | 'day')}>
              <option value="day">Day</option>
              <option value="hour">Hour of day</option>
            </select>
          </label>
        ) : null}
        {queues && queues.length > 1 ? (
          <label className="ab-fld">
            <span>Queues</span>
            <select value={range.queue} onChange={(e) => range.setQueue(e.target.value)}>
              <option value="all">All {queues.length}</option>
              {queues.map((q) => (
                <option key={q.uuid} value={q.uuid}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {compare ? (
          <label className="ab-tog">
            <input type="checkbox" checked={range.compare} onChange={(e) => range.setCompare(e.target.checked)} />
            Compare with previous period
          </label>
        ) : null}
        {extra}
        {note ? <span className="ab-fnote">{note}</span> : null}
      </div>
    </div>
  );
};

export type Tone = '' | 'warn' | 'crit' | 'good';

export interface KpiProps {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: McmIconName;
  tone?: Tone;
  spark?: (number | null)[];
  to?: string;
  tip?: string;
}

export const Spark = ({ values }: { values: (number | null | undefined)[] }) => {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (v.length < 2) return null;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${(26 - ((x - min) / span) * 22 - 2).toFixed(1)}`);
  return (
    <svg className="ab-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={`M0,28 L${pts.join(' L')} L100,28 Z`} />
      <polyline points={pts.join(' ')} />
    </svg>
  );
};

/* ---------- first loads: a shimmer, never the word on screen ----------- */

/** The word a figure carries while it is first asked for. */
export const isLoadingWord = (v: unknown) => v === 'Loading' || v === 'Loading…';

/** A figure still on its way: a shimmer the size of a number, read out as "Loading". */
export const SkelValue = () => (
  <span className="ab-skel ab-skel-v" role="status">
    <span className="ab-vh">Loading</span>
  </span>
);

/** A figure, or its shimmer while it is still "Loading". */
export const FigureOrSkel = ({ value }: { value: ReactNode }) => (isLoadingWord(value) ? <SkelValue /> : <>{value}</>);

/** A panel or table still on its way: a few shimmer lines, read out as the label. */
export const SkelBlock = ({ rows = 4, label = 'Loading…', table }: { rows?: number; label?: string; table?: boolean }) => (
  <div className={`ab-skel-block${table ? ' ab-skel-table' : ''}`} role="status" aria-busy="true">
    <span className="ab-vh">{label}</span>
    {Array.from({ length: rows }, (_, i) => (
      <span key={i} className="ab-skel ab-skel-line" style={{ width: table ? '100%' : `${92 - ((i * 17) % 40)}%` }} aria-hidden="true" />
    ))}
  </div>
);

export const KpiTile = ({ label, value, sub, icon, tone = '', spark, to, tip }: KpiProps) => {
  const navigate = useNavigate();
  const body = (
    <>
      <span className="ab-kl">
        {icon ? <Ic n={icon} size={12} /> : null}
        {label}
      </span>
      <span className="ab-kvrow">
        <span className="ab-kv">
          <FigureOrSkel value={value} />
        </span>
        {spark ? <Spark values={spark} /> : null}
      </span>
      <span className="ab-kd">{sub ?? ' '}</span>
    </>
  );
  const tile = to ? (
    <button type="button" className={`ab-kpi ${tone}`} onClick={() => navigate(to)}>
      {body}
    </button>
  ) : (
    <div className={`ab-kpi ${tone}`}>{body}</div>
  );
  if (!tip) return tile;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{tile}</TooltipTrigger>
      <TooltipContent className="mcm-infotip">{tip}</TooltipContent>
    </Tooltip>
  );
};

export const Kpis = ({ items }: { items: KpiProps[] }) => (
  <div className="ab-kpis">
    {items.map((k) => (
      <KpiTile key={k.label} {...k} />
    ))}
  </div>
);

export const Panel = ({
  title,
  right,
  children,
  flush,
  id,
}: {
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  id?: string;
}) => (
  <section className="ab-panel" id={id}>
    <div className="ab-panel-h">
      <h3>{title}</h3>
      {right ? <div className="ab-panel-r">{right}</div> : null}
    </div>
    <div className={flush ? '' : 'ab-panel-b'}>{children}</div>
  </section>
);

export const TabBar = <T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: T; label: string; count?: number; hint?: string }[];
  value: T;
  onChange: (key: T) => void;
}) => (
  <div className="ab-tabs" role="tablist">
    {tabs.map((t) => (
      <button key={t.key} type="button" role="tab" aria-selected={t.key === value} title={t.hint} onClick={() => onChange(t.key)}>
        {t.label}
        {t.count !== undefined ? <span className="ab-tc">{t.count}</span> : null}
      </button>
    ))}
  </div>
);

export const Pill = ({ tone = 'mute', children, dot }: { tone?: string; children: ReactNode; dot?: boolean }) => (
  <span className={`ab-pill ${tone}`}>
    {dot ? <span className="ab-sd" /> : null}
    {children}
  </span>
);

/** A bar with a tick at the goal; green on goal, amber near it, red below. */
export const Meter = ({
  value,
  goal,
  max = 100,
  tone,
  suffix = '%',
}: {
  value: number | null | undefined;
  goal?: number | null;
  max?: number;
  tone?: Tone;
  suffix?: string;
}) => {
  /* Amber within the company's near-goal band (Analytics › Settings), red beyond it. */
  const { nearGoalPts } = useAnalyticsTargets().targets;
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="ab-muted ab-small">No calls</span>;
  const t = tone || goalTone(value, goal, nearGoalPts);
  return (
    <span className="ab-meter">
      <span className="ab-meter-tr">
        <span className={`ab-meter-fl ${t}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
        {goal != null ? <span className="ab-meter-gl" style={{ left: `${(goal / max) * 100}%` }} title={`Goal ${goal}${suffix}`} /> : null}
      </span>
      <b>
        {value.toFixed(0)}
        {suffix}
      </b>
    </span>
  );
};

export const SlPill = ({ value, goal }: { value: number | null | undefined; goal: number }) => {
  const { nearGoalPts } = useAnalyticsTargets().targets;
  if (value === null || value === undefined || !Number.isFinite(value)) return <Pill>No calls</Pill>;
  const t = goalTone(value, goal, nearGoalPts);
  return (
    <Pill tone={t} dot>
      {value.toFixed(0)}% · {t === 'good' ? 'On goal' : t === 'warn' ? 'Near goal' : 'Below goal'}
    </Pill>
  );
};

/** Change against the previous period, coloured by whether up is good. */
export const Delta = ({
  cur,
  prev,
  better = 'up',
  format = (v: number) => v.toFixed(0),
  unit = '',
}: {
  cur: number | null | undefined;
  prev: number | null | undefined;
  better?: 'up' | 'down';
  format?: (v: number) => string;
  unit?: string;
}) => {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev)) return null;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return <span className="ab-muted">same as before</span>;
  const good = better === 'up' ? d > 0 : d < 0;
  return (
    <>
      <span className={good ? 'ab-up' : 'ab-dn'}>
        {d > 0 ? '▲' : '▼'} {format(Math.abs(d))}
        {unit}
      </span>
      <span className="ab-muted">vs previous</span>
    </>
  );
};

/** Said next to any figure built from a capped list rather than counted by the server. */
export const SampleNote = ({ shown, total }: { shown: number; total?: number | null }) => (
  <span className="ab-sample">
    <Ic n="alert" size={11} />
    Counted from the latest {shown.toLocaleString('en-GB')}
    {total && total > shown ? ` of ${total.toLocaleString('en-GB')}` : ''} calls in this range
  </span>
);

export const EmptyState = ({ title, children, icon = 'chart' }: { title: string; children?: ReactNode; icon?: McmIconName }) => (
  <div className="ab-empty">
    <span className="ab-empty-ic">
      <Ic n={icon} size={18} />
    </span>
    <b>{title}</b>
    {children ? <span>{children}</span> : null}
  </div>
);

/** Company-wide figures, for a viewer whose reach is only their own calls. */
export const CompanyFiguresOnly = ({ what }: { what: string }) => (
  <div data-testid="company-figures-only">
    <EmptyState title={`${what} are not available to you`} icon="shield">
      They are counted for the whole company, and your reach is only your own calls. Your own calls are in Business Phone › Call history.
    </EmptyState>
  </div>
);

export const NotForRole = ({ title }: { title: string }) => (
  <div className="ab-page">
    <PageHead title={title} />
    <EmptyState title="This page is not available to you" icon="shield">
      Your role or your company’s plan does not include it. Ask your administrator if you need it.
    </EmptyState>
  </div>
);

/** A live elapsed timer from a start time (ms). */
export const Timer = ({ since }: { since: number }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  return <span className="ab-tnum">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>;
};

export const Legend = ({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) => (
  <div className="ab-legend">
    {items.map((i) => (
      <span key={i.label}>
        <i className={i.dashed ? 'dash' : ''} style={i.dashed ? undefined : { background: i.color }} />
        {i.label}
      </span>
    ))}
  </div>
);

/** A person in a table cell: initials in a tinted circle, the name, and a quiet second line. */
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

const toneOf = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 7;
};

export const Who = ({ name, sub }: { name: string; sub?: ReactNode }) => (
  <span className="ab-who">
    <span className={`ab-av c${toneOf(name)}`} aria-hidden="true">
      {initialsOf(name) || '?'}
    </span>
    <span className="ab-who-t">
      <b>{name}</b>
      {sub ? <small>{sub}</small> : null}
    </span>
  </span>
);
