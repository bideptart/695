/**
 * Maps inbox-api's JSON (services/api/inbox-api.tsx) onto this app's own
 * Messenger domain types (interfaces/chat-nav-interface.ts,
 * interfaces/conversation-interface.ts) — the same types the mock data
 * (src/mock/messenger/*) already returned, so every component under
 * src/pages/messenger/sidebar keeps working unchanged; only the hooks
 * that produce this data change (see hooks/messenger/use-chat-nav.ts,
 * hooks/messenger/use-conversation-list.ts).
 */
import { stripMentionTokens } from '@/lib/messenger/mention-token';
import { getEnv } from '@/lib/utils';
import type {
  ChatNavChannelItem,
  ChatNavLabelItem,
  ChatNavTeamItem,
} from '@/interfaces/chat-nav-interface';
import type {
  Conversation,
  ConversationContact,
  ConversationMessage,
  ConversationMessageDirection,
  ConversationMessageKind,
} from '@/interfaces/conversation-interface';
import type {
  InboxApiAttachment,
  InboxApiConversation,
  InboxApiInbox,
  InboxApiLabel,
  InboxApiMessage,
  InboxApiTeam,
} from '@/services/api/inbox-api';

/** A directory row from UsersDirectoryContext (context/users-directory-context.tsx)
 * — typed loosely here on purpose, same as that context itself (`users: any[]`). */
type DirectoryUser = { uuid?: string; first_name?: string; last_name?: string };

export const agentDisplayName = (
  uuid: string | null | undefined,
  users: DirectoryUser[],
): string | undefined => {
  if (!uuid) return undefined;
  const match = users.find((u) => u.uuid === uuid);
  if (!match) return undefined;
  const name = `${match.first_name || ''} ${match.last_name || ''}`.trim();
  return name || undefined;
};

// ---------------------------------------------------------------------
// Chat nav — CHANNELS (grouped by inbox-api's channel_type)
// ---------------------------------------------------------------------

/** Rails STI class name (Inbox#channel_type) -> a CHANNELS group row.
 * Every channel_type this scaffold's Inbox::CHANNEL_TYPES lists (see
 * mcm-repos/inbox-api/app/models/inbox.rb) has an entry; anything
 * unrecognized falls back to a generic "Other" group (`_other`) rather
 * than being silently dropped, so a future channel type still shows up. */
const CHANNEL_TYPE_GROUPS: Record<string, { label: string; icon: string }> = {
  'Channel::WebWidget': { label: 'Website', icon: 'GlobeIcon' },
  'Channel::Email': { label: 'Email', icon: 'MailIcon' },
  'Channel::Api': { label: 'API', icon: 'ChatLine' },
  'Channel::Whatsapp': { label: 'WhatsApp', icon: 'WhatsappIcon' },
  'Channel::WhatsappInfobip': { label: 'WhatsApp', icon: 'WhatsappIcon' },
  'Channel::FacebookPage': { label: 'Facebook', icon: 'FacebookIcon' },
  'Channel::Instagram': { label: 'Instagram', icon: 'InstagramLineIcon' },
  'Channel::Telegram': { label: 'Telegram', icon: 'TelegramIcon' },
  'Channel::Sms': { label: 'SMS', icon: 'ChatLine' },
  'Channel::TwilioSms': { label: 'SMS', icon: 'ChatLine' },
  'Channel::RcsInfobip': { label: 'RCS', icon: 'ChatLine' },
};

const channelGroupKey = (inbox: InboxApiInbox): string => {
  // Channel::TwilioSms is one Rails STI class shared by both Twilio SMS
  // and Twilio WhatsApp -- channel_type is the literal string
  // "Channel::TwilioSms" either way, and only inbox.channel.medium
  // ('sms' | 'whatsapp') tells them apart (see Channel::TwilioSms#medium
  // on the backend). Without this check, every Twilio WhatsApp inbox
  // silently grouped under SMS here -- lib/channels/channel-type-mapping.ts's
  // getChannelTypeKeyForInbox already had to solve this exact problem for
  // the Channels/Settings pages; this is the Chat nav sidebar's own
  // version of that same check (kept local rather than importing that
  // helper -- see this file's header comment on why the read/write sides
  // stay separate).
  if (inbox.channel_type === 'Channel::TwilioSms' && inbox.channel?.medium === 'whatsapp') {
    return 'Channel::Whatsapp';
  }
  // WhatsApp (Meta) and WhatsApp (Infobip) share one visual group — see the
  // map above — so both provider types collapse to the same group id too.
  if (inbox.channel_type === 'Channel::WhatsappInfobip') return 'Channel::Whatsapp';
  return inbox.channel_type;
};

