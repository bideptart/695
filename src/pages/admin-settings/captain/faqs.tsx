import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, Plus, Search, HelpCircle, Bot, MoreVertical, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { AssistantSwitcher, useSelectedAssistant } from './assistant-switcher';
import { handleAlert } from '@/lib/utils';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { BulkSelectBar } from '@/components/captain/BulkSelectBar';
import { BulkDeleteDialog } from '@/components/captain/BulkDeleteDialog';
import { DeleteConfirmDialog } from '@/components/captain/DeleteConfirmDialog';
import Loader from '@/components/custom/loader';


type Faq = {
  id: string;
  assistant_id: string;
  question: string;
  answer: string;
  created_at: string;
};

const emptyForm = { question: '', answer: '' };
// The Documents page leaves this hint (per assistant) when a document is added,
// so this page knows FAQs are being generated in the background and polls for
// them instead of showing a stale "No FAQs yet" until a manual reload.
const faqPendingKey = (assistantId: string) => `captain_faq_pending_${assistantId}`;
const FAQ_PENDING_WINDOW_MS = 3 * 60 * 1000;
const textAreaClass =
  'w-full resize-none rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700 shadow-sm outline-none transition-all placeholder:text-gray-400 hover:border-primary dark:hover:border-primary focus:border-primary dark:focus:border-primary focus:ring-4 focus:ring-primary/10 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 dark:placeholder:text-gray-400';

