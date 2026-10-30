import { useCallback, useRef, useState } from 'react';

import type { ActionResult } from '@/lib/licensing/types';

type Refusal = Extract<ActionResult, { ok: false }>['code'];
import { errorText } from '@/lib/licensing/view';

/* Run one action at a time. A success is handed to `apply` (which swaps the
   snapshot and shows the toast); a refusal stays in the dialog as plain words.
   Each call builds its own idempotency key (newKey) so a double click that gets
   past `busy` still cannot charge twice. */
export const useAction = (apply: (r: ActionResult) => void) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* The refusal's code, so a dialog can offer the way out (short_credits -> Add credits). */
  const [code, setCode] = useState<Refusal | null>(null);
  const live = useRef(false);

  const run = useCallback(
    async (call: () => Promise<ActionResult>, onDone?: () => void) => {
      if (live.current) return;
      live.current = true;
      setBusy(true);
      setError(null);
      setCode(null);
      try {
        const r = await call();
        if (r.ok) {
          apply(r);
          onDone?.();
        } else {
          setError(errorText(r));
          setCode(r.code);
        }
      } catch {
        setError('The connection dropped before we heard back. Nothing was confirmed. Check the Billing & Orders tab before trying again.');
      } finally {
        live.current = false;
        setBusy(false);
      }
    },
    [apply],
  );

  return { busy, error, code, setError, run };
};
