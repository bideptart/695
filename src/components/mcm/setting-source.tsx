/* "Which level decided this?" — one component, every screen that asks.
 *
 * §3.3 of the developer specification, and §5 of the handover pack: neither
 * reference platform can answer "why is this setting this way for this person?"
 * Our resolver has always known; it simply never returned the source. These two
 * components are the return path, and they are shared rather than copied so the
 * words cannot drift between a person's own page and the admin's person-edit
 * drawer.
 *
 * ACCESSIBILITY IS THE POINT, NOT A POLISH PASS.
 *
 * A locked control must stay VISIBLE, must not be editable, and must SAY WHO
 * LOCKED IT. A greyed control with no explanation reads as broken, which is
 * what C5 exists to stop. So `LockedFieldNote` renders as a focusable element
 * with `aria-disabled`, carries an id a control can point `aria-describedby`
 * at, and never relies on colour alone.
 */

import type { FC, ReactNode } from 'react';
import type { ResolvedSetting } from '@/lib/settings-resolver';
import { describeLock, sourceTag } from '@/lib/settings-resolver';

/* The small tag beside an inherited field. Text and an outline, no fill: it
   sits next to a label and a filled pill there reads as a status badge. */
export const SettingSource: FC<{
  resolved: Pick<ResolvedSetting, 'source'>;
  officeName?: string | null;
  className?: string;
}> = ({ resolved, officeName, className }) => {
  const text = sourceTag(resolved, officeName);
  if (!text) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 text-[11px] font-medium leading-none text-gray-600${className ? ` ${className}` : ''}`}
      /* Read out as a sentence rather than three words with no context: a
         screen reader reaching "From company default" beside a select has no
         way to know it describes where the value came from. */
      aria-label={`Where this setting comes from: ${text}`}
    >
      {text}
    </span>
  );
};

/**
 * The sentence at a locked control.
 *
 * `id` is what the control's `aria-describedby` points at. `tabIndex={0}`
 * because a disabled control is skipped by the keyboard, and a person who
 * cannot reach the explanation is told nothing at all about why the setting
 * will not move.
 */
export const LockedFieldNote: FC<{
  resolved: ResolvedSetting;
  officeName?: string | null;
  id?: string;
  className?: string;
}> = ({ resolved, officeName, id, className }) => {
  if (!resolved.locked) return null;
  return (
    <p
      id={id}
      role="note"
      tabIndex={0}
      className={`mt-1 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs leading-relaxed text-amber-900${className ? ` ${className}` : ''}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
        className="mt-px size-3.5 flex-none"
      >
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" strokeLinecap="round" />
      </svg>
      <span>{describeLock(resolved, officeName)}</span>
    </p>
  );
};

/**
 * One governed setting, drawn read-only with its own explanation.
 *
 * For the case where the editable control lives inside a shared editor another
 * lane owns: the value is still SHOWN, still says which level decided it and
 * who locked it, and is plainly not a control. Better than a greyed switch the
 * person cannot interrogate, and honest about what this screen can do.
 */
export const GovernedField: FC<{
  label: string;
  resolved: ResolvedSetting;
  officeName?: string | null;
  children?: ReactNode;
}> = ({ label, resolved, officeName, children }) => {
  const noteId = `governed-${resolved.key}-note`;
  return (
    <div
      className="flex flex-col gap-1 border-b border-gray-100 py-2.5 last:border-b-0"
      aria-disabled={resolved.locked ? true : undefined}
      aria-describedby={resolved.locked ? noteId : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-gray-900">{label}</span>
        <SettingSource resolved={resolved} officeName={officeName} />
      </div>
      {children ? <div className="text-sm text-gray-600">{children}</div> : null}
      <LockedFieldNote resolved={resolved} officeName={officeName} id={noteId} />
    </div>
  );
};
