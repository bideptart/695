import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Phone, RotateCcw, UserCheck } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Btn, Modal, Notice } from '@/pages/auto-dialer/shared/cx';
import { handleAlert } from '@/lib/utils';
import { TEAM_LEADS_UPDATE, serverRefusal } from '@/lib/server-reply';
import { useDialpad } from '@/hooks/use-dialpad';
import { useUser } from '@/hooks/use-user';
import { wallTimeIn } from '@/pages/auto-dialer/callbacks/callback-model';
import {
  assignLeads,
  bookLeadCallback,
  createEventAndTask,
  callLeadNow,
  getCampaignDetail,
  getLeadCampaignState,
  resetLeadAttempts,
} from '@/services/api';

/* What the Leads page does to people on their campaigns (campaign-api
 * MCM_CAMPAIGN_TEAM_LEADS_V1): reset attempts, give them to an agent, book a
 * callback without a call, or call one person now. A person is a lead on a
 * campaign through its lists; which campaigns is asked of the server
 * (lead/campaign-state), so only those are offered. */

export type LeadAction = 'reset' | 'assign' | 'callback' | 'callnow';

const TITLE: Record<LeadAction, string> = {
  reset: 'Reset attempts',
  assign: 'Assign to an agent',
  callback: 'Book a callback',
  callnow: 'Call now',
};
const ICON = { reset: RotateCcw, assign: UserCheck, callback: CalendarClock, callnow: Phone } as const;

const SKIP_WORDS: Record<string, string> = {
  campaign_completed: 'its campaign has finished',
  campaign_gone: 'its campaign no longer exists',
  in_call: 'they are on a call right now',
  on_screen: "they are on an agent's screen right now",
  dnc: 'the number is on do-not-call',
  no_consent: 'no consent is recorded',
  changed: 'it changed while this was saved',
  closed: 'they are finished on that campaign',
  not_in_campaign: 'they are not a lead on that campaign',
};

