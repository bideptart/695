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
  /* 1-10 between queues that share people; 5 when unset. */
  priority?: number;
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

/* How far a person meets the queue's requirement: 2 = at the queue's minimum,
   1 = holds the skills at one star or more, 0 = does not hold them. The ring
   widens from 2 to 1 to none, one notch per round. */
export const queueSkillStage = (rated: RatedSkill[] | undefined, routing: QueueRouting) => {
  if (!routing?.required_skills?.length) return 2;
  if (holdsQueueSkills(rated, routing)) return 2;
  if (holdsQueueSkills(rated, { ...routing, min_stars: 1 })) return 1;
  return 0;
};

/* 0..1: how strongly a person fits the required skills, for ordering. */
export const queueSkillFit = (rated: RatedSkill[] | undefined, routing: QueueRouting) => {
  const n = routing?.required_skills?.length || 0;
  if (!n) return 1;
  const top = routing.evaluation === 'ANY' ? 5 : 5 * n;
  return Math.max(0, Math.min(1, queueSkillScore(rated, routing) / top));
};

export interface WidenRound {
  round: number;
  fromSeconds: number;
  tiersUpTo: number;
  /* Minimum stars in this round; 0 means the requirement is dropped. */
  bar: number;
}

/* The rounds a widening queue goes through, in lockstep on both axes: each
   round adds the next tier and drops the skill bar one notch (minimum stars,
   then one star, then none). Mirrors skill_stages() in the queue picker. */
export const widenLadder = ({
  tiers,
  routing,
  widenAfterSeconds,
}: {
  tiers: number[];
  routing: QueueRouting;
  widenAfterSeconds: number;
}): WidenRound[] => {
  const levels = Array.from(new Set(tiers.map((t) => Math.max(1, Number(t) || 1)))).sort(
    (a, b) => a - b,
  );
  if (!levels.length) levels.push(1);
  const required = routing?.required_skills?.length > 0;
  const min = Math.max(1, Math.min(5, Number(routing?.min_stars) || 1));
  const stages = required ? (min > 1 ? [min, 1, 0] : [1, 0]) : [0];
  const rounds = Math.max(levels.length, stages.length);
  const step = Math.max(0, Number(widenAfterSeconds) || 0);
  return Array.from({ length: rounds }, (_, i) => ({
    round: i + 1,
    fromSeconds: i * step,
    tiersUpTo: levels[Math.min(i, levels.length - 1)],
    bar: stages[Math.min(i, stages.length - 1)],
  }));
};
