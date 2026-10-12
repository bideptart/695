/* "Before you save" — the owner's prototype lists a section's risky choices
 * (turning off all texting, blocking outside transfers) and asks once before
 * the header saves them. A section calls `ask(risks)` inside its save unit's
 * `save()`; Cancel resolves false, so the header stops and nothing is sent.
 */

import { useCallback, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertTriangle } from 'lucide-react';

export interface Risk {
  title: string;
  message: string;
}

export const useRiskConfirm = () => {
  const [risks, setRisks] = useState<Risk[] | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback((list: Risk[]): Promise<boolean> => {
    if (!list.length) return Promise.resolve(true);
    setRisks(list);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setRisks(null);
  };

  const dialog = (
    <DialogPrimitive.Root open={!!risks} onOpenChange={(o) => !o && close(false)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[99] bg-[#0f172a73]" />
        <DialogPrimitive.Content
          className="mcm-dialog crb-risk fixed top-1/2 left-1/2 z-[100] w-[460px] max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[10px] bg-[var(--surface)] shadow-[var(--shadow-lg)]"
          aria-describedby="crb-risk-desc"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <header className="cr-ov-head">
            <DialogPrimitive.Title className="cr-ov-title">Before you save</DialogPrimitive.Title>
          </header>
          <div className="cr-ov-body">
            <p className="crb-risk-lead" id="crb-risk-desc">
              Check {risks && risks.length > 1 ? 'these changes' : 'this change'} first.
            </p>
            <ul className="crb-risk-list">
              {(risks || []).map((r) => (
                <li key={r.title}>
                  <AlertTriangle size={16} aria-hidden />
                  <div>
                    <b>{r.title}</b>
                    <p>{r.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <footer className="cr-ov-foot">
            <button type="button" className="cr-btn" onClick={() => close(false)}>
              Cancel
            </button>
            <button type="button" className="cr-btn primary" onClick={() => close(true)}>
              Save anyway
            </button>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );

  return { ask, dialog };
};
