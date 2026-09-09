import { getSkills, getUsersSkills } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

export interface RatedSkill {
  skill_id: string;
  name: string;
  description?: string;
  stars: number;
}

export interface SkillOption {
  value: string;
  label: string;
  description?: string;
}

/* The company's skills, as select options. */
export const useSkillsCatalogue = () => {
  const query = useQuery({
    queryKey: ['getSkillsList', { page: 1, limit: 500, forQueue: true }],
    queryFn: () => getSkills({ page: 1, limit: 500 }),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const options: SkillOption[] = useMemo(
    () =>
      (query.data?.data?.data?.result?.rows || []).map((row: any) => ({
        value: String(row?._id),
        label: String(row?.name || ''),
        description: row?.description || '',
      })),
    [query.data],
  );
  return { ...query, options };
};

/* Star ratings for a set of people, keyed by their id. One request, however
   many people are on screen. */
export const useMembersSkills = (userUuids: Array<string | undefined | null>) => {
  const ids = useMemo(
    () =>
      Array.from(new Set(userUuids.map((u) => String(u || '').trim()).filter(Boolean))).sort(),
    [userUuids],
  );
  const query = useQuery({
    queryKey: ['getUsersSkills', ids],
    queryFn: () => getUsersSkills({ user_uuids: ids }),
    enabled: ids.length > 0,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
  const byUser: Record<string, RatedSkill[]> = useMemo(
    () => query.data?.data?.data?.users || {},
    [query.data],
  );
  return { ...query, byUser };
};

export interface QueueRouting {
  required_skills: string[];
  min_stars: number;
  evaluation: 'ALL' | 'ANY';
}

/* Whether a person can take this queue's calls, by the same rule the queue
   service applies: every required skill (or any one of them) at min_stars or
   more. No requirement means everybody qualifies. */
export const holdsQueueSkills = (rated: RatedSkill[] | undefined, routing: QueueRouting) => {
  const required = routing?.required_skills || [];
  if (!required.length) return true;
  const stars = new Map((rated || []).map((r) => [String(r.skill_id), Number(r.stars) || 0]));
  const min = Math.max(1, Number(routing?.min_stars) || 1);
  const hits = required.map((id) => (stars.get(String(id)) || 0) >= min);
  return routing?.evaluation === 'ANY' ? hits.some(Boolean) : hits.every(Boolean);
};

export const queueSkillScore = (rated: RatedSkill[] | undefined, routing: QueueRouting) => {
  const required = routing?.required_skills || [];
  if (!required.length) return 0;
  const stars = new Map((rated || []).map((r) => [String(r.skill_id), Number(r.stars) || 0]));
  const values = required.map((id) => stars.get(String(id)) || 0);
  return routing?.evaluation === 'ANY' ? Math.max(...values) : values.reduce((a, b) => a + b, 0);
};
