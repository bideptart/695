import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Loader2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Icon } from '@/assets/icons/icon';
import { cn, handleAlert } from '@/lib/utils';
import { getContactList } from '@/services/api';
import {
  createInboxApiConversation,
  createInboxApiMessage,
  getInboxApiContactableInboxes,
  type InboxApiContactableInbox,
} from '@/services/api/inbox-api';
import { resolveConversationChannel } from '@/lib/messenger/inbox-mappers';
import TextEditor, { createDefaultEditorValue } from '../../chat/editor';
import { serializeEditorValueForWhatsapp } from '../../chat/editor/serialize-whatsapp';
import { getMessagePreviewText } from '../../chat/message-item/helpers';
import { CHANNEL_META } from './constants';

interface PickedContact {
  uuid: string;
  name: string;
  phone?: string;
  email?: string;
}

const useDebounced = <T,>(value: T, ms = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return debounced;
};

const toPicked = (row: any): PickedContact | null => {
  const uuid = row?.uuid || row?._id;
  if (!uuid) return null;
  const email = row?.contact?.email || row?.email || undefined;
  const phone = row?.contact?.phone || row?.phone || undefined;
  const name = `${row?.name?.first || ''} ${row?.name?.last || ''}`.trim() || phone || email || 'Unknown';
  return { uuid: String(uuid), name, phone, email };
};

/**
 * Agent-initiated "New message" (Floatchat-web-app's ComposeConversation):
 * pick a contact (To), pick which of your inboxes to reach them through (Via),
 * write the first message, send. Creates the conversation on the chosen inbox
 * (POST /api/conversations) then posts the message through the normal messages
 * endpoint, so delivery/window checks/error reporting are the usual ones.
 */
