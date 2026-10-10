import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { AlertCircle, ArrowLeft, Check, CheckCheck, Lock, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import {
  createInboxApiMessage,
  getInboxApiConversationMessages,
  markInboxApiConversationSeen,
  updateInboxApiConversationStatus,
  type InboxApiMessage,
} from '@/services/api/inbox-api';
import { smsContactLabel, type SmsChat } from '../sidebar/sms-chats';

/**
 * Chat > SMS conversation (inbox-api docs/sms-inbox-10dlc-plan.md). Replies go
 * through the inbox's own channel: own numbers via default-api/sms-api (rated
 * and billed like the personal Inbox), Twilio via the customer's
 * account. Delivery status comes back through each provider's receipts.
 *
 * Private notes stay inside the inbox and are never texted (inbox-api skips
 * private messages before any provider call).
 */

/** GSM-7 basic set (+ extension chars counted as 2); anything else -> UCS-2. */
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';

export const smsSegments = (text: string) => {
  if (!text) return { segments: 0, encoding: 'GSM-7' as const, units: 0 };
  let units = 0;
  let gsm = true;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (!gsm) {
    const len = Array.from(text).length;
    return { segments: len <= 70 ? 1 : Math.ceil(len / 67), encoding: 'UCS-2' as const, units: len };
  }
  return { segments: units <= 160 ? 1 : Math.ceil(units / 153), encoding: 'GSM-7' as const, units };
};

const StatusIcon = ({ message }: { message: InboxApiMessage }) => {
  if (message.status === 'failed') return <AlertCircle className="w-3 h-3 text-red-500" />;
  if (message.status === 'delivered' || message.status === 'read') return <CheckCheck className="w-3 h-3" />;
  return <Check className="w-3 h-3" />;
};

const SmsContent = ({ selectedChat, onBackToList }: { selectedChat: SmsChat; onBackToList?: () => void }) => {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [isNote, setIsNote] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const conversationId = selectedChat?.id;
  // Local copy so Resolve/Reopen reflects immediately; the list row is refetched.
  const [status, setLocalStatus] = useState(selectedChat?.status);
  useEffect(() => setLocalStatus(selectedChat?.status), [selectedChat?.id, selectedChat?.status]);

  const { data: messages = [] } = useQuery({
    queryKey: ['inbox-api', 'sms-messages', conversationId],
    queryFn: () => getInboxApiConversationMessages(conversationId),
    enabled: Boolean(conversationId),
    refetchInterval: 4000,
    select: (res: any) => ((res?.data?.data as InboxApiMessage[]) || []).filter((m) => m.message_type !== 'activity'),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!conversationId) return;
    markInboxApiConversationSeen(conversationId)
      .then(() => queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-conversations'] }))
      .catch(() => undefined);
  }, [conversationId, messages.length, queryClient]);

  const send = useMutation({
    mutationFn: () => createInboxApiMessage(conversationId, { content: draft.trim(), private: isNote }),
    onSuccess: () => {
      setDraft('');
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-messages', conversationId] });
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-conversations'] });
    },
    onError: (error: any) =>
      handleAlert({ type: 'error', text: error?.response?.data?.error?.message || 'Could not send the message.' }),
  });

  const setStatus = useMutation({
    mutationFn: (status: 'open' | 'resolved') => updateInboxApiConversationStatus(conversationId, status),
    onSuccess: (_res, status) => {
      setLocalStatus(status);
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-conversations'] });
      handleAlert({ type: 'success', text: status === 'resolved' ? 'Conversation resolved.' : 'Conversation reopened.' });
    },
    onError: () => handleAlert({ type: 'error', text: 'Could not update the conversation.' }),
  });

  const counter = useMemo(() => smsSegments(draft), [draft]);

  if (!selectedChat) return null;

  const label = smsContactLabel(selectedChat);
  const resolved = status === 'resolved';
  const canSend = draft.trim().length > 0 && !send.isPending;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-3 p-3 border-b border-gray-200">
        <div className="flex items-center gap-2 min-w-0">
          {onBackToList && (
            <button onClick={onBackToList} className="p-1.5 rounded-lg hover:bg-gray-100 lg:hidden">
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="font-medium text-gray-900 truncate">{label}</p>
            <p className="text-xs text-gray-400 truncate">
              {selectedChat.inbox?.name}
              {selectedChat.inbox?.channel?.phone_number ? ` · ${selectedChat.inbox.channel.phone_number}` : ''}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={setStatus.isPending}
          onClick={() => setStatus.mutate(resolved ? 'open' : 'resolved')}
        >
          {resolved ? 'Reopen' : 'Resolve'}
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3 bg-gray-50">
        {messages.length === 0 && <p className="m-auto text-sm text-gray-400">No messages yet.</p>}
        {messages.map((m) => {
          const outgoing = m.message_type !== 'incoming';
          const failedReason = m.status === 'failed' ? m.external_error || m.additional_attributes?.error : null;
          return (
            <div key={m.id} className={`flex flex-col ${outgoing ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[75%] px-3 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words ${
                  m.private
                    ? 'bg-amber-50 text-amber-900 border border-amber-200 rounded-br-sm'
                    : outgoing
                      ? 'bg-primary text-white rounded-br-sm'
                      : 'bg-white text-gray-900 border border-gray-200 rounded-bl-sm'
                }`}
              >
                {m.private && (
                  <span className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase text-amber-700">
                    <Lock className="w-3 h-3" /> Private note
                  </span>
                )}
                {m.content}
                {(m.attachments || []).map((a) => (
                  <a key={a.id} href={a.external_url || a.file_url} target="_blank" rel="noreferrer" className="mt-1 block text-xs underline">
                    {a.filename || 'Attachment'}
                  </a>
                ))}
              </div>
              <span className="text-[10px] text-gray-400 mt-0.5 px-1 flex items-center gap-1">
                {moment(m.created_at).format('MMM D, h:mm A')}
                {outgoing && !m.private && <StatusIcon message={m} />}
              </span>
              {failedReason && <span className="max-w-[75%] px-1 text-[11px] text-red-600">Not delivered: {String(failedReason)}</span>}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="p-3 border-t border-gray-200 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setIsNote(false)}
            className={`rounded-full px-2.5 py-1 ${!isNote ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}
          >
            Reply
          </button>
          <button
            type="button"
            onClick={() => setIsNote(true)}
            className={`rounded-full px-2.5 py-1 ${isNote ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-600'}`}
          >
            Private note
          </button>
          {!isNote && draft && (
            <span className="ml-auto text-gray-400">
              {counter.units} chars · {counter.segments} SMS{counter.encoding === 'UCS-2' ? ' · Unicode' : ''}
            </span>
          )}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (canSend) send.mutate();
              }
            }}
            placeholder={isNote ? 'Note for your team — not sent to the customer' : `Text ${label}…`}
            rows={2}
            className={`flex-1 resize-none rounded-xl border px-3 py-2 text-sm max-h-32 ${isNote ? 'border-amber-300 bg-amber-50' : 'border-gray-200'}`}
          />
          <Button onClick={() => canSend && send.mutate()} disabled={!canSend}>
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default SmsContent;
