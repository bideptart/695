import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MessageSquare, Settings2, Search, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { AssistantSwitcher, useSelectedAssistant } from './assistant-switcher';
import { getInboxApiInboxes, updateInboxApiInbox, type InboxApiInbox } from '@/services/api/inbox-api';
import { getChannelTypeKeyForInbox } from '@/lib/channels/channel-type-mapping';
import { getChannelTypeDefinition } from '@/mock/inbox/channel-types';
import Loader from '@/components/custom/loader';

/**
 * Admin > Captain > Inboxes.
 *
 * Modeled directly on Floatchat-web-app's own reference screen for this
 * exact feature (routes/dashboard/captain/assistants/inboxes/Index.vue +
 * ConnectInboxDialog.vue/ConnectInboxForm.vue/InboxCard.vue) -- same
 * "Connected Inboxes" header, "+ Connect a new inbox" button opening a
 * single-select "choose an inbox" dialog, and a per-row "..." menu with
 * just a "Disconnect" action. Copy strings below are taken verbatim from
 * that reference's CAPTAIN.INBOXES.* i18n keys (i18n/locale/en/
 * integrations.json).
 *
 * Was: a UI for captain-api's own legacy, website-widget-only
 * `captain_inboxes` table (its own id space, an "Add Inbox" wizard that
 * created ANOTHER website inbox rather than reusing a real one) --
 * entirely disconnected from inbox-api's real inboxes, so a WhatsApp/
 * Telegram/SMS/Facebook/etc. inbox had no way to get Captain AI replies
 * at all, and a website inbox needed its own separate "migration" step
 * (captain-api's Api::Internal::ProvisioningController) before Captain
 * would touch it.
 *
 * Now: this page reads/writes the REAL inbox-api inbox's
 * Inbox#captain_assistant_id (PATCH /api/inboxes/:id, permitted in
 * Api::InboxesController#inbox_params) -- a plain bigint column,
 * already channel-agnostic on the backend: CaptainAiReplyJob checks
 * Inbox#captain_ai_enabled? (alias for captain_assistant_id?) for EVERY
 * incoming message regardless of channel, so connecting/disconnecting
 * here is the entire "hook this inbox up to Captain" story -- no
 * provisioning step, no separate inbox row, no channel restriction.
 * Since that's a single column (one assistant per inbox, same as the
 * reference's own captain_inboxes association), the "Connect a new
 * inbox" dialog below only offers inboxes with NO assistant attached
 * yet -- to move one over from a different assistant, disconnect it
 * from that assistant's own Inboxes page first.
 *
 * Creating an inbox (including a website one) happens under Channels
 * now, same as every other channel type -- this page only connects an
 * assistant to inboxes that already exist, so the old "Add Inbox"
 * wizard (add-inbox-wizard.tsx) and inline detail view (inbox-detail.tsx)
 * are no longer used from here (left on disk, unreferenced, in case
 * captain-api's own legacy `captain_inboxes`/provisioning system --
 * intentionally untouched by this change -- still needs them elsewhere).
 * The old per-legacy-inbox "Conversations" view is dropped for the same
 * reason: it read captain-api's `captain_inboxes` conversation log,
 * which doesn't exist for a real inbox-api inbox -- Chat already shows
 * real conversations for every inbox regardless of Captain connection.
 */
