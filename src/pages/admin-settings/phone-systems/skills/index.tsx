import { Icon } from '@/assets/icons/icon';
import TableManager from '@/components/custom/table-manager';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import { deleteSkill, getSkills } from '@/services/api';
import { useState } from 'react';
import SkillModal from './add-edit-skill';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCompanyFeatures } from '@/hooks/rbac';

/* The skills catalogue. A skill is something a person can handle; people
   are rated on it (1-5 stars) from their profile, and a queue that asks for
   the skill rings the highest-rated free person first. */
const Skills = () => {
  const [pendingDelete, setPendingDelete] = useState<any>(null);
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const phoneAccess = features?.plan_features?.phone_system_action?.action;
  const [modalState, setModalState] = useState<{ isModalOpen: boolean; selected: any }>({
    isModalOpen: false,
    selected: null,
  });

  const { mutate: mutateDeleteSkill, isPending: isDeleting } = useMutation({
    mutationFn: deleteSkill,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: 'Skill deleted', type: 'success' });
        setPendingDelete(null);
        queryClient.invalidateQueries(['getSkillsList']);
      }
    },
  });

  const columns: any = [
    {
      header: 'Skill',
      accessorKey: 'name',
      cell: ({ row }: any) => <div className="font-medium">{row?.original?.name}</div>,
    },
    {
      header: 'Description',
      accessorKey: 'description',
      cell: ({ row }: any) => (
        <div className="text-gray-600">{row?.original?.description || '—'}</div>
      ),
    },
    {
      header: 'People',
      accessorKey: 'peopleCount',
      cell: ({ row }: any) => {
        const count = Number(row?.original?.peopleCount || 0);
        return count ? (
          <div>{count === 1 ? '1 person' : `${count} people`}</div>
        ) : (
          <div className="text-amber-600">Nobody yet</div>
        );
      },
    },
    {
      header: 'Action',
      accessorKey: 'action',
      cell: ({ row }: any) => {
        const skill = row?.original;
        return (
          <span className="flex gap-2 items-center">
            <span
              className="flex items-center justify-center rounded-full w-8 h-8 cursor-pointer bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
              title="Edit"
              onClick={() => setModalState({ selected: skill, isModalOpen: true })}
            >
              <Icon name="EditStrokIcon" className="w-5 h-5" />
            </span>
            <span
              className="flex items-center justify-center rounded-full w-8 h-8 cursor-pointer bg-red-100 text-red-500 hover:bg-red-500 hover:text-white"
              title="Delete"
              onClick={() => setPendingDelete(skill)}
            >
              <Icon name="TrashBin" className="w-5 h-5" />
            </span>
          </span>
        );
      },
    },
  ];

  return (
    <>
      <section className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden h-full">
        <div className="flex items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white">
          <div className="flex flex-col">
            <p className="text-gray-900 font-semibold text-lg flex items-center gap-1">Skills</p>
            <p className="text-xs text-gray-500">
              Add a skill here, then rate people on it from their profile. Queues use the
              ratings to pick who answers first.
            </p>
          </div>
          {Boolean(phoneAccess?.add) && (
            <div className="flex gap-2 filters">
              <Button
                variant={'outline'}
                onClick={() => setModalState({ selected: null, isModalOpen: true })}
                className="min-h-9"
              >
                Add skill
              </Button>
            </div>
          )}
        </div>
        <div className="w-full p-3 flex flex-col gap-2">
          <TableManager
            {...{
              columns,
              fetcherKey: 'getSkillsList',
              fetcherFn: getSkills,
              emptyTablePlaceholder: 'No skills yet',
              descriptionEmptyTable:
                'Add your first skill, for example Accounting, Billing or Spanish. Then open a person and rate them on it.',
            }}
          />
        </div>
      </section>
      {modalState?.isModalOpen && (
        <SkillModal
          modalState={modalState?.isModalOpen}
          setModalState={() => setModalState({ isModalOpen: false, selected: null })}
          editdata={modalState?.selected}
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
