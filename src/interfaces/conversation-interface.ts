/**
 * Domain types for the Conversation List column (Chat secondary sidebar →
 * Conversation List → Conversation Workspace). Phase 2: frontend + mock
 * data only — see src/mock/messenger/conversations.ts. Nothing here calls
 * the backend; a later step can swap the mock array for a real query
 * without touching the components that consume it.
 *
 * `channel` matches the top-level CHANNELS rows in the Chat nav
 * (src/interfaces/chat-nav-interface.ts / src/mock/messenger/chat-nav.ts).
 * `channelInboxId`, when set, matches one of that channel's nested
 * `children[].id` (e.g. 'website-support', 'whatsapp-sales') so selecting
 * a sub-channel in the sidebar narrows the list precisely. `team` and
 * `labels` match ChatNavTeamItem / ChatNavLabelItem ids the same way.
 */

export type ConversationChannel =
  | 'whatsapp'
  | 'website'
  | 'sms'
  | 'rcs'
  | 'email'
  | 'facebook'
  | 'instagram'
  | 'telegram';

/** Matches Chatwoot's own conversation status set — the Status control in
 * the list header (src/pages/messenger/sidebar/conversation-list/list-filters-popover.tsx)
 * and the workspace's own Resolve control both offer all four, plus an
 * 'all' pseudo-value (list header only) that isn't a real status. */
export type ConversationStatus = 'open' | 'pending' | 'resolved' | 'snoozed';

export type ConversationPriority = 'urgent' | 'high' | 'medium' | 'low' | null;

export interface ConversationAssignee {
  id: string;
  name: string;
}

export interface ConversationContact {
  id: string;
  name: string;
  /** Phone number, email, or handle — shown as secondary text where there's room. */
  identity?: string;
  /** Fuller contact-card details, shown in the Conversation Workspace's
   * Contact panel. Optional so list-only code paths don't need them. */
  email?: string;
  phone?: string;
  company?: string;
  location?: string;
  /** The contact's single block-state tag ('STANDARD' | 'VIP' | 'DNC' | 'BLOCK')
   * -- see lib/contact-blocking.ts's header comment. Comes straight through
   * from contact-api's ContactRepository#getDetail (see unwrapContact in
   * hooks/messenger/use-conversation-list.ts); undefined for conversations
   * with no linked contact record. Drives the message-thread header's
   * Block Contact / Unblock Contact toggle. */
  tag?: string;
}

/** A single line in the Conversation Workspace's message thread.
 *  - 'message': a normal chat bubble — `direction` says which side it's on.
 *  - 'note': a private, contact-invisible note (the yellow card with a lock).
 *  - 'system': a centered event line ("Conversation was assigned to ...").
 */
export type ConversationMessageKind = 'message' | 'note' | 'system';
export type ConversationMessageDirection = 'inbound' | 'outbound';
/** Delivery state for an outbound message — drives the single/double
 * check-mark shown under the bubble, same as WhatsApp-style read receipts. */
export type ConversationMessageStatus = 'sent' | 'delivered' | 'read' | 'failed';

/** media-messages-handling-plan.md, Phase 4 — one media/document file on
 * a message. Maps 1:1 onto inbox-api's Attachment model (see
 * lib/messenger/inbox-mappers.ts's mapMessage) — `fileType` picks which
 * bubble renderer applies in message-thread.tsx, `url` is always fetchable
 * without auth (inbox-api's own signed public URL for a locally-uploaded
 * file, or the provider's own hosted URL for inbound media that was never
 * re-hosted locally — both come back as `file_url`/`external_url` from the
 * same backend field). `filename`/`fileSize` are best-effort: inbound
 * provider media often has neither (see Attachment#filename/#file_size on
 * the backend). */
export interface MessageAttachment {
  id: string;
  fileType: 'image' | 'audio' | 'video' | 'file' | string;
  url: string;
  filename?: string;
  fileSize?: number;
}