/** Groups a flat inbox-api /api/inboxes list into the Chat nav's nested
 * CHANNELS rows (top-level = channel type, children = individual inboxes
 * of that type) — same shape src/mock/messenger/chat-nav.ts's
 * CHAT_NAV_CHANNELS hand-authored. Per-row unread counts aren't wired yet
 * (would need a per-inbox conversation count query) — `count` is simply
 * omitted, which every consumer already renders as "no badge".
 */
export function buildChatNavChannels(inboxes: InboxApiInbox[]): ChatNavChannelItem[] {
  const groups = new Map<string, ChatNavChannelItem>();

  for (const inbox of inboxes) {
    const key = channelGroupKey(inbox);
    const meta = CHANNEL_TYPE_GROUPS[key] ?? { label: 'Other', icon: 'ChatLine' };
    if (!groups.has(key)) {
      groups.set(key, { id: key, label: meta.label, icon: meta.icon, children: [] });
    }
    groups.get(key)!.children!.push({ id: String(inbox.id), label: inbox.name });
  }

  // Every group keeps its `children` array, even a group with exactly one
  // inbox — this used to collapse to a flat row showing the *group's*
  // label ("Email") instead of the real inbox's name
  // ("dev.cgt123@gmail.com"), which is exactly what made a channel type
  // with a single inbox look unlisted/stuck compared to Website (which
  // only ever had >1 inbox, so it never hit the collapse). Every channel
  // type now nests the same way regardless of inbox count, so a newly
  // added inbox of any type shows up the same way a new Website inbox
  // already did.
  return Array.from(groups.values());
}

/** Every real inbox id that belongs to a CHANNELS group row — used by
 * useConversationList to resolve "the Website group is selected" into
 * "match any of these inbox ids", since inbox-api's own conversations
 * index only filters by a single inbox_id, not a channel type. */
export function inboxIdsForChannelSelection(
  channels: ChatNavChannelItem[],
  selectedId: string,
): string[] {
  const topLevel = channels.find((c) => c.id === selectedId);
  if (topLevel) {
    return topLevel.children?.length ? topLevel.children.map((c) => c.id) : [topLevel.id];
  }
  // Not a top-level group id — either a specific inbox id (nested child, or
  // a single-inbox group that collapsed to a flat row above) or unknown.
  return [selectedId];
}

// ---------------------------------------------------------------------
// Teams / Labels
// ---------------------------------------------------------------------

export const mapTeam = (team: InboxApiTeam): ChatNavTeamItem => ({
  id: String(team.id),
  name: team.name,
});

export const mapLabel = (label: InboxApiLabel): ChatNavLabelItem => ({
  id: String(label.id),
  name: label.title,
  color: label.color,
});

// ---------------------------------------------------------------------
// Conversations / Messages
// ---------------------------------------------------------------------

const CHANNEL_TYPE_TO_CONVERSATION_CHANNEL: Record<string, Conversation['channel']> = {
  'Channel::WebWidget': 'website',
  'Channel::Api': 'website',
  'Channel::Email': 'email',
  'Channel::Whatsapp': 'whatsapp',
  'Channel::WhatsappInfobip': 'whatsapp',
  'Channel::FacebookPage': 'facebook',
  'Channel::Instagram': 'instagram',
  'Channel::Telegram': 'telegram',
  'Channel::Sms': 'sms',
  'Channel::TwilioSms': 'sms',
  'Channel::RcsInfobip': 'rcs',
};

/** Same Channel::TwilioSms-is-shared-by-SMS-and-WhatsApp problem as
 * channelGroupKey above (see its comment) -- a Twilio WhatsApp
 * conversation needs `whatsapp`, not the table's default `sms`, or its
 * message-thread header would show the wrong channel icon. */
