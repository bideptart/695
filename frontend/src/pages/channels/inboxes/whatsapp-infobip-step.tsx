import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMetaEmbeddedSignup } from '@/hooks/channels/use-meta-embedded-signup';
import { ProviderPitchCard } from './provider-pitch-card';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/whatsapp/infobip — the wizard picker's center
 * "WhatsApp Embedded" tile. Route key is `infobip`, not `embedded`, to
 * match the reference app's own URL (.../new/whatsapp?provider=infobip
 * renders this exact "Embedded Sign Up" pitch card there too) — this
 * tile is Meta's Embedded Signup, always, full stop. Unlike
 * whatsapp-cloud-step.tsx (which falls back to a manual credential form
 * when Meta env isn't configured), this one never does: the pitch card
 * always renders, and "Connect to Meta" just stays disabled (with a lock
 * icon) and a quiet helper note until an admin sets META_APP_ID/
 * META_APP_SECRET/META_WHATSAPP_CONFIG_ID on the server. Shares the whole
 * popup/token-exchange lifecycle with the Cloud step via
 * useMetaEmbeddedSignup — see that hook's header comment for the full
 * contract.
 *
 * No footer Back/Continue pair — matches the reference screenshot's single
 * inline CTA. Back navigation lives in the wizard shell's rail (see
 * wizard-shell.tsx), which is step-aware.
 */
const WhatsappInfobipStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setSelectedProvider } = useWizard();
  const { status, isConnecting, connectError, connected, connect, connectedPhoneNumber } =
    useMetaEmbeddedSignup();

  useEffect(() => {
    setSelectedProvider('infobip');
    setDraft((prev) => ({ ...prev, channelType: 'whatsapp' }));
  }, []);

  const helperText =
    status === 'loading'
      ? 'Checking configuration…'
      : status === 'error'
        ? "Couldn't check configuration — try again shortly."
        : connectError || undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      {connected ? (
        <div className="flex flex-col gap-4">
          <div className="text-base font-bold text-gray-950 dark:text-white">
            WhatsApp Embedded Signup
          </div>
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
      ) : (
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
          buttonDisabled={status !== 'configured' || isConnecting}
          isConnecting={isConnecting}
          helperText={helperText}
          helperLoading={status === 'loading'}
        />
      )}
    </div>
  );
};

export default WhatsappInfobipStep;
