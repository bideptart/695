import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import { deleteInboxApiInbox, getInboxApiRcsTemplateBrands, type InboxApiRcsBrand } from '@/services/api/inbox-api';
import Loader from '@/components/custom/loader';
import BroadcastPage from '../shared/broadcast-page';

// Infobip's own real-world sender status (LAUNCHED/READY_FOR_TESTING/etc.
// — see InfobipRcsSenderRegistrationService's own header comment for the
// full enum) rather than this app's internal approve/reject verdict:
// that internal `status` can sit at "pending" indefinitely even after
// Infobip has already put the sender through several of its own states,
// so showing it here was misleading about what's actually happening.
const INFOBIP_STATUS_CLASS: Record<string, string> = {
  LAUNCHED: 'bg-green-100 text-green-700',
  LAUNCHED_IN_PROGRESS: 'bg-green-100 text-green-700',
  LAUNCHED_PARTIAL_SUCCESS: 'bg-green-100 text-green-700',
  SENDER_UPDATE_REQUIRED: 'bg-red-100 text-red-700',
};
const DEFAULT_STATUS_CLASS = 'bg-amber-100 text-amber-700';
const NOT_SUBMITTED_CLASS = 'bg-gray-100 text-gray-600';

const formatInfobipStatus = (value?: string | null) =>
  value
    ? value
        .toLowerCase()
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    : 'Not submitted';

const RegisterBrandTab = () => {
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();
  const [search, setSearch] = useState('');
  const [deletingBrand, setDeletingBrand] = useState<InboxApiRcsBrand | null>(null);

  const { data, isLoading } = useQuery({ queryKey: ['getRcsTemplateBrands'], queryFn: () => getInboxApiRcsTemplateBrands() });
  const brands = data?.data?.data || [];
  const filteredBrands = brands.filter((b) => b.name.toLowerCase().includes(search.toLowerCase()));

  const { mutate: mutateDelete, isPending: isDeleting } = useMutation({
    mutationFn: (inboxId: number) => deleteInboxApiInbox(inboxId),
    onSuccess: () => {
      handleAlert({ text: 'Brand deleted', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getRcsTemplateBrands'] });
      setDeletingBrand(null);
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to delete brand', type: 'error' }),
  });

  return (
    <BroadcastPage
      title="Register Brand"
      description="Register and manage the RCS senders (brands) this workspace can send from."
      actions={
        <>
          <Input
            type="search"
            placeholder="Search brands..."
            className="w-64 min-h-9 rounded-lg"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button type="button" variant={'primary'} className="min-h-9" onClick={() => navigate('/channels/inboxes/new/rcs')}>
            <Icon name="Plus" className="w-3 h-3" /> Create new brand
          </Button>
        </>
      }
    >
      <div className="panel-card">
        {isLoading && <div className="p-6 flex w-full items-center justify-center"><Loader variant="blue" size="sm" /></div>}
        {!isLoading && filteredBrands.length === 0 && (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-muted-foreground">
            No RCS brands yet. Click "Create new brand" to register one.
          </div>
        )}
        {filteredBrands.map((brand) => (
          <div
            key={brand.inbox_id}
            className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-border last:border-b-0 hover:bg-gray-50 dark:hover:bg-muted/40 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Icon name="MessageStrokIcon" className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-semibold text-gray-900 dark:text-foreground truncate">{brand.name}</p>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize shrink-0 ${
                    brand.infobip_sender_status
                      ? INFOBIP_STATUS_CLASS[brand.infobip_sender_status] || DEFAULT_STATUS_CLASS
                      : NOT_SUBMITTED_CLASS
                  }`}
                >
                  {formatInfobipStatus(brand.infobip_sender_status)}
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-muted-foreground">RCS (Infobip)</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <CustomTooltip text="Settings" side="top">
                <button
                  type="button"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted"
                  onClick={() => navigate(`/channels/inboxes/${brand.inbox_id}/settings/rcs-sender`)}
                >
                  <Icon name="SettingsLine" className="w-4 h-4" />
                </button>
              </CustomTooltip>
              <CustomTooltip text="Delete" side="top">
                <button
                  type="button"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-50 text-destructive"
                  onClick={() => setDeletingBrand(brand)}
                >
                  <Icon name="TrashBin" className="w-4 h-4" />
                </button>
              </CustomTooltip>
            </div>
          </div>
        ))}
      </div>

      {deletingBrand && (
        <AlertConfirm
          apiLoading={isDeleting}
          onConfirm={() => mutateDelete(deletingBrand.inbox_id)}
          open={Boolean(deletingBrand)}
          setOpen={() => setDeletingBrand(null)}
          headerText="Delete brand?"
          descriptionTextComp={`"${deletingBrand.name}" and its RCS inbox will be permanently removed.`}
        />
      )}
    </BroadcastPage>
  );
};

export default RegisterBrandTab;