export const resolveConversationChannel = (
  channelType: string | undefined,
  channelMedium: string | undefined,
): Conversation['channel'] => {
  if (channelType === 'Channel::TwilioSms' && channelMedium === 'whatsapp') return 'whatsapp';
  return (channelType && CHANNEL_TYPE_TO_CONVERSATION_CHANNEL[channelType]) || 'website';
};

/** Maps one inbox-api conversation + its already-resolved contact/team/
 * assignee-name lookups onto this app's `Conversation` shape. `messages`
 * is intentionally left `[]` here — the list only ever needs summary
 * fields; a conversation's thread is fetched separately (getInboxApiConversationMessages)
 * only once it's actually opened, same lazy-load boundary the mock data
 * never had to make explicit (it just held everything in memory). */
export function mapConversation(params: {
  raw: InboxApiConversation;
  inboxChannelType: string | undefined;
  /** inbox.channel?.medium -- only meaningful (and only needed) for
   * Channel::TwilioSms, see resolveConversationChannel above. */
  inboxChannelMedium?: string;
  inboxId: string;
  contact: ConversationContact | null;
  assigneeName: string | undefined;
}): Conversation {
  const { raw, inboxChannelType, inboxChannelMedium, inboxId, contact, assigneeName } = params;
  return {
    id: String(raw.id),
    // `raw.contact_display_name` — inbox-api's own local, best-effort
    // cache for opaque-id channels contact-api can't create a real
    // contact for (Facebook/Instagram/Telegram — see
    // Conversation#contact_display_name's header comment on the backend).
    // Only used when the real contact-api lookup (`contact` param, from
    // useConversationList's getContactDetail query) came back null —
    // contact-api's own record, when one exists, always wins.
    contact: contact ?? {
      id: raw.contact_uuid ?? `conv-${raw.id}`,
      name: raw.contact_display_name || 'Unknown Contact',
    },
    channel: resolveConversationChannel(inboxChannelType, inboxChannelMedium),
    channelInboxId: inboxId,
    // inbox-api's #index now includes a per-conversation last_message_summary
    // (Conversation#last_message_summary) -- content/outgoing/private of the
    // most recent non-activity message, same fields Floatchat-web-app's own
    // list preview shows (a lock icon for a private note, a reply arrow for
    // an outgoing message). null/undefined (no real messages yet) maps to
    // an empty preview, same as before this existed.
    // A private note's mention token (`[@Name](mention://user/<uuid>/<Name>)`,
    // see mention-token.ts) is meant to be parsed back into a pill by
    // message-thread.tsx's renderMessageBody -- this list row has no such
    // renderer (it's a plain-text preview line), so without stripping it
    // here the row showed the raw markup verbatim instead of "@Name".
    lastMessage: stripMentionTokens(raw.last_message_summary?.content ?? ''),
    lastMessageIsOutgoing: raw.last_message_summary?.outgoing ?? false,
    lastMessagePrivate: raw.last_message_summary?.private ?? false,
    timestamp: raw.last_activity_at,
    createdAt: raw.created_at,
    unreadCount: raw.unread_count ?? 0,
    csatRating: raw.csat_rating ?? null,
    csatFeedback: raw.csat_feedback ?? null,
    status: raw.status,
    priority: raw.priority ?? null,
    assignee: raw.assignee_uuid
      ? { id: raw.assignee_uuid, name: assigneeName ?? raw.assignee_uuid }
      : null,
    team: raw.team_id ? String(raw.team_id) : null,
    labels: raw.labels.map((l) => String(l.id)),
    // title/color alongside the id-only `labels` above -- inbox-api's
    // #index already returns these per-conversation (see
    // Api::ConversationsController::CONVERSATION_JSON_OPTS), just unused
    // until now. Powers the label chips in the Conversation List row.
    labelDetails: raw.labels.map((l) => ({ id: String(l.id), title: l.title, color: l.color })),
    customAttributes: raw.custom_attributes ?? {},
    // Neither "favorite" nor "mentions me" has a backend equivalent in this
    // scaffold yet (no starred/favorite column, and mentions are a
    // conversation-level ?mentioned=true index filter, not a per-row flag on
    // the conversation itself) — both stay unset, which reads as "no" the
    // same way the mock's optional booleans already did.
    isFavorite: false,
    mentionsMe: false,
    messages: [],
  };
}

