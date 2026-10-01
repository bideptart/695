import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, Plus, GitBranch, X, Search, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import { AssistantSwitcher, useSelectedAssistant } from './assistant-switcher';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { BulkSelectBar } from '@/components/captain/BulkSelectBar';
import { BulkDeleteDialog } from '@/components/captain/BulkDeleteDialog';
import { DeleteConfirmDialog } from '@/components/captain/DeleteConfirmDialog';
import RichTextField from './rich-text-field';
import Loader from '@/components/custom/loader';

type Scenario = {
  id: string;
  assistant_id: string;
  title: string;
  description: string | null;
  instruction: string;
  enabled: boolean;
  created_at: string;
};

type ScenarioForm = {
  title: string;
  description: string;
  instruction: string;
  enabled: boolean;
};

const emptyForm: ScenarioForm = {
  title: '',
  description: '',
  instruction: '',
  enabled: true,
};

// Chatwoot-parity: a scenario is a plain descriptive explanation (rich text, no
// tool picker) — the sub-agent gets the assistant's full toolset when it takes
// the conversation over, same as the orchestrator itself.
const scenarioExamples: ScenarioForm[] = [
  {
    title: 'Escalate to Human',
    description: 'Hand off login problems to a human agent that basic troubleshooting can\'t fix',
    instruction:
      '<ol>' +
      '<li>If the customer says they cannot log in, first ask which error message they see.</li>' +
      '<li>Ask them to confirm the email/username they are using to log in.</li>' +
      '<li>Suggest they try resetting their password from the login page and check their spam folder for the reset email.</li>' +
      '<li>Ask them to confirm whether they have tried logging in from a different browser or device.</li>' +
      '<li>If the issue still isn\'t resolved after these steps, let them know a member of the team will take over from here.</li>' +
      '</ol>',
    enabled: true,
  },
];

