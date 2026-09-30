import { Plus } from '@/assets/icons';
import SideDrawer from '@/components/custom/side-drawer';
import TableManager from '@/components/custom/table-manager';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { capitalizeFirstLetter, formatDate, handleAlert } from '@/lib/utils';
import {
  deleteWhatsappAdminTemplate,
  listWhatsappAdminNumbers,
  listWhatsappAdminTemplates,
  submitWhatsappAdminTemplate,
  templateErrorMessage,
} from '@/services/api/whatsapp-broadcast-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import UpsertWhatsappTemplate from './upsert-whatsapp-template';
import DiscardConfirmDialog from '../discard-confirm-dialog';
import { useDiscardConfirm } from '../use-discard-confirm';
import TemplatePreview from './upsert-whatsapp-template/preview';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon, IconName } from '@/assets/icons/icon';
import useDebounce from '@/hooks/use-debounce';
import { Input } from '@/components/ui/input';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

interface IWhatsappTemplateState {
  isAddEdit: boolean;
  tempDetails: any;
  isDeleteAlert: boolean;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-muted dark:text-muted-foreground',
  pending: 'bg-amber-100 text-amber-700',
  approved: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-500',
};

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  pending: 'Pending',
  approved: 'Verified',
  rejected: 'Rejected',
};