const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const LeadCampaignActions = ({
  action,
  people,
  onClose,
  onDone,
}: {
  action: LeadAction | null;
  people: any[];
  onClose: () => void;
  onDone?: () => void;
}) => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const { setActiveCampaign, setJoinedCampaignId, setCampaignContactCards, openDialpad } = useDialpad();
  const contactIds = useMemo(() => people.map((p) => String(p?._id || '')).filter(Boolean).slice(0, 500), [people]);
  const open = Boolean(action) && contactIds.length > 0;
  const [campaignId, setCampaignId] = useState('');
  const [agent, setAgent] = useState('');
  const [at, setAt] = useState(() => localInput(new Date(Date.now() + 60 * 60 * 1000)));
  const [owner, setOwner] = useState<'ME' | 'ANYONE'>('ME');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!open) return;
    setCampaignId('');
    setAgent('');
    setProblem('');
    setAt(localInput(new Date(Date.now() + 60 * 60 * 1000)));
  }, [open, action]);

  const state = useQuery({
    queryKey: ['leadCampaignState', contactIds],
    queryFn: () => getLeadCampaignState({ contactIds }),
    select: (res: any) => res?.data?.data?.result || { states: {}, campaigns: [] },
    enabled: open,
    retry: false,
  });
  const campaigns: any[] = (state.data?.campaigns || []).filter((c: any) =>
    action === 'callnow' ? String(c?.dialMethod || '').toUpperCase() === 'PREVIEW' : true,
  );
  const single = contactIds.length === 1;

  const campaign = useQuery({
    queryKey: ['campaignDetail', campaignId],
    queryFn: () => getCampaignDetail({ campaignId }),
    select: (res: any) => res?.data?.data?.result,
    enabled: open && Boolean(campaignId) && (action === 'assign' || action === 'callnow'),
  });
  const members: any[] = Array.isArray(campaign.data?.members) ? campaign.data.members : [];

  const run = useMutation({
    mutationFn: async () => {
      if (action === 'reset') return resetLeadAttempts({ ...(campaignId ? { campaignId } : {}), contactIds });
      if (action === 'assign') return assignLeads({ campaignId, contactIds, ...(agent ? { user_uuid: agent } : { clear: true }) });
      if (action === 'callback')
        return bookLeadCallback({ campaignId, contactId: contactIds[0], at: new Date(at).toISOString(), owner });
      return callLeadNow({ campaignId, contactId: contactIds[0] });
    },
    onSuccess: (res: any) => {
      const result = res?.data?.data?.result || {};
      const skipped: any[] = Array.isArray(result?.skipped) ? result.skipped : [];
      const why = skipped.length
        ? ` ${skipped.length} skipped: ${Array.from(new Set(skipped.map((s) => SKIP_WORDS[s?.reason] || s?.reason))).join(', ')}.`
        : '';
      if (action === 'reset') handleAlert({ text: `Attempts reset for ${result?.reset ?? 0}.${why}`, type: 'success' });
      if (action === 'assign')
        handleAlert({
          text: `${agent ? `Given to ${result?.owner?.name || 'the agent'}` : 'Owner cleared'} for ${result?.assigned ?? 0}.${why}${result?.honoured === false && result?.note ? ` ${result.note}` : ''}`,
          type: 'success',
        });
      if (action === 'callback') {
        handleAlert({ text: `Callback booked for ${new Date(result?.at || at).toLocaleString()}.`, type: 'success' });
        /* The reminder, as the wrap-up books one: the lead is what calls,
           the task is what reminds. Best effort - the lead stands without it. */
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const person = people[0] || {};
        const contactName = String(person?.name?.first ? `${person.name.first} ${person.name.last || ''}` : person?.name || '').trim();
        const me = user as any;
        void createEventAndTask({
          name: `Call back ${contactName || result?.contactNumber || ''}`.trim(),
          startTime: wallTimeIn(new Date(result?.at || at), zone),
          timezone: zone,
          category: 'TASK',
          mode: 'CALL',
          reminder: owner === 'ME',
          reminderMode: owner === 'ME' ? ['EMAIL', 'NOTIFICATION'] : [],
          requestStatus: 'CALLBACK_SCHEDULED',
          source: 'LEAD',
          sipCallId: null,
          didNumber: me?.user_info?.caller_id || '',
          members: [
            {
              extension: String(me?.user_info?.extension || '').trim(),
              email: String(me?.user_info?.email || me?.email || '').trim(),
              name: `${me?.first_name || me?.user_info?.first_name || ''} ${me?.last_name || me?.user_info?.last_name || ''}`.trim(),
              type: String(me?.role || me?.user_info?.role || 'ADMIN').toUpperCase(),
              user_uuid: String(me?.uuid || '').trim(),
            },
          ],
          details: { contactName: contactName || ' ', contactPhone: String(result?.contactNumber || '') },
        }).catch(() => null);
      }
      if (action === 'callnow') {
        /* The lead is reserved for this person; it opens on their dialler as a
           preview card, and Call now there dials it with the campaign's caller
           ID so the outcome is saved against this lead. */
        const detail = campaign.data || {};
        setActiveCampaign({ ...detail, manualStatus: 'PROCESSING' });
        setJoinedCampaignId(String(detail?._id || campaignId));
        setCampaignContactCards(Array.isArray(result?.rows) ? result.rows : []);
        openDialpad('maxi');
      }
      queryClient.invalidateQueries({ queryKey: ['leadCampaignState'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'], exact: false });
      onDone?.();
      onClose();
    },
    onError: (error: any) => setProblem(serverRefusal(error, 'That could not be done.', TEAM_LEADS_UPDATE)),
  });

  if (!action) return null;
  const Icon = ICON[action];
  const needsCampaign = action !== 'reset';
  const reason = run.isPending
    ? 'Working…'
    : needsCampaign && !campaignId
      ? 'Pick the campaign first.'
      : (action === 'callback' || action === 'callnow') && !single
        ? 'Pick one person for this.'
        : action === 'callback' && !(new Date(at).getTime() > Date.now())
          ? 'Pick a time in the future.'
          : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={Icon}
      title={TITLE[action]}
      sub={single ? undefined : `${contactIds.length} people`}
      width={520}
      foot={
        <>
          <span className="grow" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="primary" icon={Icon} reason={reason} onClick={() => run.mutate()}>
            {run.isPending ? 'Working…' : TITLE[action]}
          </Btn>
        </>
      }
    >
      {state.isError ? (
        <Notice tone="warn">{serverRefusal(state.error, 'Their campaigns could not be read.', TEAM_LEADS_UPDATE)}</Notice>
      ) : (
        <>
          <label className="cx-sl-field">
            <span>{action === 'reset' ? 'On which campaign' : 'Campaign'}</span>
            <select className="cx-inp" value={campaignId} onChange={(e) => setCampaignId(e.target.value)} disabled={state.isLoading}>
              <option value="">{state.isLoading ? 'Reading their campaigns…' : action === 'reset' ? 'Every campaign they are on' : 'Pick a campaign'}</option>
              {campaigns.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {!state.isLoading && !campaigns.length ? (
              <small>
                {action === 'callnow'
                  ? 'They are not a lead on any Preview campaign. Call now works on Preview campaigns.'
                  : 'They are not a lead on any campaign yet.'}
              </small>
            ) : null}
          </label>
          {action === 'assign' ? (
            <label className="cx-sl-field">
              <span>Agent</span>
              <select className="cx-inp" value={agent} onChange={(e) => setAgent(e.target.value)} disabled={!campaignId}>
                <option value="">Nobody — clear the owner</option>
                {members.map((m: any) => (
                  <option key={m?.user_uuid} value={m?.user_uuid}>
                    {`${m?.first_name || ''} ${m?.last_name || ''}`.trim() || m?.extension}
                    {m?.extension ? ` · ${m.extension}` : ''}
                  </option>
                ))}
              </select>
              <small>Only that agent is offered them, on campaigns that keep leads with their owner.</small>
            </label>
          ) : null}
          {action === 'callback' ? (
            <>
              <label className="cx-sl-field">
                <span>When (your time)</span>
                <input className="cx-inp" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              <label className="cx-sl-field">
                <span>Who calls</span>
                <select className="cx-inp" value={owner} onChange={(e) => setOwner(e.target.value === 'ANYONE' ? 'ANYONE' : 'ME')}>
                  <option value="ME">Offer it to me first</option>
                  <option value="ANYONE">Anyone on the team</option>
                </select>
              </label>
            </>
          ) : null}
          {action === 'reset' ? (
            <p className="cx-dnc-note">
              They can be called again from their next turn. Their call history is kept; a booked callback keeps its time.
            </p>
          ) : null}
          {action === 'callnow' ? (
            <p className="cx-dnc-note">The person opens on your dialler, held for you; press Call now there to dial.</p>
          ) : null}
        </>
      )}
      {problem ? <p className="cx-sl-err">{problem}</p> : null}
    </Modal>
  );
};

export default LeadCampaignActions;
