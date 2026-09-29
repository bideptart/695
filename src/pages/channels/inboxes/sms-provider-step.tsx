import { useNavigate } from 'react-router-dom';
import { Icon } from '@/assets/icons/icon';
import type { SmsProvider } from './wizard-context';

/**
 * /channels/inboxes/new/sms — pick where the SMS inbox's number lives
 * (inbox-api docs/sms-inbox-10dlc-plan.md). Same layout as the WhatsApp
 * provider picker (whatsapp-provider-step.tsx).
 *  - Your numbers: one of the company's own DIDs. No credentials; texts are
 *    rated and billed like the personal Inbox's.
 *  - Twilio: the customer's own Twilio account.
 */
const PROVIDERS: {
  key: SmsProvider;
  title: string;
  desc: string;
  icon: 'PhoneCallingLine' | 'ChatLine';
}[] = [
  {
    key: 'numbers',
    title: 'Your numbers',
    desc: 'Use a number your company already has here',
    icon: 'PhoneCallingLine',
  },
  {
    key: 'twilio',
    title: 'Twilio',
    desc: 'Connect with your own Twilio account',
    icon: 'ChatLine',
  },
];

const SmsProviderStep = () => {
  const navigate = useNavigate();

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
      <div className="text-base font-bold text-gray-950 dark:text-white">Choose a number source</div>
      <p className="text-xs text-gray-500">
        Texts to the number become conversations in this inbox, and your team replies from it. A
        number can belong to one SMS inbox at a time.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PROVIDERS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => navigate(`/channels/inboxes/new/sms/${p.key}`)}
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

export default SmsProviderStep;
