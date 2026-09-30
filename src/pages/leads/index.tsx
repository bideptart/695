import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { handleAlert, normalizeSearchText } from '@/lib/utils';
import { deleteContact, deleteLeadGroup } from '@/services/api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FC, useState } from 'react';
import AlertConfirm from '@/components/custom/alert-confirm.tsx';
import SideDrawer from '@/components/custom/side-drawer.tsx';
import LeadsGroupList from './lead-group-list/index.tsx';
import { LEAD_CREATE_TYPE } from './const.ts';
import UploadContacts from './upload-contacts.tsx/index.tsx';
import ExportContacts from './export-contacts.tsx/index.tsx';
import LeadContactActivity from './LeadsActivity/index.tsx';
import CreateNewLeadGroup from './add-group-lead-modal/index.tsx';
import { Input } from '@/components/ui/input.tsx';
import { SearchLine } from '@/assets/icons/index.tsx';
import useDebounce from '@/hooks/use-debounce.tsx';
import { ArrowLeft } from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac.tsx';
import CreateContactNew from '../new-contact/create-new-contact.tsx';
import LeadContactLogs from './lead-contact-logs/index.tsx';
import '@/components/mcm/mcm-page.css';
import './leads-polish.css';

interface IdrawerState {
  addContact: boolean;
  updateContacts: boolean;
  exportContacts: boolean;
  selectedContact: any;
  leadsActivity: boolean;
  addLead: boolean;
  selectedGroup: any;
  selectedCreateType: string;
}

/*
 * One screen, two levels: the lead lists, and the leads inside one list.
 *
 * There used to be a "Lead view" tab beside "Lead Group" showing every lead at
 * once, with the upload button sitting on both. People uploading from the flat
 * view had to name the kind and the list themselves, and a file meant as leads
 * kept landing as contacts in no list — which the campaign then silently never
 * dialled (see src/lib/contact-kind.ts). Now the list is the way in: open a
 * lead list, and upload, add and export all act on that list, so everything
 * that goes in is a lead and is already in a list a campaign can use.
 */
