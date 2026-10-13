/* Pieces shared by four Company Rules sections — Policies, Break reasons,
 * Campaign timers and Alerts — after the owner's prototype (12 Oct 2026).
 * Only those sections import this file; styles live in crc-centre.css.
 *
 *   useDraft      the edit-in-place copy of a saved value, with an accurate
 *                 "dirty" for the header's Save settings
 *   CrcModal      a centred dialog laid out the prototype's way
 *   CrcDrawer     the same dialog as a panel from the right
 *   useCrcConfirm an awaitable "Are you sure?" for deletes and risky saves
 *   CrcNumber     a number box with its unit written beside it
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { sameValue } from './rules-kit';

import './crc-centre.css';

/**
 * A draft of `saved` that the section edits. `dirty` compares the draft with
 * the last value known to be on the server: what was loaded, or what this
 * screen last saved. A refetch that brings back the same content changes
 * nothing; one that brings new content replaces the draft only while the
 * admin has no edits of their own in it.
 */
export function useDraft<T>(saved: T) {
  const [draft, setDraft] = useState<T>(saved);
  const [baseline, setBaseline] = useState<T>(saved);
  const dirty = !sameValue(draft, baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const key = JSON.stringify(saved ?? null);

  useEffect(() => {
    setBaseline(savedRef.current);
    if (!dirtyRef.current) setDraft(savedRef.current);
  }, [key]);

  /** After a successful save: what is on screen is now what is stored. */
  const markSaved = useCallback((value?: T) => {
    setBaseline((prev) => (value === undefined ? prev : value));
  }, []);

  return {
    draft,
    setDraft,
    baseline,
    dirty,
    markSaved,
    discard: () => setDraft(baseline),
  };
}

export const CrcModal = ({
  open,
  onOpenChange,
  title,
  desc,
  children,
  footer,
  size = 'md',
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  desc?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      showCloseButton={false}
      className={cn('mcm-dialog crc-modal', `crc-modal-${size}`, className)}
      overlayClassName="bg-[#0f172a73]"
      {...(desc ? {} : { 'aria-describedby': undefined })}
    >
      <header className="cr-ov-head">
        <div>
          <DialogTitle className="cr-ov-title">{title}</DialogTitle>
          {desc ? <DialogDescription className="cr-ov-desc">{desc}</DialogDescription> : null}
        </div>
        <button
          type="button"
          className="cr-btn ghost sq"
          aria-label="Close"
          onClick={() => onOpenChange(false)}
        >
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="cr-ov-body">{children}</div>
      {footer ? <footer className="cr-ov-foot">{footer}</footer> : null}
    </DialogContent>
  </Dialog>
);

export const CrcDrawer = ({
  open,
  onOpenChange,
  title,
  desc,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  desc?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) => (
  <CrcModal
    open={open}
    onOpenChange={onOpenChange}
    title={title}
    desc={desc}
    footer={footer}
    className="cr-drawer crc-drawer"
  >
    {children}
  </CrcModal>
);

interface ConfirmAsk {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}

/**
 * `const [confirm, confirmElement] = useCrcConfirm()`; render the element,
 * then `if (!(await confirm({...}))) return false`. Closing the dialog any
 * way other than the confirm button answers no.
 */
export const useCrcConfirm = (): [(ask: ConfirmAsk) => Promise<boolean>, ReactNode] => {
  const [ask, setAsk] = useState<ConfirmAsk | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const answer = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setAsk(null);
  };

  const confirm = useCallback(
    (next: ConfirmAsk) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setAsk(next);
      }),
    [],
  );

  const element = (
    <CrcModal
      open={!!ask}
      onOpenChange={(o) => !o && answer(false)}
      title={ask?.title ?? ''}
      size="sm"
      footer={
        <>
          <button type="button" className="cr-btn" onClick={() => answer(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={cn('cr-btn', ask?.danger ? 'danger' : 'primary')}
            onClick={() => answer(true)}
          >
            {ask?.confirmLabel}
          </button>
        </>
      }
    >
      <div className="cr-confirm">
        <div className="cr-confirm-i" aria-hidden>
          <AlertTriangle size={20} />
        </div>
        <div className="cr-confirm-t">{ask?.message}</div>
      </div>
    </CrcModal>
  );

  return [confirm, element];
};

/** A number box with its unit ("seconds", "digits") fixed on the right. */
export const CrcNumber = ({
  id,
  value,
  onChange,
  suffix,
  min,
  max,
  placeholder,
  invalid,
  disabled,
  describedby,
  label,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  suffix?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  describedby?: string;
  /** Only when no visible <label for> names the box. */
  label?: string;
}) => (
  <div className={cn('crc-num', invalid && 'bad', disabled && 'dis')}>
    <input
      id={id}
      className="cr-inp"
      type="number"
      inputMode="numeric"
      step={1}
      min={min}
      max={max}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={describedby}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
    />
    {suffix ? (
      <span className="crc-num-s" aria-hidden>
        {suffix}
      </span>
    ) : null}
  </div>
);

/** "On" / "Off" for the review drawer. */
export const onOff = (v: boolean) => (v ? 'On' : 'Off');

/** Whole number within [min, max]; blank is not one. */
export const isWhole = (text: string, min: number, max: number) => {
  if (!/^\d+$/.test(String(text).trim())) return false;
  const n = Number(text);
  return n >= min && n <= max;
};
