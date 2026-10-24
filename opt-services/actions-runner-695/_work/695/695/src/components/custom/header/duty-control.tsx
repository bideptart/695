import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import { BreakReason, pickableReasons } from '@/lib/break-reasons';
import {
  MISSED_CALL_ACTION,
  clock,
  describeDuty,
  describePending,
  dutyTone,
  isWorkingAway,
  missedCallNotice,
  overBy,
  secondsInState,
} from '@/lib/agent-duty';

/* The duty control: On duty / Busy / On break · Lunch / Off duty, with the
   running clock, and the acts an agent has in a day - start the shift, stop
   taking calls with a reason, end the shift. It sits beside the avatar in the
   header, and again at the top of the Campaign Workspace, which is the page
   an agent actually works from; the avatar menu owns PRESENCE (Available /
   Busy / Do not disturb), which is about the person's phone, and the two are
   different axes that never write each other.

   Busy is a reason here rather than a state of its own (lib/break-reasons.ts):
   established contact centres carry it as an admin-defined "not ready" status
   alongside Break and Lunch, and underneath it is the same queue row, so the
   engine stops offering calls without a second mechanism to keep in step.

   The clock goes amber when a REST break passes its reason's soft allowance.
   Nothing is forced: the sentence is the enforcement, and the supervisor sees
   the same number on Performance › Agents. */
const TONE_CLASS: Record<string, string> = {
  /* dark: the same tones as a deep wash with light text, so the chip is not a pale box on the dark bar. */
  good: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950 dark:text-green-300 dark:border-green-900',
  warn: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900',
  busy: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-900',
  work: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-900',
  idle: 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
};

export interface DutyControlProps {
  /* `chip` is the header's small pill. `page` is the same control at the size
     a page header wants, for the screen an agent works from all day. */
  variant?: 'chip' | 'page';
  /* Only ONE mounted copy may announce "calls are not being offered to you",
     or the person answers the same dialog twice. The header owns it. */
  announce?: boolean;
  className?: string;
}

