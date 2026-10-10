import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Clock3, Coffee, PauseCircle } from 'lucide-react';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { getSection } from '@/lib/company-settings-api';
import { BREAK_REASONS_SECTION, normaliseBreakReasons, pickableReasons } from '@/lib/break-reasons';
import { cn } from '@/lib/utils';

/**
 * The waiting dock of the campaign call screen (prototype: Ready / Break and
 * "Calls arrive by themselves — keep this page open").
 *
 * Both keys are the agent's DUTY, the same control the header's duty chip
 * drives (components/custom/header/duty-control.tsx): the same hook, the same
 * actions, the same company lock. Ready is "on duty"; pressing it when not
 * ready starts the shift or ends the break. Break opens the company's break
 * reasons and takes the one picked. Nothing here is local make-believe: the
 * dialler stops and starts offering calls because the duty changes.
 *
 * Used on the full-page campaign call screen only.
 */

/* The same cache entry the duty hook's useBreakReasons reads, so the list is
   fetched once for the header and this dock together. */
const BREAK_REASONS_KEY = ['companySettingsSection', BREAK_REASONS_SECTION];

type DialpadCampaignWaitDockProps = {
  /** "Ask for the next person now" - the waiting countdown's own handler. */
  onTakeNow?: (() => void) | null;
  takeNowLabel?: string;
};

const DialpadCampaignWaitDock = ({ onTakeNow = null, takeNowLabel = '' }: DialpadCampaignWaitDockProps) => {
  const duty = useAgentDuty() as any;
  const mine = duty?.mine || null;
  const setDuty: ((vars: any) => void) | undefined = duty?.setDuty;
  const isSaving = Boolean(duty?.isSaving);
  const canChangeOwn = duty?.canChangeOwn !== false;
  const lockReason = canChangeOwn ? '' : String(duty?.ownRefusal || 'Your supervisor sets your status');

  const { data: reasonsSection } = useQuery({
    queryKey: BREAK_REASONS_KEY,
    queryFn: () => getSection(BREAK_REASONS_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const reasons = useMemo(
    () => pickableReasons(normaliseBreakReasons((reasonsSection as any)?.settings).reasons),
    [reasonsSection],
  );

  const state: 'ready' | 'break' | 'off' | 'missed' = !mine
    ? 'off'
    : mine.missed_too_many
      ? 'missed'
      : mine.duty === 'on_duty'
        ? 'ready'
        : mine.duty === 'on_break'
          ? 'break'
          : 'off';
  const ready = state === 'ready';

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const act = (action: 'start' | 'break' | 'ready', reason?: { id: string; name: string }) => {
    if (!setDuty || lockReason) return;
    setDuty({ action, ...(reason ? { reason_id: reason.id, reason: reason.name } : {}) });
    setMenuOpen(false);
  };

  const readyReason = lockReason || (isSaving ? 'Saving…' : '');
  const breakReason =
    lockReason ||
    (state === 'off'
      ? 'Start your shift first'
      : !reasons.length
        ? 'Your company has no break reasons to pick from'
        : isSaving
          ? 'Saving…'
          : '');

  const words =
    state === 'ready'
      ? 'Calls arrive by themselves — keep this page open'
      : state === 'break'
        ? `On break${mine?.reason ? ` (${mine.reason})` : ''} — press Ready to get calls again`
        : state === 'missed'
          ? 'Calls stopped after missed calls — press Ready to get them again'
          : 'You’re off duty — press Ready to start your shift';

  return (
    <div className="cx-dial-dock cx-dial-waitdock">
      <button
        type="button"
        className={cn('cx-dial-dk', ready && 'is-on')}
        aria-pressed={ready}
        aria-disabled={readyReason ? true : undefined}
        title={
          readyReason ||
          (ready
            ? 'You’re ready: calls come to you. Press to stop taking calls.'
            : state === 'off'
              ? 'Start your shift'
              : 'Ready again: calls will be offered')
        }
        onClick={() => {
          if (readyReason) return;
          if (ready) {
            setMenuOpen((open) => !open);
            return;
          }
          act(state === 'missed' ? 'ready' : 'start');
        }}
      >
        {ready ? <Check aria-hidden="true" /> : <PauseCircle aria-hidden="true" />}
        <span>{ready ? 'Ready' : 'Not ready'}</span>
      </button>
      <div className="cx-dial-brk" ref={menuRef}>
        <button
          type="button"
          className="cx-dial-dk"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-disabled={breakReason ? true : undefined}
          title={breakReason || 'Take a break — no campaign calls until you’re back'}
          onClick={() => {
            if (breakReason) return;
            setMenuOpen((open) => !open);
          }}
        >
          <Coffee aria-hidden="true" />
          <span>Break</span>
        </button>
        {menuOpen ? (
          <div className="cx-dial-brkmenu" role="menu" aria-label="Stop taking calls">
            <p>Stop taking calls</p>
            {reasons.map((reason) => (
              <button
                key={reason.id}
                type="button"
                role="menuitem"
                disabled={isSaving || (state === 'break' && mine?.reason_id === reason.id)}
                onClick={() => act('break', reason)}
              >
                <span>{reason.name}</span>
                {reason.limit_minutes ? <small>{reason.limit_minutes} min</small> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <span className="cx-dial-dtxt">{words}</span>
      {onTakeNow && ready ? <span className="cx-dial-dockbreak" aria-hidden="true" /> : null}
      {onTakeNow && ready ? (
        <button type="button" className="cx-dial-dbtn ghost" onClick={onTakeNow}>
          <Clock3 aria-hidden="true" />
          {takeNowLabel || 'Ask for the next person now'}
        </button>
      ) : null}
    </div>
  );
};

export default DialpadCampaignWaitDock;