const MESSAGE_KIND: Record<InboxApiMessage['message_type'], ConversationMessageKind> = {
  incoming: 'message',
  outgoing: 'message',
  activity: 'system',
  template: 'message',
};

const MESSAGE_DIRECTION: Record<
  InboxApiMessage['message_type'],
  ConversationMessageDirection | undefined
> = {
  incoming: 'inbound',
  outgoing: 'outbound',
  activity: undefined,
  template: 'outbound',
};

/** media-messages-handling-plan.md, Phase 4 — maps inbox-api's Attachment
 * JSON onto MessageAttachment. `file_url` is always the fetchable one
 * (Phase 0's signed public URL for a locally-uploaded file, or the
 * provider's own hosted URL passed through as-is for inbound media never
 * re-hosted locally — inbox-api's own Attachment#file_url already picks
 * the right one, this doesn't need to choose). `filename` falls back to
 * the raw file_type ("image", "video", ...) when the backend had nothing
 * better (see Attachment#filename's own fallback chain) so the document
 * bubble never renders a blank name. */
/** Attachment#file_url returns a PATH (api_public_attachment_path), not a
 * full URL, so it has to be resolved against inbox-api's own origin. Left
 * relative it resolves against the frontend origin instead, where the dev
 * server's SPA fallback answers with index.html and a 200 — which passes
 * the `response.ok` check in use-media-object-url and gets wrapped into a
 * blob: URL of HTML bytes, so an agent-uploaded voice note rendered as a
 * 0:00 player that never plays. Provider-hosted inbound media arrives as
 * an absolute URL and is passed through untouched. */
