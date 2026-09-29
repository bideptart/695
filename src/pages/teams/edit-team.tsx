import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTeams, type TeamFormValues } from '@/hooks/channels/use-teams';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import TeamForm from './team-form';

/**
 * /teams/:teamId/edit -- editing name/description/auto-assign
 * for an existing team. On success navigates to the member-selector step
 * (/teams/:teamId/members), same as create's flow and matching
 * Floatchat-web-app's EditTeam.vue -> "settings_teams_edit_members".
 */
const EditTeam = () => {
  const navigate = useNavigate();
  const { teamId } = useParams<{ teamId: string }>();
  const { getTeam, updateTeam, isUpdating, isLoading } = useTeams();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const team = teamId ? getTeam(teamId) : undefined;

  const handleSubmit = async (values: TeamFormValues) => {
    if (!teamId) return;
    setSubmitError(null);
    try {
      await updateTeam(teamId, values);
      handleAlert({ type: 'success', text: `"${values.name}" was updated.` });
      navigate(`/teams/${teamId}/members`);
    } catch (error: any) {
      const message =
        error?.response?.data?.error?.message || error?.message || 'Failed to update team.';
      setSubmitError(message);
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
        <h2 className="text-lg font-bold text-gray-950 dark:text-white">Edit Team</h2>
      </div>

      <div className="max-w-md">
        {isLoading || !team ? (
          <div className="flex items-center justify-center py-10">
            <Loader variant="blue" size="md" />
          </div>
        ) : (
          <TeamForm
            initialValues={{
              name: team.name,
              description: team.description,
              allowAutoAssign: team.allowAutoAssign,
            }}
            submitButtonText="Save & continue"
            submitInProgress={isUpdating}
            onSubmit={handleSubmit}
          />
        )}
        {submitError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {submitError}
          </div>
        )}
      </div>
    </div>
  );
};

export default EditTeam;
