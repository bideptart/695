import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import {
  createInboxApiContactGroup,
  deleteInboxApiContactGroup,
  getInboxApiContactGroups,
  type InboxApiContactGroup,
} from '@/services/api/inbox-api';
import ContactGroupMembersModal from './contact-group-members-modal';
import Loader from '@/components/custom/loader';

interface IProps {
  /** When provided, each row also gets a "Select" action (used by Send RCS's "Contacts" picker) alongside the normal manage/delete actions. */
  onSelect?: (group: InboxApiContactGroup) => void;
}

const ContactGroupsTab = ({ onSelect }: IProps) => {
  const queryClient: any = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [managingGroup, setManagingGroup] = useState<InboxApiContactGroup | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<InboxApiContactGroup | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['getContactGroups'],
    queryFn: () => getInboxApiContactGroups(),
  });
  const groups: InboxApiContactGroup[] = data?.data?.data || [];

  const { mutate: mutateCreate, isPending: isCreating } = useMutation({
    mutationFn: () => createInboxApiContactGroup({ name: newName }),
    onSuccess: () => {
      handleAlert({ text: 'List created', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getContactGroups'] });
      setShowCreate(false);
      setNewName('');
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to create list', type: 'error' }),
  });

  const { mutate: mutateDelete, isPending: isDeleting } = useMutation({
    mutationFn: (id: number) => deleteInboxApiContactGroup(id),
    onSuccess: () => {
      handleAlert({ text: 'List deleted', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getContactGroups'] });
      setDeletingGroup(null);
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500 dark:text-muted-foreground">Reusable recipient lists for RCS broadcasts.</p>
        <Button type="button" variant={'outline'} className="min-h-9" onClick={() => setShowCreate(true)}>
          <Icon name="Plus" className="w-3 h-3" /> New list
        </Button>
      </div>

      <div className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card overflow-hidden">
        {isLoading && <div className="p-6 flex w-full items-center justify-center"><Loader variant="blue" size="sm" /></div>}
        {!isLoading && groups.length === 0 && (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-muted-foreground">No contact lists yet.</div>
        )}
        {groups.map((group) => (
          <div key={group.id} className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-border last:border-b-0">
            <div className="w-9 h-9 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0">
              <Icon name="ContactIcon" className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setManagingGroup(group)}>
              <p className="font-semibold text-gray-900 dark:text-foreground truncate hover:text-primary">{group.name}</p>
              <p className="text-xs text-gray-500 dark:text-muted-foreground">{group.contact_count} contacts</p>
            </div>
            {onSelect && (
              <Button type="button" variant={'primary'} className="h-8 px-3 text-xs" onClick={() => onSelect(group)}>
                Select
              </Button>
            )}
            <Button type="button" variant={'outline'} className="h-8 px-3 text-xs" onClick={() => setManagingGroup(group)}>
              Manage
            </Button>
            <button
              type="button"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-50 text-destructive shrink-0"
              onClick={() => setDeletingGroup(group)}
            >
              <Icon name="TrashBin" className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowCreate(false)}>
          <div className="bg-white dark:bg-card rounded-xl max-w-sm w-full p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold text-gray-900 dark:text-foreground">New contact list</p>
            <Input placeholder="List name" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
            <div className="flex justify-end gap-2">
              <Button type="button" variant={'transparent'} onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="button" variant={'primary'} disabled={!newName.trim() || isCreating} onClick={() => mutateCreate()}>
                Create
              </Button>
            </div>
          </div>
        </div>
      )}

      {managingGroup && <ContactGroupMembersModal group={managingGroup} onClose={() => setManagingGroup(null)} />}

      {deletingGroup && (
        <AlertConfirm
          apiLoading={isDeleting}
          onConfirm={() => mutateDelete(deletingGroup.id)}
          open={Boolean(deletingGroup)}
          setOpen={() => setDeletingGroup(null)}
          headerText="Delete list?"
          descriptionTextComp={`"${deletingGroup.name}" and its contacts will be permanently removed. Campaigns already sent are unaffected.`}
        />
      )}
    </div>
  );
};

export default ContactGroupsTab;
