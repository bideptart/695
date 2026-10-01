import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import moment from 'moment';
import { useMediaObjectUrl } from '@/hooks/use-media-object-url';
import { useCompanyFeatures } from '@/hooks/rbac';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import {
  AlarmClock,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  Building2,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  CircleDotDashed,
  Copy,
  Expand,
  Languages,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Paperclip,
  FileText,
  Phone,
  RefreshCw,
  Reply,
  Shrink,
  Smile,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserX,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import EmojiPicker from 'emoji-picker-react';
import { updateContactTag } from '@/services/api';
import { getInboxApiInboxes, getInboxApiTranslationStatus } from '@/services/api/inbox-api';
import { Icon } from '@/assets/icons/icon';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomAvatar from '@/components/custom/custom-avatar';
import CustomTooltip from '@/components/custom/custom-tooltip';
import Loader from '@/components/custom/loader';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn, handleAlert } from '@/lib/utils';
import type {
  Conversation,
  ConversationAssignee,
  ConversationChannel,
  ConversationMessage,
  ConversationPriority,
  ConversationStatus,
  MessageAttachment,
} from '@/interfaces/conversation-interface';
import { SNOOZE_PRESETS } from '@/lib/messenger/snooze-options';
import { splitMentionSegments, type ParsedMention } from '@/lib/messenger/mention-token';
import { useUser } from '@/hooks/use-user';
import { agentDisplayName } from '@/lib/messenger/inbox-mappers';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import type { ChatNavTeamItem } from '@/interfaces/chat-nav-interface';
import AudioRecorder from '../../chat/audio-recorder';
import CreatePollModal from '../../chat/create-poll-modal';
// The real Slate rich-text composer (Bold/Italic/Underline/Code/Lists) and
// its plain-text extraction helper -- reused as-is, same as AudioRecorder and
// CreatePollModal above. Neither file is modified: TextEditor already exposes
// everything this composer needs via its ref (replaceEditorValue/insertText/
// resetEditor/focusEditor) and getMessagePreviewText already knows how to turn
// its Slate JSON value back into plain text -- the same two APIs the real
// chat/index.tsx composer uses.
import TextEditor, { createDefaultEditorValue } from '../../chat/editor';
import { serializeEditorValueForWhatsapp } from '../../chat/editor/serialize-whatsapp';
import { getMessagePreviewText } from '../../chat/message-item/helpers';
import { CHANNEL_META } from '../conversation-list/constants';
import { teamLabel } from './constants';
import EventModal, { type EventModalData } from './event-modal';
import { rewriteWithAi, suggestRepliesWithAi, type RewriteAction } from '@/lib/ai-service';
import { listCannedResponses, createCannedResponse } from '@/services/api/canned-responses-api';

export type ComposerTab = 'reply' | 'note';

interface MessageThreadProps {
  conversation: Conversation;
  /** Real teams list, from useChatNav() — resolves conversation.team (an
   * id) to a display name for the header subtitle, see ./constants.ts's
   * teamLabel. */
  teams: ChatNavTeamItem[];
  onSendMessage: (message: ConversationMessage) => void;
  /** Real send path — POST .../messages via useConversationList's
   * `sendMessage` (see src/hooks/messenger/use-conversation-list.ts).
   * Used by the composer's actual Reply/Private Note Send button;
   * `onSendMessage` above stays wired to the still-mock actions (Poll/
   * Schedule system notices) that have no backend endpoint of their own.
   * Rejects on failure — handleSend below keeps the draft and surfaces a
   * toast rather than silently losing what the agent typed. */
  onSendReply: (payload: {
    content: string;
    private: boolean;
    files?: File[];
    /** Message Context Menu (gap-audit) -- set when the composer's
     * current draft is a reply to a specific earlier message (see
     * `replyingTo` state below and inbox-api's `in_reply_to_message_id`
     * column, already accepted end-to-end by createInboxApiMessage/
     * Api::Conversations::MessagesController#message_params). */
    in_reply_to_message_id?: string;
    content_attributes?: Record<string, any>;
  }) => Promise<void>;
  /** True while a real send is in flight — disables the Send button so a
   * double-click can't fire two POSTs for the same message. */
  isSendingReply?: boolean;
  /** Message Context Menu (gap-audit) -- real DELETE/translate calls,
   * threaded down from useConversationList's own deleteMessage/
   * translateMessage (see ../../../../hooks/messenger/use-conversation-list.ts).
   * Optional so this component doesn't hard-require them, but every real
   * call site (conversation-workspace/index.tsx) passes both. */
  onDeleteMessage?: (conversationId: string, messageId: string) => Promise<any>;
  onTranslateMessage?: (conversationId: string, messageId: string, targetLanguage: string) => Promise<any>;
  composerTab: ComposerTab;
  onComposerTabChange: (tab: ComposerTab) => void;
  /** Opens the mock AI Assistant panel (composer's Sparkles button) — the
   * open/closed state lives in the parent, see
   * ../conversation-workspace/index.tsx and ./ai-assistant-panel.tsx. The
   * Contact panel's own open/close control is the floating
   * ContactPanelToggle pill rendered alongside it, not anything in this
   * header — see ./contact-panel-toggle.tsx. */
  onOpenAiAssist?: () => void;
  /** Shows a back arrow before the contact avatar, visible only below `lg`
   * -- lets the mobile drill-down (Chat nav rail + Conversation List ->
   * this thread) return to the list, same ArrowLeft/`lg:hidden` pattern
   * the omni-channel Content components already use (see e.g.
   * ../../content/website-content.tsx). Omitted on desktop, where the
   * Conversation List stays visible alongside this thread. */
  onBackToList?: () => void;
  /** Backs the header's Resolve control -- PATCH /api/conversations/:id/status
   * (see useConversationList#updateConversationStatus). `snoozedUntil` is
   * only ever passed alongside status === 'snoozed', from the Snooze
   * submenu's presets (see ./lib/messenger/snooze-options.ts, imported
   * below) or its custom-time dialog; every other call site omits it.
   * Optional only so a future non-inbox-api call site isn't forced to
   * wire it; every real usage today passes it. */
  onStatusChange?: (status: ConversationStatus, snoozedUntil?: string | null) => void;
  /** Conversation actions reachable from the @mention action menu (see
   * the mentions spec's "click a mention -> open the action menu"
   * requirement, and `mentionMenu` below). Same handlers the Contact
   * panel's own Assignment/Priority selects already use, threaded down
   * from useConversationList by ../conversation-workspace/index.tsx --
   * the menu is a second entry point to those actions, not a second
   * implementation of them. Optional so a call site that doesn't offer
   * the menu isn't forced to wire them; the menu hides whichever action
   * it wasn't given. */
  onAssigneeChange?: (assignee: ConversationAssignee | null) => void;
  onPriorityChange?: (priority: ConversationPriority) => void;
  /** Typing indicator -- fires with `true` shortly after the agent starts
   * typing a reply and `false` once they go idle/send/blur/switch
   * conversations. Wired to useConversationList's `sendTypingStatus` (POST
   * .../toggle_typing_status) by conversation-workspace/index.tsx; this
   * component owns the actual debounce (see the `emitTyping` ref logic
   * below), same split as onStatusChange above. Optional so a future
   * non-inbox-api call site isn't forced to wire it. */
  onTypingStatusChange?: (isTyping: boolean) => void;
  /** "More actions" > Delete Conversation (gap-audit: Floatchat-web-app's
   * ChatList.vue deleteConversation) -- wired to useConversationList's
   * own deleteConversation (see
   * ../../../../hooks/messenger/use-conversation-list.ts), a real DELETE
   * /api/conversations/:id. Admin-gated in the UI here (IS_ADMIN, below)
   * to match the reference's Policy-gated menu entry, and again
   * server-side regardless (Api::ConversationsController#destroy). */
  onDeleteConversation?: (conversationId: string) => Promise<any>;
}

const DAY_LABEL = (iso: string) => {
  const day = moment(iso).startOf('day');
  if (day.isSame(moment(), 'day')) return 'Today';
  if (day.isSame(moment().subtract(1, 'day'), 'day')) return 'Yesterday';
  return day.format('MMMM D, YYYY');
};

/** Groups a flat, oldest-first message list into same-day chunks so a date
 * divider ("Today" / "Yesterday" / a full date) only renders once per day,
 * same as any chat app. */
const groupByDay = (messages: ConversationMessage[]) => {
  const groups: { label: string; items: ConversationMessage[] }[] = [];
  for (const message of messages) {
    const label = DAY_LABEL(message.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.items.push(message);
    } else {
      groups.push({ label, items: [message] });
    }
  }
  return groups;
};

/** WhatsApp-style delivery ticks: single grey tick (sent) -> double grey
 * tick (delivered) -> double BLUE tick (read). The blue has to be a
 * fixed color, not `text-primary` (this app's theme sets --primary
 * dynamically per tenant — see index.css, some tenants override it to
 * an orange) — a tenant-colored "read" tick wouldn't reliably read as
 * "read" the way WhatsApp's iconic blue does, and could even collide
 * with a tenant's own brand color used elsewhere on the page. `#53bdeb`
 * is WhatsApp's own read-tick blue, reused here for the same
 * recognizable meaning regardless of tenant theme.
 *
 * Note for Instagram conversations specifically: Meta's Instagram
 * messaging API has no delivery-confirmation webhook event at all (see
 * messenger_webhook_processing.rb's header comment on the backend), so
 * an Instagram message's status can only ever go sent -> read — it will
 * never pass through this component's "delivered" (grey double-tick)
 * state. That's a real platform limitation, not a bug in this
 * component; Facebook Messenger conversations do get the full
 * sent -> delivered -> read progression since Meta provides a delivery
 * event for that channel.
 */
const ReadReceipt = ({ status }: { status?: ConversationMessage['status'] }) => {
  if (status === 'read') return <CheckCheck className="size-3.5 text-[#53bdeb]" />;
  if (status === 'delivered') return <CheckCheck className="size-3.5" />;
  return <Check className="size-3.5" />;
};

