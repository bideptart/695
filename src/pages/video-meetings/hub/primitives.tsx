import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertTriangle, Calendar, Info, RotateCcw, X } from 'lucide-react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { cn } from '@/lib/utils';
import { STATUS_CHIP, initialsOf, type HubStatus } from './meeting-utils';

/* ---------- status, badges, avatars ---------- */

export const StatusChip = ({ status }: { status: HubStatus }) => (
  <span className={cn('vmx-chip', STATUS_CHIP[status])}>
    {status === 'Live' && <span className="vmx-live-dot" aria-hidden="true" />}
    {status}
  </span>
);

export const CountBadge = ({ count, noun = 'Meeting(S)' }: { count: number; noun?: string }) => (
  <span className="vmx-count-badge">
    {count} {noun}
  </span>
);

export const InfoDot = ({ text }: { text: string }) => (
  <CustomTooltip text={text} side="top">
    <span className="vmx-info-dot" tabIndex={0} aria-label={text}>
      <Info size={13} aria-hidden="true" />
    </span>
  </CustomTooltip>
);

export const AvatarStack = ({
  names,
  max = 3,
  className,
}: {
  names: string[];
  max?: number;
  className?: string;
}) => {
  if (!names.length) return null;
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return (
    <span className={cn('vmx-avatars', className)}>
      {shown.map((name, i) => (
        <span key={`${name}-${i}`} className="vmx-mini-avatar" title={name}>
          {initialsOf(name)}
        </span>
      ))}
      {extra > 0 && (
        <span className="vmx-mini-avatar" title={`${extra} more`}>
          +{extra}
        </span>
      )}
    </span>
  );
};

export const SectionHeading = ({
  title,
  info,
  count,
  children,
  className,
}: {
  title: string;
  info?: string;
  count?: number;
  children?: ReactNode;
  className?: string;
}) => (
  <div className={cn('vmx-section-heading', className)}>
    <h3>{title}</h3>
    {children}
    {info && <InfoDot text={info} />}
    {typeof count === 'number' && <CountBadge count={count} />}
  </div>
);

/* ---------- segmented toggle ---------- */

export const ViewToggle = <T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; ariaLabel?: string }[];
  label: string;
}) => (
  <div className="vmx-view-toggle" role="group" aria-label={label}>
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        className={cn('vmx-vt-btn', value === o.value && 'is-active', typeof o.label !== 'string' && 'is-icon')}
        aria-pressed={value === o.value}
        aria-label={o.ariaLabel}
        title={o.ariaLabel}
        onClick={() => onChange(o.value)}
      >
        {o.label}
      </button>
    ))}
  </div>
);

/* ---------- list states ---------- */

export const LoadingState = ({ text = 'Loading meetings...' }: { text?: string }) => (
  <div className="vmx-state-box" role="status">
    <span className="vmx-spinner" aria-hidden="true" />
    <span>{text}</span>
  </div>
);

export const ErrorState = ({
  onRetry,
  isRetrying,
  description,
}: {
  onRetry: () => void;
  isRetrying?: boolean;
  description?: string;
}) => (
  <div className="vmx-state-box is-error" role="alert">
    <AlertTriangle size={26} aria-hidden="true" />
    <h4>Unable to load meetings.</h4>
    {description && <p>{description}</p>}
    <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={onRetry} disabled={isRetrying}>
      <RotateCcw size={14} aria-hidden="true" />
      {isRetrying ? 'Retrying…' : 'Try again'}
    </button>
  </div>
);

export const EmptyState = ({
  title,
  text,
  icon,
  action,
}: {
  title: string;
  text: string;
  icon?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="vmx-empty-state">
    {icon ?? <Calendar size={40} strokeWidth={1.5} aria-hidden="true" />}
    <h4>{title}</h4>
    <p>{text}</p>
    {action}
  </div>
);

/* ---------- modal shell (Radix dialog: focus trap, Escape, outside click) ---------- */

export type ModalSize = 'sm' | 'confirm' | 'md' | 'lg' | 'drawer';

export const HubModal = ({
  open,
  onOpenChange,
  title,
  subtitle,
  icon,
  size = 'md',
  children,
  footer,
  className,
  bodyClassName,
  hideHeader = false,
  describedBy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  size?: ModalSize;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  hideHeader?: boolean;
  describedBy?: string;
}) => (
  <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="vmx-overlay" />
      <DialogPrimitive.Content
        className={cn('vmx vmx-modal', `vmx-modal-${size}`, className)}
        aria-describedby={describedBy}
        onEscapeKeyDown={(e) => {
          // Escape in an open picker closes the picker, not the modal.
          const el = document.activeElement;
          if (el?.getAttribute('role') === 'combobox' && el.getAttribute('aria-expanded') === 'true') {
            e.preventDefault();
          }
        }}
        onOpenAutoFocus={(e) => {
          // Focus the first field instead of the close button.
          const root = e.currentTarget as HTMLElement | null;
          const first = root?.querySelector<HTMLElement>('[data-autofocus]');
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        {hideHeader ? (
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        ) : (
          <div className="vmx-modal-header">
            <div className="vmx-modal-heading">
              {icon && <span className="vmx-modal-icon">{icon}</span>}
              <div className="min-w-0">
                <DialogPrimitive.Title className="vmx-modal-title">{title}</DialogPrimitive.Title>
                {subtitle && <p className="vmx-modal-subtitle">{subtitle}</p>}
              </div>
            </div>
            <DialogPrimitive.Close className="vmx-modal-close" aria-label="Close">
              <X size={18} aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
        )}
        <div className={cn('vmx-modal-body', bodyClassName)}>{children}</div>
        {footer && <div className="vmx-modal-footer">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);

/* ---------- switch ---------- */

export const Toggle = ({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) => (
  <label className="vmx-toggle-row">
    <span>{label}</span>
    <span className="vmx-switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="vmx-switch-slider" aria-hidden="true" />
    </span>
  </label>
);
