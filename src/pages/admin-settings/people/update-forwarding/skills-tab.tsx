import StarRating from '@/components/custom/star-rating';
import { handleAlert } from '@/lib/utils';
import { getSkills, getUserSkills, setUserSkills } from '@/services/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

interface SkillsTabProps {
  userUuid?: string;
  personName?: string;
  /* Told whenever there are ratings not yet saved, so closing can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

/* Rate one person on every skill in the catalogue. Saved on its own, apart
   from the rest of the profile, because a rating is a routing change and
   should land the moment the admin confirms it. */
const SkillsTab = ({ userUuid, personName, onDirtyChange }: SkillsTabProps) => {
  const queryClient: any = useQueryClient();
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState<Record<string, number>>({});

  const catalogue = useQuery({
    queryKey: ['getSkillsList', { page: 1, limit: 500, forPerson: true }],
    queryFn: () => getSkills({ page: 1, limit: 500 }),
    refetchOnWindowFocus: false,
  });
  const mine = useQuery({
    queryKey: ['getUserSkills', userUuid],
    queryFn: () => getUserSkills({ user_uuid: userUuid }),
    enabled: Boolean(userUuid),
    refetchOnWindowFocus: false,
  });

  const skills: any[] = useMemo(
    () => catalogue?.data?.data?.data?.result?.rows || [],
    [catalogue?.data],
  );

  useEffect(() => {
    const rows: any[] = mine?.data?.data?.data?.skills || [];
    const next: Record<string, number> = {};
    rows.forEach((row) => {
      next[String(row?.skill_id)] = Number(row?.stars) || 0;
    });
    setRatings(next);
    setSaved(next);
  }, [mine?.data]);

  const dirty = useMemo(() => {
    const keys = new Set([...Object.keys(ratings), ...Object.keys(saved)]);
    return Array.from(keys).some((key) => (ratings[key] || 0) !== (saved[key] || 0));
  }, [ratings, saved]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty]);
  useEffect(() => () => onDirtyChange?.(false), []);

  const { mutate: save, isPending } = useMutation({
    mutationFn: setUserSkills,
    onSuccess: () => {
      handleAlert({ text: 'Skills saved', type: 'success' });
      setSaved(ratings);
      queryClient.invalidateQueries({ queryKey: ['getUserSkills', userUuid] });
      queryClient.invalidateQueries({ queryKey: ['getSkillsList'] });
    },
  });

  const onSave = () => {
    save({
      user_uuid: userUuid,
      skills: Object.entries(ratings)
        .filter(([, stars]) => stars > 0)
        .map(([skill_id, stars]) => ({ skill_id, stars })),
    });
  };

  const ratedCount = Object.values(ratings).filter((stars) => stars > 0).length;

  /* Under their category headings, so a gap reads at a glance: a person
     with no Language rating at all is obvious here. */
  const groups = useMemo(() => {
    const order = new Map<string, { name: string; sort: number; skills: any[] }>();
    skills.forEach((skill) => {
      const key = String(skill?.category_id || '');
      const group = order.get(key) || {
        name: String(skill?.category_name || 'General'),
        sort: Number(skill?.category_sort) || 0,
        skills: [],
      };
      group.skills.push(skill);
      order.set(key, group);
    });
    return Array.from(order.values()).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }, [skills]);

  if (!userUuid) {
    return (
      <section className="pep-sec">
        <p className="pep-sec-d">Save this person first, then come back here to rate their skills.</p>
      </section>
    );
  }

  return (
    <section className="pep-sec">
      <div className="pep-skhead">
        <div>
          <h3>
            Skills <span className="pk-ro">Saves on its own</span>
          </h3>
          <p className="pep-sec-d">
            Rate {personName || 'this person'} on each skill: 1 star means they can cover it, 5
            means they are the best choice. A queue that asks for a skill rings the highest-rated
            free person first. Leave a skill unrated if they do not handle it. Ratings are
            saved with Save skills, straight away; Save changes does not save them.
          </p>
        </div>
        <div className="pep-skhead-act">
          {dirty && <span className="pep-unsaved">Unsaved changes</span>}
          <button
            type="button"
            className="pk-btn sm primary"
            disabled={!dirty || isPending}
            onClick={onSave}
          >
            {isPending ? 'Saving…' : 'Save skills'}
          </button>
        </div>
      </div>

      {catalogue.isLoading || mine.isLoading ? (
        <p className="pep-sec-d">Loading skills…</p>
      ) : catalogue.isError || mine.isError ? (
        <p className="pep-note is-bad" role="alert">
          Could not load skills.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              catalogue.refetch();
              mine.refetch();
            }}
          >
            Try again
          </button>
        </p>
      ) : skills.length === 0 ? (
        <div className="pep-empty">
          No skills yet. Add them under{' '}
          <Link to="/admin-settings/phone/skills" className="mcm-link">
            Phone System → Skills
          </Link>
          , then rate people here.
        </div>
      ) : (
        <div className="pep-sktbl">
          <div className="pep-skrow pep-skcol" aria-hidden="true">
            <span>Skill</span>
            <span>Rating</span>
          </div>
          {/* Under their category headings, so a gap reads at a glance. */}
          {groups.map((group) => [
            <div key={`h-${group.name}`} className="pep-skgrp">
              <b>{group.name}</b>
              <span>
                {group.skills.filter((skill) => (ratings[String(skill?._id)] || 0) > 0).length} of{' '}
                {group.skills.length} rated
              </span>
            </div>,
            ...group.skills.map((skill) => {
              const id = String(skill?._id);
              const stars = ratings[id] || 0;
              return (
                <div key={id} className="pep-skrow">
                  <div className="pep-skname">
                    <b>{skill?.name}</b>
                    {skill?.description && <span>{skill.description}</span>}
                  </div>
                  <div className="pep-skstars">
                    <StarRating
                      value={stars}
                      label={skill?.name}
                      onChange={(next) => setRatings((prev) => ({ ...prev, [id]: next }))}
                    />
                    <span className="pep-skn">{stars ? `${stars} of 5` : 'Not rated'}</span>
                  </div>
                </div>
              );
            }),
          ])}
          <div className="pep-skfoot">
            {ratedCount === 0
              ? 'No skills rated yet.'
              : `${ratedCount} of ${skills.length} skill${skills.length === 1 ? '' : 's'} rated.`}
          </div>
        </div>
      )}
    </section>
  );
};

export default SkillsTab;
