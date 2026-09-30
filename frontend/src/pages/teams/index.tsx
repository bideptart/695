import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, Pencil, Trash2, Users as UsersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTeams } from '@/hooks/channels/use-teams';
import AlertConfirm from '@/components/custom/alert-confirm';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';

/**
 * Admin > Teams -- /teams. Its own top-level Admin section (a sibling of
 * Channels, not nested under it -- moved here per the build request after
 * an initial pass put it under Channels), shaped the same way Channels'
 * own "All Inboxes" list is (search bar, count, "Add" button, AlertConfirm
 * for delete -- see pages/channels/index.tsx). Ports Floatchat-web-app's
 * Settings > Teams list (routes/dashboard/settings/teams/Index.vue) --
 * see teams.routes.js's Vue equivalent for the create/edit-then-add-
 * members flow this points into (create-team.tsx / edit-team.tsx /
 * team-members.tsx).
 */
const TeamsPage = () => {
  const navigate = useNavigate();
  const { filteredTeams, totalCount, search, setSearch, isLoading, deleteTeam, isDeleting } =
    useTeams();
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);

  const pendingDeleteTeam = pendingDeleteId
    ? filteredTeams.find((t) => t.id === pendingDeleteId)
    : null;

  const handleConfirmDelete = async () => {
    if (!pendingDeleteId) return;
    const name = pendingDeleteTeam?.name || 'Team';
    try {
      await deleteTeam(pendingDeleteId);
      handleAlert({ type: 'success', text: `"${name}" was deleted.` });
      setPendingDeleteId(null);
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text:
          err?.response?.data?.error?.message ||
          err?.message ||
          `Failed to delete "${name}". Please try again.`,
      });
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-5 overflow-y-auto p-6">
      <div>
        <h2 className="text-lg font-bold text-gray-950 dark:text-white">Teams</h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Group agents into teams so conversations can be assigned to the group instead of one
          person. Add members to a team from its own page.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search teams..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-400">
            {totalCount} team{totalCount === 1 ? '' : 's'}
          </span>
          <Button type="button" variant="primary" size="sm" onClick={() => navigate('/teams/new')}>
            <Plus className="size-3.5" />
            Add Team
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center py-10">
          <Loader variant="blue" size="md" />
        </div>
      ) : filteredTeams.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-200 px-5 py-10 text-center dark:border-gray-700">
          <UsersIcon className="size-8 text-gray-300" />
          <p className="text-sm font-medium text-gray-600">
            {search ? `No teams match "${search}".` : 'No teams yet.'}
          </p>
          {!search && (
            <p className="text-xs text-gray-400">Click "Add Team" to create your first one.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white dark:divide-gray-700 dark:border-gray-700 dark:bg-gray-800">
          {filteredTeams.map((team) => (
            <div key={team.id} className="flex items-center justify-between gap-4 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 dark:border-gray-600">
                  <UsersIcon className="size-4 text-gray-400" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium capitalize text-gray-900 dark:text-white">
                    {team.name}
                  </div>
                  <div className="truncate text-xs text-gray-400">
                    {team.description || 'No description'} · {team.memberUuids.length} member
                    {team.memberUuids.length === 1 ? '' : 's'}
                    {team.allowAutoAssign ? ' · Auto-assign on' : ''}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  title="Edit team"
                  onClick={() => navigate(`/teams/${team.id}/edit`)}
                  className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-700"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete team"
                  onClick={() => setPendingDeleteId(team.id)}
                  className="flex size-8 items-center justify-center rounded-lg border border-gray-200 text-gray-300 hover:bg-red-50 hover:text-red-500 dark:border-gray-600 dark:hover:bg-red-900/30"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <AlertConfirm
        open={Boolean(pendingDeleteId)}
        setOpen={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
        headerText="Delete this team?"
        descriptionTextComp={
          <div className="text-sm text-gray-600 dark:text-gray-300">
            This permanently deletes <strong>{pendingDeleteTeam?.name || 'this team'}</strong>.
            Conversations assigned to it become unassigned. This can&apos;t be undone.
          </div>
        }
        confirmBtnText="Yes, delete this team"
        closeBtnText="Cancel"
        apiLoading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};

export default TeamsPage;
