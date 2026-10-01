import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createInboxApiTeam,
  deleteInboxApiTeam,
  getInboxApiTeamMembers,
  getInboxApiTeams,
  setInboxApiTeamMembers,
  updateInboxApiTeam,
  type InboxApiTeam,
} from '@/services/api/inbox-api';

/**
 * Real, inbox-api-backed state for Admin > Channels > Teams (see
 * pages/teams/*), mirroring hooks/channels/use-inboxes.ts's own
 * shape/conventions (react-query on the same `['inbox-api', 'teams']`
 * query key use-chat-nav.ts already reads for the Chat sidebar's TEAMS
 * section and create-team-dialog.tsx already invalidates, so creating/
 * editing/deleting a team here keeps that sidebar in sync for free).
 */
export interface Team {
  id: number;
  name: string;
  description: string;
  allowAutoAssign: boolean;
  memberUuids: string[];
}

export interface TeamFormValues {
  name: string;
  description?: string;
  allowAutoAssign?: boolean;
}

const mapTeam = (team: InboxApiTeam): Team => ({
  id: team.id,
  name: team.name,
  description: team.description || '',
  allowAutoAssign: Boolean(team.allow_auto_assign),
  memberUuids: team.member_uuids || [],
});

const buildTeamPayload = (values: TeamFormValues) => ({
  team: {
    name: values.name.trim(),
    description: values.description?.trim() || undefined,
    allow_auto_assign: Boolean(values.allowAutoAssign),
  },
});

export const TEAMS_QUERY_KEY = ['inbox-api', 'teams'];

export const useTeams = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  const teamsQuery = useQuery({
    queryKey: TEAMS_QUERY_KEY,
    queryFn: () => getInboxApiTeams(),
    select: (res) => res.data?.data ?? [],
  });

  const teams: Team[] = useMemo(() => (teamsQuery.data ?? []).map(mapTeam), [teamsQuery.data]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (team) =>
        team.name.toLowerCase().includes(q) || team.description.toLowerCase().includes(q),
    );
  }, [teams, search]);

  const invalidateTeams = () => queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY });

  const createMutation = useMutation({
    mutationFn: async (values: TeamFormValues) => {
      const res = await createInboxApiTeam(buildTeamPayload(values));
      return mapTeam(res.data.data);
    },
    onSuccess: invalidateTeams,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, values }: { id: number | string; values: TeamFormValues }) => {
      const res = await updateInboxApiTeam(id, buildTeamPayload(values));
      return mapTeam(res.data.data);
    },
    onSuccess: invalidateTeams,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number | string) => {
      await deleteInboxApiTeam(id);
    },
    onSuccess: invalidateTeams,
  });

  return {
    teams,
    filteredTeams,
    totalCount: teams.length,
    search,
    setSearch,
    isLoading: teamsQuery.isLoading,
    getTeam: (id: number | string) => teams.find((team) => String(team.id) === String(id)),
    createTeam: (values: TeamFormValues) => createMutation.mutateAsync(values),
    isCreating: createMutation.isPending,
    updateTeam: (id: number | string, values: TeamFormValues) =>
      updateMutation.mutateAsync({ id, values }),
    isUpdating: updateMutation.isPending,
    deleteTeam: (id: number | string) => deleteMutation.mutateAsync(id),
    isDeleting: deleteMutation.isPending,
  };
};

/**
 * Member management for a single team (Admin > Channels > Teams' member-
 * selector step, pages/teams/team-members.tsx) -- GET the current
 * member_uuids, then PUT the full desired list on submit (full-replace
 * semantics: unchecking an agent removes them, matching
 * Api::Teams::MembersController#update / Floatchat-web-app's own
 * TeamMembersController#update -- see setInboxApiTeamMembers's own
 * comment for why this always uses PUT rather than the add-only POST).
 */
export const useTeamMembers = (teamId: number | string | undefined) => {
  const queryClient = useQueryClient();

  const membersQuery = useQuery({
    queryKey: ['inbox-api', 'teams', String(teamId), 'members'],
    queryFn: () => getInboxApiTeamMembers(teamId as string),
    enabled: Boolean(teamId),
    select: (res) => res.data?.data ?? [],
  });

  const setMembersMutation = useMutation({
    mutationFn: async (userUuids: string[]) => {
      if (!teamId) return [] as string[];
      const res = await setInboxApiTeamMembers(teamId, userUuids);
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TEAMS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'teams', String(teamId), 'members'] });
    },
  });

  return {
    memberUuids: membersQuery.data ?? [],
    isLoading: membersQuery.isLoading,
    setMembers: (userUuids: string[]) => setMembersMutation.mutateAsync(userUuids),
    isSaving: setMembersMutation.isPending,
  };
};
