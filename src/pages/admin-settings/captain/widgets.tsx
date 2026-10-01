// Captain > Build > Widgets — a library of reusable interactive UI widgets the
// assistant can render to a customer. Ported from Chatwoot's captain/widgets/
// Index.vue. Lists every widget-capable custom tool (widget, api_widget, lead,
// form, button); "Connected" = the tool belongs to an assistant.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, ChevronLeft, ChevronRight, ChevronDown, LayoutDashboard } from 'lucide-react';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import WidgetCard from './widget/WidgetCard';
import WidgetCreatedDialog from './widget/dialogs/WidgetCreatedDialog';
import { DeleteConfirmDialog } from '@/components/captain/DeleteConfirmDialog';
import { createWidget, deleteWidget, listWidgets } from './widget/helpers/api';
import {
  buildStarterWidgetConfig,
  NEW_WIDGET_DEFAULT_TITLE,
  WIDGET_CAPABLE_KINDS,
} from './widget/helpers/templates';
import { draftStore } from './widget/helpers/draft-store';
import type { CustomTool } from './widget/helpers/types';

const PER_PAGE = 25;
const BUILDER_PATH = '/admin-settings/captain/widgets';

type ConnectionFilter = '' | 'connected' | 'not_connected';

const isWidgetCapable = (kind: string) => (WIDGET_CAPABLE_KINDS as readonly string[]).includes(kind);

