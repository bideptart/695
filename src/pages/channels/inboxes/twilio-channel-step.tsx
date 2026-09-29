import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useWizard } from './wizard-context';

/**
 * Twilio credentials form shared by WhatsApp via Twilio
 * (whatsapp-twilio-step.tsx) and SMS via Twilio (sms-twilio-step.tsx) --
 * both are Channel::TwilioSms, told apart only by `medium`. Matches the reference
 * screenshot's two toggles, which map directly onto that model's Rails
 * validations (see channel-type-mapping.ts#buildTwilioChannelAttributes
 * and its header comment for the exact XOR rules this UI is enforcing):
 *  - "Use a Messaging Service" swaps a single phone number for a Twilio
 *    Messaging Service SID — exactly one of the two may be set.
 *  - "Use API Key authentication" swaps the account auth token for an API
 *    key SID + secret pair.
 */
export interface TwilioChannelStepProps {
  title: string;
  description: string;
  namePlaceholder: string;
  numberLabel: string;
  ctaLabel: string;
  /** Marks the wizard draft as this channel/provider when the step mounts. */
  onMount: () => void;
}

const TwilioChannelStep = ({
  title,
  description,
  namePlaceholder,
  numberLabel,
  ctaLabel,
  onMount,
}: TwilioChannelStepProps) => {
  const navigate = useNavigate();
  const { draft, setDraft, twilioFields, setTwilioFields } = useWizard();

  useEffect(() => {
    onMount();
  }, []);

  const set = <K extends keyof typeof twilioFields>(key: K, value: (typeof twilioFields)[K]) =>
    setTwilioFields((prev) => ({ ...prev, [key]: value }));

  const numberFieldFilled = twilioFields.useMessagingService
    ? twilioFields.messagingServiceSid.trim().length > 0
    : twilioFields.phoneNumber.trim().length > 0;
  const authFieldFilled = twilioFields.useApiKeyAuth
    ? twilioFields.apiKeySid.trim().length > 0 && twilioFields.apiKeySecret.trim().length > 0
    : twilioFields.authToken.trim().length > 0;
  const canContinue =
    draft.name.trim().length > 0 &&
    twilioFields.accountSid.trim().length > 0 &&
    numberFieldFilled &&
    authFieldFilled;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex flex-col gap-4">
        <div className="text-base font-bold text-gray-950 dark:text-white">{title}</div>
        <p className="text-xs text-gray-500">{description}</p>

        <div className="flex flex-col gap-1.5">
          <Label>Inbox Name</Label>
          <Input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder={namePlaceholder}
            autoFocus
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Account SID *</Label>
          <Input
            type="text"
            value={twilioFields.accountSid}
            onChange={(e) => set('accountSid', e.target.value)}
            placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
          <Checkbox
            checked={twilioFields.useMessagingService}
            onCheckedChange={(v) => set('useMessagingService', Boolean(v))}
          />
          Use a Messaging Service instead of a single phone number
        </label>

        {twilioFields.useMessagingService ? (
          <div className="flex flex-col gap-1.5">
            <Label>Messaging Service SID *</Label>
            <Input
              type="text"
              value={twilioFields.messagingServiceSid}
              onChange={(e) => set('messagingServiceSid', e.target.value)}
              placeholder="MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label>{numberLabel} *</Label>
            <Input
              type="text"
              value={twilioFields.phoneNumber}
              onChange={(e) => set('phoneNumber', e.target.value)}
              placeholder="+1 (555) 000-0000"
            />
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
          <Checkbox
            checked={twilioFields.useApiKeyAuth}
            onCheckedChange={(v) => set('useApiKeyAuth', Boolean(v))}
          />
          Use API Key authentication instead of the account auth token
        </label>

        {twilioFields.useApiKeyAuth ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label>API Key SID *</Label>
              <Input
                type="text"
                value={twilioFields.apiKeySid}
                onChange={(e) => set('apiKeySid', e.target.value)}
                placeholder="SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>API Key Secret *</Label>
              <Input
                type="password"
                value={twilioFields.apiKeySecret}
                onChange={(e) => set('apiKeySecret', e.target.value)}
                placeholder=""
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label>Auth Token *</Label>
            <Input
              type="password"
              value={twilioFields.authToken}
              onChange={(e) => set('authToken', e.target.value)}
              placeholder=""
            />
          </div>
        )}

        <Button
          type="button"
          variant="channelCreate"
          size="lg"
          className="w-fit"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          {ctaLabel}
        </Button>
      </div>
    </div>
  );
};

export default TwilioChannelStep;