// media-messages-handling-plan.md, Phase 4.
const formatFileSize = (bytes?: number) => {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** One card per attachment, by fileType — image/video/audio render inline
 * (native <video>/<audio> controls, no custom player needed), everything
 * else (document/PDF, and any inbound-only type like location/contact
 * this pass doesn't have a dedicated look for) falls back to a generic
 * file card with a name, size, and an "open in new tab" link straight to
 * the signed/provider URL (see ConversationMessage.attachments's own doc
 * comment for why that URL is always safely fetchable). Rendered above
 * the message text so a caption reads like it's commenting on the media,
 * matching how WhatsApp/Messenger/Telegram themselves lay this out. */
/** Renders an image/video/audio attachment via a local blob: object URL
 * instead of pointing the tag straight at attachment.url — see
 * useMediaObjectUrl's own doc comment for why (short version: a plain
 * src attribute can't send the header this app's ngrok-tunneled dev
 * backend needs to avoid ngrok's browser-warning interstitial
 * intercepting the request). Falls back to the raw remote URL if the
 * fetch itself fails, so a genuinely broken/expired link still surfaces
 * the browser's normal broken-media state instead of rendering nothing
 * at all; still shows nothing (a lightweight placeholder) while the
 * fetch is in flight, rather than flashing a broken icon before the
 * blob is ready. */
const AttachmentMedia = ({ attachment }: { attachment: MessageAttachment }) => {
  const { objectUrl, failed } = useMediaObjectUrl(attachment.url);
  const src = objectUrl || (failed ? attachment.url : undefined);

  if (attachment.fileType === 'image') {
    return (
      <a href={attachment.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg">
        {src ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- alt is dynamic below, the rule can't see it
          <img
            src={src}
            alt={attachment.filename || 'Image attachment'}
            className="max-h-64 w-auto max-w-full rounded-lg object-cover"
          />
        ) : (
          <div className="h-32 w-48 max-w-full animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800" />
        )}
      </a>
    );
  }

  if (attachment.fileType === 'video') {
    if (!src) return <div className="h-32 w-48 max-w-full animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800" />;
    return (
      // eslint-disable-next-line jsx-a11y/media-has-caption -- provider-sourced media, no caption track available
      <video src={src} controls className="max-h-64 w-auto max-w-full rounded-lg" />
    );
  }

  // audio
  if (!src) return <div className="h-10 w-64 max-w-full animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800" />;
  // eslint-disable-next-line jsx-a11y/media-has-caption -- provider-sourced media, no caption track available
  return <audio src={src} controls className="max-w-full" />;
};

const MessageAttachments = ({ attachments }: { attachments: MessageAttachment[] }) => (
  <div className="mb-2 flex flex-col gap-2">
    {attachments.map((attachment) => {
      if (attachment.fileType === 'image' || attachment.fileType === 'video' || attachment.fileType === 'audio') {
        return <AttachmentMedia key={attachment.id} attachment={attachment} />;
      }
      return (
        <a
          key={attachment.id}
          href={attachment.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white/70 px-3 py-2 text-xs transition-colors hover:bg-white dark:border-gray-700 dark:bg-gray-900/40 dark:hover:bg-gray-900"
        >
          <FileText className="size-4 shrink-0 text-gray-500" />
          <span className="min-w-0 flex-1 truncate">{attachment.filename || 'File'}</span>
          {attachment.fileSize != null && (
            <span className="shrink-0 text-gray-400">{formatFileSize(attachment.fileSize)}</span>
          )}
        </a>
      );
    })}
  </div>
);

// Email formatting fix (user report, 2026-09-16): an email conversation's
// bubbles used to render exactly like every other channel's — a plain
// `whitespace-pre-wrap` dump of `message.text` — which is what actually
// gets sent over SMTP for an OUTBOUND reply (the recipient sees rendered
// Markdown, see EmailSmtpService/MessageContentRendererService in
// mcm-repos/inbox-api) and, for an INBOUND message with no HTML part,
// fine, but for one that DID have an HTML part `message.text` is only
// ever a stripped-down plain-text fallback (see EmailContentExtractor) —
// not what the sender actually formatted. So an email bubble now
// prefers `message.htmlContent` (sanitized server-side, see
// ConversationMessage#htmlContent's own comment) when present, and
// falls back to rendering `message.text` as Markdown — same
// remark-gfm/remark-breaks pair src/pages/messenger/content/ai-assist
// already uses for the same "render this as rich text, not a text
// dump" reason — rather than raw pre-wrap, so an outbound reply's
// **bold**/lists/links preview the way the recipient will actually see
// them.
const emailMarkdownPlugins = [remarkGfm, remarkBreaks];

const emailMarkdownClassName = [
  'text-sm leading-6 break-words',
  '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
  '[&_p]:mb-2',
  '[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5',
  '[&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_li]:mb-1',
  '[&_a]:underline [&_a]:text-primary',
  '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-gray-300 dark:[&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-gray-600 dark:[&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-gray-100 dark:[&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[12px]',
].join(' ');

// `message.htmlContent` is already safelist-sanitized server-side
// (Rails::Html::SafeListSanitizer — see EmailContentExtractor's header
// comment in mcm-repos/inbox-api), so this is safe to render directly —
// no client-side sanitizer needed. `[&_*]:max-w-full` + the explicit
// img rule keep an email's own inline width/height attributes from
// blowing out the bubble.
const emailHtmlClassName = [
  'text-sm leading-6 break-words [&_*]:max-w-full',
  '[&_img]:h-auto [&_img]:max-w-full [&_img]:rounded',
  '[&_a]:underline [&_a]:text-primary',
  '[&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:block',
].join(' ');

// Bug fix (user report, 2026-09-17): `message.htmlContent` is only ever
// populated for a message ingested *after* EmailContentExtractor shipped
// (see this file's other comment above) -- it isn't backfilled onto rows
// created earlier, since the raw MIME/webhook payload is never persisted,
// only the extraction result. Those older rows (and any future one whose
// source genuinely had no HTML part) fall back to `message.text`, which
// -- for Stripe/Google-style transactional email -- routinely already
// looks like "Download invoice (https://verylong.../pdf?s=em)": that's
// the sender's own plain-text alternative, where a link is written as
// its label followed by the bare URL in parens (remark-gfm autolinks the
// bare URL, so it wasn't literally unclickable, just ugly/verbose -- the
// full raw URL rendering right there in the bubble instead of a clean
// label, which is what actually read as "plain text" to the reporter).
// This turns "Label (https://...)" runs (label: 1-8 plain words, no
// digits/currency, immediately followed by " (<url>)") into a real
// Markdown link "[Label](https://...)" before handing it to ReactMarkdown,
// so it renders as a normal clean clickable link instead of a wall of
// raw URLs -- without needing server-side sanitized HTML at all.
const EMAIL_PLAIN_TEXT_LINK_RE =
  /\b((?:[A-Za-z][A-Za-z,'-]*)(?: [A-Za-z][A-Za-z,'-]*){0,7})[ \t]\((https?:\/\/[^\s()]+)\)/g;

function linkifyEmailPlainText(text: string): string {
  return text.replace(EMAIL_PLAIN_TEXT_LINK_RE, (_match, label: string, url: string) => `[${label}](${url})`);
}

const EmailMessageContent = ({ message }: { message: ConversationMessage }) => {
  if (message.htmlContent) {
    return <div className={emailHtmlClassName} dangerouslySetInnerHTML={{ __html: message.htmlContent }} />;
  }
  if (!message.text) return null;
  return (
    <div className={emailMarkdownClassName}>
      <ReactMarkdown remarkPlugins={emailMarkdownPlugins} skipHtml>
        {linkifyEmailPlainText(message.text)}
      </ReactMarkdown>
    </div>
  );
};

/** Message Context Menu (gap-audit) -- Translate submenu. inbox-api's
 * translate endpoint (Api::Conversations::MessagesController#translate)
 * takes any ISO 639-1 target_language string; this is just the fixed
 * shortlist the menu offers, same idea as Floatchat-web-app resolving a
 * single account/agent-locale default -- there's no locale setting on
 * this app's Message Thread to read one from, so a short, explicit list
 * stands in for it. */
const TRANSLATE_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ar', label: 'Arabic' },
  { code: 'ja', label: 'Japanese' },
];

// Same 1-5 emoji set the widget's own CSAT card uses (public/widget/
// inbox-widget.html's renderCsat -- ["😡","😕","😐","🙂","😍"]), paired
// with the conventional CSAT labels for each so the agent side reads the
// rating without having to know the emoji-to-number mapping by heart.
const CSAT_RATING_LABELS: Record<number, { emoji: string; label: string }> = {
  1: { emoji: '😡', label: 'Bad' },
  2: { emoji: '😕', label: 'Poor' },
  3: { emoji: '😐', label: 'Okay' },
  4: { emoji: '🙂', label: 'Good' },
  5: { emoji: '😍', label: 'Excellent' },
};

/** Renders a customer's submitted CSAT rating/feedback inline, beneath the
 * survey question's own text, inside the same bubble that asked it --
 * Api::CsatResponsesController#create writes the answer onto that one
 * message rather than creating a separate one (see
 * ConversationMessage#csatResponse's own comment), matching real
 * Chatwoot's "question -> answer" single-bubble read. */
const CsatResponseBlock = ({
  response,
  displayType = 'emoji',
}: {
  response: { rating: number; feedbackMessage?: string | null };
  displayType?: string;
}) => {
  const meta = CSAT_RATING_LABELS[response.rating];
  return (
    <div className="mt-2 space-y-1.5 border-t border-black/10 pt-2 dark:border-white/10">
      <div>
        <p className="text-xs font-medium italic text-gray-500 dark:text-gray-400">Rating</p>
        {displayType === 'emoji' ? (
          <p className="text-sm">
            {meta ? `${meta.emoji} ${meta.label}` : `${response.rating} / 5`}
          </p>
        ) : (
          <div className="flex items-center gap-1 mt-0.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={cn(
                  'size-3.5',
                  star <= response.rating
                    ? 'fill-amber-400 text-amber-400'
                    : 'fill-transparent text-gray-300 dark:text-gray-600'
                )}
              />
            ))}
            <span className="ml-1 text-sm font-medium text-gray-700 dark:text-gray-200">
              {response.rating} / 5
            </span>
          </div>
        )}
      </div>
      {response.feedbackMessage && (
        <div>
          <p className="text-xs font-medium italic text-gray-500 dark:text-gray-400">Feedback</p>
          <p className="text-sm whitespace-pre-wrap break-words">{response.feedbackMessage}</p>
        </div>
      )}
    </div>
  );
};

// The same *bold* _italic_ ~strike~ `code` marker text serializeEditorValueForWhatsapp
// builds -> styled spans, so a formatted message reads the way it was composed
// instead of showing raw markers. Named for its WhatsApp origin, but now used
// for every channel's bubble (see handleSend's own comment on why). Single-level
// only (no nesting), matching what the composer emits.
const WHATSAPP_FORMAT_PATTERN = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g;

const renderWhatsappFormatting = (text: string) =>
  text.split(WHATSAPP_FORMAT_PATTERN).map((part, index) => {
    if (part.length > 2) {
      const inner = part.slice(1, -1);
      switch (part[0]) {
        case '*':
          return <strong key={index}>{inner}</strong>;
        case '_':
          return <em key={index}>{inner}</em>;
        case '~':
          return <s key={index}>{inner}</s>;
        case '`':
          return (
            <code key={index} className="rounded bg-black/5 px-1 py-0.5 font-mono text-[0.9em] dark:bg-white/10">
              {inner}
            </code>
          );
        default:
      }
    }
    return part;
  });

/**
 * Message body renderer: mention pills first, inline formatting inside the
 * text around them.
 *
 * A private note stores its mentions as `[@Name](mention://user/<uuid>/<Name>)`
 * (see lib/messenger/mention-token.ts) -- rendering the raw string would show
 * that markup verbatim, which is what happened before this existed. Splitting
 * on the token first, then running the existing marker formatter over only the
 * plain-text segments, keeps both features working together without either
 * one having to understand the other's syntax.
 *
 * `onMentionClick` makes each pill a real button, so clicking a mention can
 * open the conversation action menu anchored at the click point.
 */
const renderMessageBody = (
  text: string,
  onMentionClick?: (event: React.MouseEvent, mention: ParsedMention) => void,
) =>
  splitMentionSegments(text).map((segment, index) => {
    if (segment.type === 'text') {
      return <span key={index}>{renderWhatsappFormatting(segment.value)}</span>;
    }
    const mention = segment.value;
    return (
      <button
        key={index}
        type="button"
        onClick={(event) => {
          // The bubble itself has its own click/context handlers -- a click
          // meant for the mention shouldn't also register as a click on the
          // message behind it.
          event.stopPropagation();
          onMentionClick?.(event, mention);
        }}
        title={`@${mention.name}`}
        className="mx-0.5 rounded bg-primary/15 px-1 py-0.5 align-baseline text-[0.95em] font-semibold text-primary transition-colors hover:bg-primary/25"
      >
        @{mention.name}
      </button>
    );
  });

const getDerivedName = (email: string) => {
  if (!email) return 'User';
  const emailPrefix = email.split('@')[0] || '';
  const parsedName = emailPrefix.replace(/[0-9_.\-]/g, ' ').trim().replace(/\s+/g, ' ');
  if (!parsedName) return 'User';
  return parsedName;
};