export default function CaptainWidgets() {
  const navigate = useNavigate();

  // The full account-wide tool list; filtering/pagination happen on the client,
  // matching Chatwoot's unpaginated Widgets page.
  const [allTools, setAllTools] = useState<CustomTool[]>([]);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [connection, setConnection] = useState<ConnectionFilter>('');

  const [createdOpen, setCreatedOpen] = useState(false);
  const [lastCreatedWidget, setLastCreatedWidget] = useState<CustomTool | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomTool | null>(null);

  const fetchWidgets = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setIsLoading(true);
      setError('');
    }
    try {
      const res = await listWidgets();
      setAllTools(res.items);
    } catch (err) {
      setError((err as Error).message || 'Failed to load widgets.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWidgets();
  }, [fetchWidgets]);

  // A widget built in the builder comes back through the draft store. Like
  // Chatwoot's Index.vue#checkPendingDraft, create it straight away (with the
  // draft's name — "New Widget" by default, renamed later from the card menu)
  // and show the "widget created" dialog. No intermediate name/assistant prompt.
  useEffect(() => {
    // pendingCreate is only set once the builder's Save button was actually
    // clicked for this not-yet-created widget — config.widget alone is set the
    // moment "+Custom widget" is clicked (the starter config), before any edit,
    // so that field alone can't tell "the user saved" apart from "they opened
    // and left". claimPendingCreate() takes the slot so a remount cannot POST
    // twice, but keeps the config until create succeeds.
    const draft = draftStore.claimPendingCreate();
    if (!draft?.config?.widget) return;
    (async () => {
      try {
        const createdTool = await createWidget({
          title: draft.title || NEW_WIDGET_DEFAULT_TITLE,
          description: draft.description,
          config: draft.config as { widget: NonNullable<typeof draft.config.widget> },
          assistantId: draft.assistant_id ?? undefined,
        });
        draftStore.clear();
        setLastCreatedWidget(createdTool);
        setCreatedOpen(true);
      } catch (err) {
        draftStore.set({ ...draft, pendingCreate: true });
        handleAlert({ text: (err as Error).message || 'Failed to save widget.', type: 'error' });
      } finally {
        setPage(1);
        fetchWidgets();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every widget-capable tool (widget / api_widget / lead / form / button) —
  // the full set the page shows before search / connection narrow it.
  const widgetTools = useMemo(
    () => allTools.filter((t) => isWidgetCapable(t.kind)),
    [allTools],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return widgetTools.filter((t) => {
      if (connection === 'connected' && t.assistant_id == null) return false;
      if (connection === 'not_connected' && t.assistant_id != null) return false;
      if (q && !(t.title || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [widgetTools, connection, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));

  // Keep the page in range as filters change or rows are deleted.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // A filter/search change starts over from the first page.
  useEffect(() => {
    setPage(1);
  }, [connection, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    [filtered, page],
  );

  const hasActiveFilters = Boolean(search) || Boolean(connection);
  const rangeStart = filtered.length === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const rangeEnd = Math.min(page * PER_PAGE, filtered.length);

  const goToCreate = () => {
    draftStore.set({
      id: null,
      kind: 'widget',
      title: NEW_WIDGET_DEFAULT_TITLE,
      description: '',
      assistant_id: null,
      config: { widget: buildStarterWidgetConfig() },
    });
    navigate(`${BUILDER_PATH}/new`);
  };

  // "Add to an Action" on the just-created-widget dialog: hand this widget's
  // design to the create-action wizard as a new "Show widget" action. The
  // design is copied as-is — the new action gets its own independent snapshot,
  // no link back to the library widget (matches Chatwoot's onAddToAction).
  const handleAddToAction = () => {
    const widget = lastCreatedWidget;
    if (!widget) return;
    const assistantId = widget.assistant_id ?? null;
    draftStore.set({
      id: null,
      kind: 'widget',
      title: widget.title,
      description: widget.description || '',
      assistant_id: assistantId,
      config: { ...(widget.config || {}) },
      wizard_state: {
        action_type: 'show_widget',
        title: widget.title,
        description: widget.description || '',
      },
    });
    const qs = new URLSearchParams({ kind: 'http', from: 'widgets' });
    if (assistantId) qs.set('assistantId', String(assistantId));
    navigate(`/admin-settings/captain/tools/new?${qs.toString()}`);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteWidget(pendingDelete.id);
      handleAlert({ text: 'Widget deleted.', type: 'success' });
      fetchWidgets({ silent: true });
    } catch (err) {
      handleAlert({ text: (err as Error).message || 'Failed to delete widget.', type: 'error' });
    } finally {
      setPendingDelete(null);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-5 p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="text-lg font-bold text-gray-950 dark:text-foreground">Widgets</div>
        <button
          type="button"
          onClick={goToCreate}
          className="btn primary cursor-pointer active:scale-[0.98]"
          style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
        >
          <Plus className="size-4 stroke-[2.5]" />
          <span>Custom widget</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex h-9 w-72 items-center gap-2 rounded-lg border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted px-3 sm:w-96">
          <Search className="size-4 shrink-0 text-gray-400 dark:text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 dark:text-foreground placeholder:text-gray-400 dark:placeholder:text-muted-foreground outline-none"
          />
        </div>
        <div className="relative">
          <select
            value={connection}
            onChange={(e) => setConnection(e.target.value as ConnectionFilter)}
            className="h-9 appearance-none rounded-lg border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted pl-3 pr-8 text-sm text-gray-900 dark:text-foreground outline-none cursor-pointer"
          >
            <option value="">All</option>
            <option value="connected">Connected</option>
            <option value="not_connected">Not connected</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400 dark:text-muted-foreground" />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center py-16"><Loader variant="blue" size="md" /></div>
        ) : !widgetTools.length ? (
          <div className="flex flex-col items-center gap-4 py-16 text-center">
            <LayoutDashboard className="size-10 text-gray-300 dark:text-muted-foreground" />
            <p className="text-base font-medium text-gray-900 dark:text-foreground">No widgets yet</p>
            <p className="max-w-sm text-sm text-gray-500 dark:text-muted-foreground">
              Widgets are interactive cards — forms, buttons, prompts — that your assistant can show to a
              customer mid-conversation.
            </p>
            <button
              type="button"
              onClick={goToCreate}
              className="btn primary cursor-pointer active:scale-[0.98]"
              style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
            >
              <Plus className="size-4 stroke-[2.5]" />
              <span>Create a widget</span>
            </button>
          </div>
        ) : paged.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {paged.map((tool) => (
              <WidgetCard
                key={tool.id}
                tool={tool}
                onEdit={(t) => navigate(`${BUILDER_PATH}/${t.id}`)}
                onDelete={(t) => setPendingDelete(t)}
                onUpdated={() => fetchWidgets({ silent: true })}
                onError={(message) => handleAlert({ text: message, type: 'error' })}
              />
            ))}
          </div>
        ) : hasActiveFilters ? (
          <div className="py-16 text-center text-sm text-gray-500 dark:text-muted-foreground">No widgets match your search.</div>
        ) : null}
      </div>

      {!isLoading && widgetTools.length > 0 && (
        <div className="flex items-center justify-between border-t border-gray-100 dark:border-border pt-3 text-xs text-gray-500 dark:text-muted-foreground">
          <span>
            Showing {rangeStart} – {rangeEnd} of {filtered.length} item{filtered.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-md border border-gray-200 dark:border-border disabled:opacity-40"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-4" />
            </button>
            <span>
              {page} of {totalPages}
            </span>
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-md border border-gray-200 dark:border-border disabled:opacity-40"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}

      <WidgetCreatedDialog open={createdOpen} onOpenChange={setCreatedOpen} onAddToAction={handleAddToAction} />

      <DeleteConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        itemLabel="widget"
        itemName={pendingDelete?.title}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
