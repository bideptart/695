/* Building blocks for the Company Rules sections, after the owner's prototype
 * (12 Oct 2026). Presentation only: none of these owns a setting. A section
 * keeps its own form and passes values and callbacks in.
 *
 * Styles live in rules-kit.css under `cr-` names. Colours come from the
 * `.mcm-page` tokens; the few the prototype needs that the page has no token
 * for (a pale yellow warning, a neutral info wash) are declared once there.
 */

import { useId, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  LockOpen,
  SlidersHorizontal,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import './rules-kit.css';

export * from './save-registry';

/* ---------- status ---------------------------------------------------- */

const STATUS: Record<string, [string, string]> = {
  active: ['Active', 'Enforced by the phone system today.'],
  soon: ['Coming soon', 'Can be saved, but nothing on a call reads it yet.'],
  app: ['In this app only', 'Controls this app only, not the phone switch.'],
  builtin: ['Built in', 'Ships with the system. Limits can be edited; it cannot be removed.'],
};

/** Active / Coming soon / In this app only / Built in. */
export const CrStatus = ({
  kind,
  label,
}: {
  kind: 'active' | 'soon' | 'app' | 'builtin';
  label?: string;
}) => (
  <span className={`cr-badge cr-badge-${kind}`} title={STATUS[kind][1]}>
    {label ?? STATUS[kind][0]}
  </span>
);

export type CrTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info' | 'soon';

/** A small rounded label: "Given to everyone", "Needs transcription". */
export const CrPill = ({
  tone = 'neutral',
  icon,
  children,
  title,
}: {
  tone?: CrTone;
  icon?: ReactNode;
  children: ReactNode;
  title?: string;
}) => (
  <span className={`cr-pill cr-pill-${tone}`} title={title}>
    {icon}
    {children}
  </span>
);

/* ---------- notes ------------------------------------------------------ */

const BANNER_ICON: Record<CrTone, ReactNode> = {
  info: <Info size={16} aria-hidden />,
  neutral: <Info size={16} aria-hidden />,
  warn: <AlertTriangle size={16} aria-hidden />,
  danger: <XCircle size={16} aria-hidden />,
  ok: <Zap size={16} aria-hidden />,
  soon: <Clock size={16} aria-hidden />,
};

export const CrBanner = ({
  tone = 'info',
  title,
  compact,
  icon,
  actions,
  children,
  className,
}: {
  tone?: CrTone;
  title?: ReactNode;
  compact?: boolean;
  icon?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) => (
  <div
    className={cn('cr-banner', `cr-banner-${tone}`, compact && 'compact', className)}
    role={tone === 'danger' ? 'alert' : undefined}
  >
    <span className="cr-banner-i">{icon ?? BANNER_ICON[tone]}</span>
    <div className="cr-banner-b">
      {title ? <div className="cr-banner-t">{title}</div> : null}
      {children ? <div>{children}</div> : null}
      {actions ? <div className="cr-banner-a">{actions}</div> : null}
    </div>
  </div>
);

/** "Live on phone system" — what the switch does with the setting. */
export const CrLive = ({ children }: { children?: ReactNode }) => (
  <CrBanner tone="ok" compact title="Live on phone system">
    {children ?? 'Changes reach the phone system within about a minute of saving.'}
  </CrBanner>
);

/* ---------- layout ----------------------------------------------------- */

/**
 * A titled block of a section. `id` becomes `data-setting`, which the settings
 * search scrolls to and the "On this page" list is built from.
 */
export const CrSection = ({
  id,
  icon,
  title,
  badges,
  desc,
  actions,
  children,
  className,
}: {
  id: string;
  icon?: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  desc?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) => (
  <section
    className={cn('cr-sect', className)}
    id={`cr-${id}`}
    data-setting={id}
    aria-labelledby={`cr-${id}-t`}
  >
    <header className="cr-sect-h">
      <div className="cr-sect-hl">
        <h2 className="cr-sect-t" id={`cr-${id}-t`}>
          {icon ? (
            <span className="cr-sect-ico" aria-hidden>
              {icon}
            </span>
          ) : null}
          <span className="cr-sect-name">{title}</span>
          {badges}
        </h2>
        {desc ? <p className={cn('cr-sect-d', !icon && 'flush')}>{desc}</p> : null}
      </div>
      {actions ? <div className="cr-sect-a">{actions}</div> : null}
    </header>
    {children}
  </section>
);

export const CrCard = ({
  id,
  title,
  desc,
  badges,
  actions,
  center,
  tone,
  footer,
  children,
  className,
  bodyClassName,
}: {
  id?: string;
  title?: ReactNode;
  desc?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  /** Something that sits in the middle of the header row (a search box). */
  center?: ReactNode;
  tone?: 'soon';
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) => (
  <div
    className={cn('cr-card', tone && `cr-card-${tone}`, className)}
    id={id ? `cr-${id}` : undefined}
    data-setting={id}
  >
    {title ? (
      <header className={cn('cr-card-h', center && 'with-center')}>
        <div className="cr-card-hl">
          <h3 className="cr-card-t">
            {title}
            {badges}
          </h3>
          {desc ? <p className="cr-card-d">{desc}</p> : null}
        </div>
        {center ? <div className="cr-card-c">{center}</div> : null}
        {actions ? <div className="cr-card-a">{actions}</div> : null}
      </header>
    ) : null}
    {children !== undefined && children !== null && children !== false ? (
      <div className={cn('cr-card-b', bodyClassName)}>{children}</div>
    ) : null}
    {footer ? <footer className="cr-card-f">{footer}</footer> : null}
  </div>
);

/** One setting: title and description on the left, its control on the right. */
export const CrRow = ({
  id,
  title,
  desc,
  badges,
  extra,
  control,
  disabled,
  titleId,
  className,
}: {
  id?: string;
  title: ReactNode;
  desc?: ReactNode;
  badges?: ReactNode;
  /** Anything under the description (a note, a link). */
  extra?: ReactNode;
  control?: ReactNode;
  disabled?: boolean;
  /** Give the title an id so the control can name itself with aria-labelledby. */
  titleId?: string;
  className?: string;
}) => (
  <div
    className={cn('cr-row', disabled && 'dis', className)}
    id={id ? `cr-${id}` : undefined}
    data-setting={id}
  >
    <div className="cr-row-l">
      <div className="cr-row-t" id={titleId}>
        {title}
        {badges}
      </div>
      {desc ? <div className="cr-row-d">{desc}</div> : null}
      {extra}
    </div>
    {control ? <div className="cr-row-c">{control}</div> : null}
  </div>
);

/** Settings that only exist while their parent switch is on. */
export const CrIndent = ({ children }: { children: ReactNode }) => (
  <div className="cr-indent">{children}</div>
);

export interface GlanceItem {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'ok' | 'warn' | 'info' | 'neutral';
}

/** The row of at-a-glance tiles at the top of a section. */
export const CrGlance = ({ items }: { items: GlanceItem[] }) => (
  <div className="cr-glance">
    {items.map((item) => (
      <div key={item.label} className={`cr-gl tone-${item.tone ?? 'neutral'}`}>
        <span className="cr-gl-i" aria-hidden>
          {item.icon}
        </span>
        <div className="cr-gl-b">
          <div className="cr-gl-l">{item.label}</div>
          <div className="cr-gl-v" title={typeof item.value === 'string' ? item.value : undefined}>
            {item.value}
          </div>
          {item.sub ? <div className="cr-gl-s">{item.sub}</div> : null}
        </div>
      </div>
    ))}
  </div>
);

export const CrEmpty = ({
  icon,
  title,
  body,
  why,
  actions,
}: {
  icon?: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  why?: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="cr-empty">
    {icon ? (
      <div className="cr-empty-i" aria-hidden>
        {icon}
      </div>
    ) : null}
    <div className="cr-empty-t">{title}</div>
    {body ? <p className="cr-empty-b">{body}</p> : null}
    {why ? <p className="cr-empty-w">{why}</p> : null}
    {actions ? <div className="cr-empty-a">{actions}</div> : null}
  </div>
);

/* ---------- controls --------------------------------------------------- */

/** The prototype's switch. A real button with role=switch. */
export const CrToggle = ({
  checked,
  onChange,
  label,
  labelledby,
  describedby,
  id,
  disabled,
  title,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  labelledby?: string;
  describedby?: string;
  id?: string;
  disabled?: boolean;
  title?: string;
}) => (
  <button
    type="button"
    role="switch"
    id={id}
    aria-checked={checked}
    aria-label={labelledby ? undefined : label}
    aria-labelledby={labelledby}
    aria-describedby={describedby}
    disabled={disabled}
    title={title}
    className={cn('cr-tgl', checked && 'on')}
    onClick={() => onChange(!checked)}
  >
    <span className="cr-tgl-knob" />
  </button>
);

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

/** A segmented choice (radio group). `pill` is the small rounded variant. */
export function CrSeg<T extends string>({
  value,
  options,
  onChange,
  label,
  pill,
  disabled,
  className,
}: {
  value: T;
  options: SegOption<T>[];
  onChange: (next: T) => void;
  label: string;
  pill?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const move = (step: number) => {
    const enabled = options.filter((o) => !o.disabled);
    const i = enabled.findIndex((o) => o.value === value);
    const next = enabled[(i + step + enabled.length) % enabled.length];
    if (next) onChange(next.value);
  };
  return (
    <div className={cn('cr-seg', pill && 'pill', className)} role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={disabled || o.disabled}
            className={cn('cr-seg-b', on && 'on')}
            onClick={() => !on && onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                move(1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                move(-1);
              }
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface RadioCardOption<T extends string> {
  value: T;
  title: ReactNode;
  desc?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

/** Choices as stacked cards with a radio each. */
export function CrRadioCards<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T;
  options: RadioCardOption<T>[];
  onChange: (next: T) => void;
  label: string;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <div className="cr-rcards" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label
          key={o.value}
          className={cn('cr-rcard', o.value === value && 'sel', (disabled || o.disabled) && 'dis')}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            disabled={disabled || o.disabled}
            onChange={() => onChange(o.value)}
          />
          <span className="cr-rcard-t">
            {o.title}
            {o.badge}
          </span>
          {o.desc ? <span className="cr-rcard-d">{o.desc}</span> : null}
        </label>
      ))}
    </div>
  );
}

/* ---------- company control (Give this to everyone / Lock it) ---------- */

const SCOPE_STATES = {
  'false-false': {
    label: 'No company value',
    tone: 'neutral',
    icon: <LockOpen size={13} aria-hidden />,
    text: 'The company has no forced value. People keep what they have and may change it.',
  },
  'true-false': {
    label: 'Starting value',
    tone: 'info',
    icon: <Users size={13} aria-hidden />,
    text: 'Everyone gets the company value now, but may change it later.',
  },
  'false-true': {
    label: 'Freeze only',
    tone: 'warn',
    icon: <AlertTriangle size={13} aria-hidden />,
    text: 'Everyone is frozen exactly as they are today. Nothing is switched on and nobody can change it.',
  },
  'true-true': {
    label: 'Enforced',
    tone: 'ok',
    icon: <Lock size={13} aria-hidden />,
    text: 'Everyone gets the company value and nobody can change it.',
  },
} as const;

export const scopeState = (give: boolean, lock: boolean) =>
  SCOPE_STATES[`${!!give}-${!!lock}` as keyof typeof SCOPE_STATES];

/**
 * The "Give this to everyone" + "Lock it" pair, collapsed to one line (state
 * and "Company control"); the two switches open on demand. Controlled: the
 * section owns both values.
 */
export const CrScope = ({
  give,
  lock,
  onGiveChange,
  onLockChange,
  noun = 'this setting',
  disabled,
  giveDesc = 'Copies the company value to every person now.',
  lockDesc = 'Stops people changing it on their own phone.',
  giveId,
  lockId,
  defaultOpen,
}: {
  give: boolean;
  lock: boolean;
  onGiveChange: (next: boolean) => void;
  onLockChange: (next: boolean) => void;
  noun?: string;
  disabled?: boolean;
  giveDesc?: ReactNode;
  lockDesc?: ReactNode;
  /** Ids for the two switches, when a test or label needs them. */
  giveId?: string;
  lockId?: string;
  defaultOpen?: boolean;
}) => {
  const [open, setOpen] = useState(!!defaultOpen);
  const uid = useId();
  const st = scopeState(give, lock);
  const panelId = `${uid}-p`;
  return (
    <div className="cr-scope" role="group" aria-label={`Company control for ${noun}`}>
      <div className={`cr-scope-head tone-${st.tone}`}>
        <span className="cr-scope-badge">
          {st.icon}
          {st.label}
        </span>
        <span className="cr-scope-text">{st.text}</span>
        <button
          type="button"
          className="cr-btn ghost sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <SlidersHorizontal size={14} aria-hidden />
          <span>Company control</span>
        </button>
      </div>
      {!give && lock ? (
        <div className="cr-scope-warn" role="status">
          <AlertTriangle size={14} aria-hidden />
          <span>
            <b>Check before you save. </b>Locking {noun} without giving anyone a value freezes
            everybody where they are. To set a value for everyone, also turn on “Give this to
            everyone”.
          </span>
        </div>
      ) : null}
      <div className="cr-scope-top" id={panelId} hidden={!open}>
        <div className="cr-scope-sw">
          <CrToggle
            id={giveId}
            checked={give}
            disabled={disabled}
            labelledby={`${uid}-gl`}
            describedby={`${uid}-gd`}
            onChange={onGiveChange}
          />
          <div>
            <div className="cr-scope-t" id={`${uid}-gl`}>
              <Users size={13} aria-hidden />
              Give this to everyone
            </div>
            <div className="cr-scope-d" id={`${uid}-gd`}>
              {giveDesc}
            </div>
          </div>
        </div>
        <div className="cr-scope-sw">
          <CrToggle
            id={lockId}
            checked={lock}
            disabled={disabled}
            labelledby={`${uid}-ll`}
            describedby={`${uid}-ld`}
            onChange={onLockChange}
          />
          <div>
            <div className="cr-scope-t" id={`${uid}-ll`}>
              <Lock size={13} aria-hidden />
              Lock it
            </div>
            <div className="cr-scope-d" id={`${uid}-ld`}>
              {lockDesc}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- small helpers --------------------------------------------- */

/** A field's label, help and error, laid out the prototype's way. */
export const CrField = ({
  label,
  htmlFor,
  required,
  hint,
  error,
  badge,
  children,
  className,
}: {
  label?: ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn('cr-fld', error && 'has-error', className)}>
    {label ? (
      <label className="cr-fld-l" htmlFor={htmlFor}>
        {label}
        {required ? (
          <span className="cr-req" aria-hidden>
            {' '}
            *
          </span>
        ) : null}
        {badge}
      </label>
    ) : null}
    {children}
    {hint ? <div className="cr-fld-h">{hint}</div> : null}
    {error ? (
      <div className="cr-fld-e" role="alert">
        {error}
      </div>
    ) : null}
  </div>
);

/** A green tick or a grey cross for yes/no tables. */
export const CrYesNo = ({ yes }: { yes: boolean }) =>
  yes ? (
    <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
      Yes
    </CrPill>
  ) : (
    <CrPill tone="neutral" icon={<XCircle size={12} aria-hidden />}>
      No
    </CrPill>
  );

export const CrSkeleton = ({ lines = 4 }: { lines?: number }) => (
  <div className="cr-skel" aria-hidden>
    {Array.from({ length: lines }, (_, i) => (
      <div key={i} className="cr-skel-l" style={{ width: `${95 - ((i * 13) % 45)}%` }} />
    ))}
  </div>
);

/**
 * Scrolls the Company Rules panel (`.cr-scroll`) so `node` is in view — and
 * nothing else. `Element.scrollIntoView` also scrolls every ancestor that can
 * scroll, including the app shell whose overflow is hidden, which pushed the
 * whole page up and left a blank band under it (owner, 13 Oct 2026).
 */
export const scrollInPanel = (
  node: Element | null | undefined,
  {
    block = 'start',
    smooth = true,
  }: { block?: 'start' | 'center' | 'nearest'; smooth?: boolean } = {},
) => {
  if (!node) return;
  const panel = node.closest<HTMLElement>('.cr-scroll');
  if (!panel) return;
  const box = panel.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  const margin = 16;
  let top: number | null;
  if (block === 'center') top = panel.scrollTop + r.top - box.top - (box.height - r.height) / 2;
  else if (block === 'nearest') {
    if (r.top < box.top + margin) top = panel.scrollTop + r.top - box.top - margin;
    else if (r.bottom > box.bottom - margin) top = panel.scrollTop + r.bottom - box.bottom + margin;
    else top = null;
  } else top = panel.scrollTop + r.top - box.top - margin;
  if (top === null) return;
  panel.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
};
