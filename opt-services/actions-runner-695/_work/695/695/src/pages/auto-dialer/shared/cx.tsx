/* ============================================================
   Campaign area — shared pieces drawn from the owner's campaigns-role
   prototype. Presentation only: no data, no API, no permissions of their
   own. Styles in ./cx.css (every class `cx-`).
   ============================================================ */
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Eye,
  Inbox,
  Info,
  Lock,
  Phone,
  RotateCcw,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  STATE_LABEL,
  type CampaignState,
  type DialMode,
} from '@/lib/campaign-role';
import CustomTooltip from '@/components/custom/custom-tooltip';
import './cx.css';

const cls = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** The page root. Everything in the area sits inside one of these. */
export const CxPage = ({
  children,
  className,
  bare,
}: {
  children: ReactNode;
  className?: string;
  /** No page padding - for full-bleed screens. */
  bare?: boolean;
}) => <div className={cls('cx', !bare && 'cx-page', className)}>{children}</div>;

export const PageHead = ({
  eyebrow,
  title,
  info,
  desc,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  /** What the page is for, behind an ⓘ beside the title (as on Video). */
  info?: ReactNode;
  desc?: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="cx-ph">
    <div style={{ minWidth: 0 }}>
      {eyebrow ? <p className="cx-eyebrow">{eyebrow}</p> : null}
      <h1>
        {title}
        {info ? (
          <CustomTooltip text={<span className="cx-ph-tip">{info}</span>} side="bottom">
            <span className="cx-ph-info" tabIndex={0} aria-label="About this page">
              <Info aria-hidden="true" />
            </span>
          </CustomTooltip>
        ) : null}
      </h1>
      {desc ? <p className="cx-desc">{desc}</p> : null}
    </div>
    {actions ? <div className="cx-act">{actions}</div> : null}
  </div>
);

export const BackLink = ({ to, label, onClick }: { to?: string; label: string; onClick?: () => void }) => {
  const navigate = useNavigate();
  return (
    <button type="button" className="cx-back" onClick={onClick ?? (() => to && navigate(to))}>
      <svg className="cx-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {label}
    </button>
  );
};

type BtnTone = 'primary' | 'good' | 'danger' | undefined;

/** A button that, when refused, stays visible and says why in its tooltip. */
export const Btn = ({
  icon: IconC,
  children,
  tone,
  small,
  reason,
  disabled,
  onClick,
  type = 'button',
  title,
  className,
  ...rest
}: {
  icon?: LucideIcon;
  children?: ReactNode;
  tone?: BtnTone;
  small?: boolean;
  /** Why it is refused. A non-empty reason disables the button. */
  reason?: string;
  disabled?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit';
  title?: string;
  className?: string;
  'aria-label'?: string;
}) => {
  const off = Boolean(reason) || Boolean(disabled);
  return (
    <button
      type={type}
      className={cls('cx-btn', tone, small && 'small', className)}
      disabled={off}
      title={reason || title}
      onClick={off ? undefined : onClick}
      {...rest}
    >
      {IconC ? <IconC className="cx-i" aria-hidden="true" /> : null}
      {children}
    </button>
  );
};

/** A square icon action with its label as tooltip, or its refusal reason. */
export const IconAction = ({
  icon: IconC,
  label,
  reason,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  reason?: string;
  onClick?: () => void;
}) => (
  <button
    type="button"
    className="cx-ib"
    title={reason || label}
    aria-label={label}
    disabled={Boolean(reason)}
    onClick={(e) => {
      e.stopPropagation();
      if (!reason) onClick?.();
    }}
  >
    <IconC aria-hidden="true" />
  </button>
);

export type KpiItem = {
  label: ReactNode;
  value: ReactNode;
  small?: ReactNode;
  sub?: ReactNode;
  tone?: 'warn' | 'ok' | 'bad' | 'acc';
  compact?: boolean;
  /** Optional icon tile beside the label. */
  icon?: LucideIcon;
};

export const Kpis = ({ items, cols }: { items: KpiItem[]; cols?: number }) => (
  <div
    className={cls('cx-kpis', items.some((k) => k.icon) && 'with-ic')}
    style={{ '--cx-kpi-cols': cols ?? items.length } as CSSProperties}
  >
    {items.map((k, i) => (
      <div className={cls('cx-kpi', k.icon && 'has-ic', k.tone && `is-${k.tone}`)} key={i}>
        {k.icon ? (
          <div className="cx-kpi-top">
            <span className="cx-kpi-ic" aria-hidden="true">
              <k.icon />
            </span>
            <b>{k.label}</b>
          </div>
        ) : (
          <b>{k.label}</b>
        )}
        <div className={cls('v', k.compact && 'sm', k.tone)}>
          {k.value}
          {k.small != null ? <small> {k.small}</small> : null}
        </div>
        {k.sub != null ? <div className="s">{k.sub}</div> : null}
      </div>
    ))}
  </div>
);

export function Seg<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: ReactNode; count?: number }>;
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="cx-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count != null ? <span className="n">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export const SearchBox = ({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) => (
  <label className="cx-sbox">
    <Search className="cx-i" aria-hidden="true" />
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
  </label>
);