function absoluteAttachmentUrl(url: string) {
  if (!url || /^(https?:)?\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  const base = getEnv().VITE_INBOX_API_BASE_URL;
  if (!base) return url;
  return `${String(base).replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
}

function mapAttachment(raw: InboxApiAttachment) {
  return {
    id: String(raw.id),
    fileType: raw.file_type,
    url: absoluteAttachmentUrl(raw.local_file_url || raw.file_url || raw.external_url || ''),
    filename: raw.filename ?? undefined,
    fileSize: raw.file_size ?? undefined,
  };
}

/** Display name inbox-api's Captain-AI auto-replies show up under
 * (`sender_type: "agent_bot"`, see CaptainAiReplyJob#perform in
 * mcm-repos/inbox-api) — those messages carry no `sender_uuid` at all
 * (the job never sets one; there's no human agent to resolve), so unlike
 * a real agent reply there is no per-message/per-inbox name to look up
 * here. A fixed label is what actually distinguishes them in the UI from
 * whichever human happens to be looking at the thread. */
const CAPTAIN_BOT_NAME = 'Captain';

export function mapMessage(
  raw: InboxApiMessage,
  agentName: string | undefined,
): ConversationMessage {
  // A private note is still `message_type: "outgoing"` on inbox-api (see
  // Api::Conversations::MessagesController#create's header comment) — the
  // `private` flag is what actually distinguishes a note from a real reply,
  // same distinction the mock's separate 'note' kind always encoded.
  const kind: ConversationMessageKind = raw.private ? 'note' : MESSAGE_KIND[raw.message_type];
  // ConversationMessageStatus (sent/delivered/read) has no 'failed' state —
  // the ReadReceipt component only ever renders a delivery checkmark, not a
  // failure indicator. A failed send falls back to the single-check "sent"
  // look for now; a distinct failed-message UI is a follow-up, not a type
  // this pass invents a rendering for.
  // Message Context Menu (gap-audit) -- 'failed' used to be filtered out
  // here too ("falls back to the single-check 'sent' look"), which threw
  // away exactly the signal the context menu needs to disable Reply/
  // Translate/Copy-link/Delete on a message that never actually sent
  // (see message-thread.tsx's contextMenuEnabledOptions, mirroring
  // Floatchat-web-app's own Message.vue). ReadReceipt still renders any
  // non-'read'/'delivered' status as a single check, so surfacing
  // 'failed' here doesn't change how the tick mark looks.
  const status = raw.message_type === 'outgoing' ? raw.status : undefined;
  // Bug fix: this used to only special-case `sender_type === 'agent'`,
  // leaving `authorName` undefined for a Captain-AI reply
  // (`sender_type === 'agent_bot'`) — MessageBubble's fallback then
  // rendered *whichever human agent has the thread open right now*
  // instead of the bot, on messages that agent never actually sent.
  const authorName =
    raw.sender_type === 'agent'
      ? agentName
      : raw.sender_type === 'agent_bot'
        ? CAPTAIN_BOT_NAME
        : undefined;

  return {
    id: String(raw.id),
    kind,
    direction: kind === 'message' ? MESSAGE_DIRECTION[raw.message_type] : undefined,
    authorName,
    text: raw.content ?? '',
    // EmailContentExtractor (mcm-repos/inbox-api) stashes a
    // safelist-sanitized HTML version of an inbound email's body here
    // when it had one — see ConversationMessage#htmlContent's own
    // comment for why MessageBubble can render it directly.
    htmlContent: raw.content_attributes?.email?.html_content || undefined,
    timestamp: raw.created_at,
    status,
    attachments: raw.attachments?.length ? raw.attachments.map(mapAttachment) : undefined,
    // Message Context Menu (gap-audit) -- see ConversationMessage#deleted/
    // #translations' own comments.
    deleted: !!raw.content_attributes?.deleted,
    translations: raw.content_attributes?.translations || undefined,
    // Reply-quote preview (see ConversationMessage#inReplyToId's own
    // comment). Bug fix: this used to read raw.content_attributes.in_reply_to,
    // which inbox-api never populates -- the real field is the top-level
    // in_reply_to_message_id column (see InboxApiMessage's own comment on
    // it), sent as either a number or numeric string depending on the
    // route, so this normalizes to a string either way (matching
    // ConversationMessage#id/#inReplyToId).
    //
    // Bug fix #2: in_reply_to_message_id is NOT unique to the human
    // "Reply to this message" feature -- CaptainAiReplyJob (mcm-repos/
    // inbox-api) sets it on every single AI reply too, purely as an
    // idempotency marker (its own header comment: "reuses the existing
    // self-referential FK ... instead of a new dedup column/table"),
    // backed by a unique index scoped to sender_type = 'agent_bot'. That
    // was never meant to be user-visible -- showing a quote box on every
    // AI reply back to whatever visitor message triggered it is just
    // this dedup bookkeeping leaking into the UI. agent_bot is the exact
    // discriminator the backend's own unique index already uses to tell
    // the two uses apart, so this excludes it the same way.
    inReplyToId:
      raw.in_reply_to_message_id != null && raw.sender_type !== 'agent_bot'
        ? String(raw.in_reply_to_message_id)
        : undefined,
    // Api::CsatResponsesController#create writes the customer's answer
    // onto the SAME `input_csat` survey message (csat_rating/
    // csat_feedback_message in content_attributes) rather than creating a
    // new message -- see ConversationMessage#csatResponse's own comment.
    // Unanswered survey messages (the common case right after sending)
    // have neither key, so this stays undefined and the bubble just shows
    // the question, same as before this existed.
    csatResponse: (() => {
      // content_attributes is a union and only its Record arm carries the CSAT
      // keys, so read it through one widened local rather than at each use.
      const attrs = raw.content_attributes as Record<string, any> | undefined;
      if (raw.content_type !== 'input_csat' || attrs?.csat_rating == null) return undefined;
      return {
        rating: Number(attrs.csat_rating),
        feedbackMessage: attrs.csat_feedback_message || undefined,
      };
    })(),
    contentType: raw.content_type,
    contentAttributes: raw.content_attributes,
    // "here on hovering failed to send, the reason should also be
    // displayed" -- only meaningful when status === 'failed'; a channel
    // send service (e.g. TwilioSmsService#handle_response!) stashes the
    // provider's rejection text on additional_attributes.error, with no
    // Rails.logger call alongside it, so this is otherwise invisible
    // outside inbox-api's own DB/Twilio's Message Logs. message-thread.tsx
    // surfaces it in a tooltip on the red "Failed to send" label.
    // Two writers: channel send services use additional_attributes.error;
    // delivery-status webhooks, MessageDeliveryJob and BaseChannelSendService's
    // rescue use the top-level external_error column. Read both.
    failureReason:
      status === 'failed'
        ? (typeof raw.external_error === 'string' && raw.external_error) ||
        (typeof raw.additional_attributes?.error === 'string' && raw.additional_attributes.error) ||
        undefined
        : undefined,
  };
}