const DutyControl = ({ variant = 'chip', announce: mayAnnounce = true, className = '' }: DutyControlProps) => {
  const { mine, setDuty, isSaving, isLoading, canChangeOwn, ownRefusal } = useAgentDuty();
  const { reasons } = useBreakReasons();
  const [open, setOpen] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const [triedStart, setTriedStart] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const missed = missedCallNotice(mine);

  /* The announcement, said ONCE when the person enters the state - not on a
     timer and not on every render. The engine has stopped offering this
     person calls and nothing else on the screen would say so; a strip in the
     header squeezed the bar and read like an error on every page, so it is a
     dialog that has to be answered instead. `announced` is what makes it once:
     it is raised the first time the notice appears and lowered only when the
     state clears, so a refresh of the same state re-renders nothing new. The
     chip and its popover carry the state permanently; this is only the
     announcement. */
  const announced = useRef(false);
  useEffect(() => {
    if (!mayAnnounce) return;
    if (isLoading) return;
    if (!missed) {
      announced.current = false;
      setAnnounce(false);
      return;
    }
    if (announced.current) return;
    announced.current = true;
    setAnnounce(true);
  }, [isLoading, missed, mayAnnounce]);

  /* Nothing is shown until the first answer arrives, so the control does not
     flicker from "Off duty" to the real state on every page load. */
  if (isLoading) return null;

  /* No duty row at all used to mean no control anywhere: `return null`, on
     the grounds that somebody on no queue has nothing to be on duty for. On
     the Campaign Workspace that read as the feature having been removed -
     the one screen whose whole job is working a campaign was the screen with
     no way to say "I am here".

     So the page variant always shows: you land off duty and start your shift
     deliberately, which is how the established products do it, and the
     timestamp of that act is what the day's reports are built from. If the
     server then has no row to write, the popover says so in a sentence
     rather than the control vanishing.

     The header keeps the old rule. It is on every screen for everybody,
     including people who never take a queue call, and a duty chip in a
     billing administrator's top bar would be one more thing to explain. */
  if (!mine && variant !== 'page') return null;

  const reasonFor = (id?: string, name?: string): BreakReason | undefined =>
    reasons.find((r) => (id ? r.id === id : false) || (name ? r.name === name : false));
  const reason = reasonFor(mine?.reason_id, mine?.reason);
  const pendingReason = reasonFor(mine?.pending?.reason_id, mine?.pending?.reason);
  const working = isWorkingAway(reason);
  const over = overBy(mine, reason?.limit_minutes ?? null, now);
  const tone = over ? 'warn' : dutyTone(mine, reason);
  const seconds = secondsInState(mine, now);
  const pending = describePending(mine, pendingReason);
  const nothingToBeOnDutyFor = triedStart && !isSaving && !mine;
  const act = (action: 'start' | 'break' | 'end' | 'ready', r?: { id: string; name: string }) => {
    if (action === 'start') setTriedStart(true);
    setDuty({ action, ...(r ? { reason_id: r.id, reason: r.name } : {}) });
    setOpen(false);
    setAnnounce(false);
  };

  const sizeClass =
    variant === 'page'
      ? 'h-10 px-4 rounded-xl border text-sm font-semibold'
      : 'h-9 px-3 rounded-xl border text-xs font-semibold';
  /* `shrink-0` and `whitespace-nowrap` are not decoration. In the header this
     control shares one `flex-nowrap` row with the wallet, the avatar and -
     only while a campaign is running - the campaign pill. The wallet and the
     avatar already refuse to shrink, so this was the single item left that
     could give way, and on the campaign pages it was squeezed to a sliver:
     the control looked deleted on exactly the screens that need it most. */
  const triggerClass = `${sizeClass} ${TONE_CLASS[tone]} flex shrink-0 items-center gap-2 whitespace-nowrap ${className}`;

  const chipBody = (
    <>
      <span className="w-2 h-2 rounded-full bg-current opacity-80" aria-hidden="true" />
      <span>{describeDuty(mine, reason)}</span>
      {mine && mine.since ? (
        <span className="tabular-nums font-normal opacity-80">{clock(seconds)}</span>
      ) : null}
      {over ? <span className="font-normal">· over by {over} min</span> : null}
      {mine?.missed_too_many ? (
        <span className="font-normal">· missed {mine.no_answer_count} calls</span>
      ) : null}
    </>
  );

  /* `.mcm-dialog` on the panel: a dialog renders in a portal outside
     `.mcm-page`, so without it the design system's buttons never reach here.
     A click outside does not close it either - this is not something to lose
     by brushing past it - but Escape and "Not now" both do, because a person
     who has read it and cannot act yet still has to get to their screen. */
  const announcement = missed && mayAnnounce ? (
    <Dialog open={announce} onOpenChange={setAnnounce}>
      <DialogContent
        className="mcm-dialog w-full gap-3 sm:max-w-[26rem]"
        showCloseButton={false}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="gap-1">
          <DialogTitle className="text-base">Calls are not being offered to you</DialogTitle>
          <DialogDescription className="text-sm">{missed}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-gray-600">
          {canChangeOwn
            ? `${MISSED_CALL_ACTION} Until then the queues pass your calls to someone else.`
            : ownRefusal || 'Your supervisor sets your status.'}
        </p>
        <DialogFooter className="sm:flex-row sm:justify-end">
          <button type="button" className="btn ghost" onClick={() => setAnnounce(false)}>
            {canChangeOwn ? 'Not now' : 'Close'}
          </button>
          {canChangeOwn ? (
            <button
              type="button"
              className="btn primary"
              disabled={isSaving}
              onClick={() => act('ready')}
            >
              Ready again
            </button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  /* Under the company lock (Company › Duty policy) an agent's chip is a
     read-out: the state, the clock, and the sentence saying who sets it.
     The server refuses the change too; this only stops the menu from
     offering what would be refused. */
  if (!canChangeOwn) {
    return (
      <>
        <div
          className={triggerClass}
          title={ownRefusal || 'Your supervisor sets your status'}
          aria-disabled="true"
        >
          {chipBody}
          <span className="font-normal opacity-80">· {ownRefusal || 'Your supervisor sets your status'}</span>
        </div>
        {announcement}
      </>
    );
  }

  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={`${triggerClass} cursor-pointer`}
        title={
          pending ||
          (over
            ? `Over the ${reason?.limit_minutes} minute allowance by ${over} min`
            : 'Your duty for the queues and campaigns')
        }
      >
        {chipBody}
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3 mt-2 shadow-xl ring-1 ring-black/5 flex flex-col gap-2">
        <div className="text-sm font-semibold text-gray-900">{describeDuty(mine, reason)}</div>
        {pending ? <div className="text-xs text-amber-700">{pending}</div> : null}
        {over ? (
          <div className="text-xs text-amber-700">
            Your {reason?.name?.toLowerCase() || 'break'} allowance is {reason?.limit_minutes} minutes.
            You are over by {over} min.
          </div>
        ) : null}
        {missed ? (
          <div className="text-xs text-red-700">
            {missed} {MISSED_CALL_ACTION}
          </div>
        ) : null}
        {nothingToBeOnDutyFor ? (
          <div className="text-xs text-red-700">
            You are not on a queue or a campaign yet, so there is nothing to be on duty for.
            Ask your manager to add you to one.
          </div>
        ) : null}
        <div className="flex flex-col gap-1 pt-1 border-t border-gray-100">
          {mine?.missed_too_many ? (
            <button
              type="button"
              className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100"
              disabled={isSaving}
              onClick={() => act('ready')}
            >
              Ready again
            </button>
          ) : null}
          {mine?.duty !== 'on_duty' ? (
            <button
              type="button"
              className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100"
              disabled={isSaving}
              onClick={() => act('start')}
            >
              {mine?.duty === 'on_break' ? (working ? 'Back on duty' : 'Back from break') : 'Start shift'}
            </button>
          ) : null}
          {mine && mine.duty !== 'off_duty' ? (
            <div className="flex flex-col">
              {/* One list, as the reference products have it: every reason a
                  person is signed in but must not be rung, whether it is rest
                  (Break, Lunch) or work away from the queues (Busy). The old
                  heading said "Take a break", which would have made Busy read
                  as a rest break in the one place it must not. */}
              <span className="text-[10px] uppercase tracking-widest text-gray-500 px-2 pt-1">
                Stop taking calls
              </span>
              {pickableReasons(reasons).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100 flex items-center justify-between"
                  disabled={isSaving || (mine?.duty === 'on_break' && mine?.reason_id === r.id)}
                  onClick={() => act('break', r)}
                >
                  <span>{r.name}</span>
                  {r.limit_minutes ? (
                    <span className="text-xs text-gray-500">{r.limit_minutes} min</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {mine && mine.duty !== 'off_duty' ? (
            <button
              type="button"
              className="text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100 text-gray-700"
              disabled={isSaving}
              onClick={() => act('end')}
            >
              End shift
            </button>
          ) : null}
        </div>
        <p className="text-[11px] text-gray-500">
          Duty is about the queues and campaigns. Your presence (Available, Busy, Do not disturb)
          is on your avatar.
        </p>
      </PopoverContent>
    </Popover>
    {announcement}
    </>
  );
};

export default DutyControl;