export const StatePill = ({ state, label }: { state: CampaignState; label?: ReactNode }) => (
  <span className={cls('cx-st', state)}>
    {state === 'run' ? <span className="cx-dot" /> : null}
    {label ?? STATE_LABEL[state]}
  </span>
);

const MODE_ICON: Record<DialMode, LucideIcon> = {
  Preview: Eye,
  Progressive: Phone,
  Predictive: RotateCcw,
  Inbound: Inbox,
};
export const modeIcon = (mode: DialMode): LucideIcon => MODE_ICON[mode] ?? Phone;

/** The kind of dialler. `hi` is the highlighted form used on cards. */
export const ModeChip = ({ mode, hi, suffix }: { mode: DialMode; hi?: boolean; suffix?: string }) => {
  const IconC = MODE_ICON[mode] ?? Phone;
  return (
    <span className={cls('cx-mode', hi && 'hi')}>
      {hi ? <IconC aria-hidden="true" /> : null}
      {mode}
      {suffix ? ` ${suffix}` : ''}
    </span>
  );
};

export const Tag = ({
  tone,
  icon: IconC,
  children,
  title,
}: {
  tone?: 'ok' | 'warn' | 'bad' | 'acc' | 'hold' | 'ai';
  icon?: LucideIcon;
  children: ReactNode;
  title?: string;
}) => (
  <span className={cls('cx-tag', tone)} title={title}>
    {IconC ? <IconC aria-hidden="true" /> : null}
    {children}
  </span>
);

/** "Not live yet" marker for a control the server does not follow. */
export const Soon = ({ children = 'Not live yet', title }: { children?: ReactNode; title?: string }) => (
  <span className="cx-soon" title={title}>
    {children}
  </span>
);

