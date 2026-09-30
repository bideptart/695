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
  deleteSmsBroadcastTemplate,
  fetchSmsTemplates,
  toSmsTemplateListRow,
} from '@/mock/broadcasting/sms-api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ColumnDef } from '@tanstack/react-table';
import { useCallback, useEffect, useState } from 'react';
import UpsertSmsTemplate from './upsert-sms-template';
import DiscardConfirmDialog from '../discard-confirm-dialog';
import { useDiscardConfirm } from '../use-discard-confirm';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon, IconName } from '@/assets/icons/icon';
import useDebounce from '@/hooks/use-debounce';
import { Input } from '@/components/ui/input';
import { useSocketEvents } from '@/hooks/use-socket-events';

interface ISmsTemplateState {
  isAddEdit: boolean;
  tempDetails: any;
  isDeleteAlert: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  approved: 'Verified',
  rejected: 'Rejected',
};

const STATUS_BADGE_CLASS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-700',
  approved: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-500',
};

const SmsTemplates = () => {
  const [drawerState, setDrawerState] = useState<ISmsTemplateState>({
    isAddEdit: false,
    tempDetails: null,
    isDeleteAlert: false,
  });
  const [viewingTemplate, setViewingTemplate] = useState<any>(null);
  const queryClient: any = useQueryClient();
  const { socketEventsManager } = useSocketEvents();
  const [searchedText, setSearchedText] = useState('');
  const debouncedSearch = useDebounce(searchedText || '', 1000);

  /* A platform admin approves or rejects a template from admin-portal; inbox-api
     publishes that as `broadcasting.sms_template.updated` (EventPublisher →
     NATS → company room). Refetch so the status badge changes without a reload. */
  useEffect(() => {
    const socket = socketEventsManager;
    if (!socket) return undefined;

    const refetchTemplates = () => {
      queryClient.invalidateQueries({ queryKey: ['getSmsTemplate'] });
    };

    socket.on('broadcasting.sms_template.updated', refetchTemplates);
    return () => {
      socket.off('broadcasting.sms_template.updated', refetchTemplates);
    };
  }, [socketEventsManager, queryClient]);

  const closeDrawer = () => setDrawerState((prev) => ({ ...prev, isAddEdit: false, tempDetails: null }));
  const discard = useDiscardConfirm(closeDrawer);
  const openDrawer = (tempDetails: any = null) => {
    setDrawerState((prev) => ({ ...prev, isAddEdit: true, tempDetails }));
    discard.reset();
  };

  const fetchTemplateRows = useCallback(
    async (payload: { filter?: { key: string; value: string }[] }) => {
      const search = payload?.filter?.find((f) => f.key === 'name')?.value?.trim() || undefined;
      const rows = (await fetchSmsTemplates({ search })).map(toSmsTemplateListRow);
      return {
        data: {
          data: {
            result: {
              rows,
              totalPages: 1,
              count: rows.length,
            },
          },
        },
      };
    },
    [],
  );

  const { mutate: mutateDeleteTemplate, isPending } = useMutation({
    mutationFn: (row: { id?: number; uuid?: string }) =>
      deleteSmsBroadcastTemplate(Number(row.id ?? row.uuid)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['getSmsTemplate'] });
      handleAlert({
        text: 'Template deleted successfully',
        type: 'success',
      });
      setDrawerState((prev) => ({
        ...prev,
        isDeleteAlert: false,
        tempDetails: null,
      }));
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
      header: 'Type',
      accessorKey: 'carrierTemplateId',
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-muted-foreground">
          {row?.original?.carrierTemplateId ? 'DLT SMS' : 'Quick SMS'}
        </span>
      ),
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }) => {
        const status = row?.original?.status || 'pending';
        return (
          <span
            className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[status] || STATUS_BADGE_CLASS.pending}`}
          >
            {STATUS_LABEL[status] || status}
          </span>
        );
      },
    },
    {
      header: 'Segments',
      accessorKey: 'segmentCount',
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-muted-foreground">
          {row?.original?.segmentCount || 1} segment{(row?.original?.segmentCount || 1) > 1 ? 's' : ''} ·{' '}
          {row?.original?.mediaType || 'text'}
        </span>
      ),
    },
    {
      header: 'Created',
      accessorKey: 'createdAt',
      cell: ({ row }) => <span>{formatDate(row?.original?.createdAt)}</span>,
    },
    {
      header: 'Actions',
      accessorKey: 'action',
      cell: ({ row }) => {
        const data = row?.original;
        const actions = [
          {
            icon: 'Eye',
            onClick: () => setViewingTemplate(data),
            className:
              'bg-gray-100 dark:bg-muted text-gray-900/80 dark:text-foreground/80 hover:bg-primary dark:hover:bg-primary hover:text-white dark:hover:text-white',
            tooltipText: 'View',
          },
          {
            icon: 'EditStrokIcon',
            onClick: () => openDrawer(data),
            className:
              'bg-gray-100 dark:bg-muted text-gray-900/80 dark:text-foreground/80 hover:bg-primary dark:hover:bg-primary hover:text-white dark:hover:text-white',
            tooltipText: 'Edit',
          },
          {
            icon: 'TrashBin',
            onClick: () =>
              setDrawerState((prev) => ({
                ...prev,
                isDeleteAlert: true,
                tempDetails: data,
              })),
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
                  onClick={() => {
                    action.onClick();
                  }}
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
      <section className="w-full flex flex-col bg-gray-200/15 dark:bg-muted/15">
        <div className="sticky top-0 z-10 flex flex-col items-start justify-between gap-3 border-b border-gray-200 bg-white p-3 px-6 py-4 dark:border-border dark:bg-card sm:flex-row sm:items-center min-h-[65px]">
          <div>
            <p className="text-lg font-semibold text-gray-900 dark:text-foreground">
              SMS Templates
            </p>
            <p className="text-gray-500 dark:text-muted-foreground text-xs">
              Reusable SMS message bodies. Quick SMS templates are usable right away; DLT SMS
              templates stay pending until approved.
            </p>
          </div>
          <div className="flex gap-2 filters flex-col sm:flex-row">
            <Input
              type="search"
              placeholder="Search SMS Templates"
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
              Add SMS Template
            </Button>
          </div>
        </div>
        <div>
          <div className="w-full p-3 flex flex-col gap-2">
            <TableManager
              {...{
                columns,
                fetcherKey: 'getSmsTemplate',
                fetcherFn: fetchTemplateRows,
                extraParams: { filter: [{ key: 'name', value: debouncedSearch }] },
                emptyTablePlaceholder: 'No SMS templates found',
              }}
            />
          </div>
        </div>
      </section>
      {drawerState?.isAddEdit && (
        <SideDrawer
          width="min(560px, 90vw)"
          isOpen={drawerState?.isAddEdit}
          isTab={false}
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={768}
          title={`${drawerState?.tempDetails ? 'Update' : 'Add'} SMS Template`}
          handleClose={discard.requestLeave}
          content={
            <UpsertSmsTemplate
              setDrawerState={closeDrawer}
              onCancel={discard.requestLeave}
              onDirtyChange={discard.setIsDirty}
              initialData={drawerState?.tempDetails}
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
                <Icon name="MessageStrokIcon" className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle>{viewingTemplate?.name}</DialogTitle>
                <DialogDescription>SMS Template</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-muted-foreground">
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[viewingTemplate?.status] || STATUS_BADGE_CLASS.pending}`}
              >
                {STATUS_LABEL[viewingTemplate?.status] || viewingTemplate?.status}
              </span>
              <span>
                {viewingTemplate?.carrierTemplateId ? 'DLT SMS' : 'Quick SMS'} · Updated{' '}
                {formatDate(viewingTemplate?.updatedAt)}
              </span>
            </div>
            <div className="rounded-lg bg-gray-100 dark:bg-muted px-3 py-2 text-sm text-gray-900 dark:text-foreground whitespace-pre-wrap">
              {viewingTemplate?.bodyText}
            </div>
          </div>

          <DialogFooter className="flex-row justify-end">
            <Button type="button" variant={'transparent'} onClick={() => setViewingTemplate(null)}>
              Close
            </Button>
            <Button
              type="button"
              variant={'primary'}
              onClick={() => {
                openDrawer(viewingTemplate);
                setViewingTemplate(null);
              }}
            >
              <Icon name="EditStrokIcon" className="w-4 h-4" />
              Edit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {drawerState?.isDeleteAlert && (
        <AlertConfirm
          {...{
            apiLoading: isPending,
            onConfirm: () => {
              mutateDeleteTemplate(drawerState?.tempDetails);
            },
            open: drawerState?.isDeleteAlert,
            setOpen: () => {
              setDrawerState((prev) => ({
                ...prev,
                isDeleteAlert: false,
                tempDetails: null,
              }));
            },
            headerText: 'Delete Confirmation',
            descriptionTextComp: 'Are you sure, you want to delete this template?',
          }}
        />
      )}
    </>
  );
};

export default SmsTemplates;
