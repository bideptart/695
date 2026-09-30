import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getInboxApiInbox, type InboxApiInbox } from '@/services/api/inbox-api';
import { getChannelTypeKeyForInbox } from '@/lib/channels/channel-type-mapping';
import WebsiteInboxSettings from './website-inbox-settings';
import SocialInboxSettings from './social-inbox-settings';
import RcsInboxSettings from './rcs-inbox-settings';
import EmailInboxSettings from './email-inbox-settings';
import TelegramInboxSettings from './telegram-inbox-settings';
import WhatsappInboxSettings from './whatsapp-inbox-settings';
import SmsInboxSettings from './sms-inbox-settings';
import Loader from '@/components/custom/loader';

const SOCIAL_CHANNEL_TYPES = ['Channel::FacebookPage', 'Channel::Instagram'];

/**
 * /channels/inboxes/:inboxId/settings/:tab? — dispatcher, not a settings
 * screen itself. Fetches just enough of the inbox (its `channel_type` and
 * `channel`) to decide which real settings screen owns this inbox, then
 * hands off:
 *   - Channel::WebWidget            -> website-inbox-settings.tsx
 *   - Channel::FacebookPage /
 *     Channel::Instagram            -> social-inbox-settings.tsx
 *   - Channel::RcsInfobip           -> rcs-inbox-settings.tsx
 *   - Channel::Email                -> email-inbox-settings.tsx
 *   - Channel::Telegram             -> telegram-inbox-settings.tsx
 *   - Channel::Whatsapp /
 *     Channel::WhatsappInfobip /
 *     Channel::TwilioSms (medium: 'whatsapp') -> whatsapp-inbox-settings.tsx
 *   - Channel::Sms /
 *     Channel::TwilioSms (medium: 'sms')       -> sms-inbox-settings.tsx
 *   - anything else                 -> "coming soon" (see channels/index.tsx's
 *     settings-button wiring — every other channel type's settings button
 *     is disabled, so reaching this route with an unsupported channel_type
 *     would only happen via a stale/typed-in URL)
 *
 * Business-hours/CSAT-parity gap audit: Telegram/WhatsApp/SMS added —
 * these channel types had no settings screen at all (see
 * channels/index.tsx's SETTINGS_SUPPORTED_CHANNEL_TYPES comment for the
 * full writeup). Dispatch now goes through
 * channel-type-mapping.ts's getChannelTypeKeyForInbox rather than
 * comparing channel_type strings directly, since Channel::TwilioSms is
 * one Rails STI class shared by both Twilio SMS and Twilio WhatsApp
 * (told apart only by `channel.medium`) — a bare channel_type match
 * would have routed every Twilio inbox to the SMS settings screen, WhatsApp
 * medium included.
 *
 * Each settings screen does its own full inbox fetch/save cycle
 * independently rather than this wrapper threading data down, so this
 * component owns nothing beyond the one routing decision above. The extra
 * fetch this costs on every settings-page visit is a deliberate trade for
 * not touching any settings screen's already-working internal data flow.
 *
 * NOTE: previously EmailInboxSettings's import lived only inside this
 * docblock's comment text (never a real top-level import), so the
 * `channelType === 'Channel::Email'` branch below referenced an undefined
 * component and would throw at render time — fixed by giving it a real
 * import above alongside the other settings screens.
 *
 * Extends channels/index.tsx's settings-button gating (see that file) —
 * a channel type this dispatcher doesn't recognize still shows "coming
 * soon" there and is never routed here at all; the fallback below is
 * defensive (a stale link, a channel type added to that gate before its
 * settings page exists).
 */
const InboxSettingsRoute = () => {
  const { inboxId } = useParams<{ inboxId: string }>();
  const navigate = useNavigate();
  const [channelType, setChannelType] = useState<string | null>(null);
  const [rawInbox, setRawInbox] = useState<Pick<InboxApiInbox, 'channel_type' | 'channel'> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!inboxId) return;
    let cancelled = false;
    getInboxApiInbox(inboxId)
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data;
        setChannelType(data?.channel_type || null);
        setRawInbox(data ? { channel_type: data.channel_type, channel: data.channel } : null);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err?.response?.data?.error?.message || err?.message || 'Failed to load this inbox.');
      });
    return () => {
      cancelled = true;
    };
  }, [inboxId]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-500">{error}</p>
        <button type="button" onClick={() => navigate('/channels')} className="text-sm font-medium text-primary">
          Back to Inboxes
        </button>
      </div>
    );
  }

  if (!channelType) {
    return (
      <div className="flex h-full w-full items-center justify-center" role="status" aria-label="Loading">
        <Loader variant="blue" size="md" />
      </div>
    );
  }

  if (channelType === 'Channel::WebWidget') return <WebsiteInboxSettings />;
  if (SOCIAL_CHANNEL_TYPES.includes(channelType)) return <SocialInboxSettings />;
  if (channelType === 'Channel::RcsInfobip') return <RcsInboxSettings />;

  if (channelType === 'Channel::Email') {
    return <EmailInboxSettings />;
  }

  if (channelType === 'Channel::Telegram') return <TelegramInboxSettings />;

  if (rawInbox) {
    const key = getChannelTypeKeyForInbox(rawInbox);
    if (key === 'whatsapp') return <WhatsappInboxSettings />;
    if (key === 'sms') return <SmsInboxSettings />;
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-gray-500">Settings for this channel type aren't available yet.</p>
      <button type="button" onClick={() => navigate('/channels')} className="text-sm font-medium text-primary">
        Back to Inboxes
      </button>
    </div>
  );
};

export default InboxSettingsRoute;