export const Card = ({
  title,
  icon: IconC,
  right,
  children,
  foot,
  className,
  style,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  right?: ReactNode;
  children?: ReactNode;
  foot?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) => (
  <div className={cls('cx-card', className)} style={style}>
    {title != null ? (
      <div className="cx-card-h">
        {IconC ? <IconC className="cx-i" aria-hidden="true" /> : null}
        <h3>{title}</h3>
        {right != null ? <span className="r">{right}</span> : null}
      </div>
    ) : null}
    {children}
    {foot != null ? <div className="cx-foot">{foot}</div> : null}
  </div>
);

export const Notice = ({
  icon: IconC = Lock,
  tone,
  children,
  action,
  style,
}: {
  icon?: LucideIcon;
  tone?: 'edit' | 'warn' | 'ok' | 'ai';
  children: ReactNode;
  action?: ReactNode;
  style?: CSSProperties;
}) => (
  <div className={cls('cx-lock', tone)} style={style}>
    <IconC className="cx-i" aria-hidden="true" />
    <div>{children}</div>
    {action}
  </div>
);

export const ViewOnly = ({ children }: { children: ReactNode }) => (
  <Notice icon={Eye}>
    <b>View only.</b> {children}
  </Notice>
);

/** A screen this role does not use, with where to go instead. */
export const Denied = ({
  title,
  text,
  goLabel = 'Go to My campaigns',
  goTo = '/campaign/my-campaigns',
}: {
  title: string;
  text: string;
  goLabel?: string;
  goTo?: string;
}) => {
  const navigate = useNavigate();
  return (
    <div className="cx-denied">
      <div className="big">
        <Lock aria-hidden="true" />
      </div>
      <h1>{title}</h1>
      <p>{text}</p>
      <Btn tone="primary" onClick={() => navigate(goTo)}>
        {goLabel}
      </Btn>
    </div>
  );
};

export const Prog = ({
  value,
  total,
  label,
  tone,
}: {
  value: number;
  total: number;
  label?: ReactNode;
  tone?: 'warn' | 'bad' | 'acc';
}) => {
  const pct = total > 0 ? Math.max(0, Math.min(100, (value / total) * 100)) : 0;
  return (
    <div className="cx-prog">
      {label != null ? <div className="t">{label}</div> : null}
      <div className="cx-bar">
        <i className={tone} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

export const Empty = ({ title, text, icon: IconC }: { title: ReactNode; text?: ReactNode; icon?: LucideIcon }) => (
  <div className="cx-empty">
    {IconC ? <IconC className="cx-i" aria-hidden="true" /> : null}
    <b>{title}</b>
    {text ? <span>{text}</span> : null}
  </div>
);

export const KV = ({ k, v, tight }: { k: ReactNode; v: ReactNode; tight?: boolean }) => (
  <div className={cls('cx-kv', tight && 'tight')}>
    <span>{k}</span>
    <span>{v}</span>
  </div>
);

export const Steps = ({ steps, current }: { steps: string[]; current: number }) => (
  <div className="cx-steps">
    {steps.map((s, i) => (
      <span key={s} className={i + 1 === current ? 'on' : i + 1 < current ? 'done' : ''}>
        {i + 1} · {s}
      </span>
    ))}
  </div>
);

const useEscape = (open: boolean, onClose: () => void) => {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
};

type OverlayProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: LucideIcon;
  /** Replaces the icon with a custom lead (an avatar). */
  lead?: ReactNode;
  sub?: ReactNode;
  headExtra?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  width?: number;
  label?: string;
};

const OverlayHead = ({ title, icon: IconC, lead, sub, headExtra, onClose }: Omit<OverlayProps, 'open' | 'children'>) => (
  <div className="cx-dh">
    {lead ?? (IconC ? <IconC className="cx-i" aria-hidden="true" /> : null)}
    <div style={{ minWidth: 0 }}>
      <h2>{title}</h2>
      {sub ? <span className="sub">{sub}</span> : null}
    </div>
    {headExtra}
    <button type="button" className="cx-ib close" onClick={onClose} aria-label="Close">
      <X aria-hidden="true" />
    </button>
  </div>
);

/** A right-hand drawer, rendered over the page. */
export const Drawer = ({ open, onClose, children, foot, width, label, ...head }: OverlayProps) => {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div
      className="mcm-dialog cx cx-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cx-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof head.title === 'string' ? head.title : undefined)}
        style={width ? ({ '--cx-drawer-w': `${width}px` } as CSSProperties) : undefined}
      >
        <OverlayHead {...head} onClose={onClose} />
        <div className="cx-db">{children}</div>
        {foot ? <div className="cx-df">{foot}</div> : null}
      </div>
    </div>,
    document.body,
  );
};

/** A centred dialog. */
export const Modal = ({ open, onClose, children, foot, width, label, ...head }: OverlayProps) => {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div
      className="mcm-dialog cx cx-scrim center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cx-modal"
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof head.title === 'string' ? head.title : undefined)}
        style={width ? ({ '--cx-modal-w': `${width}px` } as CSSProperties) : undefined}
      >
        <OverlayHead {...head} onClose={onClose} />
        <div className="cx-db">{children}</div>
        {foot ? <div className="cx-df">{foot}</div> : null}
      </div>
    </div>,
    document.body,
  );
};

/** Initials for an avatar tile. */
export const initials = (name: string): string =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? '')
    .join('') || '?';

export const fmtNum = (n: unknown): string => {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString() : '—';
};

export const pct = (part: unknown, whole: unknown): string => {
  const a = Number(part);
  const b = Number(whole);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return '0%';
  return `${Math.round((a / b) * 100)}%`;
};