const CaptainFaqs = () => {
  const { assistants, selectedId, selectAssistant } = useSelectedAssistant();
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{ question: string; answer: string }>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ totalCount: 0, perPage: 25 });

  // `silent` re-fetches in place (used by the background-generation poll) without
  // flashing the full-page loader or clearing an existing error. Server-paginated,
  // same as Chatwoot's Responses (FAQ) page — one page of results + a total count.
  const fetchFaqs = async (assistantId: string, searchTerm = '', pageNum = 1, opts?: { silent?: boolean }) => {
    if (!assistantId) return;
    if (!opts?.silent) {
      setIsLoading(true);
      setError('');
    }
    try {
      const params = new URLSearchParams({ assistant_id: assistantId, page: String(pageNum) });
      if (searchTerm) params.set('search', searchTerm);
      const res = await captainFetch(`${CAPTAIN_API_BASE}/faqs?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Failed to load FAQs');
      setFaqs(json.data || []);
      setMeta({ totalCount: json.meta?.total_count ?? 0, perPage: json.meta?.per_page ?? 25 });
      setPage(pageNum);
    } catch (err: any) {
      if (!opts?.silent) setError(err?.message || 'Failed to load FAQs');
    } finally {
      if (!opts?.silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedId) {
      setIsLoading(false);
      return;
    }
    // A search or assistant change starts over from page 1.
    const timer = setTimeout(() => fetchFaqs(selectedId, search, 1), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, selectedId]);

  const totalPages = Math.max(1, Math.ceil(meta.totalCount / meta.perPage));
  const rangeStart = meta.totalCount === 0 ? 0 : (page - 1) * meta.perPage + 1;
  const rangeEnd = Math.min(page * meta.perPage, meta.totalCount);
  const goToPage = (p: number) => {
    if (!selectedId || p < 1 || p > totalPages) return;
    fetchFaqs(selectedId, search, p);
  };

  // Poll for freshly-generated FAQs after a document was added on the Documents
  // page. Runs only while the hint is fresh and the list is still empty; stops
  // as soon as FAQs arrive or the window closes.
  useEffect(() => {
    if (!selectedId) return;
    const key = faqPendingKey(selectedId);
    let startedAt = 0;
    try {
      startedAt = Number(localStorage.getItem(key)) || 0;
    } catch {
      startedAt = 0;
    }
    const expired = !startedAt || Date.now() - startedAt > FAQ_PENDING_WINDOW_MS;
    if (expired || faqs.length > 0) {
      if (startedAt) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* ignore */
        }
      }
      return;
    }
    const timer = setInterval(() => {
      if (Date.now() - startedAt > FAQ_PENDING_WINDOW_MS) {
        clearInterval(timer);
        try {
          localStorage.removeItem(key);
        } catch {
          /* ignore */
        }
        return;
      }
      fetchFaqs(selectedId, search, 1, { silent: true });
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, faqs.length]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm(emptyForm);
    setIsModalOpen(true);
  };

  const openEditModal = (faq: Faq) => {
    setEditingId(faq.id);
    setForm({ question: faq.question, answer: faq.answer });
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.question.trim() || !form.answer.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      if (editingId) {
        const res = await captainFetch(`${CAPTAIN_API_BASE}/faqs/${editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        });
        if (!res.ok) throw new Error((await res.json())?.message || 'Failed to update FAQ');
      } else {
        const res = await captainFetch(`${CAPTAIN_API_BASE}/faqs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, assistant_id: selectedId }),
        });
        if (!res.ok) throw new Error((await res.json())?.message || 'Failed to create FAQ');
      }
      setIsModalOpen(false);
      // A new FAQ sorts first (created_at desc); an edit stays on this page.
      fetchFaqs(selectedId, search, editingId ? page : 1);
    } catch (err: any) {
      setError(err?.message || 'Failed to save FAQ');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await captainFetch(`${CAPTAIN_API_BASE}/faqs/${id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) throw new Error('Failed to delete FAQ');
      // Step back a page if that was the last item on it, otherwise reload
      // the current page from the server so the count/pagination stay correct.
      const pageToFetch = faqs.length === 1 && page > 1 ? page - 1 : page;
      fetchFaqs(selectedId, search, pageToFetch);
    } catch (err: any) {
      const message = err?.message || 'Failed to delete FAQ';
      setError(message);
      handleAlert({ type: 'error', text: message });
    } finally {
      setDeletingId(null);
    }
  };

  const handleCardSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCardHover = (isHovered: boolean, id: string) => {
    setHoveredCard(isHovered ? id : null);
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setIsBulkDeleting(true);
    try {
      await Promise.all(
        [...selectedIds].map((id) =>
          captainFetch(`${CAPTAIN_API_BASE}/faqs/${id}`, { method: 'DELETE' }),
        ),
      );
      const hasNoneLeft = faqs.length === selectedIds.size;
      const pageToFetch = hasNoneLeft && page > 1 ? page - 1 : page;
      setSelectedIds(new Set());
      fetchFaqs(selectedId, search, pageToFetch);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete FAQs');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  if (!selectedId && !isLoading) {
    return (
      <div className="flex h-full w-full flex-col gap-5 p-6">
        <div className="flex items-center justify-between gap-3">
          <AssistantSwitcher assistants={assistants} selectedId={selectedId} onSelect={selectAssistant} pageTitle="FAQs" />
          <button
            type="button"
            disabled
            className="btn primary cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
          >
            <Plus className="size-4 stroke-[2.5]" />
            <span>Add FAQ</span>
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-gray-700 dark:bg-gray-800">
          <Bot className="size-10 text-gray-300 dark:text-muted-foreground" />
          <div className="text-base font-bold text-gray-950 dark:text-foreground">No AI Assistant Found</div>
          <p className="max-w-sm text-xs text-gray-500 dark:text-muted-foreground">
            You need to create an AI assistant before you can add FAQs for it to use.
          </p>
          <Link
            to="/admin-settings/captain/assistants"
            className="btn primary inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98]"
            style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
          >
            <Plus className="size-4 stroke-[2.5]" />
            <span>Create Assistant</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col gap-5 p-6">
      <div className="flex items-center justify-between gap-3">
        <AssistantSwitcher assistants={assistants} selectedId={selectedId} onSelect={selectAssistant} pageTitle="FAQs" />
        <button
          type="button"
          onClick={openCreateModal}
          disabled={!selectedId}
          className="btn primary cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
        >
          <Plus className="size-4 stroke-[2.5]" />
          <span>Add FAQ</span>
        </button>
      </div>

      <div className="relative w-full max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400 dark:text-muted-foreground" />
        <Input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search FAQs..."
          className="pl-9"
        />
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</div>
      )}

      <BulkSelectBar
        items={faqs}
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

      <div className="flex-1 overflow-auto rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-sm text-gray-500 dark:text-gray-400"><Loader variant="blue" size="sm" /></div>
        ) : faqs.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-center">
            <HelpCircle className="size-6 text-gray-300 dark:text-gray-600" />
            <div className="text-sm font-medium text-gray-700 dark:text-gray-200">No FAQs yet</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">Click "Add FAQ" to create your first one.</div>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {faqs.map((faq) => (
              <div
                key={faq.id}
                className="flex items-start justify-between gap-4 px-5 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50"
                onMouseEnter={() => handleCardHover(true, faq.id)}
                onMouseLeave={() => handleCardHover(false, faq.id)}
              >
                <div className="flex flex-1 items-start gap-3">
                  <div className="pt-1">
                    <Checkbox
                      checked={selectedIds.has(faq.id)}
                      onCheckedChange={() => handleCardSelect(faq.id)}
                      className={`transition-opacity ${
                        hoveredCard === faq.id || selectedIds.size > 0 ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-gray-950 dark:text-gray-100">{faq.question}</div>
                    <div className="mt-1 text-sm text-gray-600 dark:text-gray-300">{faq.answer}</div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={deletingId === faq.id}
                      className="flex size-7 items-center justify-center rounded-md text-gray-400 outline-none hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                    >
                      <MoreVertical className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="dark:border-gray-700 dark:bg-gray-800">
                      <DropdownMenuItem onClick={() => openEditModal(faq)} className="dark:text-gray-200 dark:focus:bg-gray-700">
                        <Pencil className="size-3.5" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => setPendingDeleteId(faq.id)}>
                        <Trash2 className="size-3.5" />
                        {deletingId === faq.id ? 'Deleting...' : 'Delete'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {!isLoading && faqs.length > 0 && (
        <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
          <span>
            Showing {rangeStart} – {rangeEnd} of {meta.totalCount} item{meta.totalCount === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-md border border-gray-200 dark:border-gray-700 disabled:opacity-40"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
            >
              <ChevronLeft className="size-4" />
            </button>
            <span>
              {page} of {totalPages}
            </span>
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-md border border-gray-200 dark:border-gray-700 disabled:opacity-40"
              disabled={page >= totalPages}
              onClick={() => goToPage(page + 1)}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="w-full max-w-lg rounded-2xl p-6">
          <DialogTitle className="text-base font-bold text-gray-950 dark:text-gray-100">
            {editingId ? 'Edit FAQ' : 'Add FAQ'}
          </DialogTitle>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label>Question</Label>
              <Input
                type="text"
                value={form.question}
                onChange={(e) => setForm((f) => ({ ...f, question: e.target.value }))}
                placeholder="e.g. What are your business hours?"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Answer</Label>
              <textarea
                value={form.answer}
                onChange={(e) => setForm((f) => ({ ...f, answer: e.target.value }))}
                rows={4}
                className={textAreaClass}
                placeholder="e.g. We're open Monday to Friday, 9am to 6pm."
              />
            </div>

          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={isSaving || !form.question.trim() || !form.answer.trim()}
              onClick={handleSave}
              className="bg-blue-600 hover:bg-blue-500 text-white cursor-pointer active:scale-[0.98]"
            >
              {isSaving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <BulkDeleteDialog
        open={isBulkDeleteDialogOpen}
        onOpenChange={setIsBulkDeleteDialogOpen}
        selectedIds={selectedIds}
        type="faq"
        onConfirm={handleBulkDelete}
      />

      <DeleteConfirmDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => !open && setPendingDeleteId(null)}
        itemLabel="FAQ"
        onConfirm={() => handleDelete(pendingDeleteId!)}
      />
    </div>
  );
};

export default CaptainFaqs;