const CaptainScenarios = () => {
  const { assistants, selectedId, selectAssistant } = useSelectedAssistant();
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ScenarioForm>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [hideSuggestions, setHideSuggestions] = useState(false);

  const fetchScenarios = async (assistantId: string) => {
    if (!assistantId) return;
    setIsLoading(true);
    setError('');
    try {
      const res = await captainFetch(`${CAPTAIN_API_BASE}/assistants/${assistantId}/scenarios`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Failed to load scenarios');
      setScenarios(json.data || []);
      setSelectedIds(new Set());
    } catch (err: any) {
      setError(err?.message || 'Failed to load scenarios');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedId) fetchScenarios(selectedId);
    else setIsLoading(false);
  }, [selectedId]);

  const filteredScenarios = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return scenarios;
    return scenarios.filter((s) =>
      [s.title, s.description || '', s.instruction].some((v) => v.toLowerCase().includes(q)),
    );
  }, [scenarios, search]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setIsModalOpen(true);
  };

  const openEditModal = (s: Scenario) => {
    setEditingId(s.id);
    setForm({
      title: s.title,
      description: s.description || '',
      instruction: s.instruction,
      enabled: s.enabled,
    });
    setError('');
    setIsModalOpen(true);
  };

  const persistScenario = async (
    payload: ScenarioForm,
    id?: string,
  ) => {
    const url = id
      ? `${CAPTAIN_API_BASE}/assistants/${selectedId}/scenarios/${id}`
      : `${CAPTAIN_API_BASE}/assistants/${selectedId}/scenarios`;
    const res = await captainFetch(url, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error((await res.json())?.message || 'Failed to save');
  };

  const handleSave = async () => {
    if (!form.title.trim() || !form.description.trim() || !form.instruction.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      await persistScenario(form, editingId || undefined);
      setIsModalOpen(false);
      fetchScenarios(selectedId);
      handleAlert({ text: editingId ? 'Scenario updated' : 'Scenario created', type: 'success' });
    } catch (err: any) {
      setError(err?.message || 'Failed to save scenario');
      handleAlert({ text: err?.message || 'Failed to save scenario', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const addExample = async (ex: ScenarioForm) => {
    if (!selectedId) return;
    setError('');
    try {
      await persistScenario(ex);
      fetchScenarios(selectedId);
      handleAlert({ text: `Added "${ex.title}"`, type: 'success' });
    } catch (err: any) {
      setError(err?.message || 'Failed to add scenario');
      handleAlert({ text: err?.message || 'Failed to add scenario', type: 'error' });
    }
  };

  const dismissSuggestions = () => {
    setHideSuggestions(true);
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await captainFetch(`${CAPTAIN_API_BASE}/assistants/${selectedId}/scenarios/${id}`, {
        method: 'DELETE',
      });
      setScenarios((prev) => prev.filter((s) => s.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setPendingDeleteId(null);
      handleAlert({ text: 'Scenario deleted', type: 'success' });
    } catch (err: any) {
      setError(err?.message || 'Failed to delete');
      handleAlert({ text: err?.message || 'Failed to delete scenario', type: 'error' });
    } finally {
      setDeletingId(null);
    }
  };

  // Chatwoot has no bulk-delete endpoint either — it Promise.all()s single deletes.
  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setIsBulkDeleting(true);
    try {
      await Promise.all(
        [...selectedIds].map((id) =>
          captainFetch(`${CAPTAIN_API_BASE}/assistants/${selectedId}/scenarios/${id}`, {
            method: 'DELETE',
          }),
        ),
      );
      setScenarios((prev) => prev.filter((s) => !selectedIds.has(s.id)));
      setSelectedIds(new Set());
      handleAlert({ text: 'Scenarios deleted', type: 'success' });
    } catch (err: any) {
      setError(err?.message || 'Failed to delete scenarios');
      handleAlert({ text: err?.message || 'Failed to delete scenarios', type: 'error' });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleToggle = async (s: Scenario) => {
    const next = !s.enabled;
    setScenarios((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: next } : x)));
    try {
      const res = await captainFetch(`${CAPTAIN_API_BASE}/assistants/${selectedId}/scenarios/${s.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (!res.ok) throw new Error('request failed');
      handleAlert({ text: next ? 'Scenario enabled' : 'Scenario disabled', type: 'success' });
    } catch {
      setScenarios((prev) => prev.map((x) => (x.id === s.id ? s : x)));
      handleAlert({ text: 'Could not update the scenario', type: 'error' });
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCardHover = (isHovered: boolean, id: string) => {
    setHoveredCard(isHovered ? id : null);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex h-full w-full flex-col gap-5 p-6">
      <div className="flex items-center justify-between gap-3">
        <AssistantSwitcher assistants={assistants} selectedId={selectedId} onSelect={selectAssistant} pageTitle="Scenarios" />
        <button
          type="button"
          onClick={openCreateModal}
          disabled={!selectedId}
          className="btn primary cursor-pointer active:scale-[0.98]"
          style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
        >
          <Plus className="size-4 stroke-[2.5]" />
          <span>Add a scenario</span>
        </button>
      </div>

      <div className="text-sm text-gray-500 dark:text-muted-foreground">
        Give your assistant some context—like &ldquo;what to do when a user is stuck,&rdquo; or
        &ldquo;how to act during a refund request.&rdquo; Matching conversations are routed to a
        specialised sub-agent.
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</div>
      )}

      {selectedId && scenarios.length === 0 && !hideSuggestions && (
        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-gray-800 dark:text-foreground">Example scenarios</div>
            <button type="button" onClick={dismissSuggestions} className="rounded-md p-1 text-gray-400 dark:text-muted-foreground hover:bg-gray-200 dark:hover:bg-muted">
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-3">
            {scenarioExamples.map((ex) => (
              <div key={ex.title} className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-gray-900 dark:text-foreground">{ex.title}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => addExample(ex)}>
                    Add this
                  </Button>
                </div>
                <div className="mt-1 text-sm text-gray-500 dark:text-muted-foreground">{ex.description}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedId && (
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400 dark:text-muted-foreground" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search scenarios..."
            className="pl-9"
          />
        </div>
      )}

      <BulkSelectBar
        items={filteredScenarios}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onSelectAllLabel={(count, allSelected) =>
          allSelected ? `Unselect all (${count})` : `Select all (${count})`
        }
        selectedCountLabel={(count) => `${count} selected`}
        deleteLabel="Delete"
        onDelete={() => setIsBulkDeleteDialogOpen(true)}
        isDeleting={isBulkDeleting}
      />

      <div className="flex-1 overflow-auto rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-sm text-gray-500 dark:text-gray-400"><Loader variant="blue" size="sm" /></div>
        ) : !selectedId ? (
          <div className="flex h-40 items-center justify-center text-sm text-gray-500 dark:text-muted-foreground">
            Select an assistant to view scenarios.
          </div>
        ) : scenarios.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-sm text-gray-500 dark:text-muted-foreground">
            <GitBranch className="size-6 text-gray-300 dark:text-muted-foreground" />
            No scenarios found. Create or add examples to begin.
          </div>
        ) : filteredScenarios.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-gray-500 dark:text-muted-foreground">
            No scenarios found for this search.
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-border">
            {filteredScenarios.map((s) => {
              const isExpanded = expandedIds.has(s.id);
              return (
                <div
                  key={s.id}
                  className="flex items-start justify-between gap-4 px-5 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50"
                  onMouseEnter={() => handleCardHover(true, s.id)}
                  onMouseLeave={() => handleCardHover(false, s.id)}
                >
                  <div className="flex flex-1 items-start gap-3">
                    <div className="pt-1">
                      <Checkbox
                        checked={selectedIds.has(s.id)}
                        onCheckedChange={() => toggleSelected(s.id)}
                        className={`transition-opacity ${
                          hoveredCard === s.id || selectedIds.size > 0 ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </div>
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-500">
                      <GitBranch className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-gray-950 dark:text-foreground">{s.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            s.enabled ? 'bg-green-50 text-green-700' : 'bg-gray-100 dark:bg-muted text-gray-500 dark:text-muted-foreground'
                          }`}
                        >
                          {s.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      {s.description && <div className="mt-0.5 text-sm text-gray-500 dark:text-muted-foreground">{s.description}</div>}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleExpanded(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleExpanded(s.id);
                          }
                        }}
                        aria-label={isExpanded ? 'Show less' : 'Show more'}
                        className="mt-1 cursor-pointer text-xs text-gray-400 outline-none dark:text-muted-foreground"
                      >
                        <div
                          className={`prose prose-sm max-w-none dark:prose-invert [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 ${isExpanded ? '' : 'line-clamp-2'}`}
                          dangerouslySetInnerHTML={{ __html: s.instruction }}
                        />
                        {!isExpanded && (
                          <ChevronDown className="mx-auto mt-0.5 size-3.5 text-gray-300 dark:text-muted-foreground/70" />
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Switch checked={s.enabled} onCheckedChange={() => handleToggle(s)} />
                    <Button type="button" variant="outline" size="sm" onClick={() => openEditModal(s)}>
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="destructiveOutline"
                      size="sm"
                      disabled={deletingId === s.id}
                      onClick={() => setPendingDeleteId(s.id)}
                    >
                      <Trash2 className="size-3.5" />
                      {deletingId === s.id ? 'Deleting...' : 'Delete'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl p-0">
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 px-6 py-4">
            <DialogTitle className="text-base font-bold text-gray-950 dark:text-gray-100">
              {editingId ? 'Edit scenario' : 'Create a scenario'}
            </DialogTitle>
          </div>

          <div className="flex flex-col gap-5 px-6 py-5">
            <div className="flex flex-col gap-1.5">
              <Label>Title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Enter a name for the scenario"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Description</Label>
              <Input
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Describe how and where this scenario will be used"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>How to handle</Label>
              <RichTextField
                value={form.instruction}
                onChange={(html) => setForm((f) => ({ ...f, instruction: html }))}
                maxLength={2000}
                placeholder="Describe how and where this scenario will be handled"
                minHeight={140}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-gray-200 px-4 py-3 dark:border-gray-700">
              <div>
                <div className="text-sm font-medium text-gray-800 dark:text-gray-200">Enabled</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">Disable to pause this scenario without deleting it</div>
              </div>
              <Switch
                checked={form.enabled}
                onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
              />
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>
            )}
          </div>

          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 px-6 py-4">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={
                isSaving ||
                !form.title.trim() ||
                !form.description.trim() ||
                !form.instruction.trim()
              }
              onClick={handleSave}
              className="bg-blue-600 hover:bg-blue-500 text-white cursor-pointer active:scale-[0.98]"
            >
              {isSaving ? 'Saving...' : editingId ? 'Update changes' : 'Create'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <BulkDeleteDialog
        open={isBulkDeleteDialogOpen}
        onOpenChange={setIsBulkDeleteDialogOpen}
        selectedIds={selectedIds}
        type="scenario"
        onConfirm={handleBulkDelete}
      />

      <DeleteConfirmDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => !open && setPendingDeleteId(null)}
        itemLabel="scenario"
        itemName={scenarios.find((s) => s.id === pendingDeleteId)?.title}
        onConfirm={() => handleDelete(pendingDeleteId!)}
      />
    </div>
  );
};

export default CaptainScenarios;
