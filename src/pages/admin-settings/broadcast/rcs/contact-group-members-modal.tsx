import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import Loader from '@/components/custom/loader';
import {
  createInboxApiContactGroupMember,
  deleteInboxApiContactGroupMember,
  getInboxApiContactGroupMembers,
  importInboxApiContactGroupMembers,
  type InboxApiContactGroup,
} from '@/services/api/inbox-api';

interface IProps {
  group: InboxApiContactGroup;
  onClose: () => void;
}

const ContactGroupMembersModal = ({ group, onClose }: IProps) => {
  const queryClient: any = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['getContactGroupMembers', group.id],
    queryFn: () => getInboxApiContactGroupMembers(group.id),
  });
  const members = data?.data?.data || [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['getContactGroupMembers', group.id] });
    queryClient.invalidateQueries({ queryKey: ['getContactGroups'] });
  };

  const { mutate: mutateCreate, isPending: isCreating } = useMutation({
    mutationFn: () =>
      createInboxApiContactGroupMember(group.id, {
        phone: phone || undefined,
        email: email || undefined,
        first_name: firstName || undefined,
      }),
    onSuccess: () => {
      setPhone('');
      setEmail('');
      setFirstName('');
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to add contact', type: 'error' }),
  });

  const { mutate: mutateDelete } = useMutation({
    mutationFn: (id: number) => deleteInboxApiContactGroupMember(group.id, id),
    onSuccess: invalidate,
  });

  const { mutate: mutateImport, isPending: isImporting } = useMutation({
    mutationFn: (file: File) => importInboxApiContactGroupMembers(group.id, file),
    onSuccess: (res) => {
      const { imported, skipped } = res.data.data;
      handleAlert({ text: `Imported ${imported} contact${imported === 1 ? '' : 's'}${skipped ? `, skipped ${skipped}` : ''}`, type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Import failed', type: 'error' }),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-card rounded-xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-border shrink-0">
          <div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-foreground">{group.name}</h3>
            <p className="text-xs text-gray-500 dark:text-muted-foreground">{group.contact_count} contacts</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500 shrink-0"
          >
            <Icon name="CloseIcon" className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-gray-100 dark:border-border shrink-0 flex flex-col gap-2">
          <div className="flex gap-2">
            <Input placeholder="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} className="flex-1" />
            <Input placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} className="flex-1" />
            <Input placeholder="Name (optional)" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="flex-1" />
            {/* A contact needs at least one reachable address — matches the backend's
                own phone_or_email_present validation (Broadcasting::ContactGroupMember) —
                so this can't require phone specifically anymore now that Email-only
                contacts (for an Email cascade stack) are a real, supported case. */}
            <Button type="button" variant={'outline'} disabled={(!phone && !email) || isCreating} onClick={() => mutateCreate()}>
              Add
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) mutateImport(file);
                e.target.value = '';
              }}
            />
            <Button type="button" variant={'secondary'} className="h-8 px-3 text-xs" disabled={isImporting} onClick={() => fileInputRef.current?.click()}>
              {isImporting ? 'Importing...' : 'Import CSV'}
            </Button>
            <span className="text-xs text-gray-400">Columns: phone, email, first_name, last_name, company</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading && <div className="p-6 flex w-full items-center justify-center"><Loader variant="blue" size="sm" /></div>}
          {!isLoading && members.length === 0 && (
            <div className="p-8 text-center text-sm text-gray-500 dark:text-muted-foreground">No contacts in this list yet.</div>
          )}
          {!isLoading &&
            members.map((member) => (
              <div key={member.id} className="flex items-center gap-3 px-5 py-2 border-b border-gray-100 dark:border-border last:border-b-0">
                <span className="flex-1 min-w-0 text-sm text-gray-900 dark:text-foreground truncate">
                  {[member.first_name, member.last_name].filter(Boolean).join(' ') || member.phone || member.email}
                </span>
                <span className="text-xs text-gray-500 shrink-0">{[member.phone, member.email].filter(Boolean).join(' · ')}</span>
                <button
                  type="button"
                  className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-red-50 text-destructive shrink-0"
                  onClick={() => mutateDelete(member.id)}
                >
                  <Icon name="TrashBin" className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100 dark:border-border shrink-0">
          <Button type="button" variant={'transparent'} onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ContactGroupMembersModal;
