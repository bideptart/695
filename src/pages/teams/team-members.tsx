import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTeams, useTeamMembers } from '@/hooks/channels/use-teams';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import MemberSelector from './member-selector';

/**
 * /teams/:teamId/members -- the member-assignment step shared by
 * both the create flow (create-team.tsx navigates here right after
 * POST /api/teams) and the edit flow (edit-team.tsx navigates here after
 * PATCH). Seeds the checklist from the team's current member_uuids
 * (empty for a brand-new team) and always PUTs the FULL selected list on
 * Save -- see hooks/channels/use-teams.ts's useTeamMembers for why this
 * is full-replace rather than add-only. This is the "different users can
 * be selected under one team" piece of the request.
 */
const TeamMembersPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { teamId } = useParams<{ teamId: string }>();
  const { getTeam } = useTeams();
  const { memberUuids, isLoading, setMembers, isSaving } = useTeamMembers(teamId);
  const [selected, setSelected] = useState<string[]>([]);
  const [hasSeeded, setHasSeeded] = useState(false);

  const team = teamId ? getTeam(teamId) : undefined;
  const isNew = Boolean((location.state as { isNew?: boolean } | null)?.isNew);

  // Seed the checklist once the real member_uuids come back -- not on
  // every render, so the agent's in-progress clicks aren't clobbered by a
  // refetch (e.g. right after Save invalidates this same query).
  useEffect(() => {
    if (!isLoading && !hasSeeded) {
      setSelected(memberUuids);
      setHasSeeded(true);
    }
  }, [isLoading, hasSeeded, memberUuids]);

  const handleSave = async () => {
    try {
      await setMembers(selected);
      handleAlert({
        type: 'success',
        text: `${selected.length} member${selected.length === 1 ? '' : 's'} saved to "${team?.name || 'team'}".`,
      });
      navigate('/teams');
    } catch (error: any) {
      const message =
        error?.response?.data?.error?.message || error?.message || 'Failed to save members.';
      handleAlert({ type: 'error', text: message });
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-5 overflow-y-auto p-6">
      <div>
        <button
          type="button"
          onClick={() => navigate('/teams')}
          className="mb-3 flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
        >
          <ArrowLeft className="size-3.5" />
          Back to Teams
        </button>
        <h2 className="text-lg font-bold text-gray-950 dark:text-white">
          {isNew ? 'Add members' : 'Edit members'}
          {team?.name ? ` — ${team.name}` : ''}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Pick which agents belong to this team. Conversations assigned to the team become
          visible to everyone selected here.
        </p>
      </div>

      <div className="max-w-lg">
        {isLoading && !hasSeeded ? (
          <div className="flex items-center justify-center py-10">
            <Loader variant="blue" size="md" />
          </div>
        ) : (
          <MemberSelector selectedUuids={selected} onChange={setSelected} />
        )}

        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/teams')}>
            {isNew ? 'Skip for now' : 'Cancel'}
          </Button>
          <Button type="button" variant="primary" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default TeamMembersPage;
