/* The look shared by the six steps: the preview (steps.tsx) and the real
   sign-up (live.tsx) draw the same screens from these pieces. */
import LogoIcon from '@/assets/images/LogoIcon.svg';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { STEP_NAMES } from '@/lib/licensing/signup';

export const input = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary';
export const btn = 'rounded-md px-4 py-2 text-sm font-semibold';
export const primary = `${btn} bg-primary text-white hover:bg-primary/90 disabled:opacity-50`;
export const ghost = `${btn} border border-gray-300 bg-white hover:bg-gray-50`;

export const Field = ({ id, label, error, children, hint }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    {children}
    {hint && !error && <span className="text-xs text-gray-500">{hint}</span>}
    {error && <span id={`${id}-err`} role="alert" className="text-xs text-red-600">{error}</span>}
  </div>
);

export const Note = ({ children, bad }: { children: ReactNode; bad?: boolean }) => (
  <div role={bad ? 'alert' : undefined} className={`rounded-md border px-3 py-2 text-sm ${bad ? 'border-red-300 bg-red-50 text-red-800' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>{children}</div>
);

export const Check = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/* The stepper of the prototype: a circle per step (a tick once passed), joined by a line. */
export const Progress = ({ step }: { step: number }) => (
  <nav aria-label="Progress" className="mx-auto mb-6 flex max-w-[760px] items-center justify-center gap-1 px-2 text-[13px]">
    <span className="sr-only" role="progressbar" aria-valuemin={1} aria-valuemax={6} aria-valuenow={step + 1}>Step {step + 1} of 6</span>
    {STEP_NAMES.map((n, i) => {
      const done = i < step;
      const now = i === step;
      return (
        <span key={n} className="flex items-center gap-1" aria-current={now ? 'step' : undefined}>
          <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border ${done ? 'border-green-600 text-green-600' : now ? 'border-primary' : 'border-gray-300'}`}>
            {done && <Check />}
          </span>
          <span className={`${done ? 'text-green-700' : now ? 'font-semibold text-primary' : 'text-gray-400'} ${now ? '' : 'hidden sm:inline'}`}>{n}</span>
          {i < STEP_NAMES.length - 1 && <span className={`mx-1 h-px w-5 sm:w-9 ${done ? 'bg-green-600' : 'bg-gray-300'}`} aria-hidden="true" />}
        </span>
      );
    })}
  </nav>
);

export const Table = ({ children }: { children: ReactNode }) => (
  <div className="rounded-xl border border-gray-200 bg-slate-50 px-3.5 py-1 text-sm [&>div+div]:border-t [&>div+div]:border-gray-200">{children}</div>
);
export const TRow = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => (
  <div className={`flex items-baseline justify-between gap-4 py-2 ${bold ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
    <span>{a}</span>
    <span className="text-right font-mono text-[13px] font-semibold text-gray-900">{b}</span>
  </div>
);

export const Callout = ({ children, warm }: { children: ReactNode; warm?: boolean }) => (
  <div className={`rounded-xl px-3.5 py-3 text-sm ${warm ? 'bg-orange-50 text-gray-900' : 'border border-gray-200 bg-slate-50 text-gray-600'}`}>{children}</div>
);

export const Shell = ({ onExit, children }: { onExit: () => void; children: ReactNode }) => {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-[#eef2f8]">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-8 py-4">
        <span className="flex items-center gap-2 text-base font-bold text-primary"><img src={LogoIcon} alt="" className="h-8 w-8" />695</span>
        <span className="text-sm text-gray-600">
          Need help? <button type="button" className="font-semibold text-primary" onClick={onExit}>See plans</button> · <button type="button" className="font-semibold text-primary" onClick={() => navigate('/')}>Log in</button>
        </span>
      </header>
      <main className="px-4 pb-10 pt-8">{children}</main>
    </div>
  );
};
export const Card = ({ narrow, children }: { narrow: boolean; children: ReactNode }) => (
  <div className={`mx-auto w-full rounded-2xl bg-white p-6 shadow-[0_6px_24px_rgba(20,30,60,0.08)] sm:p-8 ${narrow ? 'max-w-[640px]' : 'max-w-[1040px]'}`}>{children}</div>
);
export const Actions = ({ children }: { children: ReactNode }) => (
  <div className="sticky bottom-0 -mx-1 mt-2 flex gap-2 bg-white px-1 py-3">{children}</div>
);