const Leads: FC = () => {
  const [openGroup, setOpenGroup] = useState<any>(null);
  const [selectedLeads, setSelectedLeads] = useState<string[]>([]);
  const [search, setSearch] = useState<string>('');
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<any>(null);
  const debouncedSearch = useDebounce(search, 1000);
  const normalizedSearch = normalizeSearchText(debouncedSearch);
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const leadsAccess = features?.plan_features?.campaign?.action || {};

  const [drawerState, setDrawerState] = useState<IdrawerState>({
    addContact: false,
    updateContacts: false,
    exportContacts: false,
    selectedContact: null,
    leadsActivity: false,
    selectedGroup: null,
    addLead: false,
    selectedCreateType: LEAD_CREATE_TYPE.ADD_NEW,
  });
  const [confirmModelState, setConfirmState] = useState<{
    isModal: boolean;
    selectedGroupId: string;
  }>({
    isModal: false,
    selectedGroupId: '',
  });

  const openGroupId: string = openGroup?._id || '';
  const openGroupName: string = openGroup?.groupName || openGroup?.name || '';

  const { mutate: mutateDeleteGroup, isPending: isPendingDeleteGroup } = useMutation({
    mutationFn: deleteLeadGroup,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.data?.message || 'Lead group deleted successfully!',
          type: 'success',
        });
        setConfirmState({
          isModal: false,
          selectedGroupId: '',
        });
        queryClient.invalidateQueries(['getGroupListQuery']);
      }
    },
  });

  const { mutate: mutateDeleteContact, isPending: isPendingDeleteContact } = useMutation({
    mutationFn: deleteContact,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.data?.message || 'Lead deleted successfully!',
          type: 'success',
        });
        setShowDeleteConfirmation(null);
        queryClient.invalidateQueries(['getGroupContactsById']);
        queryClient.invalidateQueries(['getGroupListQuery']);
      }
    },
  });

  const handleOpenGroup = (group: any) => {
    setOpenGroup(group);
    setSearch('');
    setSelectedLeads([]);
  };

  const handleBackToGroups = () => {
    setOpenGroup(null);
    setSearch('');
    setSelectedLeads([]);
  };

  /* Inside a list the plus adds one lead to that list; on the list of lists it
     starts a new list. Both end up as leads either way. */
  const handleAdd = () => {
    if (openGroupId) {
      setDrawerState((prev) => ({ ...prev, addContact: true, selectedContact: null }));
      return;
    }
    setDrawerState((prev: any) => ({ ...prev, addLead: true, selectedGroup: null }));
  };

  const iconButtonClass =
    'mcm-leads-iconbtn flex h-9 w-9 shrink-0 max-h-9 max-w-9 min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-primary bg-white text-primary hover:bg-primary hover:text-white';

  return (
    <>
      <section className="mcm-page mcm-admin mcm-leads w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden">
        <div className="mcm-leads-head flex flex-col gap-3 border-b border-gray-200 bg-white px-2 py-2 md:min-h-[65px] md:flex-row md:items-center md:justify-between md:px-3 md:py-0">
          <div className="mcm-leads-heading flex min-w-0 items-center gap-2">
            {openGroupId ? (
              <>
                <button
                  type="button"
                  onClick={handleBackToGroups}
                  className="mcm-leads-back flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-700 hover:bg-gray-100"
                  title="Back to lead groups"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h3 className="mcm-leads-title truncate text-sm font-semibold text-gray-900">{openGroupName}</h3>
                  <p className="mcm-leads-sub truncate text-xs text-gray-500">
                    Leads in this group. Anything uploaded here is a lead.
                  </p>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <h3 className="mcm-leads-title truncate text-sm font-semibold text-gray-900">Lead Groups</h3>
                <p className="mcm-leads-sub truncate text-xs text-gray-500">
                  Open a group to see its leads and upload more.
                </p>
              </div>
            )}
          </div>
          <div className="filters mcm-leads-tools flex w-full items-center gap-2 md:w-auto md:flex-nowrap md:justify-end">
            <div className="mcm-leads-search min-w-0 flex-1 md:w-[240px] md:flex-none lg:w-[280px]">
              <Input
                placeholder={openGroupId ? 'Search leads' : 'Search groups'}
                className="min-h-9 rounded-lg pl-10"
                IconPosition="left-0 inset-y-0 pl-2"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                }}
                Icon={<SearchLine className=" text-gray-700" />}
              />
            </div>
            <Button
              className={`${iconButtonClass} mcm-leads-iconbtn--upload`}
              type="button"
              onClick={() => setDrawerState((prev) => ({ ...prev, updateContacts: true }))}
              title={openGroupId ? `Upload leads into ${openGroupName}` : 'Upload leads'}
            >
              <Icon name="UploadLineIcon" className="w-5 h-5" />
            </Button>
            {openGroupId && (
              <Button
                className={`${iconButtonClass} mcm-leads-iconbtn--export`}
                type="button"
                onClick={() => setDrawerState((prev) => ({ ...prev, exportContacts: true }))}
                title="Export leads"
              >
                <Icon name="DownloadLine" className="w-5 h-5" />
              </Button>
            )}
            {leadsAccess?.add && (
              <Button
                className={`${iconButtonClass} mcm-leads-iconbtn--add`}
                type="button"
                onClick={handleAdd}
                title={openGroupId ? 'Add a lead to this group' : 'New lead group'}
              >
                <Icon name="Plus" className="w-3 h-3" />
              </Button>
            )}
          </div>
        </div>
        <div className="mcm-leads-body flex w-full min-h-0 flex-1 flex-col gap-2">
          {openGroupId ? (
            <LeadContactLogs
              groupData={openGroup}
              embedded
              onBack={handleBackToGroups}
              setDrawerState={setDrawerState}
              setShowDeleteConfirmation={setShowDeleteConfirmation}
              contextType="leads"
              search={normalizedSearch}
            />
          ) : (
            <LeadsGroupList
              {...{
                setConfirmState,
                setDrawerState,
                isLead: true,
                onOpenContactLogs: handleOpenGroup,
                search: normalizedSearch,
              }}
            />
          )}
        </div>
      </section>
      <UploadContacts
        drawerState={drawerState.updateContacts}
        setDrawerState={(val) => setDrawerState((prev) => ({ ...prev, updateContacts: val }))}
        contactType="LEAD"
        selectedGroupId={openGroupId || undefined}
        selectedGroupLabel={openGroupName || undefined}
        onUploaded={(group) => {
          /* Uploaded from the list of lists into a list that may be brand new:
             go straight into it, so the rows that just went in are on screen. */
          if (!openGroupId && group?.value) {
            handleOpenGroup({ _id: group.value, groupName: group.label });
          }
        }}
      />
      <ExportContacts
        drawerState={drawerState.exportContacts}
        setDrawerState={(val) => setDrawerState((prev) => ({ ...prev, exportContacts: val }))}
        selectedGroupId={openGroupId || undefined}
      />
      {drawerState?.addContact && (
        <SideDrawer
          width="min(500px, 94vw)"
          isHeader
          isOpen={drawerState?.addContact}
          title={
            drawerState?.selectedContact
              ? `Update Lead (${drawerState?.selectedContact?.name?.first || ''} ${drawerState?.selectedContact?.name?.last || ''})`
              : openGroupName
                ? `Add Lead to ${openGroupName}`
                : 'Add Lead'
          }
          handleClose={() => setDrawerState((prev) => ({ ...prev, addContact: false }))}
          content={
            <CreateContactNew
              contactData={drawerState?.selectedContact}
              isDisable={false}
              setIsDisable={() => void 0}
              setDrawerState={() => void 0}
              keepFormDataAfterSave
              isLead={true}
              defaultGroup={openGroupId ? { label: openGroupName, value: openGroupId } : null}
              handleClose={() => setDrawerState((prev) => ({ ...prev, addContact: false }))}
            />
          }
        />
      )}

      {!!showDeleteConfirmation && (
        <AlertConfirm
          {...{
            apiLoading: isPendingDeleteContact,
            onConfirm: () => {
              mutateDeleteContact({ contact_uuid: [showDeleteConfirmation?._id] });
            },
            open: !!showDeleteConfirmation,
            setOpen: () => setShowDeleteConfirmation(null),
          }}
        />
      )}
      {drawerState?.leadsActivity && (
        <SideDrawer
          title=""
          isTab={false}
          enableResponsive
          isOpen={drawerState?.leadsActivity}
          handleClose={() => setDrawerState((prev) => ({ ...prev, leadsActivity: false }))}
          content={<LeadContactActivity rowData={drawerState?.selectedContact} />}
        />
      )}
      <AlertConfirm
        {...{
          apiLoading: isPendingDeleteGroup,
          onConfirm: () => {
            mutateDeleteGroup({ groupId: confirmModelState?.selectedGroupId, type: 'LEAD' });
          },
          open: confirmModelState?.isModal,
          setOpen: () => {
            setConfirmState({
              isModal: false,
              selectedGroupId: '',
            });
          },
        }}
      />
      {drawerState.addLead && (
        <CreateNewLeadGroup
          group={drawerState?.selectedGroup}
          selectedCreateType={drawerState?.selectedCreateType}
          onAddInExistingGroup={() => setSelectedLeads([])}
          selectedLeads={selectedLeads}
          /* A new list opens straight away, so whoever made it lands on the
             leads they just put in it. */
          onCreated={(created: any) => {
            if (created?._id) handleOpenGroup(created);
          }}
          modalState={drawerState.addLead}
          setModalState={() =>
            setDrawerState((prev) => ({
              ...prev,
              addLead: false,
              selectedGroup: null,
              selectedCreateType: LEAD_CREATE_TYPE.ADD_NEW,
            }))
          }
        />
      )}
    </>
  );
};

export default Leads;
