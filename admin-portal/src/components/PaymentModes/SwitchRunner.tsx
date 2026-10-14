/* Moving companies between Stripe test and live: preview, then switch.
 *
 * Shared by the Payment mode page (selected companies) and the organisation's
 * Stripe settings (every company, after the default changes). It:
 *   1. asks the server what each switch would mean - cards there afterwards,
 *      automatic top-up or extra storage without a card, money still in flight
 *      at Stripe (those cannot be switched now) - 25 companies at a time;
 *   2. shows that, with one consent box when a warning needs it;
 *   3. switches, 25 at a time, saying how far it has got, and lists what was
 *      done and what was refused, and why.
 * The administrator's confirmation, reason and password come from the caller
 * (GuardFields) and are sent with every batch.
 */
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Pill } from "../BackOffice/Pill";
import { MODE_WORD, type Guard, type Mode } from "./paymentModes";
import type { SwitchBar } from "./useSwitchRunner";

const INPUT =
  "h-10 w-full min-w-0 rounded-lg border border-grey-400 bg-white px-3 text-[13px] text-secondary outline-none placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:ring-2 focus:ring-primary/20";

/** Type the mode, a reason, and (when asked for) the password again. */
export const GuardFields = ({ mode, guard, onChange, needPassword, idPrefix }: { mode: Mode; guard: Guard; onChange: (next: Guard) => void; needPassword: boolean; idPrefix: string }) => (
  <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[#e4e9f1] bg-[#f8fbfd] p-3" data-testid="guard-fields">
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={`${idPrefix}-confirm`} className="text-[12.5px] font-semibold text-secondary">
        Type {mode.toUpperCase()} to confirm
      </label>
      <input id={`${idPrefix}-confirm`} autoComplete="off" value={guard.confirm} onChange={(e) => onChange({ ...guard, confirm: e.target.value })} className={`${INPUT} uppercase`} placeholder={mode.toUpperCase()} />
    </div>
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={`${idPrefix}-reason`} className="text-[12.5px] font-semibold text-secondary">
        Reason <span className="font-normal text-grey-700">(kept in the history)</span>
      </label>
      <input id={`${idPrefix}-reason`} autoComplete="off" value={guard.reason} onChange={(e) => onChange({ ...guard, reason: e.target.value })} className={INPUT} placeholder="For example: the customer is ready to pay for real" maxLength={500} />
    </div>
    {needPassword ? (
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idPrefix}-password`} className="text-[12.5px] font-semibold text-secondary">
          Your password, again
        </label>
        <input id={`${idPrefix}-password`} type="password" autoComplete="current-password" value={guard.password} onChange={(e) => onChange({ ...guard, password: e.target.value })} className={INPUT} />
      </div>
    ) : null}
  </div>
);

/** The docked footer for a switch: why it is off, Cancel or Close, and the switch button. */
export const SwitchFooter = ({ bar, onClose }: { bar: SwitchBar; onClose: () => void }) => (
  <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-grey-300 bg-white px-4 pb-3 pt-2.5 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
    {bar.why && !bar.done ? (
      <p className="mr-auto min-w-0 text-[12px]! leading-4 text-grey-700" data-testid="action-why">
        {bar.why}
      </p>
    ) : null}
    <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-xl border border-[#d5e3ec] bg-white px-3.5 text-[13px] font-medium text-secondary hover:border-primary">
      {bar.done ? "Close" : "Cancel"}
    </button>
    {bar.done ? null : (
      <button
        type="button"
        onClick={bar.run}
        disabled={Boolean(bar.why) || bar.busy}
        className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {bar.busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
        {bar.label}
      </button>
    )}
  </div>
);

export const ModeTag = ({ mode }: { mode: Mode | null }) => (mode ? <Pill tone={mode === "live" ? "green" : "amber"}>{MODE_WORD[mode]}</Pill> : <Pill tone="slate">Not set</Pill>);

export const ResultRow = ({ children }: { children: ReactNode }) => <li className="flex min-w-0 flex-col gap-1 border-b border-[#eef1f5] py-2.5 last:border-b-0">{children}</li>;
