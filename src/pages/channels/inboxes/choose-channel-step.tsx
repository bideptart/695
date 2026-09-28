import { useNavigate } from 'react-router-dom';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { CHANNEL_TYPE_DEFINITIONS } from '@/mock/inbox/channel-types';
import type { ChannelTypeDefinition } from '@/interfaces/channel-interface';
import { useWizard } from './wizard-context';

/**
 * Step 1 — /channels/inboxes/new. Picking a card either advances into this
 * same wizard (whatsapp gets its own provider-picker sub-step; every other
 * available channel goes straight to /channels/inboxes/new/:channelType) or,
 * for Voice, leaves the wizard entirely: inbox-api has no Channel::Voice
 * model, so there's nothing here for it to create — Voice already has a
 * real, working number-purchase flow at admin-settings/numbers, so this
 * card just opens that instead (per explicit product direction — Voice
 * "links to the existing DID wizard instead" of pretending to be an
 * inbox-api channel).
 */
const ChooseChannelStep = () => {
  const navigate = useNavigate();
  const { setDraft } = useWizard();

  const handleSelect = (channel: ChannelTypeDefinition) => {
    if (!channel.available) return;

    if (channel.key === 'voice') {
      navigate('/admin-settings/numbers/all?openAddNumber=1');
      return;
    }

    setDraft((prev) => ({ ...prev, channelType: channel.key, name: '', channelFields: {} }));

    if (channel.key === 'whatsapp') {
      navigate('/channels/inboxes/new/whatsapp');
    } else if (channel.key === 'email') {
      navigate('/channels/inboxes/new/email');
    } else {
      navigate(`/channels/inboxes/new/${channel.key}`);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
      <div className="text-base font-bold text-gray-950 dark:text-white">Choose Channel</div>
      <p className="text-xs text-gray-500">Choose the provider you want to integrate.</p>
      <div className="grid grid-cols-3 gap-3">
        {CHANNEL_TYPE_DEFINITIONS.filter((c) => c.key !== 'voice').map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={!c.available}
            onClick={() => handleSelect(c)}
            className={`flex flex-col items-center gap-2 rounded-2xl border p-4 text-center transition-all ${
              c.available
                ? 'cursor-pointer border-gray-200 bg-white hover:border-primary hover:shadow-sm dark:border-gray-700 dark:bg-gray-800'
                : 'cursor-not-allowed border-gray-100 bg-gray-50/60 opacity-60 dark:border-gray-800 dark:bg-gray-900'
            }`}
          >
            <div className="flex size-9 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400">
              <Icon name={c.icon as IconType} className="size-4" />
            </div>
            <div className="text-sm font-semibold text-gray-900 dark:text-white">{c.label}</div>
            <div className="text-xs text-gray-400">
              {c.available ? c.description : 'Coming soon'}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default ChooseChannelStep;
