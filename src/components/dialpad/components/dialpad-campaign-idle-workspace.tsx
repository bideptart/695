import { useEffect, useMemo, useState } from 'react';
import { Clock3, Headphones, Coffee, PhoneCall, Info } from 'lucide-react';

import DialpadWorkList from './dialpad-work-list';
import DialpadMaxiScriptSidebar from './dialpad-maxi-script-sidebar';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useDialpad } from '@/hooks/use-dialpad';
import { useAgentDayToday } from '@/hooks/use-agent-day';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { DUTY_LABEL } from '@/lib/agent-duty';
import { useUser } from '@/hooks/use-user';
import { cn } from '@/lib/utils';

/**
 * The right-hand panel of the campaign call screen while no call is on it
 * (waiting, or a lead on screen in preview).
 *
 * It follows the prototype: the same tab row as during a call - Script,
 * Copilot, Transcript, Notes, History, Contact - opening on the script, which
 * lists the steps to read ahead. The tabs that only have something to say
 * once a call is up say so in a line. "Your shift" (the last tab) keeps
 * everything this pane used to show: duty, the day's figures, the caller ID
 * and who is waiting for you.
 *
 * The shift tab, as it was:
 * What the agent looks at between calls on the full-page campaign dialer.
 *
 * The pane to the right of the dialer used to render the lead's tabs whatever
 * was happening, so an agent with no call in front of them got a full screen
 * of white and one grey sentence saying the lead had no details - on a screen
 * whose whole job is to tell them where their shift stands.
 *
 * Everything here is read from something real: the duty rows for the day so
 * far, the work list for who is waiting, the campaign record for what the
 * dialer is doing. Nothing is estimated, and a figure that has not loaded says
 * so rather than showing a zero that looks like a fact.
 */

type IdleWorkspaceProps = {
  campaign: any;
  className?: string;
};

