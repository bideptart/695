import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  ChevronDown,
  SlidersHorizontal,
  Trash2,
  Inbox as InboxIconLucide,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { useInboxes } from '@/hooks/channels/use-inboxes';
import { getChannelTypeDefinition } from '@/mock/inbox/channel-types';
import type { ChannelTypeKey } from '@/interfaces/channel-interface';
import InboxAvatar from '@/components/custom/inbox-avatar';
import AlertConfirm from '@/components/custom/alert-confirm';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import '@/components/mcm/mcm-page.css';

// Channel types with a real settings page wired up at
// /channels/inboxes/:inboxId/settings (see InboxSettingsRoute) — every
// other channel type's settings button below stays disabled with a
// "coming soon" title. 'website' -> website-inbox-settings.tsx;
// 'facebook'/'instagram' -> social-inbox-settings.tsx (see project doc
// facebook-instagram-inbox-settings-build.md).
//
// Business-hours/CSAT-parity gap audit: 'telegram'/'whatsapp'/'sms' added
// -- these channel types had NO settings screen at all (this list gated
// them to a permanently-disabled "coming soon" button), so Business
// Hours/CSAT/Collaborators were unreachable for them even though the
// backend already handles all three the same way for every channel type
// (Inbox's columns aren't channel-specific — see Api::InboxesController#
// inbox_params/#update_inbox_working_hours). ->
// telegram-inbox-settings.tsx / whatsapp-inbox-settings.tsx (covers
// Channel::Whatsapp, Channel::WhatsappInfobip, and Channel::TwilioSms
// with medium 'whatsapp' -- see channel-type-mapping.ts's
// getChannelTypeKeyForInbox) / sms-inbox-settings.tsx (covers
// Channel::Sms and Channel::TwilioSms with medium 'sms').
const SETTINGS_SUPPORTED_CHANNEL_TYPES: ChannelTypeKey[] = [
  'website',
  'facebook',
  'instagram',
  'rcs',
  'email',
  'telegram',
  'whatsapp',
  'sms',
];

/**
 * Activity → Channels. Lists configured inboxes grouped by channel type;
 * "Add Inbox" now navigates into the routed wizard at
 * src/pages/channels/inboxes/* (see router/index.tsx's `channels` route)
 * instead of opening a Dialog — see that directory's wizard-shell.tsx for
 * why (deep-linkable per-step URLs). This is deliberately separate from
 * Chat's existing "CHANNELS" sidebar section (src/pages/messenger/sidebar)
 * — that section groups a chat thread by channel inside the messenger UI;
 * this page is the channel/inbox *configuration* surface the requirement
 * doc describes.
 */
const Channels = () => {
  const navigate = useNavigate();
  const { groupedInboxes, totalCount, search, setSearch, deleteInbox, isLoading } = useInboxes();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const groupEntries = Object.entries(groupedInboxes);
  const pendingDeleteInbox = pendingDeleteId
    ? groupEntries.flatMap(([, rows]) => rows).find((inbox) => inbox.id === pendingDeleteId)
    : null;

  const handleConfirmDelete = async () => {
    if (!pendingDeleteId) return;
    const name = pendingDeleteInbox?.name || 'Inbox';
    setIsDeleting(true);
    try {
      await deleteInbox(pendingDeleteId);
      handleAlert({ type: 'success', text: `"${name}" was deleted.` });
      setPendingDeleteId(null);
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || `Failed to delete "${name}". Please try again.`,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-5 overflow-y-auto p-6">
      <div>
        <h2 className="text-lg font-bold text-gray-950 dark:text-white">Inboxes</h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          A channel is the mode of communication your customer chooses to interact with you. An
          inbox is where you manage interactions for a specific channel. It can include
          communications from various sources such as email, live chat, and social media.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search inboxes..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-400">
            {totalCount} inbox{totalCount === 1 ? '' : 'es'}
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => navigate('/channels/inboxes/new')}
          >
            <Plus className="size-3.5" />
            Add Inbox
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center py-10">
          <Loader variant="blue" size="md" />
        </div>
      ) : groupEntries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-200 px-5 py-10 text-center dark:border-gray-700">
          <InboxIconLucide className="size-8 text-gray-300" />
          <p className="text-sm font-medium text-gray-600">
            {search ? `No inboxes match "${search}".` : 'No inboxes yet.'}
          </p>
          {!search && (
            <p className="text-xs text-gray-400">Click "Add Inbox" to create your first one.</p>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-4">
          {groupEntries.map(([channelType, rows]) => {
            const meta = getChannelTypeDefinition(channelType);
            const isCollapsed = collapsedGroups[channelType];
            return (
              <div
                key={channelType}
                className="rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [channelType]: !prev[channelType] }))
                  }
                  className="flex w-full items-center justify-between gap-2 px-4 py-3"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-200">
                    <Icon
                      name={(meta?.icon || 'ChatLine') as IconType}
                      className="size-4 text-gray-400"
                    />
                    {meta?.label || channelType}
                    <span className="font-normal text-gray-400">
                      {rows.length} inbox{rows.length === 1 ? '' : 'es'}
                    </span>
                  </span>
                  <ChevronDown
                    className={`size-4 text-gray-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                  />
                </button>
                {!isCollapsed && (
                  <div className="flex flex-col divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-700 dark:border-gray-700">
                    {rows.map((inbox) => (
                      <div
                        key={inbox.id}
                        className="flex items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <InboxAvatar
                            inboxId={inbox.id}
                            name={inbox.name}
                            avatarUrl={inbox.avatarUrl}
                            fallbackIcon={(meta?.icon || 'ChatLine') as IconType}
                            size={36}
                            radiusClassName="rounded-lg"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-gray-900 dark:text-white">
                              {inbox.name}
                            </div>
                            <div className="truncate text-xs text-gray-400">
                              {meta?.label || inbox.channelType}
                              {inbox.identifier ? ` · ${inbox.identifier}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            title={
                              SETTINGS_SUPPORTED_CHANNEL_TYPES.includes(inbox.channelType)
                                ? 'Inbox settings'
                                : 'Inbox settings (coming soon)'
                            }
                            disabled={!SETTINGS_SUPPORTED_CHANNEL_TYPES.includes(inbox.channelType)}
                            onClick={() => {
                              if (SETTINGS_SUPPORTED_CHANNEL_TYPES.includes(inbox.channelType)) {
                                navigate(`/channels/inboxes/${inbox.id}/settings`);
                              }
                            }}
                            className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-700"
                          >
                            <SlidersHorizontal className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete inbox"
                            onClick={() => setPendingDeleteId(inbox.id)}
                            className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-300 hover:bg-red-50 hover:text-red-500 dark:border-gray-600 dark:hover:bg-red-900/30"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AlertConfirm
        open={Boolean(pendingDeleteId)}
        setOpen={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
        headerText="Delete this inbox?"
        descriptionTextComp={
          <div className="text-sm text-gray-600 dark:text-gray-300">
            This permanently deletes <strong>{pendingDeleteInbox?.name || 'this inbox'}</strong> and every
            conversation in it. This can&apos;t be undone.
          </div>
        }
        confirmBtnText="Yes, delete this inbox"
        closeBtnText="Cancel"
        apiLoading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};

export default Channels;
