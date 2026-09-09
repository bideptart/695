import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import { deleteSkill, getSkills } from '@/services/api';
import { useMemo, useState } from 'react';
import SkillModal from './add-edit-skill';
import SkillPeopleModal from './skill-people';
import CategoriesModal from './categories-modal';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCompanyFeatures } from '@/hooks/rbac';
import { SKILLS_QUERY_KEY, SkillCategory, useSkillCategories } from '@/hooks/use-queue-skills';
import { SearchLine } from '@/assets/icons';
import { Input } from '@/components/ui/input';

/* The skills catalogue, grouped under its categories.
 *
 * A skill is something a person can handle; people are rated on it (1-5
 * stars) from the skill or from their profile. A category is the heading it
 * sits under - Language, Customer service, Sales. A queue asks for one skill
 * from each category it names, and rings the best-rated free person first. */
const Skills = () => {
  const [pendingDelete, setPendingDelete] = useState<any>(null);
  /* Whose people are being edited, if any. */
  const [peopleFor, setPeopleFor] = useState<any>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [search, setSearch] = useState('');
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const phoneAccess = features?.plan_features?.phone_system_action?.action;
  const canEditPeople = Boolean(phoneAccess?.edit);
  const [modalState, setModalState] = useState<{ isModalOpen: boolean; selected: any; category?: SkillCategory }>({
    isModalOpen: false,
    selected: null,
  });

  const { rows: categories, isLoading: categoriesLoading } = useSkillCategories();
  const skillsQuery = useQuery({
    queryKey: [SKILLS_QUERY_KEY, { page: 1, limit: 500, forCatalogue: true }],
    queryFn: () => getSkills({ page: 1, limit: 500 }),
    refetchOnWindowFocus: false,
  });
  const skills: any[] = useMemo(() => skillsQuery.data?.data?.data?.result?.rows || [], [skillsQuery.data]);

  const { mutate: mutateDeleteSkill, isPending: isDeleting } = useMutation({
    mutationFn: deleteSkill,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: 'Skill deleted', type: 'success' });
        setPendingDelete(null);
        queryClient.invalidateQueries([SKILLS_QUERY_KEY]);
        queryClient.invalidateQueries(['getSkillCategories']);
      }
    },
  });

  const needle = search.trim().toLowerCase();
  const groups = useMemo(
    () =>
      categories.map((category) => ({
        category,
        skills: skills.filter(
          (skill) =>
            String(skill?.category_id || '') === category._id &&
            (!needle || String(skill?.name || '').toLowerCase().includes(needle)),
        ),
      })),
    [categories, skills, needle],
  );
  /* A skill whose category is unknown to the list (deleted under it, or not
     loaded yet) still has to be reachable. */
  const strays = useMemo(
    () =>
      skills.filter(
        (skill) =>
          !categories.some((c) => c._id === String(skill?.category_id || '')) &&
          (!needle || String(skill?.name || '').toLowerCase().includes(needle)),
      ),
    [categories, skills, needle],
  );
  const loading = categoriesLoading || skillsQuery.isLoading;

  const renderSkill = (skill: any) => {
    const count = Number(skill?.peopleCount || 0);
    return (
      <div
        key={String(skill?._id)}
        className="grid grid-cols-[1fr_auto_auto] items-center gap-4 px-4 py-2.5 border-b last:border-b-0 border-gray-100"
      >
        <div className="min-w-0">
          <div className="font-medium text-gray-900 truncate">
            {skill?.name}
            {skill?.code ? <span className="ml-2 text-[10px] uppercase tracking-wide text-gray-500">{skill.code}</span> : null}
          </div>
          {skill?.description ? <div className="text-xs text-gray-500 truncate">{skill.description}</div> : null}
        </div>
        {/* The count is the way in: an admin who sees "Nobody yet" wants to
            fix it from here, not from twenty profiles. */}
        <button
          type="button"
          onClick={() => setPeopleFor(skill)}
          className={`text-sm underline underline-offset-2 hover:text-primary whitespace-nowrap ${
            count ? 'text-gray-900' : 'text-amber-600'
          }`}
          title={canEditPeople ? 'Add or rate people on this skill' : 'See who has this skill'}
        >
          {count ? (count === 1 ? '1 person' : `${count} people`) : 'Nobody yet'}
        </button>
        <span className="flex gap-2 items-center">
          <span
            className="flex items-center justify-center rounded-full w-8 h-8 cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
            title="People"
            onClick={() => setPeopleFor(skill)}
          >
            <Icon name="UsersIcon" className="w-5 h-5" />
          </span>
          {Boolean(phoneAccess?.edit) && (
            <span
              className="flex items-center justify-center rounded-full w-8 h-8 cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
              title="Edit"
              onClick={() => setModalState({ selected: skill, isModalOpen: true })}
            >
              <Icon name="EditStrokIcon" className="w-5 h-5" />
            </span>
          )}
          {Boolean(phoneAccess?.delete ?? phoneAccess?.edit) && (
            <span
              className="flex items-center justify-center rounded-full w-8 h-8 cursor-pointer bg-red-100 text-red-500 hover:bg-red-500 hover:text-white"
              title="Delete"
              onClick={() => setPendingDelete(skill)}
            >
              <Icon name="TrashBin" className="w-5 h-5" />
            </span>
          )}
        </span>
      </div>
    );
  };

  return (
    <>
      <section className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden h-full">
        <div className="flex items-center justify-between gap-4 p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <div className="flex flex-col">
            <p className="text-gray-900 font-semibold text-lg flex items-center gap-1">Skills</p>
            <p className="text-xs text-gray-500">
              Skills sit under categories: Language, Customer service, Sales, whatever you call your
              work. Put people on a skill and rate them 1 to 5; a queue asks for one skill from each
              category it names and rings the best-rated free person first.
            </p>
          </div>
          <div className="flex gap-2 items-center filters shrink-0">
            <div className="relative w-52">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                <SearchLine className="w-4 h-4" />
              </span>
              <Input
                type="text"
                placeholder="Search skills"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9"
              />
            </div>
            {Boolean(phoneAccess?.add) && (
              <>
                <Button variant={'outline'} onClick={() => setCategoriesOpen(true)} className="min-h-9">
                  Categories
                </Button>
                <Button
                  variant={'outline'}
                  onClick={() => setModalState({ selected: null, isModalOpen: true })}
                  className="min-h-9"
                >
                  Add skill
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="w-full p-3 flex flex-col gap-3 overflow-y-auto">
          {loading ? (
            <div className="text-sm text-gray-500 p-3">Loading skills…</div>
          ) : skillsQuery.isError ? (
            <div className="text-sm text-red-600 p-3">
              Could not load skills.{' '}
              <button type="button" className="underline" onClick={() => skillsQuery.refetch()}>
                Try again
              </button>
            </div>
          ) : !skills.length ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center flex flex-col items-center gap-2">
              <p className="font-medium text-gray-900">No skills yet</p>
              <p className="text-sm text-gray-600 max-w-prose">
                Add your first skill, for example Spanish under Language or Billing under Customer
                service. Then open its People and rate who can take those calls.
              </p>
            </div>
          ) : (
            <>
              {groups.map(({ category, skills: inCategory }) => (
                <div key={category._id} className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between gap-3 px-4 py-2 bg-gray-50 border-b border-gray-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-gray-900 truncate">{category.name}</span>
                      <span className="text-[10px] uppercase tracking-wide text-gray-500 border border-gray-200 rounded-full px-1.5">
                        {category.kind === 'language' ? 'Languages' : 'Skills'}
                      </span>
                      <span className="text-xs text-gray-500">
                        {inCategory.length === 1 ? '1 skill' : `${inCategory.length} skills`}
                      </span>
                    </div>
                    {Boolean(phoneAccess?.add) && (
                      <button
                        type="button"
                        className="text-xs text-primary underline underline-offset-2 whitespace-nowrap"
                        onClick={() => setModalState({ selected: null, isModalOpen: true, category })}
                      >
                        Add {category.kind === 'language' ? 'language' : 'skill'}
                      </button>
                    )}
                  </div>
                  {inCategory.length ? (
                    inCategory.map(renderSkill)
                  ) : (
                    <div className="px-4 py-3 text-xs text-gray-500">
                      {needle ? 'Nothing here matches your search.' : 'Nothing here yet.'}
                    </div>
                  )}
                </div>
              ))}
              {strays.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white overflow-hidden">
                  <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-sm font-semibold text-amber-800">
                    Without a category
                  </div>
                  {strays.map(renderSkill)}
                </div>
              )}
            </>
          )}
        </div>
      </section>
      {modalState?.isModalOpen && (
        <SkillModal
          modalState={modalState?.isModalOpen}
          setModalState={() => setModalState({ isModalOpen: false, selected: null })}
          editdata={modalState?.selected}
          defaultCategory={modalState?.category}
        />
      )}
      {categoriesOpen && <CategoriesModal onClose={() => setCategoriesOpen(false)} />}
      {!!peopleFor && (
        <SkillPeopleModal
          skill={peopleFor}
          readOnly={!canEditPeople}
          onClose={() => setPeopleFor(null)}
        />
      )}
      {!!pendingDelete && (
        <AlertConfirm
          {...{
            apiLoading: isDeleting,
            onConfirm: () => mutateDeleteSkill({ uuid: pendingDelete?._id }),
            open: !!pendingDelete,
            setOpen: () => setPendingDelete(null),
          }}
        />
      )}
    </>
  );
};

export default Skills;