const clockText = (seconds: unknown): string => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m`;
  return total > 0 ? `${total}s` : '0m';
};

const MODE_LABEL: Record<string, string> = {
  PREVIEW: 'Preview',
  PROGRESSIVE: 'Progressive',
  PREDICTIVE: 'Predictive',
  INBOUND: 'Inbound',
};

const STATE_TONE_CX: Record<string, string> = {
  PROCESSING: 'ok',
  NEW: 'acc',
  PAUSE: 'warn',
  COMPLETED: 'muted',
};

const STATE_LABEL: Record<string, string> = {
  PROCESSING: 'Running',
  NEW: 'Not started',
  PAUSE: 'Paused',
  COMPLETED: 'Finished',
};

const Tile = ({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) => (
  <div className="cx-dial-tilebox">
    <div className="cx-dial-tilebox-h">
      {icon}
      <span>{label}</span>
    </div>
    <b>{value}</b>
    {hint ? <small>{hint}</small> : null}
  </div>
);

const DialpadCampaignIdleWorkspace = ({ campaign, className = '' }: IdleWorkspaceProps) => {
  const { user } = useUser();
  const duty = useAgentDuty();
  const { setDuty, canChangeOwn } = duty;
  const day = useAgentDayToday();

  /* A clock that ticks is the cheapest possible proof the screen is alive -
     the 12 Sep complaint was that a still screen looks like a broken one.
     On 14 Sep it was found stuck at 07:44 while the wall clock said 08:19:
     a 30 s interval is exactly the kind of timer a browser throttles or
     drops for a background tab, and a minute-only readout hides a stall
     for up to a minute even when it works. Now: seconds are shown, the tick
     is every second, and the clock resyncs the moment the tab is looked at
     again - so a stall is visible within a second and never survives a
     tab switch. */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const myUuid = String(duty.myUuid || (user as any)?.uuid || (user as any)?.user_uuid || '');
  const today = myUuid ? day.byUser?.[myUuid] : null;

  const campaignName = String(campaign?.campaignName || campaign?.name || '').trim();
  const mode = String(campaign?.dialMethod || '').toUpperCase();
  const state = String(campaign?.campaignStatus || '').toUpperCase();

  /* The duty row carries `duty` (on_duty / on_break / off_duty), not the queue
     row's `status`. Reading `status` here meant this screen said "Off duty" to
     everybody, for ever - including someone who had just pressed Go on duty and
     whose shift clock, two boxes away, was counting up. */
  const dutyLabel = useMemo(() => {
    const mine = duty.mine;
    if (!mine) return '';
    if (mine.duty === 'on_break') return mine.reason ? `On break — ${mine.reason}` : 'On break';
    return DUTY_LABEL[mine.duty] || 'Off duty';
  }, [duty.mine]);

  /* Off duty and on break are different repairs: one starts the shift, the
     other ends a break. Both leave the person not being offered contacts. */
  const onBreak = dutyLabel.startsWith('On break');
  const offDuty = Boolean(dutyLabel) && dutyLabel !== 'On duty';

  const dutyToneCx =
    dutyLabel === 'On duty' ? 'ok' : dutyLabel.startsWith('On break') ? 'warn' : 'muted';

  /* Said plainly, and only what is actually true of this moment. */
  const nextUp = useMemo(() => {
    if (state === 'PAUSE') return 'This campaign is paused, so no contact will arrive until somebody resumes it.';
    if (state === 'COMPLETED') return 'This campaign has finished. Nothing further will be offered here.';
    if (dutyLabel && dutyLabel !== 'On duty')
      return 'You are not on duty, so the dialer is not counting you as free. Go on duty to start receiving contacts.';
    if (mode === 'PREVIEW') return 'The next contact appears on the left with a countdown. You choose to call or skip.';
    if (mode === 'INBOUND') return 'This is an inbound campaign: calls arrive when a customer rings the campaign number.';
    return 'The dialer places the call and connects you once a person answers. There is nothing to dial by hand.';
  }, [state, dutyLabel, mode]);

  /* A figure that has not loaded says so in words; it is never a bare dash
     that could be read as a status. */
  const pendingWord = day.isError ? 'Not available' : 'Loading';

  /* ── the tab row ── */
  const { features } = useCompanyFeatures();
  const access = (features as any)?.plan_features?.advance_call_management?.access || {};
  const canTranscript = Boolean(access.TRANSCRIPTION);
  const canCopilot = Boolean((features as any)?.plan_features?.ai?.IS_SHOW);
  const { campaignContactCards } = useDialpad();
  const lead: any = Array.isArray(campaignContactCards) && campaignContactCards.length ? campaignContactCards[0] : null;
  const scriptId = String(
    (campaign?.script && typeof campaign.script === 'object'
      ? campaign.script.value || campaign.script._id || ''
      : campaign?.script) || '',
  ).trim();
  type IdleTab = 'script' | 'copilot' | 'transcript' | 'notes' | 'history' | 'contact' | 'shift';
  const tabs: Array<[IdleTab, string]> = [
    ...(scriptId ? ([['script', 'Script']] as Array<[IdleTab, string]>) : []),
    ...(canCopilot ? ([['copilot', 'Copilot']] as Array<[IdleTab, string]>) : []),
    ...(canTranscript ? ([['transcript', 'Transcript']] as Array<[IdleTab, string]>) : []),
    ['notes', 'Notes'],
    ['history', 'History'],
    ['contact', 'Contact'],
    ['shift', 'Your shift'],
  ];
  const [tab, setTab] = useState<IdleTab>(scriptId ? 'script' : 'shift');
  const shown: IdleTab = tabs.some(([key]) => key === tab) ? tab : tabs[0][0];
  const firstName = String(lead?.contactName || '').trim().split(/\s+/)[0] || '';
  const leadNotes: Array<{ body: string; who: string }> = Array.isArray(lead?.notes)
    ? lead.notes
        .map((entry: any) => ({
          body: String(entry?.note ?? (typeof entry === 'string' ? entry : '') ?? '').trim(),
          who: String(entry?.name || '').trim(),
        }))
        .filter((entry: { body: string }) => Boolean(entry.body))
    : [];
  const scriptCall = useMemo(
    () => ({
      customerName: lead?.contactName || 'the customer',
      customerNumber: lead?.contactNumber || '',
      customerEmail: lead?.contactEmail || '',
      agentName: [(user as any)?.user_info?.first_name, (user as any)?.user_info?.last_name].filter(Boolean).join(' '),
      agentExtension: (user as any)?.user_info?.extension || '',
      agentEmail: (user as any)?.user_info?.email || '',
      companyName: (user as any)?.company_info?.company_name || (user as any)?.company_info?.name || '',
      campaignName,
      queueName: '',
    }),
    [lead, user, campaignName],
  );
  const empty = (title: string, line?: string) => (
    <div className="cx-dial-empty">
      <b>{title}</b>
      {line ? <span>{line}</span> : null}
    </div>
  );

  const shiftPane = (
    <section className={cn('cx-dial-idle', className)} aria-label="Your shift">
      {/* Where the shift stands, in one line */}
      <header className="cx-dial-idle-h">
        <div className="min-w-0 flex-1">
          <p className="cx-dial-eyebrow">Your shift</p>
          <b className="truncate">{campaignName || 'Campaign'}</b>
          <span>{MODE_LABEL[mode] || 'Campaign'} dialler</span>
        </div>
        <div className="cx-dial-idle-tags">
          {state ? (
            <span className={cn('cx-dial-tag', STATE_TONE_CX[state] || 'muted')}>
              {STATE_LABEL[state] || state}
            </span>
          ) : null}
          {dutyLabel ? (
            <span className={cn('cx-dial-tag', dutyToneCx)}>{dutyLabel}</span>
          ) : null}
          <span className="cx-dial-clock">
            {new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now)}
          </span>
        </div>
      </header>

      {/* Why the screen is quiet, said rather than left to be guessed at — and,
          when the reason is the person's own duty, the way to fix it right here.
          Sending somebody to the header chip to do it was a step they had to be
          told about, on the one screen where they are waiting to work. */}
      <div className="cx-dial-idle-note">
        <Info aria-hidden="true" />
        <p>{nextUp}</p>
        {offDuty && canChangeOwn ? (
          <button
            type="button"
            onClick={() => setDuty({ action: onBreak ? 'ready' : 'start' })}
            className="cx-dial-dbtn go small"
          >
            {onBreak ? 'End break' : 'Go on duty'}
          </button>
        ) : null}
      </div>

      {/* The day so far, from the duty history rather than anything guessed */}
      <div className="cx-dial-tiles">
        <Tile
          icon={<Clock3 aria-hidden="true" />}
          label="On duty"
          value={today ? clockText(today.on_duty_s) : day.isPending || day.isError ? pendingWord : '0m'}
          hint={day.isError ? 'could not be read' : 'today so far'}
        />
        <Tile
          icon={<Headphones aria-hidden="true" />}
          label="On calls"
          value={today ? clockText(today.on_call_s) : day.isPending || day.isError ? pendingWord : '0m'}
          hint="campaign calls"
        />
        <Tile
          icon={<Coffee aria-hidden="true" />}
          label="Breaks"
          value={today ? clockText(today.break_s) : day.isPending || day.isError ? pendingWord : '0m'}
          hint={
            today && Array.isArray(today.breaks) && today.breaks.length
              ? today.breaks.map((b: any) => b.reason).filter(Boolean).join(', ')
              : 'none yet'
          }
        />
        <Tile
          icon={<PhoneCall aria-hidden="true" />}
          label="Caller ID"
          value={String((campaign?.callerId || [])[0] || '') || 'Not set'}
          hint="what the customer sees"
        />
      </div>

      {/* Who is actually waiting for this person right now */}
      <DialpadWorkList framed className="cx-dial-idle-work" />
    </section>
  );

  return (
    <div className="cx-dial-rp cx-dial-rp-idle">
      <div className="cx-dial-rtabs no-scrollbar" role="tablist" aria-label="Call panel">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={shown === key}
            className={cn('cx-dial-rtab', shown === key && 'is-on')}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="cx-dial-rbody">
        {shown === 'script' ? (
          <DialpadMaxiScriptSidebar
            scriptId={scriptId}
            sessionId={null}
            call={scriptCall}
            fullPage
            readAhead={lead ? 'preview' : mode === 'INBOUND' ? 'incoming' : 'waiting'}
          />
        ) : shown === 'copilot' ? (
          empty('Suggestions appear during the call', 'Based on what’s said and this person’s history.')
        ) : shown === 'transcript' ? (
          empty('No transcript yet', 'It starts when the call connects.')
        ) : shown === 'notes' ? (
          <div className="cx-dial-notes">
            <p className="cx-dial-ruleh">Note on this call</p>
            <textarea
              className="cx-dial-inp"
              disabled
              placeholder="Notes save with the call — this opens when the call starts"
              aria-label="Note on this call"
            />
            {lead ? (
              <>
                <p className="cx-dial-ruleh">Notes on {firstName || 'this person'}</p>
                {leadNotes.length ? (
                  leadNotes.map((entry, index) => (
                    <div key={index} className="cx-dial-sugg">
                      {entry.body}
                      {entry.who ? <small> — {entry.who}</small> : null}
                    </div>
                  ))
                ) : (
                  <p className="cx-dial-qnote">No notes on this person yet.</p>
                )}
              </>
            ) : null}
          </div>
        ) : shown === 'history' ? (
          lead ? (
            <div className="cx-dial-tl">
              {lead?.callEndTime && !Number.isNaN(new Date(lead.callEndTime).getTime()) ? (
                <div className="cx-dial-tli">
                  <b>Last called</b>
                  <span>
                    {new Date(lead.callEndTime).toLocaleString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ) : null}
              {empty('The full history appears with the call', 'Earlier calls with this number open once you call.')}
            </div>
          ) : (
            empty('History appears with the call')
          )
        ) : shown === 'contact' ? (
          lead ? (
            <div className="cx-dial-kvlist">
              {[
                ['Name', String(lead?.contactName || '').trim()],
                ['Number', String(lead?.contactNumber || '').trim()],
                ['Company', String(lead?.company || '').trim()],
                ['Email', String(lead?.contactEmail || '').trim()],
                ['Source', String(lead?.source || '').trim()],
              ]
                .filter(([, value]) => Boolean(value))
                .map(([label, value]) => (
                  <div key={label} className="cx-dial-kv">
                    <span>{label}</span>
                    <b>{value}</b>
                  </div>
                ))}
            </div>
          ) : (
            empty('No one on the line yet')
          )
        ) : (
          shiftPane
        )}
      </div>
      {shown === 'copilot' ? (
        <div className="cx-dial-rfoot">
          <input
            className="cx-dial-inp"
            disabled
            placeholder="Available once a call is connected"
            aria-label="Ask Copilot"
          />
        </div>
      ) : null}
    </div>
  );
};

export default DialpadCampaignIdleWorkspace;
