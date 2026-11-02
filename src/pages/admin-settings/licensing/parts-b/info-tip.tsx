/* A small ⓘ that shows a sentence on hover or keyboard focus, so a rule that
   applies to a whole page does not take a row of its own. */

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';

export function InfoTip({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-describedby={id} className="inline-flex size-5 items-center justify-center rounded-full text-gray-500 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <Info className="size-4" aria-hidden />
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none invisible absolute left-0 top-full z-30 mt-2 w-80 max-w-[80vw] rounded-lg border border-gray-200 bg-white p-3 text-xs font-normal normal-case leading-relaxed text-gray-700 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}
