import type { ChannelTypeDefinition } from '@/interfaces/channel-interface';

/**
 * The channel picker shown in "Add Inbox" (step 1). `available: false` cards
 * render disabled with a "Coming soon" note, matching the design reference —
 * flip a channel to true as its real provider work lands; nothing else about
 * the picker needs to change.
 *
 * facebook/instagram/telegram/rcs flipped to available now that
 * pages/channels/inboxes/create-inbox-step.tsx submits real
 * channel_attributes for each of them (see lib/channels/channel-type-mapping.ts).
 */
export const CHANNEL_TYPE_DEFINITIONS: ChannelTypeDefinition[] = [
  {
    key: 'website',
    label: 'Website',
    description: 'Create a live-chat widget',
    available: true,
    icon: 'WebChat',
  },
  {
    key: 'facebook',
    label: 'Facebook',
    description: 'Connect your Facebook page',
    available: true,
    icon: 'Messanger',
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    description: 'Support your customers on WhatsApp',
    available: true,
    icon: 'WhatsappIcon',
  },
  // SMS inboxes (inbox-api docs/sms-inbox-10dlc-plan.md): the company's own
  // numbers or Twilio -- picked on sms-provider-step.tsx.
  {
    key: 'sms',
    label: 'SMS',
    description: 'Text customers from one of your numbers or your Twilio account',
    available: true,
    icon: 'ChatLine',
  },
  {
    key: 'email',
    label: 'Email',
    description: 'Connect with Gmail, Outlook, or other providers',
    available: true,
    icon: 'Letter',
  },
  {
    key: 'telegram',
    label: 'Telegram',
    description: 'Configure Telegram channel using Bot token',
    available: true,
    icon: 'ChatLine',
  },
  {
    key: 'instagram',
    label: 'Instagram',
    description: 'Connect your instagram account',
    available: true,
    icon: 'Instagram',
  },
  {
    key: 'rcs',
    label: 'RCS (Infobip)',
    description: 'Rich Communication Services via Infobip',
    available: true,
    icon: 'ChatLine',
  },
  {
    key: 'voice',
    label: 'Voice',
    // inbox-api (mcm-repos/inbox-api) has no Channel::Voice model at all, so
    // there's nothing an "Add Inbox" submit could create here — this card
    // stays available/clickable, but pages/channels/inboxes/choose-channel-step.tsx
    // routes it straight to the existing DID number wizard
    // (admin-settings/numbers) instead of into this wizard's Create Inbox step.
    description: 'Integrate with Twilio Voice',
    available: true,
    icon: 'CallRingIcon',
  },
];

export const getChannelTypeDefinition = (key: string | null | undefined) =>
  CHANNEL_TYPE_DEFINITIONS.find((c) => c.key === key);