export interface ConversationMessage {
  id: string;
  kind: ConversationMessageKind;
  /** Required for kind 'message'; unused for 'note' and 'system'. */
  direction?: ConversationMessageDirection;
  /** Agent name for an outbound message or a note; omitted for inbound
   * messages (the contact) and for system events. */
  authorName?: string;
  text: string;
  /** Sanitized inbound-email HTML (Api::EmailContentExtractor's
   * `html_content`, via Message#content_attributes.email.html_content —
   * see mcm-repos/inbox-api's EmailContentExtractor header comment).
   * Already safelist-sanitized server-side (Rails::Html::SafeListSanitizer),
   * so MessageBubble can render it directly without a client-side
   * sanitizer — only ever set for a Channel::Email inbound message that
   * actually had an HTML part; every other message keeps using `text`. */
  htmlContent?: string;
  /** ISO timestamp. */
  timestamp: string;
  /** Only meaningful for an outbound 'message'. */
  status?: ConversationMessageStatus;
  /** Photos/videos/audio/documents on this message — see MessageAttachment.
   * Omitted or empty for a plain text message/note. A message can have
   * both `text` (a caption) and attachments at once. */
  attachments?: MessageAttachment[];
  /** Message Context Menu (gap-audit: Floatchat-web-app's
   * MessageContextMenu.vue) -- true once this message has been soft-
   * deleted (DELETE .../messages/:id -- see inbox-api's
   * Api::Conversations::MessagesController#destroy). `text` is already
   * overwritten server-side to "This message was deleted" at that point;
   * this flag is what lets MessageBubble grey the bubble out and hide
   * its own context-menu actions, same as the reference. */
  deleted?: boolean;
  /** Cached translations, keyed by ISO 639-1 target language code (see
   * inbox-api's Api::Conversations::MessagesController#translate, which
   * persists each result under content_attributes.translations so a
   * repeat request for the same language is free). Populated from
   * whatever's already cached on the message; a freshly-requested
   * translation not yet reflected here lives in MessageBubble's own
   * local state until the next messages refetch. */
  translations?: Record<string, string>;
  /** Set when this message was sent via "Reply to this message" (see
   * message-thread.tsx's MessageBubble#menuOptions.replyTo and
   * CreateInboxApiMessagePayload#in_reply_to_message_id) -- the id of the
   * message it's quoting, mapped from inbox-api's own
   * in_reply_to_message_id column (lib/messenger/inbox-mappers.ts's
   * mapMessage -- bug fix: this used to read a content_attributes slot
   * inbox-api never actually populates). MessageBubble looks this id up
   * in the thread's own already-loaded `conversation.messages` to render
   * the quoted preview inside the bubble, same as Floatchat-web-app's
   * Base.vue. */
  inReplyToId?: string;
  /** Set when this is the CSAT survey message (`content_type: "input_csat"`
   * on inbox-api) AND the customer has actually answered it --
   * Api::CsatResponsesController#create writes the answer onto this same
   * message's content_attributes (csat_rating/csat_feedback_message)
   * rather than creating a separate message, matching real Chatwoot.
   * MessageBubble renders the rating/feedback beneath the original
   * question text when this is set; the message keeps showing just the
   * question (`text`) until then. See lib/messenger/inbox-mappers.ts's
   * mapMessage for where this is lifted out of content_attributes. */
  csatResponse?: { rating: number; feedbackMessage?: string | null };
  /** Carried over from backend to identify interactive templates like CSAT */
  contentType?: string;
  /** Carried over from backend to store CSAT configuration and submitted values */
  contentAttributes?: any;
  /** Only set when `status === 'failed'` -- the provider-side rejection
   * reason inbox-api stashed on the message when the outbound send
   * failed (see e.g. TwilioSmsService#handle_response!, which writes
   * `additional_attributes.error` on a non-2xx API response; other
   * channel send services follow the same convention). Undefined for a
   * failed message whose channel service didn't record a reason, or for
   * any non-failed message. message-thread.tsx shows this in a tooltip
   * on the "Failed to send" label instead of leaving agents to guess
   * why a send failed. */
  failureReason?: string;
}

export interface Conversation {
  id: string;
  contact: ConversationContact;
  channel: ConversationChannel;
  channelInboxId?: string;
  lastMessage: string;
  /** True when `lastMessage` came from an outgoing (agent) message -- shown
   * with a reply-arrow icon in the Conversation List row, matching
   * Floatchat-web-app. False/undefined for an incoming message or no
   * message yet. */
  lastMessageIsOutgoing?: boolean;
  /** True when `lastMessage` is a private note rather than a real reply --
   * shown with a lock icon, same as Floatchat-web-app's list. */
  lastMessagePrivate?: boolean;
  /** ISO timestamp of the last activity — drives the default sort and the
   * "Last activity" order-by options. */
  timestamp: string;
  /** ISO timestamp the conversation was first opened — drives the
   * "Created at" order-by options; distinct from `timestamp` so the two
   * sort modes can disagree, same as a real inbox. */
  createdAt: string;
  unreadCount: number;
  /** Customer's CSAT rating (1-5) and optional written feedback, from
   * InboxApiConversation.csat_rating/csat_feedback. Both null/undefined
   * until the customer actually submits the post-resolution survey (or
   * the inbox never sent one). Rendered in the Contact panel's CSAT
   * section. */
  csatRating?: number | null;
  csatFeedback?: string | null;
  status: ConversationStatus;
  priority: ConversationPriority;
  assignee: ConversationAssignee | null;
  team: string | null;
  labels: string[];
  /** Same labels as `labels` above, but with the title/color inbox-api's
   * #index already returns per-conversation (see InboxApiConversation.labels)
   * -- `labels` itself stays id-only since that's all the chat-nav
   * filter-matching code (see this file's header comment) needs. Used to
   * render each conversation's label chips in the Conversation List row. */
  labelDetails?: { id: string; title: string; color: string }[];
  isFavorite?: boolean;
  mentionsMe?: boolean;
  /** The message thread shown in the Conversation Workspace when this
   * conversation is opened. Ordered oldest first. */
  messages: ConversationMessage[];
  /** Conversation-level custom key/value attributes (jsonb `custom_attributes`
   * column on inbox-api's Conversation) -- shown/edited in the Contact
   * panel's Conversation Attributes section. Always the full current hash
   * (mapConversation copies `raw.custom_attributes` straight through);
   * updateConversationCustomAttributes always PATCHes the complete
   * resulting hash back, matching the backend's replace-not-merge
   * semantics (Api::ConversationsController#custom_attributes). */
  customAttributes: Record<string, string>;
}