const NewMessageDialog = ({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (conversationId: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [contact, setContact] = useState<PickedContact | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [inbox, setInbox] = useState<InboxApiContactableInbox | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [editorValue, setEditorValue] = useState<any>(() => createDefaultEditorValue());
  const [editorKey, setEditorKey] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const debouncedSearch = useDebounced(search.trim());

  const reset = () => {
    setSearch('');
    setContact(null);
    setInbox(null);
    setContactOpen(false);
    setInboxOpen(false);
    setEditorValue(createDefaultEditorValue());
    setEditorKey((k) => k + 1);
  };

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  const contactsQuery = useQuery({
    queryKey: ['getContactList', 'newMessage', debouncedSearch],
    queryFn: () => getContactList({ page: 1, limit: 8, search: debouncedSearch }),
    select: (res: any) => (res?.data?.data?.result?.rows || []).map(toPicked).filter(Boolean) as PickedContact[],
    enabled: open && !contact && debouncedSearch.length >= 2,
  });

  const inboxesQuery = useQuery({
    queryKey: ['inbox-api', 'contactable', contact?.uuid, contact?.phone, contact?.email],
    queryFn: () =>
      getInboxApiContactableInboxes({ contact_uuid: contact!.uuid, phone: contact?.phone, email: contact?.email }),
    select: (res) => res.data?.data ?? [],
    enabled: open && !!contact,
  });
  const contactable = inboxesQuery.data ?? [];

  // Auto-pick the only option; otherwise open the picker right after choosing a contact.
  useEffect(() => {
    if (!contact) return;
    if (contactable.length === 1) {
      setInbox(contactable[0]);
      setInboxOpen(false);
    }
  }, [contact, contactable]);

  const isWhatsapp =
    inbox &&
    resolveConversationChannel(inbox.channel_type, inbox.medium ?? undefined) === 'whatsapp';
  const draftText = getMessagePreviewText(editorValue).trim();
  const canSend = !!contact && !!inbox && draftText.length > 0;

  const sendMutation = useMutation({
    mutationFn: async () => {
      const created = await createInboxApiConversation({
        inbox_id: inbox!.inbox_id,
        contact_uuid: contact!.uuid,
        source_id: inbox!.source_id,
      });
      const conversationId = created.data?.data?.id;
      if (!conversationId) throw new Error('Conversation was not created.');
      const content = (isWhatsapp ? serializeEditorValueForWhatsapp(editorValue) : null) ?? draftText;
      await createInboxApiMessage(conversationId, { content: content.trim() });
      return conversationId;
    },
    onSuccess: async (conversationId) => {
      await queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
      onCreated(String(conversationId));
      onOpenChange(false);
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.error?.message || err?.message || 'Could not send the message. Please try again.';
      handleAlert({ type: 'error', text: message });
    },
  });

  const contactOptions = useMemo(() => contactsQuery.data ?? [], [contactsQuery.data]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[640px] gap-0 overflow-visible p-0"
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          searchRef.current?.focus();
        }}
      >
        {/* Header: a visible title and a way out. */}
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5 dark:border-gray-700">
          <DialogTitle className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">
            New message
          </DialogTitle>
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="flex size-8 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* To */}
        <div className="relative flex min-h-[52px] items-center gap-3 border-b border-gray-200 px-5 py-2.5 dark:border-gray-700">
          <span className="w-9 shrink-0 text-sm font-medium text-gray-500">To</span>
          {contact ? (
            <span className="inline-flex items-center gap-2 rounded-lg bg-gray-100 px-2.5 py-1 text-sm text-gray-800 dark:bg-gray-700 dark:text-gray-100">
              {contact.name}
              {contact.phone || contact.email ? (
                <span className="text-xs text-gray-500">{contact.phone || contact.email}</span>
              ) : null}
              <button
                type="button"
                title="Change contact"
                onClick={() => {
                  setContact(null);
                  setInbox(null);
                  setSearch('');
                }}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ) : (
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setContactOpen(e.target.value.trim().length >= 2);
              }}
              placeholder="Search a name, email or phone number"
              className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
            />
          )}
          {!contact && contactOpen && debouncedSearch.length >= 2 && (
            <div className="absolute top-full right-3 left-[68px] z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
              {contactsQuery.isFetching ? (
                <p className="flex items-center gap-2 px-3 py-2 text-sm text-gray-500">
                  <Loader2 className="size-3.5 animate-spin" /> Searching...
                </p>
              ) : contactOptions.length === 0 ? (
                <p className="px-3 py-2 text-sm text-gray-500">No contacts found.</p>
              ) : (
                contactOptions.map((c) => (
                  <button
                    key={c.uuid}
                    type="button"
                    onClick={() => {
                      setContact(c);
                      setContactOpen(false);
                      setInboxOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{c.name}</span>
                    <span className="truncate text-xs text-gray-500">{c.phone || c.email || ''}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Via */}
        <div className="relative flex min-h-[52px] items-center gap-3 border-b border-gray-200 px-5 py-2.5 dark:border-gray-700">
          <span className="w-9 shrink-0 text-sm font-medium text-gray-500">Via</span>
          <button
            type="button"
            disabled={!contact}
            onClick={() => setInboxOpen((v) => !v)}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-2 bg-transparent text-left text-sm disabled:bg-transparent',
              contact ? 'cursor-pointer' : 'cursor-not-allowed',
            )}
          >
            {inbox ? (
              <>
                <Icon
                  name={CHANNEL_META[resolveConversationChannel(inbox.channel_type, inbox.medium ?? undefined)].icon}
                  className="size-4 shrink-0 text-gray-500"
                />
                <span className="truncate text-gray-900 dark:text-gray-100">{inbox.name}</span>
              </>
            ) : (
              <span className="text-gray-400">
                {!contact
                  ? 'Select a contact first'
                  : inboxesQuery.isFetching
                    ? 'Loading inboxes...'
                    : contactable.length === 0
                      ? 'No inbox can reach this contact (add a phone number or email)'
                      : 'Show inboxes'}
              </span>
            )}
            {contact && contactable.length > 0 && <ChevronDown className="ml-auto size-4 shrink-0 text-gray-400" />}
          </button>
          {inboxOpen && contact && contactable.length > 0 && (
            <div className="absolute top-full right-3 left-[68px] z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
              {contactable.map((opt) => {
                const meta = CHANNEL_META[resolveConversationChannel(opt.channel_type, opt.medium ?? undefined)];
                return (
                  <button
                    key={opt.inbox_id}
                    type="button"
                    onClick={() => {
                      setInbox(opt);
                      setInboxOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <Icon name={meta.icon} className="size-4 shrink-0 text-gray-500" />
                    <span className="truncate text-gray-900 dark:text-gray-100">{opt.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-gray-400">{meta.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Message */}
        <div className="min-h-[220px] px-3 py-2">
          <TextEditor
            key={editorKey}
            initialValue={editorValue}
            onChange={(v: any) => setEditorValue(v)}
            placeholder="Write your message here..."
            chatId={`new-message-${editorKey}`}
            className="px-2 py-2 text-sm"
          />
        </div>

        {isWhatsapp && (
          <p className="mx-5 mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
            WhatsApp only delivers free-text messages to customers who messaged you in the last 24 hours. Outside that
            window the message will be marked failed with the reason; template messages are sent from the conversation.
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 bg-gray-50/60 px-5 py-3 dark:border-gray-700 dark:bg-transparent">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={sendMutation.isPending}>
            Discard
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canSend || sendMutation.isPending}
            className="disabled:border-primary/25 disabled:bg-primary/15 disabled:text-primary disabled:opacity-100 disabled:shadow-none"
            onClick={() => sendMutation.mutate()}
          >
            {sendMutation.isPending ? <Loader2 className="mr-1 size-4 animate-spin" /> : null}
            Send
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default NewMessageDialog;
