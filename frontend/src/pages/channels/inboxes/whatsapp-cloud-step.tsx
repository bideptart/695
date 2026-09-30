import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CHANNEL_EXTRA_FIELDS } from '@/lib/channels/channel-type-mapping';
import { useMetaEmbeddedSignup } from '@/hooks/channels/use-meta-embedded-signup';
import { ProviderPitchCard } from './provider-pitch-card';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/whatsapp/cloud — WhatsApp Cloud API, the
 * "no-frills" provider tile. Adaptive, same config check as the wizard's
 * center "WhatsApp Embedded" tile (whatsapp-infobip-step.tsx, route key
 * `infobip`) via useMetaEmbeddedSignup:
 *   - Meta env configured (META_APP_ID/META_APP_SECRET/
 *     META_WHATSAPP_CONFIG_ID all set) -> the same Embedded Signup pitch
 *     card + popup flow, so an agent never has to hand-type credentials
 *     just because they clicked "Cloud" instead of "Embedded".
 *   - not configured -> the manual Meta Cloud API credential form
 *     (phone number / phone number ID / business account ID / access
 *     token — CHANNEL_EXTRA_FIELDS.whatsapp), right here, no dead end.
 * Either path creates the same Channel::Whatsapp row.
 *
 * No footer Back/Continue pair — matches the reference screenshot's single
 * inline CTA. Back navigation lives in the wizard shell's rail (see
 * wizard-shell.tsx), which is step-aware.
 */
const WhatsappCloudStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField, setSelectedProvider } = useWizard();
  const { status, isConnecting, connectError, connected, connect, connectedPhoneNumber } =
    useMetaEmbeddedSignup();
  const manualFields = CHANNEL_EXTRA_FIELDS.whatsapp || [];

  useEffect(() => {
    setSelectedProvider('cloud');
    setDraft((prev) => ({ ...prev, channelType: 'whatsapp' }));
  }, []);

  const missingManualField = manualFields.some(
    (f) => f.required && !(draft.channelFields[f.key] || '').trim(),
  );
  const canContinue = draft.name.trim().length > 0 && !missingManualField;

  const helperText =
    status === 'error' ? "Couldn't check configuration — try again shortly." : connectError || undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      {connected ? (
        <div className="flex flex-col gap-4">
          <div className="text-base font-bold text-gray-950 dark:text-white">WhatsApp Cloud API</div>
          <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-700 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300">
            WhatsApp number {connectedPhoneNumber} is connected and ready.
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Inbox Name</Label>
            <Input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. WhatsApp Support"
              autoFocus
            />
          </div>
          <Button
            type="button"
            variant="channelCreate"
            size="lg"
            className="w-fit"
            disabled={draft.name.trim().length === 0}
            onClick={() => navigate('/channels/inboxes/new/agents')}
          >
            Create WhatsApp Channel
          </Button>
        </div>
      ) : status === 'configured' ? (
        <ProviderPitchCard
          icon="WhatsappIcon"
          title="Embedded Sign Up"
          description="Use Meta's Embedded Signup to connect your WhatsApp Business Account."
          checklist={[
            'Guided setup through Meta — no manual credential entry',
            'Secure OAuth authorization flow',
            'Automatically links your WABA and phone number',
          ]}
          buttonLabel={isConnecting ? 'Connecting…' : 'Connect to Meta'}
          onButtonClick={connect}
          buttonDisabled={isConnecting}
          isConnecting={isConnecting}
          helperText={helperText}
        />
      ) : status === 'loading' ? (
        <p className="flex items-center gap-1.5 text-xs text-gray-400">
          <Loader2 className="size-3 shrink-0 animate-spin" />
          Checking configuration…
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="text-base font-bold text-gray-950 dark:text-white">WhatsApp Cloud API</div>
          <p className="text-xs text-gray-500">
            Connect using the phone number and credentials from your Meta App's WhatsApp product.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label>Inbox Name</Label>
            <Input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Support, Sales, Billing"
              autoFocus
            />
          </div>
          {manualFields.map((field) => (
            <div key={field.key} className="flex flex-col gap-1.5">
              <Label>
                {field.label}
                {field.required ? ' *' : ''}
              </Label>
              <Input
                type={field.sensitive ? 'password' : 'text'}
                value={draft.channelFields[field.key] || ''}
                onChange={(e) => setChannelField(field.key, e.target.value)}
                placeholder={field.placeholder}
              />
            </div>
          ))}
          <Button
            type="button"
            variant="channelCreate"
            size="lg"
            className="w-fit"
            disabled={!canContinue}
            onClick={() => navigate('/channels/inboxes/new/agents')}
          >
            Create WhatsApp Channel
          </Button>
        </div>
      )}
    </div>
  );
};

export default WhatsappCloudStep;
