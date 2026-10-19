import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { moveCampaignMember, updateCampaignMembers } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { TEAM_LEADS_UPDATE, serverRefusal } from '@/lib/server-reply';
import { Check, Clock, Move, Power, Volume2 } from 'lucide-react';
import { campaignState, dialModeOf } from '@/lib/campaign-role';
import { Btn, KV, Modal, Notice, StatePill, Tag, initials } from '../shared/cx';
import { DIAL_METHOD_LABEL } from './campaign-ui';
import './campaigns-cx.css';

/**
 * Move a person to another campaign - the owner's prototype `moveModal`.
 *
 * campaign-api members/move (MCM_CAMPAIGN_TEAM_LEADS_V1) changes only the two
 * teams: the person's queue seat moves, their held leads go back to the team,
 * a call they are on is left alone, and nobody else's leads are reshuffled -
 * which a whole-campaign save would do. "Take them off" is members/update.
 */

export type MovePerson = {
  /** user_uuid, or the extension when that is all there is. */
  key: string;
  ext: string;
  name: string;
  /** What they are doing now, in words ("On a call · 03:12"). */
  stateText: string;
  onCall: boolean;
};


const memberKeys = (raw: unknown): Set<string> => {
  let parsed: any = raw;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
  } catch {
    parsed = [];
  }
  const keys = new Set<string>();
  (Array.isArray(parsed) ? parsed : []).forEach((m: any) => {
    if (m?.user_uuid) keys.add(String(m.user_uuid));
    if (m?.extension) keys.add(`ext:${m.extension}`);
  });
  return keys;
};

const MoveAgentModal = ({
  person,
  from,
  campaigns,
  onClose,
}: {
  person: MovePerson | null;
  from: any;
  campaigns: any[];
  onClose: () => void;
}) => {
  const [pick, setPick] = useState<string | null>(null);
  const queryClient: any = useQueryClient();
  useEffect(() => setPick(null), [person?.key]);
  const move = useMutation({
    mutationFn: async (target: string) => {
      const fromCampaignId = String(from?._id || '');
      const user_uuid = String(person?.key || '');
      return target === 'off'
        ? updateCampaignMembers({ campaignId: fromCampaignId, remove: [user_uuid] })
        : moveCampaignMember({ fromCampaignId, toCampaignId: target, user_uuid });
    },
    onSuccess: (_res: any, target: string) => {
      const to = (Array.isArray(campaigns) ? campaigns : []).find((c) => String(c?._id) === target);
      handleAlert({
        text:
          target === 'off'
            ? `${person?.name} is off ${from?.name || 'the campaign'}. Their finished work and callbacks stay.`
            : `${person?.name} moved to ${to?.name || 'the campaign'}.`,
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['campaignDetail'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
      queryClient.invalidateQueries({ queryKey: ['getRunningCampaignsList'] });
      onClose();
    },
    onError: (error: any) =>
      handleAlert({ text: serverRefusal(error, 'Could not move them.', TEAM_LEADS_UPDATE), type: 'error' }),
  });
  if (!person) return null;

  const fromId = String(from?._id || '');
  const fromName = String(from?.name || 'this campaign');
  const options = (Array.isArray(campaigns) ? campaigns : []).filter((c) => {
    if (String(c?._id) === fromId) return false;
    return (
      campaignState(c?.campaignStatus, {
        isInbound: String(c?.dialMethod).toUpperCase() === 'INBOUND',
      }) !== 'done'
    );
  });
  const first = person.name.split(' ')[0] || person.name;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Move ${person.name}`}
      icon={Move}
      width={560}
      foot={
        <>
          <span style={{ flex: 1 }} />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            tone="primary"
            icon={Check}
            reason={!pick ? 'Pick where they should go.' : move.isPending ? 'Moving…' : ''}
            onClick={() => pick && move.mutate(pick)}
          >
            {move.isPending ? 'Moving…' : `Move ${first}`}
          </Btn>
        </>
      }
    >
      <div className="cx-mv-who">
        <span className="cx-av">{initials(person.name)}</span>
        <div>
          <b>{person.name}</b>
          {person.stateText ? ` — ${person.stateText}` : ''}
        </div>
      </div>
      {person.onCall ? (
        <Notice icon={Clock} tone="warn" style={{ marginBottom: 12 }}>
          <b>They are on a call right now.</b> The call is left alone and finishes as normal.
        </Notice>
      ) : null}
      <KV
        tight
        k="On now"
        v={`${fromName}${DIAL_METHOD_LABEL[from?.dialMethod] ? ` · ${DIAL_METHOD_LABEL[from.dialMethod]}` : ''}`}
      />

      <p className="cx-ruleh">Move them to</p>
      {options.length ? (
        options.map((c) => {
          const id = String(c?._id);
          const keys = memberKeys(c?.members);
          const already =
            (person.key && keys.has(person.key)) || (person.ext && keys.has(`ext:${person.ext}`));
          const inbound = String(c?.dialMethod).toUpperCase() === 'INBOUND';
          const mode = DIAL_METHOD_LABEL[c?.dialMethod] ? dialModeOf(c?.dialMethod) : 'Mode not set';
          return (
            <button
              key={id}
              type="button"
              className={`cx-prow${pick === id ? ' on' : ''}`}
              disabled={Boolean(already)}
              title={already ? 'They are already on this one' : undefined}
              onClick={() => setPick(id)}
            >
              <span className="cx-av">
                <Volume2 className="cx-i" aria-hidden="true" />
              </span>
              <div>
                <b>{c?.name || 'Unnamed campaign'}</b>
                <span>
                  {mode}
                  {c?.queue ? ` · ${c.queue}` : ''}
                </span>
              </div>
              <span className="end">
                {already ? (
                  <Tag>Already on it</Tag>
                ) : (
                  <StatePill state={campaignState(c?.campaignStatus, { isInbound: inbound })} />
                )}
              </span>
            </button>
          );
        })
      ) : (
        <p className="cx-mv-none">There is no other campaign you can move them to.</p>
      )}

      <p className="cx-ruleh">Or</p>
      <button
        type="button"
        className={`cx-prow dashed${pick === 'off' ? ' on' : ''}`}
        onClick={() => setPick('off')}
      >
        <span className="cx-av">
          <Power className="cx-i" aria-hidden="true" />
        </span>
        <div>
          <b>Take them off {fromName}</b>
          <span>No new campaign — they stop getting its calls</span>
        </div>
      </button>

      <Notice style={{ marginTop: 6 }}>
        Moving someone does not touch the work they have already done. Leads they were holding go back to
        the team, and their callbacks on the old campaign go to its team.
      </Notice>
    </Modal>
  );
};

export default MoveAgentModal;