const MessageBubble = ({
  message,
  contactName,
  currentAgentName,
  channel,
  conversationId,
  onReplyTo,
  onDelete,
  onTranslate,
  onAddCannedResponse,
  isHighlighted,
  repliedToMessage,
  onJumpToMessage,
  onMentionClick,
}: {
  message: ConversationMessage;
  contactName: string;
  currentAgentName: string;
  channel: ConversationChannel;
  /** Clicking an @mention pill inside a private note -- opens the
   * conversation action menu anchored at the click point (see
   * MessageThread's own handler). Optional: a bubble with no mentions, or
   * a surface that doesn't offer the menu, simply renders inert pills. */
  onMentionClick?: (event: React.MouseEvent, mention: ParsedMention) => void;
  /** Message Context Menu (gap-audit) -- "Copy link to the message"'s
   * other half: true for the ~2s after a `?messageId=` link lands on this
   * message (see MessageThread's own scroll-to-message effect), which
   * flashes the bubble so the agent can actually find it in a long
   * thread rather than just silently scrolling near it. */
  isHighlighted?: boolean;
  /** Reply-quote preview (see ConversationMessage#inReplyToId's own
   * comment) -- the message this one is replying to, already resolved by
   * MessageThread from its own `conversation.messages` (a plain id prop
   * would mean every bubble re-running its own find() on every render).
   * undefined for a message that isn't a reply, or whose original message
   * isn't in the currently-loaded thread (e.g. paginated away) -- either
   * way the quote box just doesn't render, same as Floatchat-web-app's
   * Base.vue falling back to its own "message not found" string, except
   * this cuts the extra fetch-the-missing-message round trip since a
   * reply's target is realistically always nearby in the same thread. */
  repliedToMessage?: ConversationMessage;
  /** Clicking the quote box scrolls to and briefly highlights
   * `repliedToMessage` -- reuses MessageThread's own `?messageId=`
   * scroll-to-message effect (the "Copy link to the message" mechanism)
   * rather than a second, parallel scrollIntoView implementation. */
  onJumpToMessage?: (messageId: string) => void;
  /** Message Context Menu (gap-audit: Floatchat-web-app's own
   * MessageContextMenu.vue/Message.vue) -- conversationId is needed for
   * the Delete/Translate calls (both are conversation-scoped routes) and
   * for building the "Copy link to the message" URL; the four callbacks
   * below are MessageThread's own handleReplyToMessage/deleteMessage/
   * translateMessage/addCannedResponse (ultimately backed by real
   * inbox-api endpoints for delete/translate -- see
   * hooks/messenger/use-conversation-list.ts -- except
   * onAddCannedResponse, which stays session-local, same as this
   * composer's other canned responses -- see CANNED_RESPONSES' own
   * comment). Kept as plain optional callback props, same convention as
   * onStatusChange on MessageThreadProps above, so this component
   * doesn't need to import inbox-api's own request/response types just
   * to call them. */
  conversationId: string;
  onReplyTo?: (message: ConversationMessage) => void;
  onDelete?: (conversationId: string, messageId: string) => Promise<any>;
  onTranslate?: (conversationId: string, messageId: string, targetLanguage: string) => Promise<any>;
  onAddCannedResponse?: (entry: { label: string; text: string }) => void;
}) => {
  // Hooks declared unconditionally, before the system/note/message
  // early-returns below -- all three branches are the SAME component
  // instance (React keys off the call site, not which `if` fired), so
  // these have to run every render regardless of `message.kind` even
  // though only the note/message branches actually render what they
  // back (a system event gets no context menu at all, same as
  // Floatchat-web-app's own `isBubble` check).
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCannedDialogOpen, setIsCannedDialogOpen] = useState(false);
  const [cannedLabel, setCannedLabel] = useState('');
  const [translation, setTranslation] = useState<{ lang: string; text: string } | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  // Poll bubble (contentType 'input_poll', see handlePollSend) -- local-
  // only selection, since there's no real vote-casting endpoint this mock
  // workspace sends it to. Single-select clears any prior pick; multiple-
  // choice toggles each option independently.
  const [selectedPollOptionIds, setSelectedPollOptionIds] = useState<string[]>([]);

  const isEmailUpdating = useMemo(() => {
    const submittedEmail = message.contentAttributes?.submitted_email;
    if (!submittedEmail) return false;
    if (!contactName) return true;

    const derived = getDerivedName(submittedEmail).replace(/[\s]/g, '').toLowerCase();
    const current = contactName.replace(/[\s]/g, '').toLowerCase();

    return derived !== current;
  }, [message.contentAttributes?.submitted_email, contactName]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.text);
      handleAlert({ type: 'success', text: 'Copied to clipboard successfully' });
    } catch {
      handleAlert({ type: 'error', text: 'Could not copy -- your browser blocked clipboard access.' });
    }
  };

  // Deep-links back into this same conversation (?chatId=...) plus a
  // messageId -- see MessageThread's own scroll-to-message effect below,
  // which is what actually makes an opened link land on and briefly
  // highlight this exact message rather than just the conversation.
  const handleCopyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('chatId', conversationId);
    url.searchParams.set('messageId', message.id);
    try {
      await navigator.clipboard.writeText(url.toString());
      handleAlert({ type: 'success', text: 'Message URL copied to the clipboard' });
    } catch {
      handleAlert({ type: 'error', text: 'Could not copy -- your browser blocked clipboard access.' });
    }
  };

  // A translation already cached on the message itself (inbox-api
  // persists it under content_attributes.translations -- see
  // ConversationMessage#translations' own comment) is shown instantly,
  // with no round trip; only a language that isn't cached yet actually
  // calls onTranslate.
  const handleTranslate = async (lang: string) => {
    const cached = message.translations?.[lang];
    if (cached) {
      setTranslation({ lang, text: cached });
      return;
    }
    if (!onTranslate) return;
    setIsTranslating(true);
    try {
      const res = await onTranslate(conversationId, message.id, lang);
      const text = res?.data?.data?.translated_content;
      if (!text) throw new Error('empty translation');
      setTranslation({ lang, text });
    } catch (error: any) {
      handleAlert({
        type: 'error',
        text:
          error?.response?.data?.error?.message ||
          'Could not translate this message. Please try again.',
      });
    } finally {
      setIsTranslating(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    setIsDeleting(true);
    try {
      await onDelete(conversationId, message.id);
      handleAlert({ type: 'success', text: 'Message deleted successfully' });
      setIsDeleteConfirmOpen(false);
    } catch {
      handleAlert({ type: 'error', text: "Couldn't delete message! Try again" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddCannedResponse = () => {
    const label = cannedLabel.trim();
    if (!label || !message.text) return;
    onAddCannedResponse?.({ label, text: message.text });
    handleAlert({ type: 'success', text: 'Added to canned responses' });
    setIsCannedDialogOpen(false);
    setCannedLabel('');
  };


  const hasText = !!message.text;
  const hasAttachments = !!(message.attachments && message.attachments.length > 0);
  const isOutgoingMessage = message.kind === 'message' && message.direction === 'outbound';
  const isFailed = message.status === 'failed';
  const isDeleted = !!message.deleted;

  const { data: isTranslationConfigured = false } = useQuery({
    queryKey: ['inbox-api', 'translation-status'],
    queryFn: getInboxApiTranslationStatus,
    select: (res) => Boolean(res?.data?.data?.configured),
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });

  // Mirrors Floatchat-web-app's Message.vue#contextMenuEnabledOptions --
  // same fields, same conditions, ported 1:1 (a private note gets no
  // Reply/canned-response entry; a failed send loses everything except
  // Copy; an already-deleted message loses Translate/canned-response/
  // Delete but keeps Copy/Copy-link since there's still a "This message
  // was deleted" string worth copying/linking to).
  const menuOptions = {
    replyTo: message.kind !== 'note' && !isFailed,
    copy: hasText,
    translate: isTranslationConfigured && hasText && !isFailed && !isDeleted,
    copyLink: !isFailed,
    cannedResponse: isOutgoingMessage && hasText && !isDeleted,
    delete: (hasText || hasAttachments) && !isFailed && !isDeleted,
  };
  const hasAnyMenuOption = Object.values(menuOptions).some(Boolean);

  const actionsMenu = hasAnyMenuOption && (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          title="More actions"
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-gray-400 outline-none hover:bg-gray-100 hover:text-gray-600 dark:text-gray-500 dark:hover:bg-gray-800 dark:hover:text-gray-300"
        >
          <MoreVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          {menuOptions.replyTo && (
            <DropdownMenuItem className="gap-2.5" onClick={() => onReplyTo?.(message)}>
              <Reply className="size-4 text-gray-500 dark:text-gray-400" />
              Reply to this message
            </DropdownMenuItem>
          )}
          {menuOptions.copy && (
            <DropdownMenuItem className="gap-2.5" onClick={handleCopy}>
              <Copy className="size-4 text-gray-500 dark:text-gray-400" />
              Copy
            </DropdownMenuItem>
          )}
          {menuOptions.translate && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2.5">
                <Languages className="size-4 text-gray-500 dark:text-gray-400" />
                {isTranslating ? 'Translating…' : 'Translate'}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44">
                {TRANSLATE_LANGUAGES.map((lang) => (
                  <DropdownMenuItem key={lang.code} onClick={() => handleTranslate(lang.code)}>
                    {lang.label}
                  </DropdownMenuItem>
                ))}
                {translation && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setTranslation(null)}>Show original</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {(menuOptions.copyLink || menuOptions.cannedResponse) && <DropdownMenuSeparator />}
          {menuOptions.copyLink && (
            <DropdownMenuItem className="gap-2.5" onClick={handleCopyLink}>
              <Link2 className="size-4 text-gray-500 dark:text-gray-400" />
              Copy link to the message
            </DropdownMenuItem>
          )}
          {menuOptions.cannedResponse && (
            <DropdownMenuItem className="gap-2.5" onClick={() => setIsCannedDialogOpen(true)}>
              <MessageSquarePlus className="size-4 text-gray-500 dark:text-gray-400" />
              Add to canned responses
            </DropdownMenuItem>
          )}
          {menuOptions.delete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                className="gap-2.5"
                onClick={() => setIsDeleteConfirmOpen(true)}
              >
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertConfirm
        open={isDeleteConfirmOpen}
        setOpen={setIsDeleteConfirmOpen}
        headerText="Are you sure you want to delete this message?"
        descriptionTextComp={
          <div className="text-sm text-gray-600 dark:text-muted-foreground">You cannot undo this action</div>
        }
        confirmBtnText="Delete"
        closeBtnText="Cancel"
        apiLoading={isDeleting}
        onConfirm={handleDelete}
      />

      <Dialog
        open={isCannedDialogOpen}
        onOpenChange={(open) => {
          setIsCannedDialogOpen(open);
          if (!open) setCannedLabel('');
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to canned responses</DialogTitle>
            <DialogDescription>
              Give this response a short label so it's easy to find later -- start a reply with "/" to
              use it.
            </DialogDescription>
          </DialogHeader>
          <input
            type="text"
            autoFocus
            value={cannedLabel}
            onChange={(e) => setCannedLabel(e.target.value)}
            placeholder="e.g. Refund policy"
            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800"
          />
          <p className="max-h-24 overflow-y-auto rounded-md bg-gray-50 px-3 py-2 text-xs whitespace-pre-wrap text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            {message.text}
          </p>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setIsCannedDialogOpen(false)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!cannedLabel.trim()}
              onClick={handleAddCannedResponse}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
            >
              Add
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  // Reserves a fixed-width slot for the actions trigger at all times
  // (invisible, not display:none) so hovering never shifts the bubble --
  // same `invisible group-hover:visible` approach Floatchat-web-app's own
  // MessageContextMenu button uses (`invisible group-hover/context-menu:visible`).
  const actionsSlot = hasAnyMenuOption ? (
    <div className="invisible flex items-center self-center group-hover:visible">{actionsMenu}</div>
  ) : (
    <div className="w-7 shrink-0" />
  );

  if (message.kind === 'system') {
    return (
      <div className="flex justify-center px-4">
        {/* Was `rounded-full` -- a true capsule shape, fine for the short
         * "Yesterday"/"Today" date dividers above but not for these status-
         * change messages ("Conversation marked as pending by ..."), which
         * run long enough to wrap onto a second line. A capsule's top/
         * bottom corners are each half its height, so once the pill grows
         * to two lines tall the corners balloon into an oversized, broken-
         * looking stadium. `rounded-2xl` + a max-width + centered text
         * wraps cleanly at any length instead. */}
        <span className="max-w-[85%] rounded-2xl bg-gray-100 px-3 py-1 text-center text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400">
          {message.text}
        </span>
      </div>
    );
  }

  if (message.kind === 'note') {
    return (
      <div id={`message-${message.id}`} className="group flex items-end justify-end gap-1">
        {actionsSlot}
        <div
          className={cn(
            'max-w-[75%] rounded-2xl rounded-br-sm border border-amber-200 bg-amber-50 px-4 py-3 transition-colors dark:border-amber-900/50 dark:bg-amber-950/30',
            isHighlighted && 'ring-2 ring-primary ring-offset-2 dark:ring-offset-gray-900',
          )}
        >
          {message.text && (
            <p className="text-sm whitespace-pre-wrap break-words text-amber-900 dark:text-amber-200">
              {/* Private notes are the ONLY place mentions can exist
                  (MentionService ignores anything that isn't
                  `message.private?`), so this branch is precisely where the
                  stored `[@Name](mention://user/<uuid>/<Name>)` token has to
                  be rendered back into a pill -- rendering message.text raw
                  here showed the agent the literal markup. */}
              {renderMessageBody(message.text, onMentionClick)}
            </p>
          )}
          {message.attachments?.length ? <MessageAttachments attachments={message.attachments} /> : null}
          <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px] text-amber-700/70 dark:text-amber-400/70">
            <Lock className="size-3" />
            {moment(message.timestamp).format('MMM D, h:mm A')}
          </div>
        </div>
      </div>
    );
  }

  const isOutbound = message.direction === 'outbound';
  const bubbleText = translation ? translation.text : message.text;

  // Reply-quote preview -- same fallback order as Floatchat-web-app's
  // Base.vue#replyToPreview (real content, then an attachment-type
  // placeholder, then a "not found" string), collapsed to plain text
  // since this bubble isn't rendering the quote through the Markdown
  // formatter the way Base.vue's does.
  const repliedToPreviewText = repliedToMessage
    ? repliedToMessage.deleted
      ? repliedToMessage.text
      : repliedToMessage.text ||
      (repliedToMessage.attachments?.length ? '📎 Attachment' : '')
    : message.inReplyToId
      ? 'Original message not found'
      : '';
  // Quote-box author label -- same sender-name fallback message.authorName
  // itself already uses elsewhere in this file ("Sent by: ..." tooltip),
  // just resolved for the QUOTED message rather than this one.
  const repliedToAuthor = repliedToMessage
    ? repliedToMessage.authorName ||
    (repliedToMessage.direction === 'outbound' ? currentAgentName : contactName)
    : undefined;

  return (
    <div id={`message-${message.id}`} className={cn('group flex items-end gap-1', isOutbound ? 'justify-end' : 'justify-start')}>
      {!isOutbound && (
        <CustomAvatar
          name={contactName}
          size="28"
          showPresence={false}
          textClass="text-[11px] leading-none"
        />
      )}
      {isOutbound && actionsSlot}
      <div
        className={cn(
          'max-w-[70%] rounded-2xl px-4 py-2.5 text-sm transition-colors',
          isDeleted && 'italic opacity-60',
          isOutbound
            ? 'rounded-br-sm bg-primary/10 text-gray-900 dark:text-gray-100'
            : 'rounded-bl-sm bg-gray-100 text-gray-900 dark:bg-gray-800 dark:text-gray-100',
          isHighlighted && 'ring-2 ring-primary ring-offset-2 dark:ring-offset-gray-900',
        )}
      >
        {message.inReplyToId && repliedToPreviewText && (
          <button
            type="button"
            onClick={() => onJumpToMessage?.(message.inReplyToId!)}
            className={cn(
              'mb-2 flex w-full flex-col gap-0.5 rounded-md border-l-[3px] bg-white/85 px-2.5 py-1.5 text-left transition-colors hover:bg-white dark:bg-black/25 dark:hover:bg-black/40',
              isOutbound ? 'border-primary' : 'border-gray-400 dark:border-gray-500',
            )}
          >
            <p className="truncate text-xs font-semibold text-primary">
              {repliedToAuthor || 'Original message'}
            </p>
            <p className="truncate text-xs text-gray-500 dark:text-gray-400">{repliedToPreviewText}</p>
          </button>
        )}
        {message.attachments?.length ? <MessageAttachments attachments={message.attachments} /> : null}
        {channel === 'email' ? (
          <EmailMessageContent message={message} />
        ) : message.contentType === 'input_csat' ? (
          <div className="flex flex-col gap-2 p-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-sm w-full">
            <div className="font-medium text-sm text-gray-900 dark:text-gray-100">
              {bubbleText || 'How would you rate this conversation?'}
            </div>
            {message.csatResponse ? null : (
              <div className="text-xs text-gray-500 italic mt-1">
                Waiting for customer response...
              </div>
            )}
          </div>
        ) : message.contentType === 'input_poll' ? (
          <div className="flex w-full flex-col gap-2 rounded-lg border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
              📊 {bubbleText}
            </div>
            <div className="flex flex-col gap-1.5">
              {(message.contentAttributes?.options ?? []).map((option: { id: string; text: string }) => {
                const isSelected = selectedPollOptionIds.includes(option.id);
                const isMultiple = Boolean(message.contentAttributes?.is_multiple_choice);
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() =>
                      setSelectedPollOptionIds((prev) =>
                        isMultiple
                          ? prev.includes(option.id)
                            ? prev.filter((id) => id !== option.id)
                            : [...prev, option.id]
                          : prev.includes(option.id)
                            ? []
                            : [option.id],
                      )
                    }
                    className={cn(
                      'flex items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors',
                      isSelected
                        ? 'border-primary bg-primary/10 text-gray-900 dark:text-gray-100'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-900',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-4 shrink-0 items-center justify-center border text-white',
                        isMultiple ? 'rounded' : 'rounded-full',
                        isSelected ? 'border-primary bg-primary' : 'border-gray-300 dark:border-gray-600',
                      )}
                    >
                      {isSelected && <Check className="size-3" />}
                    </span>
                    {option.text}
                  </button>
                );
              })}
            </div>
            {message.contentAttributes?.is_multiple_choice && (
              <p className="text-[11px] text-gray-400 dark:text-gray-500">Multiple answers allowed</p>
            )}
          </div>
        ) : message.contentType === 'input_email' ? (
          <div className="flex flex-col gap-2 p-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-sm w-full">
            <div className="font-medium text-[0.95em] text-gray-900 dark:text-gray-100">
              {bubbleText || 'Please provide your email address:'}
            </div>
            {message.contentAttributes?.submitted_email ? (
              <div className={cn("bg-gray-50 text-gray-900 p-2 rounded-md break-words shadow-sm border dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 flex items-center justify-between gap-2", isEmailUpdating ? "text-[0.75em]" : "text-[0.85em]")}>
                <span className="truncate">{message.contentAttributes.submitted_email}</span>
                {isEmailUpdating && (
                  <Loader2 className="size-3.5 animate-spin text-gray-400 shrink-0" />
                )}
              </div>
            ) : (
              <div className="text-[0.85em] text-gray-500 italic mt-1">
                Waiting for customer response...
              </div>
            )}
          </div>
        ) : (
          bubbleText && (
            <p className="whitespace-pre-wrap break-words">
              {renderMessageBody(bubbleText, onMentionClick)}
            </p>
          )
        )}
        {message.csatResponse && <CsatResponseBlock response={message.csatResponse} displayType={message.contentAttributes?.display_type} />}
        {translation && (
          <button
            type="button"
            onClick={() => setTranslation(null)}
            className="mt-1 text-[11px] font-medium text-primary hover:underline"
          >
            Show original
          </button>
        )}
        <div
          className={cn(
            'mt-1 flex items-center gap-1 text-[11px]',
            isOutbound
              ? 'justify-end text-gray-500 dark:text-gray-400'
              : 'text-gray-400 dark:text-gray-500',
          )}
        >
          {moment(message.timestamp).format('MMM D, h:mm A')}
          {isOutbound && !isFailed && <ReadReceipt status={message.status} />}
          {isOutbound && isFailed && (
            // "here on hovering failed to send, the reason should also be
            // displayed" -- message.failureReason is lib/messenger/
            // inbox-mappers.ts's mapMessage lifting additional_attributes.error
            // (written by e.g. TwilioSmsService#handle_response! on a
            // non-2xx provider response) out of the raw message. A failed
            // message whose channel service never recorded a reason still
            // shows the plain label, just without a tooltip -- there's
            // nothing to show on hover.
            <CustomTooltip
              text={message.failureReason || 'Failed to send'}
              side="top"
            >
              <span className="cursor-default text-red-500 dark:text-red-400">
                Failed to send
              </span>
            </CustomTooltip>
          )}
        </div>
      </div>
      {!isOutbound && actionsSlot}
      {isOutbound && (
        <CustomTooltip text={`Sent by: ${message.authorName || currentAgentName}`} side="top">
          {/* CustomAvatar doesn't forward refs/DOM props, so the tooltip
              trigger needs a plain element wrapper around it -- same
              pattern CustomTooltip's other call sites use (e.g.
              user-details.tsx) rather than handing CustomAvatar itself to
              `asChild`. */}
          <span className="inline-flex">
            <CustomAvatar
              // message.authorName is set server-side for every fetched
              // message (the human agent who sent it, or "Captain" for a
              // Captain-AI auto-reply -- see mapMessage()). currentAgentName
              // is only a fallback for a just-sent local/optimistic message
              // that hasn't round-tripped through the server mapping yet.
              name={message.authorName || currentAgentName}
              size="28"
              showPresence={false}
              textClass="text-[11px] leading-none"
            />
          </span>
        </CustomTooltip>
      )}
    </div>
  );
};

/** Icon button shared by the header's Search/overflow-menu entries and the
 * composer's row of small actions. Most uses are decorative (Search,
 * Expand, Attach/Record/Poll/Schedule — real behavior for those is out of
 * scope for this mock pass, same boundary the rest of the workspace
 * keeps), but it also takes an optional onClick for the ones that do
 * something: opening the AI Assistant panel (see onOpenAiAssist below and
 * ./ai-assistant-panel.tsx). Emoji, canned responses, and AI suggested
 * replies use a DropdownMenu trigger instead, styled the same way.
 * Conversation-management actions that DO have working mock behavior
 * (assignment, priority, labels, pin, delete, ...) live in the Contact
 * panel instead — see ./contact-panel.tsx and the header/panel split
 * called out below. */
const IconGhostButton = ({
  title,
  children,
  onClick,
}: {
  title: string;
  children: React.ReactNode;
  onClick?: () => void;
}) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
  >
    {children}
  </button>
);


// Mock text transforms for the "AI Writing" (Rewrite with AI) panel below
// -- deliberately simple, deterministic string operations standing in for
// a real rewriting service, since this workspace never calls one.
const mockPolish = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
};
const mockFormalize = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const withGreeting = trimmed.replace(/^(hey|hi|yo)\b[,!.]?\s*/i, 'Hello, ');
  const capitalized = withGreeting.charAt(0).toUpperCase() + withGreeting.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
};
const mockElaborate = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  return `${trimmed} I wanted to add a bit more context here so everything's clear and easy to follow.`;
};
const mockShorten = (text: string) => {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const firstSentence = trimmed.split(/(?<=[.!?])\s/)[0];
  if (firstSentence.length < trimmed.length) return firstSentence;
  return trimmed.length > 60 ? `${trimmed.slice(0, 57).trim()}...` : trimmed;
};

// "Help me write" (the free-text instruction box below) has to read the
// CURRENT DRAFT and apply the typed instruction to it -- not invent an
// unrelated sentence. This keyword-matches the instruction onto the same
// mock transforms above, so e.g. "make it formal" on an existing draft
// actually formalizes that draft instead of ignoring it.
const mockCustomRewrite = (text: string, instruction: string) => {
  const trimmed = text.trim();
  const goal = instruction.trim();
  if (!trimmed) return `Sure — here's a message about ${goal}.`;
  const lower = goal.toLowerCase();
  if (/formal|professional/.test(lower)) return mockFormalize(trimmed);
  if (/polish|grammar|fix|correct/.test(lower)) return mockPolish(trimmed);
  if (/short|concise|brief/.test(lower)) return mockShorten(trimmed);
  if (/elaborate|expand|longer|detail/.test(lower)) return mockElaborate(trimmed);
  if (/friendly|casual|warm|nice/.test(lower)) return `${mockPolish(trimmed)} Thanks so much!`;
  if (/blunt|direct|rude/.test(lower)) return mockShorten(trimmed);
  return `${mockPolish(trimmed)} (Updated to ${goal}.)`;
};

/** The composer's "Rewrite with AI" (Wand) button panel -- operates on the
 * current draft, unlike Suggested Replies below which proposes whole new
 * replies. Each transform is a mock stand-in (see above); "Help me write"
 * switches the same panel into a small instruction form instead of a real
 * generative call. */
const AI_WRITING_ACTIONS = [
  {
    id: 'polish',
    label: 'Polish',
    description: 'Fix the grammar and wording',
    icon: Wand2,
    transform: mockPolish,
  },
  {
    id: 'formalize',
    label: 'Formalize',
    description: 'Rewrite in a professional tone',
    icon: Building2,
    transform: mockFormalize,
  },
  {
    id: 'elaborate',
    label: 'Elaborate',
    description: 'Expand a short note',
    icon: Expand,
    transform: mockElaborate,
  },
  {
    id: 'shorten',
    label: 'Shorten',
    description: 'Cut it down, keep the point',
    icon: Shrink,
    transform: mockShorten,
  },
] as const;

/** Keyword-matched reply pools for the composer's "Suggest a reply" (Reply)
 * button panel -- a stand-in for a real context-aware suggestion service.
 * buildContextualReplies below scans the most recent messages in THIS
 * conversation for these patterns, so the suggestions actually reflect
 * what's being discussed instead of coming from one generic random pool.
 * The full AI Assistant chat (Quick Actions + freeform Q&A) is a separate
 * panel, see onOpenAiAssist above and ./ai-assistant-panel.tsx. */
const REPLY_KEYWORD_RULES: { pattern: RegExp; replies: string[] }[] = [
  { pattern: /\btest(ing)?\b/i, replies: ["Let's continue the test.", 'How did the test go?'] },
  { pattern: /\bthere\?/i, replies: ['Still there?', "I'm here, go ahead."] },
  {
    pattern: /\bready\b/i,
    replies: ["Let me know when you're ready.", "I'm ready when you are."],
  },
  { pattern: /\bhelp\b/i, replies: ['How can I help?', 'Happy to help with that.'] },
  { pattern: /\bmessages?\b/i, replies: ['Can you see my messages?', 'Got your message.'] },
  {
    pattern: /\binvoice|payment|bill(ing)?\b/i,
    replies: ["I'll send the invoice shortly.", 'Let me check on that payment.'],
  },
  {
    pattern: /\bissue|problem|bug\b/i,
    replies: ["Let's get that sorted.", 'Can you share more details on the issue?'],
  },
  {
    pattern: /\btemplate|demo\b/i,
    replies: ["The template's ready to go.", "Let's get that demo live."],
  },
];
const GENERIC_REPLY_FALLBACKS = [
  'Got it, thanks!',
  'Sounds good to me.',
  "I'll follow up shortly.",
  'Thanks for your patience!',
  'Let me check on that.',
  "Sure, I'll take a look right away.",
  'Appreciate your patience!',
  "I'll confirm and follow up soon.",
];

const buildContextualReplies = (messages: ConversationMessage[], count = 6) => {
  const recentText = messages
    .slice(-4)
    .map((m) => m.text || '')
    .join(' ');
  const matched = REPLY_KEYWORD_RULES.filter((rule) => rule.pattern.test(recentText)).flatMap(
    (rule) => rule.replies,
  );
  const pool = Array.from(new Set([...matched, ...GENERIC_REPLY_FALLBACKS]));
  return [...pool].sort(() => Math.random() - 0.5).slice(0, count);
};

/**
 * Message thread + composer half of the Conversation Workspace (the
 * Contact panel is the other half — see ./contact-panel.tsx). The header
 * is intentionally minimal: only what's useful while actively handling the
 * conversation (Start Call and a small overflow menu) stays here —
 * conversation-management actions (assignment, priority, labels, pin, add
 * note, move to folder, delete, history, macros) live in the Contact panel
 * instead. Mock data only, session-local: Start Call's menu, sending a
 * reply/note, and the composer's Emoji/AI suggested reply/Canned
 * response/AI Assistant buttons all do something real against local state
 * (the AI Assistant panel opens ./ai-assistant-panel.tsx, a mock stand-in
 * for the real src/pages/messenger/content/ai-assist component that never
 * opens a real socket or hits real endpoints); Resolve (real PATCH
 * .../status, via onStatusChange) and the overflow menu's Block/Unblock
 * Contact (real contact-api tag update -- now a genuine toggle off the
 * contact's own current tag, matching the reference product's Chatwoot
 * MoreActions.vue, which flips the same way off `currentChat.muted`) are
 * also real. Search and Send Transcript, both present in the reference
 * header, were dropped outright rather than left decorative: there's no
 * conversation-search endpoint anywhere on inbox-api, and no mailer of any
 * kind in this stack at all (grepped every mcm-repos service for
 * ActionMailer/transcript routes -- none exist), so neither could be wired
 * to anything real. Same "don't fake it" call as Macros in the Contact
 * panel. The composer's Poll/Schedule/Expand buttons stay decorative.
 */
const MessageThread = ({
  conversation,
  teams,
  onSendMessage,
  onSendReply,
  isSendingReply,
  composerTab,
  onComposerTabChange,
  onOpenAiAssist,
  onBackToList,
  onStatusChange,
  onDeleteMessage,
  onTranslateMessage,
  onTypingStatusChange,
  onDeleteConversation,
  onAssigneeChange,
}: MessageThreadProps) => {
  const { user: currentUser } = useUser();
  const { users: directoryUsers = [] } = useUsersDirectory();
  const currentAgentName =
    agentDisplayName(currentUser?.uuid, directoryUsers) ||
    currentUser?.user_info?.email ||
    currentUser?.email ||
    '';

  // Message Context Menu (gap-audit) -- "Reply to this message" sets
  // this, a quoted preview renders above the composer (below), and
  // handleSend folds it into the real send payload as
  // in_reply_to_message_id -- see onSendReply's own doc comment above.
  const [replyingTo, setReplyingTo] = useState<ConversationMessage | null>(null);

  const { data: cannedResponsesData } = useQuery({
    queryKey: ['canned_responses'],
    queryFn: () => listCannedResponses().then((res) => res.data.data),
    staleTime: 30_000,
  });
  const cannedResponses = (cannedResponsesData ?? []).map((r: any) => ({
    id: String(r.id),
    label: r.short_code ?? r.shortCode ?? '',
    text: r.content ?? '',
  }));

  // Message Context Menu (gap-audit) -- "Copy link to the message" builds
  // a URL with both ?chatId= (already how a conversation itself deep-
  // links, see src/pages/messenger/index.tsx) and &messageId=; this is
  // the other half, scrolling to and briefly highlighting that message
  // once it's actually on screen, then clearing the param so a refresh
  // doesn't keep re-triggering it.
  const [searchParams, setSearchParams] = useSearchParams();
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  useEffect(() => {
    const targetId = searchParams.get('messageId');
    if (!targetId) return;
    const target = document.getElementById(`message-${targetId}`);
    if (!target) return;

    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMessageId(targetId);
    const next = new URLSearchParams(searchParams);
    next.delete('messageId');
    setSearchParams(next, { replace: true });
    const timeout = window.setTimeout(() => setHighlightedMessageId(null), 2000);
    return () => window.clearTimeout(timeout);
    // Only re-run when the param itself (or the message list it targets)
    // actually changes -- searchParams/setSearchParams are new objects
    // every render otherwise.
  }, [searchParams.get('messageId'), conversation.messages.length]);

  // Reply-quote preview -- clicking a bubble's quote box reuses the exact
  // scroll-to-message mechanism above (setting ?messageId= is all the
  // effect needs) rather than a second scrollIntoView implementation.
  const handleJumpToMessage = useCallback((messageId: string) => {
    // Scroll + highlight directly. Going through ?messageId= alone was
    // unreliable: the URL round-trip re-rendered the whole messenger page,
    // and the target lookup could miss, leaving the click a silent no-op.
    const target = document.getElementById(`message-${messageId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMessageId(messageId);
    window.setTimeout(() => setHighlightedMessageId((cur) => (cur === messageId ? null : cur)), 2000);
  }, []);

  // Reply-quote preview -- id -> message lookup so each MessageBubble can
  // resolve what it's replying to without its own O(n) find() per render;
  // only messages already loaded in this thread resolve (see
  // ConversationMessage#inReplyToId's own comment on the paginated-away
  // case).
  const messagesById = useMemo(() => {
    const map = new Map<string, ConversationMessage>();
    conversation.messages.forEach((message) => map.set(message.id, message));
    return map;
  }, [conversation.messages]);

  // The composer's real content lives in Slate's own JSON shape (same as
  // chat/index.tsx's `message` state); `draft` below is a derived plain-text
  // view of it for the AI transforms, canned-response matching, and the
  // send-disabled check -- none of which need to know Slate exists.
  const [editorValue, setEditorValue] = useState<any>(() => createDefaultEditorValue());
  const draft = getMessagePreviewText(editorValue);
  // Stable reference so TextEditor's useEffect (which depends on initialValue)
  // doesn't re-run on every keystroke and cause the Slate DOM-node error.
  const stableInitialEditorValue = useRef(createDefaultEditorValue()).current;
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerEditorRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // @mention action menu -- clicking a mention pill in a private note opens
  // the conversation action menu anchored at the click point (mentions
  // spec, "Interactive Mentions"). Stores the viewport coordinates from the
  // click event plus which mention was clicked, so the menu can name the
  // agent it's acting on; null when closed.
  const [mentionMenu, setMentionMenu] = useState<
    { x: number; y: number; mention: ParsedMention } | null
  >(null);

  const handleMentionClick = useCallback((event: React.MouseEvent, mention: ParsedMention) => {
    setMentionMenu({ x: event.clientX, y: event.clientY, mention });
  }, []);

  // Dismiss on any outside click, scroll, or Escape -- a position: fixed
  // menu pinned to stale coordinates would otherwise float over unrelated
  // content once the thread scrolls underneath it.
  useEffect(() => {
    if (!mentionMenu) return;
    const close = () => setMentionMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    // `capture` so this still fires for clicks inside subtrees that stop
    // propagation on their own.
    window.addEventListener('click', close, { capture: true });
    window.addEventListener('scroll', close, { capture: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close, { capture: true });
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mentionMenu]);

  // Typing indicator -- mirrors the debounce shape chat/index.tsx's own
  // composer already uses (isTypingRef + typingTimeoutRef + a short idle
  // timeout), just pointed at onTypingStatusChange (inbox-api's
  // toggle_typing_status) instead of that composer's team-chat socket
  // emit. `typingList` (read-side) comes straight from the same
  // useSocketEvents() context chat/index.tsx reads it from -- see
  // EventPublisher#conversation_typing's comment on the backend for why
  // that store already updates for this conversation with zero socket-
  // plumbing changes on this side.
  const { typingList, contactTypingList } = useSocketEvents();
  const isTypingRef = useRef(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (isTypingRef.current === isTyping) return;
      isTypingRef.current = isTyping;
      onTypingStatusChange?.(isTyping);
    },
    [onTypingStatusChange],
  );
  // Stop typing (and tell the backend) the moment this conversation is
  // left, closed, or swapped for another one -- ConversationWorkspace
  // above remounts this component with a fresh `key` per conversation id
  // (see ../conversation-workspace/index.tsx), so this cleanup fires on
  // every conversation switch, not just on navigating away entirely.
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (isTypingRef.current) {
        isTypingRef.current = false;
        onTypingStatusChange?.(false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  // Private notes are internal and must never make the contact (or another
  // participant) see an agent-typing signal. Clear an already-active reply
  // indicator as soon as the composer switches to Private Note.
  useEffect(() => {
    if (composerTab !== 'note') return;
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    emitTyping(false);
  }, [composerTab, emitTyping]);
  // Who else is typing in *this* conversation right now -- typingList is
  // keyed by conversation id and holds every typing agent's uuid
  // company-wide (see EventPublisher#conversation_typing), so this both
  // filters to the open conversation and drops the current agent's own
  // uuid (their own keystrokes shouldn't echo back as "You are typing").
  // Name resolution matches ./contact-panel.tsx's own agentOptions lookup
  // (same useUsersDirectory() list, same first/last fallback to the raw
  // uuid) rather than a second directory-lookup helper.
  const typingIndicatorText = useMemo(() => {
    const typingUuids: string[] = Array.isArray(typingList?.[String(conversation.id)])
      ? typingList[String(conversation.id)]
      : [];
    const otherTypingUuids = typingUuids.filter((uuid) => uuid !== currentUser?.uuid);
    if (!otherTypingUuids.length) return '';

    const names = otherTypingUuids.map((uuid) => {
      const match = directoryUsers.find((u: any) => u?.uuid === uuid);
      return match
        ? `${match.first_name || ''} ${match.last_name || ''}`.trim() || match.uuid
        : 'Someone';
    });
    if (names.length === 1) return `${names[0]} is typing...`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
    return `${names[0]} and ${names.length - 1} others are typing...`;
  }, [typingList, conversation.id, currentUser?.uuid, directoryUsers]);

  // Typing indicator, contact -> agent direction -- see
  // EventPublisher#contact_typing's comment on the backend and
  // socket-events-context.tsx's `contact-typing` listener. Separate store
  // from typingList above (that one's agent <-> agent, this one's the
  // conversation's own contact), so it's just a boolean per conversation
  // id, not a name-resolution list.
  const isContactTyping = Boolean(contactTypingList?.[String(conversation.id)]);

  // Attach mock -- files never actually upload anywhere, they just produce
  // a local chip the agent can remove before sending. Recording, though,
  // uses the real AudioRecorder component (see chat/audio-recorder.tsx) --
  // actual mic access, actual audio file -- it just never gets uploaded.
  // Phase 3 (media-messages-handling-plan.md) — `file` is the real
  // browser File (from the Attach input) or the real recorded audio File
  // (from AudioRecorder's onSend) — previously discarded here, keeping
  // only a decorative filename chip. handleSend below passes these
  // through to the real upload path.
  const [attachments, setAttachments] = useState<
    { id: string; name: string; kind: 'file' | 'voice'; file: File }[]
  >([]);
  const [isRecording, setIsRecording] = useState(false);

  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [isBlockConfirmOpen, setIsBlockConfirmOpen] = useState(false);
  // "More actions" > Delete Conversation -- admin-only (Chatwoot: Policy
  // :permissions="['administrator']" on ContactDeleteSection.vue /
  // ConversationItem.vue's own delete entry; this app's own IS_ADMIN
  // check, see use-recording-access.ts for the established pattern).
  const { IS_ADMIN } = useCompanyFeatures();
  const [isDeleteConversationConfirmOpen, setIsDeleteConversationConfirmOpen] = useState(false);
  const [isDeletingConversation, setIsDeletingConversation] = useState(false);
  const handleDeleteConversation = async () => {
    if (!onDeleteConversation) return;
    setIsDeletingConversation(true);
    try {
      await onDeleteConversation(conversation.id);
      setIsDeleteConversationConfirmOpen(false);
      handleAlert({ type: 'success', text: 'Conversation deleted.' });
    } catch (error: any) {
      handleAlert({
        type: 'error',
        text: error?.response?.data?.error?.message || 'Could not delete this conversation. Try again.',
      });
    } finally {
      setIsDeletingConversation(false);
    }
  };
  // Custom-time snooze -- the one Snooze submenu entry that isn't a fixed
  // preset (see lib/messenger/snooze-options.ts). A plain <input
  // type="datetime-local"> rather than porting Chatwoot's free-text NLP
  // date parser (CustomSnoozeModal.vue's real UI), which has no
  // equivalent here.
  const [isCustomSnoozeOpen, setIsCustomSnoozeOpen] = useState(false);
  const [customSnoozeValue, setCustomSnoozeValue] = useState('');
  const queryClient = useQueryClient();
  const contactTagMutation = useMutation({
    mutationFn: updateContactTag,
    onSuccess: (_data, variables) => {
      setIsBlockConfirmOpen(false);
      handleAlert({
        type: 'success',
        text:
          variables.tag === 'BLOCK'
            ? `${conversation.contact.name} is blocked.`
            : `${conversation.contact.name} is unblocked.`,
      });
      // Same invalidation the Directory > Blocked page's own mutation does
      // (see pages/directory/blocked.tsx) -- every contact list in the app
      // shares this query key prefix.
      queryClient.invalidateQueries({ queryKey: ['getContactList'] });
      // use-conversation-list.ts fetches each conversation's contact under
      // ['contact-detail', uuid] (5min staleTime) and that's what
      // isContactBlocked below reads via conversation.contact.tag -- without
      // this the menu item silently keeps showing "Block Contact" (or
      // "Unblock Contact") until that query happens to refetch on its own.
      variables.contact_uuid.forEach((uuid) => {
        queryClient.invalidateQueries({ queryKey: ['contact-detail', uuid] });
      });
    },
    onError: (error: any) =>
      handleAlert({
        type: 'error',
        text: error?.response?.data?.error?.message || 'Could not update this contact. Try again.',
      }),
  });
  // Real contact-api uuids are Mongo ObjectIds; the `conv-<id>` fallback (see
  // lib/messenger/inbox-mappers.ts#mapConversation) means contact-api never
  // resolved a real contact record for this conversation, so there's no
  // contact_uuid to actually send a tag update for. inbox-api can also fall
  // back to storing the raw phone number as contact_uuid when its own
  // contact-api lookup fails -- that's not a `conv-` id either, but it's
  // still not a valid ObjectId, so guard against that too instead of only
  // checking the `conv-` prefix.
  const canBlockContact = /^[0-9a-fA-F]{24}$/.test(conversation.contact.id);
  // Reference (Chatwoot MoreActions.vue): the overflow menu's block entry
  // toggles label based on the contact's current state ("Block Contact" /
  // "Unblock Contact"). Chatwoot itself does that off a conversation-level
  // `muted` flag; this app already has its own real, app-wide block
  // mechanism (the contact's single `tag` field -- see
  // lib/contact-blocking.ts, and Directory > Blocked, which lists exactly
  // the contacts tagged 'BLOCK'), so the toggle here reads that instead of
  // introducing a second, redundant, conversation-scoped mute concept.
  const isContactBlocked = conversation.contact.tag === 'BLOCK';

  // Reference (Chatwoot ResolveAction.vue): the primary button performs
  // whichever transition is the contextual next step -- Resolve when
  // open, Reopen when resolved, Open when pending/snoozed -- rather than
  // this app's previous flat "pick any of the 4 statuses" menu. The
  // quick-action menu (Snooze / Mark as Pending) is only offered when the
  // conversation isn't already pending or snoozed (showAdditionalActions
  // there); ported exactly, including that resolved conversations still
  // get the quick-action menu (you can snooze or re-pend straight from
  // resolved, without reopening first).
  const primaryStatusAction: { label: string; status: ConversationStatus } =
    conversation.status === 'resolved'
      ? { label: 'Reopen', status: 'open' }
      : conversation.status === 'pending' || conversation.status === 'snoozed'
        ? { label: 'Open', status: 'open' }
        : { label: 'Resolve', status: 'resolved' };
  const showStatusQuickActions = conversation.status !== 'pending' && conversation.status !== 'snoozed';

  const handleCustomSnoozeSubmit = () => {
    if (!customSnoozeValue) return;
    const until = new Date(customSnoozeValue);
    if (Number.isNaN(until.getTime())) return;
    onStatusChange?.('snoozed', until.toISOString());
    setIsCustomSnoozeOpen(false);
    setCustomSnoozeValue('');
  };

  // "Rewrite with AI" (Wand) panel state -- the quick actions and a
  // persistent instruction field sit in the same panel (no separate
  // menu/help navigation, matching the real product). Submitting the
  // instruction field swaps the panel into a review step (generated text +
  // Rate/Refine/Insert) instead of writing straight to the draft.
  const [isRewriteOpen, setIsRewriteOpen] = useState(false);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewriteStage, setRewriteStage] = useState<'input' | 'result'>('input');
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [rewriteResult, setRewriteResult] = useState('');
  const [rewriteRating, setRewriteRating] = useState<'up' | 'down' | null>(null);
  const [refineInstruction, setRefineInstruction] = useState('');

  // "Suggest a reply" (Reply) panel state. isGeneratingReplies drives a
  // brief loading state when the panel opens or is refreshed -- mirrors the
  // real product, where these come back from an actual AI call rather than
  // appearing instantly, so the panel shouldn't feel like it just swapped in
  // a static list.
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [isGeneratingReplies, setIsGeneratingReplies] = useState(false);
  const [suggestedReplies, setSuggestedReplies] = useState<string[]>(() =>
    buildContextualReplies(conversation.messages),
  );
  const generatingRepliesTimeout = useRef<number | null>(null);

  // "/" canned-response trigger, per the composer's own placeholder hint.
  const [isCannedMenuOpen, setIsCannedMenuOpen] = useState(false);
  // "Create new canned response" from within that same "/" menu -- until
  // now the only way to add one was the per-message "Add to canned
  // responses" context-menu action (see MessageBubble's
  // isCannedDialogOpen/handleAddCannedResponse above), which requires an
  // existing message to seed it from. This lets the selector itself create
  // one from scratch, same addCannedResponse() call either way.
  const [isCreateCannedOpen, setIsCreateCannedOpen] = useState(false);
  const [newCannedLabel, setNewCannedLabel] = useState('');
  const [newCannedText, setNewCannedText] = useState('');
  // Expand/collapse arrow in the composer header -- grows the editor taller.
  const [isComposerExpanded, setIsComposerExpanded] = useState(false);

  // TextEditor doesn't expose a raw onKeyDown prop (only
  // onPressEnterWithoutShift), so Escape-closes-the-canned-menu -- previously
  // handled inline on the textarea's own onKeyDown -- is wired here instead,
  // scoped to only while that menu is actually open.
  useEffect(() => {
    if (!isCannedMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCannedMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCannedMenuOpen]);

  const channelMeta = CHANNEL_META[conversation.channel];

  // WhatsApp (Cloud, Infobip and Twilio WhatsApp all map to channel 'whatsapp')
  // only allows free-form replies within 24h of the customer's last message --
  // the same rule inbox-api's MessageWindowService enforces on send. Show that
  // up front instead of letting the agent discover it as a failed bubble.
  const isWhatsappWindowClosed =
    conversation.channel === 'whatsapp' &&
    !conversation.messages.some(
      (m) =>
        m.kind === 'message' &&
        m.direction === 'inbound' &&
        Date.now() - new Date(m.timestamp).getTime() < 24 * 60 * 60 * 1000,
    );
  const groups = groupByDay(conversation.messages);
  // Header subtitle shows the inbox's own name (e.g. "SMSLocal WABA Test")
  // with the channel icon, not the generic channel label. Shares the
  // ['inbox-api', 'inboxes'] cache the rest of the app already fills, so this
  // costs no extra request; falls back to the channel label until it loads.
  const { data: inboxList } = useQuery({
    queryKey: ['inbox-api', 'inboxes'],
    queryFn: () => getInboxApiInboxes(),
    select: (res) => res.data?.data ?? [],
    staleTime: 60_000,
  });
  const currentInbox = inboxList?.find(
    (i: { id: number | string; name?: string }) => String(i.id) === conversation.channelInboxId,
  );
  const inboxName = currentInbox?.name || channelMeta.label;

  // Who the "@" picker is allowed to offer -- only agents who are members
  // of this conversation's inbox, matching the server-side rule
  // MentionService enforces (`mentioned_uuids & inbox.assignable_agent_uuids`).
  // Inbox#as_json already merges member_uuids into every inbox payload, so
  // this reuses the inbox list fetched above rather than costing a request.
  // Falls back to the full directory only while the inbox list is still
  // loading (or if the inbox somehow reports no members), so the picker
  // degrades to its previous behavior instead of going empty.
  const mentionableUsers = useMemo(() => {
    const memberUuids: string[] = (currentInbox as any)?.member_uuids ?? [];
    if (!memberUuids.length) return directoryUsers;
    return directoryUsers.filter((u: any) => memberUuids.includes(u?.uuid));
  }, [directoryUsers, currentInbox]);
  const teamText = teamLabel(conversation.team, teams);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [conversation.id, conversation.messages.length]);

  // MessageThread stays mounted across conversation switches (no `key`
  // remount upstream), so the Suggested Replies pool has to be regenerated
  // per-conversation explicitly -- otherwise "context-aware" suggestions
  // would silently keep showing the previous conversation's context. This
  // one is instant (no loading flash) since it's not something the agent
  // asked for -- the loading state below is reserved for opening/refreshing
  // the panel, which is the actual "generate" action.
  useEffect(() => {
    if (generatingRepliesTimeout.current) {
      window.clearTimeout(generatingRepliesTimeout.current);
      generatingRepliesTimeout.current = null;
    }
    setIsGeneratingReplies(false);
    setSuggestedReplies(buildContextualReplies(conversation.messages));
  }, [conversation.id]);

  useEffect(
    () => () => {
      if (generatingRepliesTimeout.current) window.clearTimeout(generatingRepliesTimeout.current);
    },
    [],
  );

  // Refreshing (or opening) Suggested Replies queries the AI service for
  // context-aware suggestions based on recent conversation messages.
  const regenerateSuggestedReplies = async () => {
    setIsGeneratingReplies(true);
    try {
      const messagesForAi = (conversation.messages || []).slice(-8).map((m) => ({
        text: m.text,
        me: m.direction === 'outbound',
        isCustomer: m.direction === 'inbound',
      }));
      const replies = await suggestRepliesWithAi({
        messages: messagesForAi,
        count: 6,
      });
      if (replies && replies.length > 0) {
        setSuggestedReplies(replies);
      } else {
        setSuggestedReplies(buildContextualReplies(conversation.messages));
      }
    } catch (err) {
      console.warn('suggestRepliesWithAi failed, falling back:', err);
      setSuggestedReplies(buildContextualReplies(conversation.messages));
    } finally {
      setIsGeneratingReplies(false);
    }
  };

  // Real send — POST .../messages (see onSendReply's own doc comment).
  // Attachments stay decorative for now (no multipart upload wired up
  // yet — see the Attach button's own header comment above): their names
  // are folded into the text content as a plain "📎 file.png" line, same
  // as before this was wired to the backend, rather than silently
  // dropped.
  const handleSend = async () => {
    if (isSendingReply) return;

    // Keep the toolbar's Bold/Italic/Underline/Code/list formatting by
    // sending the same *bold* _italic_ `code` marker syntax
    // serializeEditorValueForWhatsapp already builds for WhatsApp --
    // MessageBubble's renderWhatsappFormatting (despite the name, now
    // used for every channel below) parses those same markers back into
    // styled spans, so this bubble shows the formatting exactly as
    // applied instead of the plain, mark-stripped text
    // getMessagePreviewText(editorValue) (the `draft` fallback below)
    // produces. Used to be WhatsApp-only ("conversation.channel ===
    // 'whatsapp'"), which is why Bold/Italic/Underline visibly worked
    // in the composer but silently vanished after Send on every other
    // channel (Website, Email, SMS, etc.) -- the marks never left the
    // editor's own in-memory Slate value. Applies to both a Reply and a
    // Private Note, since they share this same composer/editorValue.
    //
    // Mentions: a Private Note serializes its mention nodes to the
    // `[@Name](mention://user/<uuid>/<Name>)` token inbox-api's
    // MentionService parses (creating the Mention row and auto-adding the
    // mentioned agent as a conversation participant); a public Reply
    // keeps them as inert plain `@Name` so no internal mention markers or
    // notifications ever ride along to the customer. See
    // serialize-whatsapp.ts's MentionFormat comment -- before this, every
    // mention was flattened to `@Name` on both paths, so the backend
    // never saw a parseable token and no mention ever registered.
    const formatted = serializeEditorValueForWhatsapp(
      editorValue,
      composerTab === 'note' ? 'token' : 'plain',
    );
    const text = (formatted ?? draft).trim();
    const files = attachments.map((a) => a.file);
    if (!text && files.length === 0) return;

    // Sending clears the draft, so there's nothing left to be "typing" --
    // stop immediately rather than waiting for the idle timeout to expire
    // on its own (matches chat/index.tsx's own onSend behavior).
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    emitTyping(false);

    try {
      await onSendReply({
        content: text,
        private: composerTab === 'note',
        files: files.length ? files : undefined,
        // Message Context Menu (gap-audit) -- a private note can't be a
        // reply (same `replyTo: !private` gate the menu itself enforces),
        // so this only ever attaches to a real Reply send.
        in_reply_to_message_id:
          replyingTo && composerTab === 'reply' ? replyingTo.id : undefined,
        content_attributes: {
          sender_name: `${currentUser?.user_info?.first_name || ''} ${currentUser?.user_info?.last_name || ''}`.trim(),
          sender_avatar: currentUser?.user_info?.profile || currentUser?.profile,
        },
      });
      setEditorValue(createDefaultEditorValue());
      composerEditorRef.current?.resetEditor?.();
      setAttachments([]);
      setReplyingTo(null);
    } catch {
      handleAlert({
        type: 'error',
        text:
          composerTab === 'note'
            ? 'Failed to save note. Please try again.'
            : 'Failed to send message. Please try again.',
      });
    }
  };

  // A plain string -> the single-paragraph Slate shape TextEditor expects
  // (same shape as its own `defaultEditorValue`). Pure data-shape glue, not
  // an AI transform -- transform is still what mockPolish/mockFormalize/etc
  // decide.
  const textToSlateValue = (text: string) => [{ type: 'paragraph', children: [{ text }] }];

  // Inserts at the cursor position -- used by the Emoji picker, where the
  // user is typically mid-sentence rather than starting fresh. Same
  // insertText/focusEditor pair the real chat/index.tsx composer uses for
  // its own emoji button.
  const insertIntoDraft = (text: string) => {
    composerEditorRef.current?.insertText?.(text);
    composerEditorRef.current?.focusEditor?.();
  };

  // Replaces the whole draft -- used by Canned responses and AI suggested
  // replies/rewrites, which are complete messages rather than fragments to
  // splice in. Mirrors chat/index.tsx's own `editorRef.current.replaceEditorValue?.(...)`
  // call for applying a saved draft.
  const applyFullText = (text: string) => {
    const value = textToSlateValue(text);
    setEditorValue(value);
    composerEditorRef.current?.replaceEditorValue?.(value);
    requestAnimationFrame(() => composerEditorRef.current?.focusEditor?.());
  };

  const sendSystemNotice = (text: string, extra?: { contentType?: string; contentAttributes?: any }) => {
    onSendMessage({
      id: `${conversation.id}-notice-${Date.now()}`,
      kind: 'message',
      direction: 'outbound',
      authorName: currentAgentName,
      text,
      timestamp: new Date().toISOString(),
      status: 'sent',
      ...extra,
    });
  };

  // Attach files -- mock: adds a removable chip per selected file, never
  // actually reads or uploads its contents.
  const handleFileButtonClick = () => fileInputRef.current?.click();
  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length) {
      setAttachments((prev) => [
        ...prev,
        ...files.map((file) => ({
          id: `file-${Date.now()}-${file.name}`,
          name: file.name,
          kind: 'file' as const,
          file,
        })),
      ]);
    }
    e.target.value = '';
  };
  const removeAttachment = (id: string) =>
    setAttachments((prev) => prev.filter((a) => a.id !== id));

  // Record voice message -- the real AudioRecorder (real mic access, real
  // MediaRecorder) hands back a real audio File on send; it just never
  // gets uploaded anywhere, same mock boundary as the file attach above.
  const handleRecordCancel = () => setIsRecording(false);
  const handleRecordSend = (audioFile: File) => {
    setAttachments((prev) => [
      ...prev,
      { id: `voice-${Date.now()}`, name: audioFile.name, kind: 'voice' as const, file: audioFile },
    ]);
    setIsRecording(false);
  };

  // Create Poll -- CreatePollModal (src/pages/messenger/chat/create-poll-modal.tsx)
  // is reused as-is: it's pure UI with no backend calls of its own, it just
  // hands the built poll to onSend. The real app's onSend sends it over the
  // socket; this one turns it into a local chat message instead.
  const handlePollSend = (pollData: {
    question: string;
    options: { text: string }[];
    isMultipleChoice: boolean;
  }) => {
    // contentType 'input_poll' + contentAttributes, same pattern as the
    // input_csat/input_email bubbles below -- lets MessageBubble render
    // real selectable option buttons instead of the bullet-list plain
    // text this used to flatten to (which read as a normal message, not
    // a poll). Selection stays local/visual only, matching this
    // workspace's other mock actions (no real vote-casting endpoint to
    // send it to).
    sendSystemNotice(pollData.question, {
      contentType: 'input_poll',
      contentAttributes: {
        options: pollData.options.map((o, index) => ({ id: `${index}`, text: o.text })),
        is_multiple_choice: pollData.isMultipleChoice,
      },
    });
  };

  // Create Event -- see ./event-modal.tsx for why this is a from-scratch
  // mock rather than a reuse of the real (backend-wired) event modals.
  const handleEventSend = (eventData: EventModalData) => {
    const whenParts = [
      eventData.date || null,
      eventData.hour || eventData.minute
        ? `${eventData.hour || '--'}:${eventData.minute || '--'}`
        : null,
      eventData.timezone || null,
    ]
      .filter(Boolean)
      .join(' · ');
    const detailLine = [whenParts, `Duration: ${eventData.durationLabel}`]
      .filter(Boolean)
      .join('\n');
    sendSystemNotice(`📅 Event scheduled: ${eventData.topic}\n${detailLine}`);
  };

  // Rewrite with AI -- connects to the AI service (captain-api / LLM)
  // to polish, formalize, elaborate, shorten or custom-rewrite the draft.
  const applyRewrite = async (action: RewriteAction, fallbackTransform?: (text: string) => string) => {
    if (!draft.trim() || isRewriting) return;
    setIsRewriting(true);
    try {
      const rewritten = await rewriteWithAi({ text: draft, action });
      if (rewritten) {
        applyFullText(rewritten);
      } else if (fallbackTransform) {
        applyFullText(fallbackTransform(draft));
      }
    } catch {
      if (fallbackTransform) {
        applyFullText(fallbackTransform(draft));
      }
    } finally {
      setIsRewriting(false);
      setIsRewriteOpen(false);
      resetRewritePanel();
    }
  };

  // Radix's onOpenChange only fires for its OWN close triggers (Escape,
  // outside click, re-toggling the trigger) -- calling setIsRewriteOpen(false)
  // directly from a handler (Insert/Cancel/X below) does not fire it, so
  // every one of those handlers resets the panel itself instead of relying
  // on onOpenChange to catch it.
  const resetRewritePanel = () => {
    setRewriteStage('input');
    setRewriteInstruction('');
    setRewriteResult('');
    setRewriteRating(null);
    setRefineInstruction('');
    setIsRewriting(false);
  };

  const handleRewriteSubmit = async () => {
    const instruction = rewriteInstruction.trim();
    if (!instruction || isRewriting) return;
    setIsRewriting(true);
    try {
      const rewritten = await rewriteWithAi({ text: draft, action: 'custom', instruction });
      setRewriteResult(rewritten || mockCustomRewrite(draft, instruction));
      setRewriteRating(null);
      setRefineInstruction('');
      setRewriteStage('result');
    } catch {
      setRewriteResult(mockCustomRewrite(draft, instruction));
      setRewriteRating(null);
      setRefineInstruction('');
      setRewriteStage('result');
    } finally {
      setIsRewriting(false);
    }
  };

  const handleRefineSubmit = async () => {
    const instruction = refineInstruction.trim();
    if (!instruction || isRewriting) return;
    setIsRewriting(true);
    try {
      const refined = await rewriteWithAi({ text: rewriteResult, action: 'refine', instruction });
      setRewriteResult(refined || mockCustomRewrite(rewriteResult, instruction));
      setRewriteRating(null);
      setRefineInstruction('');
    } catch {
      setRewriteResult((prev) => mockCustomRewrite(prev, instruction));
      setRewriteRating(null);
      setRefineInstruction('');
    } finally {
      setIsRewriting(false);
    }
  };

  const handleRewriteInsert = () => {
    applyFullText(rewriteResult);
    setIsRewriteOpen(false);
    resetRewritePanel();
  };

  const handleRewriteCancel = () => {
    setIsRewriteOpen(false);
    resetRewritePanel();
  };

  // "/" canned-response trigger -- the composer's own placeholder has
  // always promised this ("Start with '/' to select a Canned Response");
  // this is what actually wires it up. draft is the plain-text view of
  // whatever's currently in the Slate editor (see getMessagePreviewText
  // above), so this logic is unchanged from before the editor swap.
  const cannedMatches = draft.startsWith('/')
    ? cannedResponses.filter((item) =>
        item.label.toLowerCase().includes(draft.slice(1).trim().toLowerCase()),
      )
    : [];
  // TextEditor's onChange hands back its raw Slate value, not a string --
  // this is the one place that reads it directly (everything else keeps
  // using the derived `draft` string above).
  const handleEditorChange = (nextValue: any) => {
    setEditorValue(nextValue);
    setIsCannedMenuOpen(getMessagePreviewText(nextValue).startsWith('/'));

    if (composerTab === 'note') {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      emitTyping(false);
      return;
    }

    // Typing indicator -- same on/idle-timeout-off shape as chat/index.tsx's
    // onMessageChange (1200ms idle window), just against
    // inbox-api's toggle_typing_status (via emitTyping/onTypingStatusChange)
    // instead of that composer's team-chat socket emit.
    const hasContent = getMessagePreviewText(nextValue || []).trim().length > 0;
    if (hasContent) emitTyping(true);
    else emitTyping(false);

    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    if (hasContent) {
      typingTimeoutRef.current = window.setTimeout(() => {
        emitTyping(false);
      }, 1200);
    }
  };
  const applyCannedResponse = (text: string) => {
    applyFullText(text);
    setIsCannedMenuOpen(false);
  };


  const submitCreateCanned = () => {
    const label = newCannedLabel.trim();
    const text = newCannedText.trim();
    if (!label || !text) return;
    createCannedResponse({ short_code: label, content: text })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['canned_responses'] });
        handleAlert({ type: 'success', text: 'Canned response created' });
      })
      .catch(() => handleAlert({ type: 'error', text: 'Failed to create canned response' }));
    setIsCreateCannedOpen(false);
    setNewCannedLabel('');
    setNewCannedText('');
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <div className="flex min-w-0 items-center gap-3">
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              title="Back to conversation list"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 lg:hidden"
            >
              <ArrowLeft className="size-4" />
            </button>
          )}
          <CustomAvatar
            name={conversation.contact.name}
            size="40"
            showPresence={false}
            textClass="text-xs leading-none"
          />
          <div className="min-w-0">
            <p className="truncate font-semibold text-gray-900 dark:text-gray-100">
              {conversation.contact.name}
            </p>
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
              {teamText && <span className="shrink-0">{teamText} ·</span>}
              <Icon name={channelMeta.icon} className="size-3.5 shrink-0" />
              <span className="truncate" title={inboxName}>
                {inboxName}
              </span>
            </p>
          </div>
        </div>

        <div className="flex min-w-0 shrink items-center gap-1 overflow-x-auto no-scrollbar">
          {/* Bug fix: Start Call used to render unconditionally, even for a
              contact with no phone number on file -- there's nothing to
              actually call in that case, so it's hidden rather than shown
              disabled (matches how the rest of this header already omits
              controls that don't apply, e.g. onBackToList above). */}
          {conversation.contact.phone && (
            <DropdownMenu>
              <DropdownMenuTrigger className="mr-1 flex items-center gap-1.5 rounded-full border border-primary/30 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5">
                <Phone className="size-3.5" />
                Start Call
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-semibold tracking-wide text-gray-400 uppercase dark:text-gray-500">
                  Select call type
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2.5 py-2">
                  <Phone className="size-4 text-gray-500 dark:text-gray-400" />
                  Voice Call
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2.5 py-2">
                  <Video className="size-4 text-gray-500 dark:text-gray-400" />
                  Video Call
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <div className="mr-1 flex items-center overflow-hidden rounded-full border border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={() => onStatusChange?.(primaryStatusAction.status)}
              className="px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              {primaryStatusAction.label}
            </button>
            {showStatusQuickActions && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="flex items-center rounded-r-full border-l border-gray-200 px-1.5 py-1.5 text-gray-500 outline-none hover:bg-gray-50 focus-visible:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800"
                >
                  <ChevronDown className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="gap-2.5">
                      <AlarmClock className="size-4 text-gray-500 dark:text-gray-400" />
                      Snooze
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-52">
                      {SNOOZE_PRESETS.map((preset) => (
                        <DropdownMenuItem
                          key={preset.value}
                          onClick={() => {
                            const until = preset.resolve(new Date());
                            onStatusChange?.('snoozed', until ? until.toISOString() : null);
                          }}
                        >
                          {preset.label}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setIsCustomSnoozeOpen(true)}>
                        Custom time…
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem className="gap-2.5" onClick={() => onStatusChange?.('pending')}>
                    <CircleDotDashed className="size-4 text-gray-500 dark:text-gray-400" />
                    Mark as Pending
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              title="More actions"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
            >
              <MoreVertical className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                className="gap-2.5"
                disabled={!canBlockContact}
                title={
                  canBlockContact ? undefined : 'No linked contact record to block for this conversation'
                }
                onClick={() => {
                  if (isContactBlocked) {
                    // Unblock is instant, no confirmation -- matches
                    // Directory > Blocked's own unblock() (blocked.tsx).
                    contactTagMutation.mutate({
                      contact_uuid: [conversation.contact.id],
                      tag: 'STANDARD',
                    });
                  } else {
                    setIsBlockConfirmOpen(true);
                  }
                }}
              >
                {isContactBlocked ? (
                  <UserCheck className="size-4 text-gray-500 dark:text-gray-400" />
                ) : (
                  <UserX className="size-4 text-gray-500 dark:text-gray-400" />
                )}
                {isContactBlocked ? 'Unblock Contact' : 'Block Contact'}
              </DropdownMenuItem>
              {IS_ADMIN && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-2.5 text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
                    onClick={() => setIsDeleteConversationConfirmOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Delete Conversation
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {isWhatsappWindowClosed && (
        <div
          role="alert"
          className="mx-3 mt-2 rounded-lg bg-red-50 px-4 py-3 text-center text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200"
        >
          You can only reply to this conversation using a template message due to{' '}
          <a
            href="https://developers.facebook.com/docs/whatsapp/pricing"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            24 hour message window restriction
          </a>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto py-3 no-scrollbar">
        {groups.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
            <p className="text-sm text-gray-400 dark:text-gray-500">No messages yet</p>
          </div>
        ) : (
          groups.map((group, groupIndex) => (
            <div key={group.label + groupIndex}>
              <div className="flex items-center justify-center py-2">
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                  {group.label}
                </span>
              </div>
              <div className="space-y-3 px-4">
                {group.items.map((message) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    contactName={conversation.contact.name}
                    currentAgentName={currentAgentName}
                    channel={conversation.channel}
                    conversationId={conversation.id}
                    onReplyTo={setReplyingTo}
                    onDelete={onDeleteMessage}
                    onTranslate={onTranslateMessage}
                    onAddCannedResponse={(entry) => {
                      createCannedResponse({ short_code: entry.label, content: entry.text })
                        .then(() => queryClient.invalidateQueries({ queryKey: ['canned_responses'] }))
                        .catch(() => {});
                    }}
                    isHighlighted={highlightedMessageId === message.id}
                    repliedToMessage={
                      message.inReplyToId ? messagesById.get(message.inReplyToId) : undefined
                    }
                    onJumpToMessage={handleJumpToMessage}
                    onMentionClick={handleMentionClick}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Typing indicator, contact -> agent direction -- floats between
          the message list and the composer, matching the reference
          product's own placement (MessagesView.vue positions its pill the
          same way, just above the composer wrapper). See isContactTyping's
          own comment above. */}
      {isContactTyping ? (
        <div className="flex justify-center py-1.5">
          <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-medium text-gray-600 shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
            <span>{conversation.contact.name} is typing</span>
            <span className="flex items-center gap-0.5">
              <span className="size-1 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.3s]" />
              <span className="size-1 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.15s]" />
              <span className="size-1 animate-bounce rounded-full bg-gray-400" />
            </span>
          </div>
        </div>
      ) : null}

      {/* Not-assigned-to-me banner -- port of Chatwoot's own
          ReplyBoxBanner.vue (isUserTyping/isUnassigned/isAssignedToOtherAgent/
          showSelfAssignBanner there): shown above the composer only once the
          agent has actually started composing a *Reply* (non-empty draft or
          an attachment; never on a Private Note -- `!props.isOnPrivateNote`
          in the reference, since a note is internal-only and never needs an
          assignee) on an open conversation that's unassigned or assigned to
          someone else. Disappears again the moment the draft is cleared --
          draft/attachments are already reactive state, so this re-evaluates
          on every keystroke. "Assign to me" reuses the same onAssigneeChange
          path the Contact panel's Assignment select already calls (see
          ../conversation-workspace/index.tsx), so this is a second entry
          point to that action, not a second implementation of it. */}
      {onAssigneeChange &&
      currentUser &&
      composerTab === 'reply' &&
      conversation.assignee?.id !== currentUser.uuid &&
      (draft.trim() || attachments.length > 0) ? (
        <div className="flex items-center justify-between gap-3 bg-gray-100 px-4 py-3 text-sm text-gray-700 dark:bg-gray-800 dark:text-gray-300">
          <span>
            This conversation is not assigned to you. Would you like to assign this conversation
            to yourself?
          </span>
          <button
            type="button"
            data-slot="button"
            onClick={() =>
              onAssigneeChange({ id: currentUser.uuid, name: currentAgentName })
            }
            className="flex shrink-0 items-center gap-1 font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          >
            <ArrowRight className="size-4" />
            Assign to me
          </button>
        </div>
      ) : null}

      {/* Composer */}
      <div className="border-t border-gray-200 p-4 dark:border-gray-800">
        <div
          className={cn(
            'rounded-2xl border',
            composerTab === 'note'
              ? 'border-[#ffd28a] bg-[#ffe5b4] dark:border-amber-900/50 dark:bg-amber-950/20'
              : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900',
          )}
        >
          <div className="flex items-center justify-between gap-2 px-3 pt-3">
            <div className="flex items-center gap-1 rounded-full bg-gray-100 p-1 dark:bg-gray-800">
              <button
                type="button"
                onClick={() => onComposerTabChange('reply')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                  composerTab === 'reply'
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-gray-100'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
                )}
              >
                Reply
              </button>
              <button
                type="button"
                onClick={() => onComposerTabChange('note')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                  composerTab === 'note'
                    ? 'bg-white text-amber-800 shadow-sm dark:bg-gray-700 dark:text-amber-300'
                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
                )}
              >
                Private Note
              </button>
            </div>

            <div className="flex items-center gap-1">
              <IconGhostButton
                title={isComposerExpanded ? 'Collapse composer' : 'Expand composer'}
                onClick={() => setIsComposerExpanded((v) => !v)}
              >
                {isComposerExpanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </IconGhostButton>
            </div>
          </div>

          {/* Message Context Menu (gap-audit) -- "Reply to this message"'s
              other half: a quoted preview of whichever message that
              context-menu action was clicked on, dismissible without
              losing the current draft. Cleared automatically on send
              (handleSend above) or by the X here. */}
          {replyingTo && (
            <div className="mx-3 mt-3 flex items-start justify-between gap-2 rounded-lg border-l-4 border-primary bg-primary/5 px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-primary">
                  Replying to {replyingTo.authorName || (replyingTo.direction === 'outbound' ? currentAgentName : conversation.contact.name)}
                </p>
                <p className="truncate text-xs text-gray-500 dark:text-gray-400">{replyingTo.text}</p>
              </div>
              <button
                type="button"
                title="Cancel reply"
                onClick={() => setReplyingTo(null)}
                className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 px-4 pt-3">
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 py-1 pr-1.5 pl-2.5 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                >
                  {a.kind === 'voice' ? (
                    <Mic className="size-3 shrink-0" />
                  ) : (
                    <Paperclip className="size-3 shrink-0" />
                  )}
                  <span className="max-w-40 truncate">{a.name}</span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(a.id)}
                    title="Remove"
                    className="flex size-4 shrink-0 items-center justify-center rounded-full text-gray-400 hover:bg-gray-200 hover:text-gray-600 dark:hover:bg-gray-700"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} />

          {typingIndicatorText ? (
            <div className="px-4 pt-2 text-xs font-medium text-primary">{typingIndicatorText}</div>
          ) : null}

          {/*
            TextEditor (the real Slate rich-text editor from chat/editor/index.tsx) is
            reused as-is and NOT modified. Its Toolbar and Editable carry styling
            baked in for its other usage (chat/index.tsx's standalone composer):
            a solid gray-100 toolbar strip and a global `.mcm-page :focus-visible`
            outline ring (from mcm-page.css, which wraps this whole console page)
            that both clash with this panel's plain white/bordered composer card.
            The scoped overrides below (via the "composer-editor" class) only
            touch presentation on this one instance -- no props, behavior, or the
            shared component itself are touched. */}
          {conversation.channel === 'email' && composerTab === 'reply' ? (
            <div className="flex flex-col gap-3 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
              <div className="flex items-center text-sm">
                <span className="w-10 text-[11px] font-bold text-gray-500 uppercase tracking-wider">To</span>
                <span className="text-gray-900 dark:text-gray-100 font-medium">{conversation.contact?.email || conversation.contact?.id}</span>
              </div>
              <div className="flex items-center text-sm group">
                <span className="w-10 text-[11px] font-bold text-gray-500 uppercase tracking-wider">Cc</span>
                <input
                  type="text"
                  placeholder="Emails separated by commas"
                  className="flex-1 bg-transparent text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
                />
                <button type="button" className="text-xs text-primary font-medium opacity-0 group-hover:opacity-100 transition-opacity">Add bcc</button>
              </div>
            </div>
          ) : null}

          <div className={cn('relative composer-editor', isComposerExpanded && 'composer-expanded')}>
            <style>{`
              .composer-editor #slate-container > div:first-child {
                background-color: transparent !important;
              }
              /* Composer expand arrow: grow the editor taller. */
              .composer-editor.composer-expanded [data-slate-editor="true"] {
                min-height: 40vh !important;
                max-height: 55vh !important;
                transition: min-height .2s ease;
              }
              /* Slate pins the placeholder at top:0 of the (position:relative)
                 editor, which ignores the editor's own top padding (py-3 = 12px) and
                 leaves it ~12px above where typed text starts. */
              .composer-editor [data-slate-placeholder] {
                top: 0.75rem !important;
              }
              .composer-editor [data-slate-editor="true"]:focus,
              .composer-editor [data-slate-editor="true"]:focus-visible {
                outline: none !important;
              }
            `}</style>
            <TextEditor
              ref={composerEditorRef}
              initialValue={stableInitialEditorValue}
              onChange={handleEditorChange}
              onPressEnterWithoutShift={handleSend}
              chatId={conversation.id}
              placeholder="Shift + enter for new line. Start with '/' to select a Canned Response."
              className="px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 dark:text-gray-100"
              // "@" mention picker (chat/editor/index.tsx) defaults
              // availableUsers to [] when this prop is omitted, so it never
              // rendered any names. Scoped to THIS inbox's members rather
              // than the whole company directory -- inbox-api's
              // MentionService intersects the mentioned uuids with
              // `inbox.assignable_agent_uuids` before creating anything, so
              // offering a non-member here produced a mention that looked
              // accepted in the composer and was then silently discarded
              // server-side, notifying nobody. No "@everyone" here --
              // unlike chat/index.tsx's team channels, this composer is
              // always a single customer conversation, so
              // allowEveryoneMention stays off.
              //
              // Mentions spec's own "Context Constraint (Private Only)" --
              // MentionService already only parses the mention TOKEN out of
              // a private note (message.private? guard), never a public
              // reply, but until now the "@" popover itself still offered
              // suggestions while composing a Reply -- the resulting
              // mention still rendered a pill in the composer and got
              // flattened to inert plain "@Name" text on send (handleSend's
              // own mentionFormat: 'plain' for a Reply), so nothing leaked
              // to the customer, but the picker was misleadingly usable
              // somewhere it can never actually do anything. Restricting
              // the list to [] on the Reply tab makes "@" simply not
              // trigger a picker there at all, matching the constraint at
              // the point of entry instead of only downstream at send.
              availableUsers={composerTab === 'note' ? mentionableUsers : []}
            />

            {isCannedMenuOpen && cannedMatches.length > 0 ? (
              <div className="absolute bottom-full left-0 right-0 z-20 mb-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900">
                <div className="max-h-56 overflow-y-auto p-1">
                  {cannedMatches.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyCannedResponse(item.text)}
                      className="flex w-full cursor-pointer flex-col items-stretch gap-0.5 rounded-lg px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                    >
                      <span className="w-full whitespace-pre-wrap text-sm font-medium text-gray-900 [overflow-wrap:anywhere] dark:text-gray-100">
                        {item.text}
                      </span>
                      <span className="w-full truncate text-xs text-gray-500 dark:text-gray-400">
                        /{item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {isRecording ? (
            <div className="px-3 pb-3">
              <AudioRecorder onCancel={handleRecordCancel} onSend={handleRecordSend} />
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-3 pb-3">
              {/* min-w-0 + overflow-x-auto lets this row of composer icons
                  scroll horizontally instead of squeezing the Send button
                  below, which used to force its "Send (↵)" label to wrap
                  onto two lines on a narrow composer (Contact panel open on
                  a laptop-width window) -- see the shrink-0/whitespace-nowrap
                  added to that button below. */}
              <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto no-scrollbar">
                <IconGhostButton title="Attach files" onClick={handleFileButtonClick}>
                  <Paperclip className="size-4" />
                </IconGhostButton>
                <IconGhostButton title="Record voice message" onClick={() => setIsRecording(true)}>
                  <Mic className="size-4" />
                </IconGhostButton>
                <IconGhostButton title="Create poll" onClick={() => setIsPollModalOpen(true)}>
                  <BarChart2 className="size-4" />
                </IconGhostButton>
                <IconGhostButton title="Schedule event" onClick={() => setIsEventModalOpen(true)}>
                  <Calendar className="size-4" />
                </IconGhostButton>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    title="Emoji"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <Smile className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-auto overflow-hidden rounded-xl p-0"
                  >
                    <EmojiPicker
                      lazyLoadEmojis
                      searchDisabled={false}
                      previewConfig={{ showPreview: false }}
                      width={320}
                      height={380}
                      onEmojiClick={(data) => insertIntoDraft(data.emoji)}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu
                  open={isRewriteOpen}
                  onOpenChange={(nextOpen) => {
                    setIsRewriteOpen(nextOpen);
                    if (!nextOpen) resetRewritePanel();
                  }}
                >
                  <DropdownMenuTrigger
                    title="Rewrite with AI"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <Wand2 className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-80 p-0">
                    <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2.5 dark:border-gray-800">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-900 dark:text-gray-100">
                          AI Writing
                        </span>
                        <span className="rounded-full border border-primary/40 px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary">
                          ALPHA
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleRewriteCancel}
                        className="flex size-6 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    {isRewriting ? (
                      <div className="flex flex-col items-center justify-center gap-2 py-8">
                        <Loader variant="blue" size="sm" />
                        <span className="text-xs text-gray-500 dark:text-gray-400">Writing with AI...</span>
                      </div>
                    ) : rewriteStage === 'input' ? (
                      <>
                        <div className="py-1">
                          {AI_WRITING_ACTIONS.map((action) => {
                            const Icon = action.icon;
                            const disabled = !draft.trim();
                            return (
                              <button
                                key={action.id}
                                type="button"
                                disabled={disabled}
                                onClick={() => applyRewrite(action.id as RewriteAction, action.transform)}
                                className={cn(
                                  'flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors',
                                  disabled
                                    ? 'cursor-not-allowed opacity-40'
                                    : 'hover:bg-gray-50 dark:hover:bg-gray-800',
                                )}
                              >
                                <Icon className="mt-0.5 size-4 shrink-0 text-gray-500 dark:text-gray-400" />
                                <span className="flex flex-col">
                                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                    {action.label}
                                  </span>
                                  <span className="text-xs text-gray-500 dark:text-gray-400">
                                    {action.description}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <DropdownMenuSeparator />
                        <div className="space-y-2 p-3">
                          <input
                            type="text"
                            value={rewriteInstruction}
                            onChange={(e) => setRewriteInstruction(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleRewriteSubmit();
                              }
                            }}
                            placeholder="e.g. make this sound more friendly"
                            className="w-full rounded-full border border-primary/60 px-3.5 py-2 text-sm text-gray-900 focus:border-primary focus:outline-none dark:border-primary/50 dark:bg-gray-900 dark:text-gray-100"
                          />
                          <button
                            type="button"
                            onClick={handleRewriteSubmit}
                            disabled={!rewriteInstruction.trim()}
                            className={cn(
                              'w-full rounded-lg py-2.5 text-sm font-semibold transition-colors',
                              rewriteInstruction.trim()
                                ? 'bg-primary text-white hover:opacity-90'
                                : 'cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-600',
                            )}
                          >
                            Rewrite
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="p-3">
                        <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                          <p className="text-sm whitespace-pre-wrap text-gray-900 dark:text-gray-100">
                            {rewriteResult}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                            <span>Rate this suggestion</span>
                            <button
                              type="button"
                              onClick={() => setRewriteRating('up')}
                              className={cn(
                                'transition-colors hover:text-gray-700 dark:hover:text-gray-300',
                                rewriteRating === 'up' && 'text-primary',
                              )}
                            >
                              <ThumbsUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRewriteRating('down')}
                              className={cn(
                                'transition-colors hover:text-gray-700 dark:hover:text-gray-300',
                                rewriteRating === 'down' && 'text-primary',
                              )}
                            >
                              <ThumbsDown className="size-3.5" />
                            </button>
                          </div>
                          <p className="text-[11px] text-gray-400 dark:text-gray-500">
                            This is an AI feature and can make mistakes. Please double-check
                            responses.
                          </p>
                        </div>
                        <div className="mt-3 rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400 p-[1.5px]">
                          <div className="flex items-center gap-1.5 rounded-full bg-white pl-3.5 dark:bg-gray-900">
                            <input
                              type="text"
                              value={refineInstruction}
                              onChange={(e) => setRefineInstruction(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleRefineSubmit();
                                }
                              }}
                              placeholder="Refine this copy..."
                              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-gray-900 focus:outline-none dark:text-gray-100"
                            />
                            <button
                              type="button"
                              onClick={handleRewriteCancel}
                              className="shrink-0 rounded-full border border-primary/50 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handleRewriteInsert}
                              className="mr-1 shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                            >
                              Insert
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu
                  open={isSuggestOpen}
                  onOpenChange={(nextOpen) => {
                    setIsSuggestOpen(nextOpen);
                    if (nextOpen) regenerateSuggestedReplies();
                  }}
                >
                  <DropdownMenuTrigger
                    title="Suggest a reply"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <Reply className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-80 p-0">
                    <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2.5 dark:border-gray-800">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-900 dark:text-gray-100">
                          Suggested Replies
                        </span>
                        <span className="rounded-full border border-primary/40 px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary">
                          ALPHA
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Refresh suggestions"
                          onClick={regenerateSuggestedReplies}
                          disabled={isGeneratingReplies}
                          className="flex size-6 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40 dark:hover:bg-gray-800"
                        >
                          <RefreshCw
                            className={cn('size-3.5', isGeneratingReplies && 'animate-spin')}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsSuggestOpen(false)}
                          className="flex size-6 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-64 overflow-y-auto p-2">
                      {isGeneratingReplies ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-400 dark:text-gray-500">
                          <Loader variant="blue" size="xs" />
                          Generating suggestions...
                        </div>
                      ) : (
                        suggestedReplies.map((reply, index) => (
                          <button
                            key={`${reply}-${index}`}
                            type="button"
                            onClick={() => {
                              applyFullText(reply);
                              setIsSuggestOpen(false);
                            }}
                            className="mb-1.5 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-left text-sm text-gray-800 transition-colors last:mb-0 hover:border-primary/40 hover:bg-primary/5 dark:border-gray-700 dark:text-gray-200"
                          >
                            {reply}
                          </button>
                        ))
                      )}
                    </div>
                    <div className="border-t border-gray-100 px-3 py-2 text-[11px] text-gray-400 dark:border-gray-800 dark:text-gray-500">
                      This is an AI feature and can make mistakes. Please double-check responses.
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>

                <IconGhostButton title="AI Assistant" onClick={onOpenAiAssist}>
                  <Sparkles className="size-4 text-primary" />
                </IconGhostButton>
              </div>

              <button
                type="button"
                onClick={handleSend}
                disabled={(!draft.trim() && attachments.length === 0) || isSendingReply}
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:border-primary/25 disabled:bg-primary/15 disabled:text-primary disabled:opacity-100 disabled:hover:bg-primary/15"
              >
                {isSendingReply ? 'Sending…' : 'Send (↵)'}
              </button>
            </div>
          )}
        </div>
      </div>

      <Dialog open={isCustomSnoozeOpen} onOpenChange={setIsCustomSnoozeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Snooze until a custom time</DialogTitle>
            <DialogDescription>
              The conversation reopens at this time, or as soon as {conversation.contact.name}{' '}
              replies -- whichever comes first.
            </DialogDescription>
          </DialogHeader>
          <input
            type="datetime-local"
            value={customSnoozeValue}
            min={new Date().toISOString().slice(0, 16)}
            onChange={(e) => setCustomSnoozeValue(e.target.value)}
            className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800"
          />
          <DialogFooter>
            <button
              type="button"
              onClick={() => setIsCustomSnoozeOpen(false)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!customSnoozeValue}
              onClick={handleCustomSnoozeSubmit}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
            >
              Snooze
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CreatePollModal
        open={isPollModalOpen}
        onOpenChange={setIsPollModalOpen}
        onSend={handlePollSend}
      />
      <Dialog
        open={isCreateCannedOpen}
        onOpenChange={(open) => {
          setIsCreateCannedOpen(open);
          if (!open) {
            setNewCannedLabel('');
            setNewCannedText('');
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add canned response</DialogTitle>
            <DialogDescription>
              Canned Responses are predefined reply templates which can be used to quickly send out
              replies to conversations.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-900 dark:text-gray-100">Short code</label>
            <input
              type="text"
              autoFocus
              value={newCannedLabel}
              onChange={(e) => setNewCannedLabel(e.target.value)}
              placeholder="Please enter a short code."
              className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-900 dark:text-gray-100">Message</label>
            <textarea
              value={newCannedText}
              onChange={(e) => setNewCannedText(e.target.value)}
              placeholder="Please write the message you want to save as a template to use later."
              rows={4}
              className="w-full resize-none rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800"
            />
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setIsCreateCannedOpen(false)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!newCannedLabel.trim() || !newCannedText.trim()}
              onClick={submitCreateCanned}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-50"
            >
              Submit
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <EventModal
        open={isEventModalOpen}
        onOpenChange={setIsEventModalOpen}
        onSend={handleEventSend}
      />
      <AlertConfirm
        open={isBlockConfirmOpen}
        setOpen={setIsBlockConfirmOpen}
        headerText="Block Contact"
        apiLoading={contactTagMutation.isPending}
        onConfirm={() =>
          contactTagMutation.mutate({ contact_uuid: [conversation.contact.id], tag: 'BLOCK' })
        }
        descriptionTextComp={
          <div className="flex flex-col items-center justify-center gap-4 py-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-600">
              <UserX className="h-8 w-8" />
            </div>
            <p className="text-center text-gray-600 dark:text-muted-foreground">
              Are you sure you want to block {conversation.contact.name}?
            </p>
            {/* Same honesty this feature already keeps elsewhere (see
                lib/contact-blocking.ts's header comment) -- blocking
                records the contact as Blocked; nothing in the message
                path filters on that tag yet, so it doesn't stop new
                messages from this contact from arriving today. */}
            <p className="text-center text-xs text-gray-400 dark:text-muted-foreground">
              This records {conversation.contact.name} as blocked. It doesn't stop new messages
              from them from arriving yet.
            </p>
          </div>
        }
      />
      <AlertConfirm
        open={isDeleteConversationConfirmOpen}
        setOpen={setIsDeleteConversationConfirmOpen}
        headerText="Delete Conversation"
        apiLoading={isDeletingConversation}
        onConfirm={handleDeleteConversation}
        descriptionTextComp={
          <div className="flex flex-col items-center justify-center gap-4 py-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-600">
              <Trash2 className="h-8 w-8" />
            </div>
            <p className="text-center text-gray-600 dark:text-muted-foreground">
              Are you sure you want to delete this conversation?
            </p>
            {/* Chatwoot: CONVERSATION.DELETE_CONVERSATION.DESCRIPTION --
                same "this can't be undone" honesty; this really is a hard
                delete (Api::ConversationsController#destroy), not an
                archive/hide. */}
            <p className="text-center text-xs text-gray-400 dark:text-muted-foreground">
              This permanently deletes the conversation and every message in it. This can't be
              undone.
            </p>
          </div>
        }
      />
    </div>
  );
};

export default MessageThread;
