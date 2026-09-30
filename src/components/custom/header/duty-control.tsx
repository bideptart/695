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
import { pickableReasons } from '@/lib/break-reasons';
import {
  MISSED_CALL_ACTION,
  clock,
  describeDuty,
  describePending,
  dutyTone,
  missedCallNotice,
  overBy,
  secondsInState,
} from '@/lib/agent-duty';

/* The duty chip in the header: On duty / On break · Lunch / Off duty, with the
   running clock, and the three acts an agent has in a day - start the shift,
   take a break with a reason, end the shift. It sits beside the avatar, whose
   menu owns PRESENCE (Available / Busy / Do not disturb); the two are
   different axes and neither writes the other.

   The clock goes amber when a break passes its reason's soft allowance.
   Nothing is forced: the sentence is the enforcement, and the supervisor sees
   the same number on Performance › Agents. */
const TONE_CLASS: Record<string, string> = {
  good: 'bg-green-100 text-green-800 border-green-200',
  warn: 'bg-amber-100 text-amber-800 border-amber-200',
  busy: 'bg-red-100 text-red-800 border-red-200',
  idle: 'bg-gray-100 text-gray-700 border-gray-200',
};

const DutyControl = () => {
  const { mine, setDuty, isSaving, isLoading, canChangeOwn, ownRefusal } = useAgentDuty();
  const { reasons } = useBreakReasons();
  const [open, setOpen] = useState(false);
  const [announce, setAnnounce] = useState(false);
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
    if (isLoading) return;
    if (!missed) {
      announced.current = false;
      setAnnounce(false);
      return;
    }
    if (announced.current) return;
    announced.current = true;
    setAnnounce(true);
  }, [isLoading, missed]);

  /* Not on any queue: nothing to be on duty for, so no chip. */
  if (!isLoading && !mine) return null;

  const reason = reasons.find((r) => r.id === mine?.reason_id || r.name === mine?.reason);
  const over = overBy(mine, reason?.limit_minutes ?? null, now);
  const tone = over ? 'warn' : dutyTone(mine);
  const seconds = secondsInState(mine, now);
  const pending = describePending(mine);
  const act = (action: 'start' | 'break' | 'end' | 'ready', r?: { id: string; name: string }) => {
    setDuty({ action, ...(r ? { reason_id: r.id, reason: r.name } : {}) });
    setOpen(false);
    setAnnounce(false);
  };

  const chipBody = (
    <>
      <span className="w-2 h-2 rounded-full bg-current opacity-80" aria-hidden="true" />
      <span>{mine ? describeDuty(mine) : 'Duty'}</span>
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
  const announcement = missed ? (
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
          className={`h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${TONE_CLASS[tone]}`}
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
        className={`h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${TONE_CLASS[tone]}`}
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
        <div className="text-sm font-semibold text-gray-900">{mine ? describeDuty(mine) : 'Duty'}</div>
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
              {mine?.duty === 'on_break' ? 'Back from break' : 'Start shift'}
            </button>
          ) : null}
          {mine?.duty !== 'off_duty' ? (
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-widest text-gray-500 px-2 pt-1">
                Take a break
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
          {mine?.duty !== 'off_duty' ? (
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
