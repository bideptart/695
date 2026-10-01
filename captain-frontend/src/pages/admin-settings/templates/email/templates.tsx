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
import { deleteEmailTemplate, getEmailTemplateList } from '@/services/api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import UpsertEmailTemplate from './upsert-email-template';
import DiscardConfirmDialog from '../discard-confirm-dialog';
import { useDiscardConfirm } from '../use-discard-confirm';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon, IconName } from '@/assets/icons/icon';
import useDebounce from '@/hooks/use-debounce';
import { Input } from '@/components/ui/input';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

interface IEmailTemplateState {
  isAddEdit: boolean;
  tempDetails: any;
  isDeleteAlert: boolean;
}

const stripHtml = (html?: string) =>
  (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').trim();

const EmailTemplatesPage = () => {
  const [drawerState, setDrawerState] = useState<IEmailTemplateState>({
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

  const { mutate: mutateDeleteTemplate, isPending } = useMutation({
    mutationFn: deleteEmailTemplate,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getEmailTemplate'] });
      handleAlert({
        text: data?.data?.data?.message || 'Template deleted successfully',
        type: 'success',
      });
      setDrawerState((prev) => ({ ...prev, isDeleteAlert: false, tempDetails: null }));
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'Failed to delete template',
        type: 'error',
      });
    },
  });

  const columns: ColumnDef<any>[] = [
    {
      header: 'Name',
      accessorKey: 'name',
      cell: ({ row }) => (
        <span onClick={() => openDrawer(row.original)} className="text-primary cursor-pointer">
          {capitalizeFirstLetter(row?.original?.name)}
        </span>
      ),
    },
    {
      header: 'Subject',
      accessorKey: 'subject',
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-muted-foreground line-clamp-1 max-w-[280px]">
          {row?.original?.subject}
        </span>
      ),
    },
    {
      header: 'Variables',
      accessorKey: 'variable_names',
      cell: ({ row }) => {
        const variables: string[] = row?.original?.variable_names || [];
        if (!variables.length) return <span className="text-sm text-gray-400">—</span>;
        return (
          <div className="flex flex-wrap gap-1 max-w-[220px]">
            {variables.slice(0, 3).map((v) => (
              <span
                key={v}
                className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-muted text-gray-600 dark:text-muted-foreground"
              >
                {`{{${v}}}`}
              </span>
            ))}
            {variables.length > 3 && (
              <span className="text-[11px] text-gray-400">+{variables.length - 3}</span>
            )}
          </div>
        );
      },
    },
    {
      header: 'Updated',
      accessorKey: 'updated_at',
      cell: ({ row }) => (
        <span className="text-sm text-gray-500">{formatDate(row?.original?.updated_at)}</span>
      ),
    },
    {
      header: 'Actions',
      id: 'actions',
      cell: ({ row }) => {
        const actions = [
          {
            label: 'Preview',
            icon: 'EyeIcon',
            className: 'text-gray-600 hover:bg-gray-100',
            onClick: () => setViewingTemplate(row.original),
          },
          {
            label: 'Edit',
            icon: 'EditStrokIcon',
            className: 'text-primary hover:bg-primary/10',
            onClick: () => openDrawer(row.original),
          },
          {
            label: 'Delete',
            icon: 'TrashIcon',
            className: 'text-red-600 hover:bg-red-50',
            onClick: () =>
              setDrawerState((prev) => ({
                ...prev,
                isDeleteAlert: true,
                tempDetails: row.original,
              })),
          },
        ];
        return (
          <div className="flex items-center gap-1">
            {actions.map((action) => (
              <CustomTooltip key={action.label} text={action.label}>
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
        title="Email Templates"
        description="Reusable email templates with subject and body."
        actions={
          <>
            <Input
              type="search"
              placeholder="Search templates..."
              onChange={(e) => {
                if (e.target.value.startsWith(' ')) return;
                setSearchedText(e.target.value);
              }}
              className="w-64 min-h-9 rounded-lg"
            />
            <Button type="button" variant="outline" onClick={() => openDrawer()} className="min-h-9">
              <Plus className="w-3 h-3" />
              New template
            </Button>
          </>
        }
      >
        <TableManager
          {...{
            columns,
            fetcherKey: 'getEmailTemplate',
            fetcherFn: getEmailTemplateList,
            extraParams: { filter: [{ key: 'name', value: debouncedSearch }] },
            emptyTablePlaceholder: 'No Email templates yet',
          }}
        />
      </BroadcastPage>

      {drawerState?.isAddEdit && (
        <SideDrawer
          width="min(680px, 92vw)"
          isOpen={drawerState?.isAddEdit}
          isTab={false}
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={1024}
          title={`${drawerState?.tempDetails ? 'Update' : 'New'} Email template`}
          handleClose={discard.requestLeave}
          content={
            <UpsertEmailTemplate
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
            <DialogTitle>Preview: {viewingTemplate?.name}</DialogTitle>
            <DialogDescription>
              How this template will look when sent. Variables show as {'{{placeholder}}'} and get
              filled at send time.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="rounded-lg bg-gray-100 dark:bg-muted px-4 py-3">
              <span className="text-xs text-gray-500 dark:text-muted-foreground">Subject</span>
              <p className="text-sm text-gray-900 dark:text-foreground mt-1">
                {viewingTemplate?.subject}
              </p>
            </div>
            <div className="rounded-lg border border-gray-200 dark:border-border px-4 py-3 min-h-[220px] max-h-72 overflow-y-auto text-sm whitespace-pre-wrap">
              {stripHtml(viewingTemplate?.body_html)}
            </div>
          </div>
          <DialogFooter className="flex-row justify-end">
            <Button type="button" variant="transparent" onClick={() => setViewingTemplate(null)}>
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                openDrawer(viewingTemplate);
                setViewingTemplate(null);
              }}
            >
              <Icon name="EditStrokIcon" className="w-4 h-4" />
              Edit template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {drawerState?.isDeleteAlert && (
        <AlertConfirm
          {...{
            apiLoading: isPending,
            onConfirm: () => mutateDeleteTemplate({ uuid: drawerState?.tempDetails?.uuid }),
            open: drawerState?.isDeleteAlert,
            setOpen: () =>
              setDrawerState((prev) => ({ ...prev, isDeleteAlert: false, tempDetails: null })),
            headerText: 'Delete Confirmation',
            descriptionTextComp: 'Are you sure, you want to delete this template?',
          }}
        />
      )}
    </>
  );
};

export default EmailTemplatesPage;
