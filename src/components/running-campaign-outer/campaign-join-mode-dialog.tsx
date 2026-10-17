import { useEffect, useState } from 'react';
import { ArrowLeftRight, Eye, Inbox, Lock, Phone, RotateCcw, Shield } from 'lucide-react';
import { Btn, Modal, Notice } from '@/pages/auto-dialer/shared/cx';
import { useInboundModeMemory } from '@/hooks/use-campaign-inbound-mode';
import { dialModeOf } from '@/lib/campaign-role';
import { INBOUND_MODE_WORDS, joinDefaultMode, lockedModeOf, type InboundMode } from '@/lib/campaign-inbound-mode';
import InboundModeCards from './campaign-inbound-mode-cards';

/* "Join <campaign>" - the owner's prototype, round 19 (joinModeModal). Asked
   every time an agent presses Join or Switch here: what happens to calls made
   to their own number while they work this campaign. It starts on what they
   chose last time; a campaign whose admin fixed the mode says so and offers
   only that. Joining itself is unchanged - this only asks first. */

const MODE_ICON = { Preview: Eye, Progressive: Phone, Predictive: RotateCcw, Inbound: Inbox } as const;

type Props = {
  campaign: any | null;
  onJoin: (mode: InboundMode) => void;
  onCancel: () => void;
};

const CampaignJoinModeDialog = ({ campaign, onJoin, onCancel }: Props) => {
  const { memory } = useInboundModeMemory();
  const locked = lockedModeOf(campaign);
  const [picked, setPicked] = useState<InboundMode>('blended');

  const campaignId = String(campaign?._id || '');
  useEffect(() => {
    if (campaignId) setPicked(joinDefaultMode(campaign, memory));
    // Only when a new campaign is asked about; a later choice elsewhere must
    // not move the selection under the agent's cursor.
  }, [campaignId]);

  const mode = locked || picked;
  const name = campaign?.name || 'this campaign';
  const kind = campaign?.dialMethod ? dialModeOf(campaign.dialMethod) : 'Preview';
  const HeadIcon = MODE_ICON[kind as keyof typeof MODE_ICON] || Phone;

  return (
    <Modal
      open={Boolean(campaign)}
      onClose={onCancel}
      title={`Join ${name}`}
      icon={HeadIcon}
      width={620}
      label={`Join ${name}`}
      foot={
        <>
          <span className="grow" />
          <Btn onClick={onCancel}>Cancel</Btn>
          <Btn tone="primary" icon={mode === 'protected' ? Shield : ArrowLeftRight} onClick={() => onJoin(mode)}>
            {`Join as ${INBOUND_MODE_WORDS[mode].label} →`}
          </Btn>
        </>
      }
    >
      <p className="cx-ruleh" style={{ marginTop: 0 }}>
        Inbound mode for this session
      </p>
      {locked ? (
        <Notice icon={Lock} style={{ marginBottom: 10 }}>
          Your admin has fixed this campaign's inbound mode — you can't change it.
        </Notice>
      ) : null}
      <InboundModeCards picked={mode} locked={locked} onPick={setPicked} />
      <p className="cx-modenote">
        {mode === 'protected'
          ? 'Colleagues, transfers and this campaign’s own calls still reach you, and so do callers on your priority list.'
          : 'A call to your own number rings on the campaign screen; the campaign waits while you take it.'}
      </p>
    </Modal>
  );
};

export default CampaignJoinModeDialog;
