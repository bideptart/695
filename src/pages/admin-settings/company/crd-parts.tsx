/* Small pieces the Administration sections of Company Rules share: the
 * prototype's security policy card, a side drawer, a modal, an audit timeline
 * and the "check before saving" confirm. Presentation only. Styles live in
 * crd-admin.css. */

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

import './crd-admin.css';

/** A titled card for one control, its main switch on the right. */
export const SecCard = ({
  id,
  icon,
  title,
  badges,
  desc,
  status,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  desc?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
}) => (
  <section className="crd-spc" id={`cr-${id}`} data-setting={id} aria-labelledby={`cr-${id}-t`}>
    <div className="crd-spc-h">
      <span className="crd-spc-i" aria-hidden>
        {icon}
      </span>
      <div className="crd-spc-t">
        <h2 id={`cr-${id}-t`}>
          {title}
          {badges}
        </h2>
        {desc ? <p>{desc}</p> : null}
      </div>
      {status ? <div className="crd-spc-s">{status}</div> : null}
    </div>
    {children ? <div className="crd-spc-b">{children}</div> : null}
  </section>
);

/* The app's dialog, pinned to the right edge as the prototype's drawers are.
   Radix underneath, so focus is trapped and Escape closes it. */
export const CrdDrawer = ({
  open,
  onOpenChange,
  title,
  desc,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  desc?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className={cn(
        'mcm-dialog crd-drawer',
        'top-0 right-0 bottom-0 left-auto h-full max-h-none w-[480px] max-w-full',
        'translate-x-0 translate-y-0 rounded-none border-0 border-l p-0 gap-0 overflow-hidden',
      )}
    >
      <header className="cr-ov-head">
        <div>
          <DialogTitle className="cr-ov-title">{title}</DialogTitle>
          {desc ? (
            <DialogDescription className="cr-ov-desc">{desc}</DialogDescription>
          ) : null}
        </div>
      </header>
      <div className="cr-ov-body">{children}</div>
      {footer ? <footer className="cr-ov-foot">{footer}</footer> : null}
    </DialogContent>
  </Dialog>
);

export const CrdModal = ({
  open,
  onOpenChange,
  title,
  desc,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  desc?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="mcm-dialog crd-modal w-[460px] max-w-[calc(100%-32px)] overflow-hidden">
      <header className="cr-ov-head">
        <div>
          <DialogTitle className="cr-ov-title">{title}</DialogTitle>
          {desc ? (
            <DialogDescription className="cr-ov-desc">{desc}</DialogDescription>
          ) : null}
        </div>
      </header>
      <div className="cr-ov-body">{children}</div>
      {footer ? <footer className="cr-ov-foot">{footer}</footer> : null}
    </DialogContent>
  </Dialog>
);

export interface TimelineItem {
  title: ReactNode;
  meta?: ReactNode;
  body?: ReactNode;
  tone?: 'ok' | 'warn' | 'danger' | 'neutral';
}

export const Timeline = ({ items }: { items: TimelineItem[] }) => (
  <ol className="crd-atl">
    {items.map((item, i) => (
      <li key={i} className={`crd-atl-i tone-${item.tone ?? 'neutral'}`}>
        <span className="crd-atl-dot" aria-hidden />
        <div className="crd-atl-t">{item.title}</div>
        {item.meta ? <div className="crd-atl-m">{item.meta}</div> : null}
        {item.body ? <div className="crd-atl-b">{item.body}</div> : null}
      </li>
    ))}
  </ol>
);

export interface Risk {
  title: string;
  message: string;
}

/**
 * The prototype's "risks": warnings shown before a save goes out. `ask`
 * resolves true when the admin goes ahead, false when they cancel, so a save
 * unit can await it and stop.
 */
export const useRiskConfirm = () => {
  const [risks, setRisks] = useState<Risk[] | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback(
    (list: Risk[]) =>
      list.length
        ? new Promise<boolean>((resolve) => {
            resolver.current = resolve;
            setRisks(list);
          })
        : Promise.resolve(true),
    [],
  );

  const settle = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setRisks(null);
  };

  const dialog = (
    <CrdModal
      open={risks !== null}
      onOpenChange={(open) => !open && settle(false)}
      title="Check before saving"
      desc="These changes affect how everyone signs in or uses their phone."
      footer={
        <>
          <button type="button" className="cr-btn" onClick={() => settle(false)}>
            Cancel
          </button>
          <button type="button" className="cr-btn primary" onClick={() => settle(true)}>
            Save anyway
          </button>
        </>
      }
    >
      <div className="cr-confirm">
        <div className="cr-confirm-i" aria-hidden>
          <AlertTriangle size={20} />
        </div>
        <ul className="crd-risks">
          {(risks ?? []).map((r) => (
            <li key={r.title}>
              <b>{r.title}</b>
              <span>{r.message}</span>
            </li>
          ))}
        </ul>
      </div>
    </CrdModal>
  );

  return { ask, dialog };
};
