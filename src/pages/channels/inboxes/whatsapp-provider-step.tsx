import { useNavigate } from 'react-router-dom';
import { Icon } from '@/assets/icons/icon';
import type { WhatsappProvider } from './wizard-context';

/**
 * Step 1b — /channels/inboxes/new/whatsapp. inbox-api supports WhatsApp
 * through two different Channel::* models depending on provider (see
 * lib/channels/channel-type-mapping.ts's header comment for the full
 * research writeup):
 *  - Channel::Whatsapp — "cloud" below is always manual Meta Cloud API
 *    credential entry; "infobip" below is always Meta's Embedded Signup
 *    JS SDK popup (the "Meta Tech Provider Program" flow — see
 *    whatsapp-infobip-step.tsx's header comment for why this tile is
 *    labeled Infobip despite creating the same Channel::Whatsapp row
 *    "cloud" does), its "Connect to Meta" button just disabled with a
 *    helper note when META_APP_ID/META_APP_SECRET/META_WHATSAPP_CONFIG_ID
 *    aren't set on the server — never a manual-entry fallback.
 *  - Channel::TwilioSms with medium: "whatsapp" ("twilio" below) — a
 *    completely different model/table with its own required fields
 */
const PROVIDERS: {
  key: WhatsappProvider;
  title: string;
  desc: string;
  icon: 'WhatsappIcon' | 'ChatLine';
}[] = [
  {
    key: 'cloud',
    title: 'WhatsApp Cloud',
    desc: 'Quick setup through Meta',
    icon: 'WhatsappIcon',
  },
  {
    key: 'infobip',
    title: 'WhatsApp Embedded',
    desc: 'Connect via Meta Embedded Signup',
    icon: 'WhatsappIcon',
  },
  {
    key: 'twilio',
    title: 'Twilio',
    desc: 'Connect via Twilio credentials',
    icon: 'ChatLine',
  },
];

const WhatsappProviderStep = () => {
  const navigate = useNavigate();

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
      <div className="text-base font-bold text-gray-950 dark:text-white">
        Select your API provider
      </div>
      <p className="text-xs text-gray-500">
        Choose your WhatsApp provider. You can connect directly through Meta which requires no
        setup, or connect through Twilio using your account credentials.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {PROVIDERS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => navigate(`/channels/inboxes/new/whatsapp/${p.key}`)}
            className="flex flex-col items-start gap-2 rounded-2xl border border-gray-200 bg-white p-4 text-left transition-all hover:border-primary hover:shadow-sm dark:border-gray-700 dark:bg-gray-800"
          >
            <div className="flex size-9 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400">
              <Icon name={p.icon} className="size-4" />
            </div>
            <div className="text-sm font-semibold text-gray-900 dark:text-white">{p.title}</div>
            <div className="text-xs text-gray-400">{p.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default WhatsappProviderStep;