const TemplatesView = () => {
  const [drawerState, setDrawerState] = useState<IWhatsappTemplateState>({
    isAddEdit: false,
    tempDetails: null,
    isDeleteAlert: false,
  });
  const [viewingTemplate, setViewingTemplate] = useState<any>(null);
  const queryClient: any = useQueryClient();
  const [searchedText, setSearchedText] = useState('');
  const debouncedSearch = useDebounce(searchedText || '', 1000);

  const closeDrawer = () => setDrawerState((prev) => ({ ...prev, isAddEdit: false, tempDetails: null }));
  const discard = useDiscardConfirm(closeDrawer);
  const openDrawer = (tempDetails: any = null) => {
    setDrawerState((prev) => ({ ...prev, isAddEdit: true, tempDetails }));
    discard.reset();
  };

  const { data: numbersData } = useQuery({
    queryKey: ['getWhatsappNumbers'],
    queryFn: () => listWhatsappAdminNumbers(),
  });
  const numbers: any[] = numbersData?.data?.data || [];

  const { mutate: mutateDeleteTemplate, isPending } = useMutation({
    mutationFn: deleteWhatsappAdminTemplate,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getWhatsappTemplate'] });
      handleAlert({
        text: data?.data?.message || 'Template deleted successfully',
        type: 'success',
      });
      setDrawerState((prev) => ({ ...prev, isDeleteAlert: false, tempDetails: null }));
    },
    onError: (error: any) => {
      handleAlert({
        text: templateErrorMessage(error, 'Failed to delete template'),
        type: 'error',
      });
    },
  });

  const { mutate: mutateSubmit } = useMutation({
    mutationFn: submitWhatsappAdminTemplate,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['getWhatsappTemplate'] });
      handleAlert({ text: 'Template submitted for approval', type: 'success' });
    },
    onError: (error: any) => {
      handleAlert({
        text: templateErrorMessage(error, 'Failed to submit template'),
        type: 'error',
      });
    },
  });

  const columns: ColumnDef<any>[] = [
    {
      header: 'Name',
      accessorKey: 'name',
      cell: ({ row }) => (
        <span
          onClick={() => openDrawer(row.original)}
          className="text-primary cursor-pointer"
        >
          {capitalizeFirstLetter(row?.original?.name)}
        </span>
      ),
    },
    {
      header: 'Number',
      accessorKey: 'display_phone_number',
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-muted-foreground">
          {row?.original?.display_phone_number || row?.original?.phone_number || '—'}
          {row?.original?.provider === 'twilio' ? ' · Twilio' : row?.original?.provider === 'meta' ? ' · Meta' : ''}
        </span>
      ),
    },
    {
      header: 'Category',
      accessorKey: 'category',
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-muted-foreground capitalize">
          {row?.original?.category}
        </span>
      ),
    },
    {
      header: 'Language',
      accessorKey: 'language',
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }) => {
        const status = row?.original?.status || 'draft';
        const badge = (
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[status] || STATUS_BADGE_CLASS.draft}`}
          >
            {STATUS_LABEL[status] || status}
          </span>
        );
        if (status === 'rejected' && row?.original?.rejection_reason) {
          return (
            <CustomTooltip text={row.original.rejection_reason} side="top">
              {badge}
            </CustomTooltip>
          );
        }
        return badge;
      },
    },
    {
      header: 'Updated',
      accessorKey: 'updated_at',
      cell: ({ row }) => <span>{formatDate(row?.original?.updated_at)}</span>,
    },
    {
      header: 'Actions',
      accessorKey: 'action',
      cell: ({ row }) => {
        const data = row?.original;
        const isLocked = ['pending', 'approved'].includes(data?.status);
        const canSubmit = ['draft', 'rejected'].includes(data?.status);
        const actions = [
          {
            icon: 'Eye',
            onClick: () => setViewingTemplate(data),
            className: 'bg-gray-100 dark:bg-muted text-gray-900/80 dark:text-foreground/80 hover:bg-primary dark:hover:bg-primary hover:text-white dark:hover:text-white',
            tooltipText: 'View',
          },
          ...(canSubmit
            ? [
                {
                  icon: 'Send',
                  onClick: () => mutateSubmit({ id: data?.id, provider: data?.provider || 'meta' }),
                  className: 'bg-blue-100 text-blue-700 hover:bg-blue-600 hover:text-white',
                  tooltipText: 'Submit for provider approval',
                },
              ]
            : []),
          ...(!isLocked
            ? [
                {
                  icon: 'EditStrokIcon',
                  onClick: () => openDrawer(data),
                  className: 'bg-gray-100 dark:bg-muted text-gray-900/80 dark:text-foreground/80 hover:bg-primary dark:hover:bg-primary hover:text-white dark:hover:text-white',
                  tooltipText: 'Edit',
                },
              ]
            : []),
          {
            icon: 'TrashBin',
            onClick: () =>
              setDrawerState((prev) => ({ ...prev, isDeleteAlert: true, tempDetails: data })),
            className: 'bg-red-100 text-red-500 hover:bg-red-500 hover:text-white',
            tooltipText: 'Delete',
          },
        ];

        return (
          <div className="flex items-center gap-2">
            {actions?.map((action, index) => (
              <CustomTooltip text={action.tooltipText} side="top" key={index}>
                <div
                  className={`cursor-pointer flex items-center justify-center rounded-full w-8 h-8 ${action.className}`}
                  onClick={() => action.onClick()}
                >
                  <Icon name={action.icon as IconName} className="w-5 h-5" />
                </div>
              </CustomTooltip>
            ))}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <BroadcastPage
        title="WhatsApp Templates"
        description="WhatsApp Business message templates. Draft locally, then submit for Meta approval."
        actions={
          <>
            <Input
              type="search"
              placeholder="Search WhatsApp Templates"
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith(' ')) return;
                setSearchedText(e.target.value);
              }}
              className="w-64 min-h-9 rounded-lg"
            />
            <Button
              type="button"
              variant={'outline'}
              onClick={() => openDrawer()}
              className="min-h-9"
            >
              <Plus className="w-3 h-3" />
              Add WhatsApp Template
            </Button>
          </>
        }
      >
        <TableManager
          {...{
            columns,
            fetcherKey: 'getWhatsappTemplate',
            fetcherFn: listWhatsappAdminTemplates,
            extraParams: { filter: [{ key: 'name', value: debouncedSearch }] },
            emptyTablePlaceholder: 'No WhatsApp templates found',
          }}
        />
      </BroadcastPage>

      {drawerState?.isAddEdit && (
        <SideDrawer
          width="min(760px, 92vw)"
          isOpen={drawerState?.isAddEdit}
          isTab={false}
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={1024}
          title={`${drawerState?.tempDetails ? 'Update' : 'Add'} WhatsApp Template`}
          handleClose={discard.requestLeave}
          content={
            <UpsertWhatsappTemplate
              setDrawerState={closeDrawer}
              onCancel={discard.requestLeave}
              onDirtyChange={discard.setIsDirty}
              initialData={drawerState?.tempDetails}
              numbers={numbers}
            />
          }
        />
      )}

      <DiscardConfirmDialog
        open={discard.showConfirm}
        onContinue={discard.continueEditing}
        onDiscard={discard.discardAndLeave}
      />

      <Dialog open={Boolean(viewingTemplate)} onOpenChange={(open) => !open && setViewingTemplate(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Icon name="WhatsappIcon" className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle>{viewingTemplate?.name}</DialogTitle>
                <DialogDescription>WhatsApp Template</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-muted-foreground">
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[viewingTemplate?.status] || STATUS_BADGE_CLASS.draft}`}
              >
                {STATUS_LABEL[viewingTemplate?.status] || viewingTemplate?.status}
              </span>
              <span className="capitalize">{viewingTemplate?.category}</span>
              <span>·</span>
              <span>{viewingTemplate?.language}</span>
            </div>
            <div className="rounded-xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted/30 p-4 flex justify-center">
              <TemplatePreview components={viewingTemplate?.components || []} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setViewingTemplate(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertConfirm
        open={drawerState.isDeleteAlert}
        setOpen={(open) =>
          !open && setDrawerState((prev) => ({ ...prev, isDeleteAlert: false, tempDetails: null }))
        }
        headerText="Delete WhatsApp template?"
        descriptionTextComp={
          drawerState.tempDetails?.status && drawerState.tempDetails.status !== 'draft'
            ? 'This template was submitted to Meta. Deleting it here will also remove it from your WhatsApp Business Account.'
            : 'This draft will be removed permanently.'
        }
        confirmBtnText="Delete"
        apiLoading={isPending}
        onConfirm={() =>
          mutateDeleteTemplate({
            id: drawerState.tempDetails?.id,
            provider: drawerState.tempDetails?.provider || 'meta',
          })
        }
      />
    </>
  );
};

export default TemplatesView;