const CaptainInboxes = () => {
  const { assistants, selectedId, selectAssistant } = useSelectedAssistant();
  const navigate = useNavigate();
  const { inboxId } = useParams<{ inboxId?: string; tab?: string }>();

  // Old bookmarked/linked URLs into the legacy per-inbox view
  // (.../captain/inboxes/:inboxId[/:tab] or
  // .../captain/inboxes/:inboxId/conversations[/:conversationId], see
  // router/index.tsx) now carry a real inbox-api inbox id. This page no
  // longer renders anything inline for one id -- send those straight to
  // that inbox's real Settings screen instead, where Business Hours/
  // CSAT/Collaborators already live channel-agnostically.
  useEffect(() => {
    if (inboxId) navigate(`/channels/inboxes/${inboxId}/settings`, { replace: true });
  }, [inboxId, navigate]);

  const [inboxes, setInboxes] = useState<InboxApiInbox[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchInboxes = async () => {
    setIsLoading(true);
    try {
      const res = await getInboxApiInboxes();
      setInboxes(res.data?.data || []);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || err?.message || 'Failed to load inboxes.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchInboxes();
  }, []);

  const connectedInboxes = useMemo(
    () =>
      inboxes.filter(
        (i) => i.captain_assistant_id != null && String(i.captain_assistant_id) === String(selectedId),
      ),
    [inboxes, selectedId],
  );

  // Only fully-unattached inboxes are offered in the "Connect a new
  // inbox" dialog -- see this file's header comment for why an inbox
  // already connected to a different assistant isn't offered here too.
  const availableInboxes = useMemo(() => inboxes.filter((i) => i.captain_assistant_id == null), [inboxes]);

  const [inboxSearch, setInboxSearch] = useState('');
  const filteredAvailableInboxes = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    if (!q) return availableInboxes;
    return availableInboxes.filter((i) => i.name.toLowerCase().includes(q));
  }, [availableInboxes, inboxSearch]);

  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [connectInboxId, setConnectInboxId] = useState<InboxApiInbox['id'] | null>(null);
  // Captured once, when the dialog opens, instead of read live off
  // `selectedId` at submit time -- previously "Connect" always attached
  // whatever assistant the page-level AssistantSwitcher happened to be
  // showing at that instant, which could have changed (e.g. the user
  // switched assistants on another Captain tab, or this page's own
  // mount-time default) since the user opened the dialog and picked an
  // inbox, so the assistant it connected to could silently differ from
  // the one they intended. Locking it to the dialog's own state, and
  // showing it explicitly with its own picker, removes that ambient
  // dependency.
  const [connectAssistantId, setConnectAssistantId] = useState<string>('');
  const [connectError, setConnectError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);

  const openConnectDialog = () => {
    setConnectInboxId(null);
    setConnectAssistantId(selectedId ? String(selectedId) : '');
    setConnectError('');
    setIsConnectOpen(true);
  };

  const handleConnect = async () => {
    if (!connectInboxId) {
      setConnectError('An inbox selection is required.');
      return;
    }
    if (!connectAssistantId) {
      setConnectError('An assistant selection is required.');
      return;
    }
    setIsConnecting(true);
    try {
      await updateInboxApiInbox(connectInboxId, { inbox: { captain_assistant_id: connectAssistantId } });
      handleAlert({ type: 'success', text: 'The inbox was successfully connected.' });
      setIsConnectOpen(false);
      fetchInboxes();
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text:
          err?.response?.data?.error?.message ||
          err?.message ||
          'An error occurred while connecting the inbox. Please try again.',
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const [inboxToDisconnect, setInboxToDisconnect] = useState<InboxApiInbox | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  const handleDisconnect = async () => {
    if (!inboxToDisconnect) return;
    setIsDisconnecting(true);
    try {
      await updateInboxApiInbox(inboxToDisconnect.id, { inbox: { captain_assistant_id: null } });
      handleAlert({ type: 'success', text: 'The inbox was successfully disconnected.' });
      setInboxToDisconnect(null);
      fetchInboxes();
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text:
          err?.response?.data?.error?.message ||
          err?.message ||
          'There was an error disconnecting the inbox, please try again.',
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  // Redirecting above, nothing of this page's own to render for a
  // single-inbox URL.
  if (inboxId) return null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-5 p-6">
      <div className="flex items-center justify-between gap-3">
        <AssistantSwitcher assistants={assistants} selectedId={selectedId} onSelect={selectAssistant} pageTitle="Connected Inboxes" />
        <Button type="button" variant="primary" onClick={openConnectDialog} disabled={!selectedId}>
          <Plus className="size-4" />
          Connect a new inbox
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</div>
      )}

      {isLoading ? (
        <div className="flex h-20 items-center justify-center text-sm text-gray-500 dark:text-muted-foreground"><Loader variant="blue" size="xs" /></div>
      ) : !selectedId ? (
        <div className="rounded-2xl border border-dashed border-gray-200 px-5 py-6 text-center text-sm text-gray-400 dark:text-muted-foreground dark:border-gray-700">
          Create an assistant first, then come back here to connect inboxes to it.
        </div>
      ) : connectedInboxes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 px-5 py-6 text-center text-sm text-gray-400 dark:text-muted-foreground dark:border-gray-700">
          No inboxes connected to this assistant yet. Use "Connect a new inbox" above to attach one.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {connectedInboxes.map((inbox) => {
            const key = getChannelTypeKeyForInbox(inbox);
            const meta = getChannelTypeDefinition(key);
            return (
              <div key={inbox.id} className="flex items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-700 dark:bg-gray-800">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400">
                    <MessageSquare className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-gray-900 dark:text-foreground">{inbox.name}</div>
                    <div className="mt-1 flex min-w-0 items-center gap-3 text-xs text-gray-500 dark:text-muted-foreground">
                      <span className="truncate">{meta?.label || key}</span>
                      {inbox.channel?.website_url && <span className="truncate">Domain: {inbox.channel.website_url}</span>}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    title="Configure"
                    onClick={() => navigate(`/channels/inboxes/${inbox.id}/settings`)}
                    className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-700"
                  >
                    <Settings2 className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Disconnect"
                    onClick={() => setInboxToDisconnect(inbox)}
                    className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-300 dark:text-muted-foreground hover:bg-red-50 hover:text-red-500 dark:hover:text-red-500 dark:border-gray-600 dark:hover:bg-red-900/30"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={isConnectOpen}
        onOpenChange={(open) => {
          setIsConnectOpen(open);
          if (!open) {
            setConnectInboxId(null);
            setConnectError('');
          }
        }}
      >
        <DialogContent className="w-full max-w-md rounded-2xl p-6">
          <DialogTitle className="text-base font-bold text-gray-950 dark:text-gray-100">Connect an Inbox</DialogTitle>
          <p className="-mt-2 text-sm text-gray-500 dark:text-gray-400">Choose an inbox and an assistant to connect it to.</p>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">AI Assistant</label>
            <select
              value={connectAssistantId}
              onChange={(e) => setConnectAssistantId(e.target.value)}
              className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
            >
              <option value="">Select an assistant</option>
              {assistants.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={inboxSearch}
              onChange={(e) => setInboxSearch(e.target.value)}
              placeholder="Search inboxes..."
              className="pl-9"
            />
          </div>

          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {filteredAvailableInboxes.length === 0 ? (
              <div className="px-1 py-4 text-center text-sm text-gray-400 dark:text-muted-foreground">
                No unconnected inboxes found.
              </div>
            ) : (
              filteredAvailableInboxes.map((inbox) => {
                const key = getChannelTypeKeyForInbox(inbox);
                const meta = getChannelTypeDefinition(key);
                const isSelected = String(connectInboxId) === String(inbox.id);
                return (
                  <button
                    key={inbox.id}
                    type="button"
                    onClick={() => setConnectInboxId(inbox.id)}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-700'
                    }`}
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400">
                      <MessageSquare className="size-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-gray-900 dark:text-foreground">{inbox.name}</div>
                      <div className="truncate text-xs text-gray-500 dark:text-muted-foreground">{meta?.label || key}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {connectError && <p className="text-sm text-red-600">{connectError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsConnectOpen(false)} disabled={isConnecting}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={handleConnect} disabled={isConnecting || !connectInboxId || !connectAssistantId}>
              {isConnecting ? 'Connecting...' : 'Connect'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!inboxToDisconnect} onOpenChange={(open) => !open && setInboxToDisconnect(null)}>
        <DialogContent className="w-full max-w-md rounded-2xl p-6">
          <DialogTitle className="text-base font-bold text-gray-950 dark:text-gray-100">Disconnect Inbox</DialogTitle>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Are you sure you want to disconnect {inboxToDisconnect ? `"${inboxToDisconnect.name}"` : 'this inbox'} from this
            assistant? It will stop receiving automatic AI replies.
          </p>
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={() => setInboxToDisconnect(null)} disabled={isDisconnecting}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDisconnect} disabled={isDisconnecting}>
              {isDisconnecting ? 'Disconnecting...' : 'Disconnect'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CaptainInboxes;
