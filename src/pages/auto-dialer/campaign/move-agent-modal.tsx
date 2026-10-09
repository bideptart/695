import { useEffect, useState } from 'react';
import { ArrowRightLeft, Check, Clock, Megaphone, Power } from 'lucide-react';
import { campaignState, dialModeOf } from '@/lib/campaign-role';
import { Btn, KV, Modal, Notice, Soon, StatePill, Tag, initials } from '../shared/cx';
import { DIAL_METHOD_LABEL } from './campaign-ui';
import './campaigns-cx.css';

/**
 * Move a person to another campaign - the owner's prototype `moveModal`.
 *
 * NOT LIVE. The server has no "move this person" request, and doing it from
 * the browser would mean re-saving two whole campaigns through the wizard's
 * upsert (every setting of each, rebuilt from the form mappers) just to change
 * one member list - and the server rebuilds a campaign's lead assignments on
 * save. A broken team edit costs more than a labelled button, so the dialog is
 * drawn in full, the choice works, and the confirm stays off with the reason.
 * Team changes are made today with Edit on each campaign.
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

const MOVE_NOT_LIVE = 'Not live yet — needs the server';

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
  useEffect(() => setPick(null), [person?.key]);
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
      icon={ArrowRightLeft}
      width={560}
      foot={
        <>
          <Soon title={MOVE_NOT_LIVE}>Not live yet</Soon>
          <span style={{ flex: 1 }} />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="primary" icon={Check} reason={MOVE_NOT_LIVE}>
            Move {first}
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
          <b>They are on a call right now.</b> Their call is not touched by anything here.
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
                <Megaphone className="cx-i" aria-hidden="true" />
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
        <b>Not live yet.</b> Moving someone needs the server, which can&rsquo;t do it today. To
        change a team now, use Edit on each campaign.
      </Notice>
    </Modal>
  );
};

export default MoveAgentModal;
