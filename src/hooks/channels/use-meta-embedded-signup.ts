import { useEffect, useRef, useState } from 'react';
import {
  exchangeInboxApiWhatsappEmbeddedSignup,
  getInboxApiWhatsappEmbeddedStatus,
} from '@/services/api/inbox-api';
import { useWizard } from '@/pages/channels/inboxes/wizard-context';

// Window.FB / fbAsyncInit are declared once, in lib/channels/facebook-sdk.ts.
// A second, narrower copy here made the two declarations disagree, which TS
// rejects outright — and that copy was missing `accessToken` and the
// reauthorize login options the other callers rely on.

const META_SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';
const GRAPH_API_VERSION = 'v22.0';
// Meta posts Embedded Signup session-info events from these two origins
// (www during the popup, web as a fallback some locales/versions use) —
// see https://developers.facebook.com/docs/whatsapp/embedded-signup.
const META_MESSAGE_ORIGINS = ['https://www.facebook.com', 'https://web.facebook.com'];

/** Loads the Meta JS SDK script once and resolves when window.FB is ready —
 * mirrors Meta's documented embedded-signup bootstrap
 * (https://developers.facebook.com/docs/whatsapp/embedded-signup). */
const loadMetaSdk = (appId: string) =>
  new Promise<void>((resolve) => {
    if (window.FB) {
      resolve();
      return;
    }
    window.fbAsyncInit = () => {
      window.FB?.init({ appId, version: GRAPH_API_VERSION, xfbml: true });
      resolve();
    };
    if (document.getElementById('meta-embedded-signup-sdk')) return;
    const script = document.createElement('script');
    script.id = 'meta-embedded-signup-sdk';
    script.src = META_SDK_SRC;
    script.async = true;
    script.defer = true;
    document.body.appendChild(script);
  });

interface EmbeddedSessionInfo {
  phoneNumberId: string;
  wabaId: string;
}

/**
 * Meta WhatsApp Embedded Signup — the whole popup/token-exchange
 * lifecycle, shared by both WhatsApp provider steps that can launch it:
 * whatsapp-cloud-step.tsx (Meta Embedded Signup when configured, manual
 * Cloud API credentials otherwise) and whatsapp-infobip-step.tsx (the
 * wizard's center "WhatsApp Embedded" tile — route key `infobip`,
 * matching the reference app's own URL param, see that step's header
 * comment — which always shows the Embedded Signup pitch, never falls
 * back to a manual form).
 *
 * Gated on GET /api/inboxes/whatsapp_embedded_signup_status
 * (Api::InboxesController#whatsapp_embedded_signup_status, mcm-repos/
 * inbox-api): reports whether META_APP_ID/META_APP_SECRET/
 * META_WHATSAPP_CONFIG_ID are set in inbox-api's environment.
 *
 * `wabaId`/`phoneNumberId` come from Meta's own Embedded Signup
 * session-info `message` event (window.addEventListener('message', ...)
 * below), NOT from any wizard form field — Meta posts that event once
 * the agent finishes picking a WhatsApp Business Account/number inside
 * the popup, before FB.login's own callback fires with the OAuth `code`.
 * Both are required by the exchange call
 * (POST /api/inboxes/whatsapp_embedded_signup) so the backend can also
 * subscribe this app to the WABA's webhooks
 * (MetaEmbeddedSignupService#subscribe_app!) — without a real waba_id,
 * inbound messages would never reach POST /api/webhooks/whatsapp.
 */
export function useMetaEmbeddedSignup() {
  const { draft, setChannelField } = useWizard();
  const [status, setStatus] = useState<'loading' | 'configured' | 'not_configured' | 'error'>(
    'loading',
  );
  const [appId, setAppId] = useState<string | null>(null);
  const [configId, setConfigId] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  // Populated by the postMessage listener below, read synchronously from
  // FB.login's callback — a ref (not state) because that callback fires
  // from Meta's own SDK code, not a React event, and needs the latest
  // value without waiting on a re-render.
  const sessionInfoRef = useRef<EmbeddedSessionInfo | null>(null);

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

  // Meta's Embedded Signup session-info handshake — fired from inside the
  // popup while the agent is still in the flow (typically right after they
  // pick/confirm the WABA + phone number), independently of FB.login's own
  // callback. See Meta's docs for the exact event/data shape.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!META_MESSAGE_ORIGINS.includes(event.origin)) return;
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return; // not JSON — not a message we care about
      }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;

      if (data.event === 'FINISH' || data.event === 'FINISH_ONLY_WABA') {
        const phoneNumberId = data.data?.phone_number_id;
        const wabaId = data.data?.waba_id;
        if (phoneNumberId && wabaId) {
          sessionInfoRef.current = { phoneNumberId, wabaId };
        }
      } else if (data.event === 'CANCEL') {
        setConnectError(`Signup was cancelled${data.data?.current_step ? ` at "${data.data.current_step}"` : ''}.`);
      } else if (data.event === 'ERROR') {
        setConnectError(data.data?.error_message || 'Meta reported an error during signup.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const connect = async () => {
    if (!appId || !configId) return;
    setIsConnecting(true);
    setConnectError(null);
    sessionInfoRef.current = null;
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
          const info = sessionInfoRef.current;
          if (!info) {
            setConnectError(
              "Meta didn't hand back a WhatsApp Business Account — please try connecting again.",
            );
            setIsConnecting(false);
            return;
          }
          exchangeInboxApiWhatsappEmbeddedSignup(code, info.phoneNumberId, info.wabaId)
            .then((res) => {
              const result = res.data?.data;
              if (result) {
                setChannelField('phone_number', result.display_phone_number);
                setChannelField('phone_number_id', info.phoneNumberId);
                setChannelField('business_account_id', info.wabaId);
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

  return {
    status,
    isConnecting,
    connectError,
    connected,
    connect,
    connectedPhoneNumber: draft.channelFields.phone_number || '',
  };
}
