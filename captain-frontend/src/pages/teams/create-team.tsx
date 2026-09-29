import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTeams, type TeamFormValues } from '@/hooks/channels/use-teams';
import { handleAlert } from '@/lib/utils';
import TeamForm from './team-form';

/**
 * /teams/new -- step 1 of the create flow (name/description/
 * auto-assign). On success navigates to /teams/:id/members to
 * pick the team's agents, same two-step split Floatchat-web-app's wizard
 * uses (CreateTeam.vue -> AddAgents.vue) -- see that file's header
 * comment. No dedicated "Finish" step here (unlike the reference's
 * 3-page wizard): the member step's own Save returns straight to the
 * list with a success toast, matching how this codebase's own inbox
 * creation flow (add-agents-step.tsx) and CreateTeamDialog already
 * confirm success.
 */
const CreateTeam = () => {
  const navigate = useNavigate();
  const { createTeam, isCreating } = useTeams();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleSubmit = async (values: TeamFormValues) => {
    setSubmitError(null);
    try {
      const team = await createTeam(values);
      navigate(`/teams/${team.id}/members`, { state: { isNew: true } });
    } catch (error: any) {
      const message =
        error?.response?.data?.error?.message || error?.message || 'Failed to create team.';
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
        <h2 className="text-lg font-bold text-gray-950 dark:text-white">Create Team</h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Teams let you group agents together so conversations can be assigned to the whole
          group instead of one person. You'll pick members on the next step.
        </p>
      </div>

      <div className="max-w-md">
        <TeamForm
          submitButtonText="Continue"
          submitInProgress={isCreating}
          onSubmit={handleSubmit}
        />
        {submitError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {submitError}
          </div>
        )}
      </div>
    </div>
  );
};

export default CreateTeam;
