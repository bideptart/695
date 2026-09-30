import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export type AgentTagOption = {
  uuid: string;
  name: string;
  email?: string;
};

/** Deterministic avatar color from a uuid, matching the palette
 * channels/inboxes/add-agents-step.tsx already uses for the same purpose. */
const AVATAR_COLORS = ['#6366f1', '#0ea5e9', '#f97316', '#10b981', '#ec4899', '#8b5cf6'];
const colorForUuid = (uuid: string) => {
  let hash = 0;
  for (let i = 0; i < uuid.length; i += 1) hash = (hash * 31 + uuid.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

/**
 * Chip-tag agent picker matching floatchat-web-app's own TagInput +
 * DropdownMenu combo (dashboard/components-next/taginput/TagInput.vue, used
 * by settingsPage/CollaboratorsPage.vue's "Pick agents for the inbox"
 * field): selected agents render as removable pills inside the field
 * itself, an inline search box fills the remaining space, and a dropdown of
 * the remaining agents (each with a colored avatar) opens on focus/click.
 */
const AgentTagInput = ({
  agents,
  selectedIds,
  onToggle,
  placeholder = 'Pick agents for the inbox',
}: {
  agents: AgentTagOption[];
  selectedIds: Set<string>;
  onToggle: (uuid: string) => void;
  placeholder?: string;
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selected = agents.filter((a) => selectedIds.has(a.uuid));
  const q = query.trim().toLowerCase();
  const available = agents.filter((a) => {
    if (selectedIds.has(a.uuid)) return false;
    if (!q) return true;
    return a.name.toLowerCase().includes(q) || (a.email || '').toLowerCase().includes(q);
  });

  const selectAgent = (uuid: string) => {
    onToggle(uuid);
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative">
      <div
        className="flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2 py-1.5 shadow-sm transition-colors hover:border-gray-400 focus-within:border-primary dark:border-border dark:bg-card dark:hover:border-gray-600"
        onClick={() => {
          setIsOpen(true);
          inputRef.current?.focus();
        }}
      >
        {selected.map((a) => (
          <span
            key={a.uuid}
            className="flex h-7 items-center gap-1 rounded-lg bg-gray-100 px-2.5 text-sm text-gray-800 dark:bg-muted dark:text-foreground"
          >
            <span className="max-w-[10rem] truncate">{a.name}</span>
            <X
              className="size-3.5 shrink-0 cursor-pointer text-gray-500 hover:text-gray-800 dark:text-muted-foreground dark:hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                onToggle(a.uuid);
              }}
            />
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsOpen(true)}
          placeholder={selected.length === 0 ? placeholder : ''}
          className="h-7 min-w-[8rem] flex-1 bg-transparent text-sm text-gray-700 outline-none placeholder:text-gray-400 dark:text-foreground dark:placeholder:text-muted-foreground"
        />
      </div>

      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg dark:border-gray-700 dark:bg-[#1a1b1e]">
          {available.length === 0 ? (
            <div className="px-3 py-2.5 text-center text-xs text-gray-400 dark:text-muted-foreground">
              {agents.length === 0 ? 'No team members found.' : 'No more agents to add.'}
            </div>
          ) : (
            available.map((a) => (
              <button
                key={a.uuid}
                type="button"
                onClick={() => selectAgent(a.uuid)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-gray-800 transition-colors hover:bg-gray-50 dark:text-foreground dark:hover:bg-muted"
              >
                <span
                  className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                  style={{ backgroundColor: colorForUuid(a.uuid) }}
                >
                  {(a.name || '?').trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default AgentTagInput;
