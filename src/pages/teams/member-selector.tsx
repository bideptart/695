import { useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useUsersDirectory } from '@/hooks/use-users-directory';

/** Deterministic avatar color from a uuid, same palette/hash as
 * channels/inboxes/add-agents-step.tsx's colorForUuid -- kept as its own
 * copy rather than a shared import since that file's version is scoped
 * to the inbox wizard's own module. */
const AVATAR_COLORS = ['#6366f1', '#0ea5e9', '#f97316', '#10b981', '#ec4899', '#8b5cf6'];
const colorForUuid = (uuid: string) => {
  let hash = 0;
  for (let i = 0; i < uuid.length; i += 1) hash = (hash * 31 + uuid.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

interface MemberSelectorProps {
  selectedUuids: string[];
  onChange: (uuids: string[]) => void;
}

/**
 * Reusable "pick agents for this team" checklist -- the React/Tailwind
 * equivalent of Floatchat-web-app's AgentSelector.vue (search box +
 * select-all + checkbox rows with avatar/name/email), used by both
 * create-team.tsx (name+desc, then this) and edit-team.tsx (this, on its
 * own, seeded from the team's current member_uuids). Directory data comes
 * from useUsersDirectory(), the same hook add-agents-step.tsx uses for the
 * inbox-collaborators picker, so this list is exactly "every agent in the
 * company" -- Team has no notion of its own agent roster to filter by.
 */
const MemberSelector = ({ selectedUuids, onChange }: MemberSelectorProps) => {
  const [search, setSearch] = useState('');
  const directory = useUsersDirectory();

  const agents = (directory.users || []).map((u: any) => ({
    id: String(u.uuid || ''),
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email || u.uuid,
    email: u.email || '',
    avatarColor: colorForUuid(String(u.uuid || '')),
  }));

  const filteredAgents = agents.filter((a) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q);
  });

  const allSelected = agents.length > 0 && selectedUuids.length === agents.length;
  const someSelected = selectedUuids.length > 0 && !allSelected;

  const toggleAgent = (id: string) => {
    onChange(
      selectedUuids.includes(id)
        ? selectedUuids.filter((existing) => existing !== id)
        : [...selectedUuids, id],
    );
  };

  const toggleSelectAll = () => {
    onChange(allSelected ? [] : agents.map((a) => a.id));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
        <Input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search team members..."
          className="pl-9"
        />
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
        <label className="flex cursor-pointer items-center gap-2.5 border-b border-gray-100 bg-gray-50 px-4 py-2 dark:border-gray-800 dark:bg-gray-800/60">
          <Checkbox
            checked={allSelected ? true : someSelected ? 'indeterminate' : false}
            onCheckedChange={toggleSelectAll}
          />
          <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
            Select all
          </span>
        </label>
        <div className="flex max-h-72 flex-col divide-y divide-gray-50 overflow-y-auto dark:divide-gray-800">
          {filteredAgents.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-gray-400">
              No team members found.
            </div>
          ) : (
            filteredAgents.map((a) => (
              <label
                key={a.id}
                className="flex cursor-pointer items-center gap-2.5 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <Checkbox
                  checked={selectedUuids.includes(a.id)}
                  onCheckedChange={() => toggleAgent(a.id)}
                />
                <div
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                  style={{ backgroundColor: a.avatarColor || '#94a3b8' }}
                >
                  {a.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm text-gray-800 dark:text-gray-200">
                    {a.name}
                  </div>
                  <div className="truncate text-xs text-gray-400">{a.email}</div>
                </div>
              </label>
            ))
          )}
        </div>
      </div>

      <p className="text-xs text-gray-400">
        {selectedUuids.length} of {agents.length} member{agents.length === 1 ? '' : 's'} selected
      </p>
    </div>
  );
};

export default MemberSelector;
