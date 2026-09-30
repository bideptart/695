import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/telegram — dedicated Telegram step, matching the
 * reference screenshot exactly: a single "Bot Token" field (no manual
 * Bot Name entry, no Inbox Name field) and one inline "Create Telegram
 * Channel" CTA. Registered as its own static route in router/index.tsx
 * (ranked ahead of the generic `new/:channelType` -> CreateInboxStep
 * route, same as WhatsApp's own dedicated steps), rather than folding
 * into that shared multi-field form — Telegram's real flow only needs
 * the bot token; everything else is derived server-side.
 *
 * No Bot Name field: Api::InboxesController#create_channel! now runs
 * TelegramChannelSetupService against this token before ever creating
 * the channel — it calls Telegram's own `getMe` to verify the token is
 * real (an invalid/revoked token surfaces here as `submitError` on the
 * Add Agents step, same path as any other channel-creation failure) and
 * reads back the bot's own @username, which becomes both
 * Channel::Telegram#bot_name and, since this step never asks for one,
 * the inbox's display name (Api::InboxesController#default_inbox_name).
 * It also registers this app's webhook with Telegram (`setWebhook`) so
 * inbound messages actually start arriving — see that service's header
 * comment for the full flow.
 */
const TelegramStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField } = useWizard();

  useEffect(() => {
    setDraft((prev) => ({ ...prev, channelType: 'telegram', name: '' }));
  }, []);

  const botToken = draft.channelFields.bot_token || '';
  const canContinue = botToken.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex flex-col gap-4">
        <div>
          <div className="text-lg font-bold text-gray-950 dark:text-white">Telegram Channel</div>
          <p className="mt-1 text-sm text-gray-500">
            Integrate with Telegram channel and start supporting your customers.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Bot Token</Label>
          <Input
            type="text"
            value={botToken}
            onChange={(e) => setChannelField('bot_token', e.target.value)}
            placeholder="e.g. 123456:ABC-token from @BotFather"
            className="bg-gray-50 dark:bg-gray-800"
            autoFocus
          />
          <p className="text-sm text-gray-500">
            Configure the bot token you have obtained from Telegram BotFather.
          </p>
        </div>

        <Button
          type="button"
          variant="channelCreate"
          size="lg"
          className="w-fit"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          Create Telegram Channel
        </Button>
      </div>
    </div>
  );
};

export default TelegramStep;
