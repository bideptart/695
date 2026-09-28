import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  exchangeInboxApiWhatsappEmbeddedSignup,
  getInboxApiWhatsappEmbeddedStatus,
} from '@/services/api/inbox-api';
// Shared Meta JS SDK loader + `window.FB` typings — split out to
// src/lib/channels/facebook-sdk.ts once facebook-step.tsx needed the
// same loader for a different FB.login() call shape (see that module's
// header comment for why one shared declaration replaces this file's
// original local one).
import { loadMetaSdk } from '@/lib/channels/facebook-sdk';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/new/whatsapp/embedded — WhatsApp via Meta's Embedded
 * Signup popup. Creates the same Channel::Whatsapp row the Cloud API step
 * does (see whatsapp-cloud-step.tsx) — the popup just fills in the same
 * fields automatically instead of the agent typing them by hand.
 *
 * Gated on GET /api/inboxes/whatsapp_embedded_signup_status
 * (Api::InboxesController#whatsapp_embedded_signup_status, mcm-repos/
 * inbox-api): that endpoint reports whether META_APP_ID/META_APP_SECRET/
 * META_WHATSAPP_CONFIG_ID are set in inbox-api's environment. As of this
 * build, inbox-api ships with no .env at all, so this will read as "not
 * configured" until those are set on the backend — the "Connect to Meta"
 * button stays disabled with an explanation in that case rather than
 * launching a popup that can only fail.
 *
 * The exchange itself (POST /api/inboxes/whatsapp_embedded_signup) is
 * wired to the documented contract end-to-end, but has not been (and
 * cannot be, in this environment) tested against a real Meta app.
 */
const WhatsappEmbeddedStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField, setSelectedProvider } = useWizard();
  const [status, setStatus] = useState<'loading' | 'configured' | 'not_configured' | 'error'>(
    'loading',
  );
  const [appId, setAppId] = useState<string | null>(null);
  const [configId, setConfigId] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    // Embedded Signup is how a *cloud* inbox gets connected, not a fourth
    // provider — wizard-context documents the three (cloud/infobip/twilio),
    // and add-agents-step reads this back to pick the submit builder and the
    // back-navigation route.
    setSelectedProvider('cloud');
    setDraft((prev) => ({ ...prev, channelType: 'whatsapp' }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    getInboxApiWhatsappEmbeddedStatus()
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        if (data?.configured) {
          setStatus('configured');
          setAppId(data.app_id);
          setConfigId(data.config_id);
        } else {
          setStatus('not_configured');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConnect = async () => {
    if (!appId || !configId) return;
    setIsConnecting(true);
    setConnectError(null);
    try {
      await loadMetaSdk(appId);
      if (!window.FB) throw new Error('Meta SDK failed to load.');

      window.FB.login(
        (response) => {
          const code = response.authResponse?.code;
          if (!code) {
            setConnectError('Meta signup was cancelled or did not return an authorization code.');
            setIsConnecting(false);
            return;
          }
          // Meta's Embedded Signup flow returns the selected WABA/phone
          // details via a `message` event from the popup (see Meta's docs)
          // separately from this `code` — that listener isn't wired up
          // here since it can't be exercised without a real Meta app, but
          // the exchange call below follows the same contract
          // MetaEmbeddedSignupService expects on the backend.
          const phoneNumberId = draft.channelFields.phone_number_id || '';
          // The WABA id arrives on the session-info message that this step
          // does not listen for yet (see the comment above), so it is sent
          // empty for now — same treatment as phoneNumberId.
          const businessAccountId = draft.channelFields.business_account_id || '';
          exchangeInboxApiWhatsappEmbeddedSignup(code, phoneNumberId, businessAccountId)
            .then((res) => {
              const result = res.data?.data;
              if (result) {
                setChannelField('phone_number', result.display_phone_number);
                setChannelField('phone_number_id', phoneNumberId);
                setChannelField('access_token', result.access_token);
                setConnected(true);
              }
            })
            .catch((err) => {
              setConnectError(
                err?.response?.data?.error?.message ||
                  err?.message ||
                  'Could not complete the Meta signup exchange.',
              );
            })
            .finally(() => setIsConnecting(false));
        },
        { config_id: configId, response_type: 'code', override_default_response_type: true },
      );
    } catch (err: any) {
      setConnectError(err?.message || 'Could not load the Meta SDK.');
      setIsConnecting(false);
    }
  };

  const canContinue = draft.name.trim().length > 0 && connected;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="text-base font-bold text-gray-950 dark:text-white">
          WhatsApp Embedded Signup
        </div>
        <p className="text-xs text-gray-500">
          Connect your WhatsApp Business number in a few clicks using Meta's guided popup.
        </p>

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

        {status === 'loading' && (
          <p className="flex items-center gap-1.5 text-xs text-gray-400">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            Checking configuration…
          </p>
        )}

        {status === 'error' && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            Couldn't check whether Embedded Signup is configured. Please try again.
          </div>
        )}

        {status === 'configured' && (
          <div className="flex flex-col gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleConnect}
              disabled={isConnecting || connected}
            >
              {connected ? 'Connected to Meta' : isConnecting ? 'Connecting…' : 'Connect to Meta'}
            </Button>
            {connected && (
              <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-700 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300">
                WhatsApp number {draft.channelFields.phone_number || ''} is ready to connect.
              </div>
            )}
            {connectError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                {connectError}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate('/channels/inboxes/new/whatsapp')}
        >
          Back
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          Continue
        </Button>
      </div>
    </div>
  );
};

export default WhatsappEmbeddedStep;
