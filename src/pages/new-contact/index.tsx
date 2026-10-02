import { Icon } from '@/assets/icons/icon';
import '@/components/mcm/mcm-page.css';
import { Button } from '@/components/ui/button';
import { getEnv, handleAlert, normalizeSearchText } from '@/lib/utils';
import { deleteContact, deleteLeadGroup, getContactList, syncContacts } from '@/services/api';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import {
  describeSyncPlan,
  planContactSync,
  syncPayload,
  syncWouldChangeAnything,
} from '@/lib/contact-sync';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FC, useCallback, useState } from 'react';
import AlertConfirm from '@/components/custom/alert-confirm.tsx';
import AllNewContactsList from './all-contacts-list/index.tsx';
import { Input } from '@/components/ui/input.tsx';
import { SearchLine } from '@/assets/icons/index.tsx';
import useDebounce from '@/hooks/use-debounce.tsx';
import { useSearchParams } from 'react-router-dom';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
// import { IContact } from '../leads/index.tsx';
import CreateContactNew from './create-new-contact.tsx';
import ContactDetailDrawer, { type ContactRecord } from './contact-detail-drawer.tsx';
import { McmIconSprite } from '@/components/mcm/icons';
import SendWhatsappMessage from '../messenger/drawers/send-whatsapp-message/index.tsx';
import { useGoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { useUser } from '@/hooks/use-user';
import { LEAD_CREATE_TYPE } from '../leads/const.ts';
import { ArrowLeft, MessageCircle, StickyNote, UserPlus, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import LeadsGroupList from '../leads/lead-group-list/index.tsx';
import CreateNewLeadGroup from '../leads/add-group-lead-modal/index.tsx';
import LeadContactLogs from '../leads/lead-contact-logs/index.tsx';
import NotesWidget from '@/components/notes/index.tsx';
import UploadContacts from '../leads/upload-contacts.tsx/index.tsx';
import ExportContacts from '../leads/export-contacts.tsx/index.tsx';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useGetGroupList } from '@/hooks/common';
import CustomSelect from '@/components/custom/custom-select';
import { errorText } from '@/lib/request-error-redaction';

interface IDrawerState {
  addContact: boolean;
  selectedContact: any;
  addLead: boolean;
  selectedGroup: any;
  updateContacts: boolean;
  exportContacts: boolean;
}

const NewContact: FC = () => {
  const [search, setSearch] = useState<string>('');
  const { features } = useCompanyFeatures();
  const contactFeature = features?.plan_features?.contact || {};
  const contactActions = contactFeature?.action || {};
  const canViewContact = Boolean(contactFeature?.IS_SHOW && contactActions?.view);
  const canAddContact = Boolean(contactActions?.add);
  const canEditContact = Boolean(contactActions?.edit);
  const canDeleteContact = Boolean(contactActions?.delete);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<any>(null);
  const debouncedSearch = useDebounce(search, 1000);
  const normalizedSearch = normalizeSearchText(debouncedSearch);
  const queryClient: any = useQueryClient();

  const [drawerState, setDrawerState] = useState<IDrawerState>({
    addContact: false,
    selectedContact: null,
    addLead: false,
    selectedGroup: null,
    updateContacts: false,
    exportContacts: false,
  });
  /* The Add Person drawer holds a form, so its X and the click outside it have
     to ask before throwing away what is in it. The form reports whether there
     is anything worth keeping through `onDirtyChange`. */
  const [isAddContactDirty, setIsAddContactDirty] = useState(false);
  const closeAddContact = () => {
    setIsAddContactDirty(false);
    setDrawerState((prev) => ({ ...prev, addContact: false }));
  };
  const { attemptClose: attemptCloseAddContact, discardConfirmProps: addContactDiscardProps } =
    useDiscardConfirm({
      isDirty: isAddContactDirty,
      onClose: closeAddContact,
      headerText: 'Discard this contact?',
      message: "What you've entered here hasn't been saved.",
    });

  const [notesOpen, setNotesOpen] = useState(false);
  const [whatsappDrawerOpen, setWhatsappDrawerOpen] = useState(false);
  const [selectedContact, setSelectedContact] = useState<any>(null);
  /* Opening a contact is a read, not an edit. The panel shows everything stored
     about them with the four ways to reach them; Edit is one press further on,
     for the times you actually wanted the form. */
  const [openContact, setOpenContact] = useState<ContactRecord | null>(null);
  const [selectedGroupForContactLogs, setSelectedGroupForContactLogs] = useState<any>(null);
  /* The one list that is not a group: everybody in the book, including the
     contacts nobody has filed yet. Without it, removing the flat tab would
     have hidden every ungrouped contact. */
  /* Which of the two lists you are on lives in the URL, not in this
     component. Held in state it was forgotten the moment you opened a contact
     and came back - the page remounted on its default and dropped you in
     Groups, having lost the list you were actually working through. */
  const [searchParams, setSearchParams] = useSearchParams();
  const showAllContacts = searchParams.get('list') === 'all';
  const setShowAllContacts = useCallback(
    (next: boolean) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next) params.set('list', 'all');
          else params.delete('list');
          return params;
        },
        /* Replace, so flipping the toggle does not stack up history entries
           that Back has to walk through one at a time. */
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const { data: groupList = [] } = useGetGroupList({
    type: 'CONTACT',
    generatedBy: null,
    displayType: 'dropdown',
  });

  const [confirmModelState, setConfirmState] = useState<{
    isModal: boolean;
    selectedGroupId: string;
  }>({
    isModal: false,
    selectedGroupId: '',
  });

  const { mutate: mutateDeleteContact, isPending: isPendingDeleteContact } = useMutation({
    mutationFn: deleteContact,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.data?.message || 'Contact deleted successfully!',
          type: 'success',
        });
        setShowDeleteConfirmation(null);
        queryClient.invalidateQueries(['newContactListQuery']);
        queryClient.invalidateQueries(['contactList']);
      }
    },
  });

  const { mutate: mutateDeleteGroup, isPending: isPendingDeleteGroup } = useMutation({
    mutationFn: deleteLeadGroup,
    onSuccess: (data) => {
      if (data?.data?.success) {
        console.log(data?.data?.success, 'success');

        handleAlert({
          text: data?.data?.data?.message || 'Contact group deleted successfully!',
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

  const handleAddContact = () => {
    if (!canAddContact) return;
    setDrawerState((prev) => ({
      ...prev,
      addContact: true,
      selectedContact: null,
    }));
  };

  const handleAddLeadGroup = () => {
    if (!canAddContact) return;
    setDrawerState((prev) => ({
      ...prev,
      addLead: true,
      selectedGroup: null,
    }));
  };

  const login = useGoogleLogin({
    scope: 'https://www.googleapis.com/auth/contacts.readonly',

    onSuccess: async (tokenResponse) => {

      try {
        console.log('Initiating Google API fetch for contacts...');

        let connections: any[] = [];
        let nextPageToken = '';
        let hasNextPage = true;

        while (hasNextPage) {
          const url = `https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers&pageSize=2000&requestSyncToken=false${
            nextPageToken ? `&pageToken=${nextPageToken}` : ''
          }`;

          const res = await fetch(url, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${tokenResponse.access_token}`,
            },
          });

          if (!res.ok) {
            throw new Error(`Google API responded with status ${res.status}`);
          }

          const pageData = await res.json();
          if (pageData.connections) {
            connections = [...connections, ...pageData.connections];
          }

          nextPageToken = pageData.nextPageToken || '';
          hasNextPage = !!nextPageToken;
        }

        /* One entry per person, in the four fields the contact book keeps.
           Google returns numbers in whatever shape they were typed, so they are
           passed through as they came and matched on their digits later. */
        const fromGoogle = connections.map((conn: any) => {
          const nameObj = conn.names?.[0] || {};
          return {
            name: `${nameObj.givenName || nameObj.displayName || ''} ${nameObj.familyName || ''}`.trim(),
            phone: conn.phoneNumbers?.[0]?.canonicalForm || conn.phoneNumbers?.[0]?.value || '',
            email: conn.emailAddresses?.[0]?.value || '',
            externalId: conn.resourceName || '',
          };
        });

        /* Everything already stored, so the same address book can be brought in
           again without saving a second copy of everybody. Without this, the
           import created a duplicate of every contact on every run. */
        const stored = await fetchAllPages(getContactList);
        const plan = planContactSync(fromGoogle, stored);

        if (!syncWouldChangeAnything(plan)) {
          handleAlert({ text: describeSyncPlan(plan), type: 'info' });
          return;
        }

        await syncContacts(syncPayload(plan));

        handleAlert({ text: describeSyncPlan(plan), type: 'success' });

        queryClient.invalidateQueries({ queryKey: ['getContactList'] });
        queryClient.invalidateQueries({ queryKey: ['contactList'] });
      } catch (err) {
        console.error('FETCH OR IMPORT ERROR:', errorText(err));
        handleAlert({
          text: `Failed to import contacts: ${err instanceof Error ? err.message : String(err)}`,
          type: 'error',
        });
      }
    },

    onError: (errorResponse) => {
      console.error('GOOGLE LOGIN ERROR:', errorText(errorResponse));
      handleAlert({
        text: `Google Login Failed! Error: ${JSON.stringify(errorResponse)}`,
        type: 'error',
      });
    },
  });

  const payloadExtraParams: any = {
    ...(normalizedSearch ? { search: normalizedSearch } : {}),
    ...(selectedGroupId ? { groupId: selectedGroupId } : {}),
    ...(selectedTag
      ? {
          filters: [
            selectedTag === 'VIP'
              ? { key: 'tag', value: 'VIP' }
              : selectedTag === 'BLOCK'
                ? { key: 'tag', value: 'BLOCK' }
                : selectedTag === 'DNC'
                  ? { key: 'tag', value: 'DNC' }
                  : selectedTag === 'STANDARD'
                    ? { key: 'tag', value: 'STANDARD' }
                    : null,
          ].filter(Boolean),
        }
      : {}),
  };

  const openGroupId: string = selectedGroupForContactLogs?._id || '';
  const openGroupName: string =
    selectedGroupForContactLogs?.groupName || selectedGroupForContactLogs?.name || '';
  /* Two levels on one screen: the groups, and the contacts inside one of them
     (or all of them). There used to be a "Contact view" tab beside "Contact
     Group" showing every contact at once, so the page opened on a tab strip
     whose two halves answered the same question differently. The group is the
     way in now, exactly as the lead screen works. */
  const isListOpen = Boolean(openGroupId) || showAllContacts;

  const handleOpenGroup = (group: any) => {
    setSelectedGroupForContactLogs(group);
    setShowAllContacts(false);
    setSearch('');
    setSelectedGroupId(null);
    setSelectedTag(null);
  };

  const handleOpenAllContacts = () => {
    setSelectedGroupForContactLogs(null);
    setShowAllContacts(true);
    setSearch('');
    setSelectedGroupId(null);
    setSelectedTag(null);
  };

  const handleBackToGroups = () => {
    setSelectedGroupForContactLogs(null);
    setShowAllContacts(false);
    setSearch('');
    setSelectedGroupId(null);
    setSelectedTag(null);
  };


  return (
    <>
      <section className="mcm-page flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
        {!canViewContact ? null : (
          <>
            {/* The page says what it is. It used to open straight onto a tab
                strip whose first tab was also called "Contact view", which
                named the tab twice and the page not at all. */}
            <div className="contacts-page-head">
              <McmIconSprite />
              <div className="contacts-page-head-text">
                <h1>Contacts</h1>
                <p>People outside the organisation — who they work for and how to reach them.</p>
              </div>
              {canAddContact ? (
                /* The primary action belongs where somebody looks for it. It
                   was a bare "+" in a row of icon buttons, which does not say
                   what it adds.

                   Inside a group there is one thing to add: a contact, into
                   that group. On the list of groups there are two, and for a
                   long time only the group was offered — so adding one person
                   meant making a group to put them in first. Both are here now;
                   a person added from this screen joins no group and shows up
                   under All contacts. Either way what gets saved is a contact,
                   never a lead — leads live on Campaign > Leads (see
                   src/lib/contact-kind.ts). */
                <div className="contacts-page-head-actions">
                  <Button type="button" className="btn primary" onClick={handleAddContact}>
                    <Icon name="Plus" className="h-3 w-3 shrink-0" />
                    {openGroupId ? 'Add Contact' : 'Add Person'}
                  </Button>
                  {!openGroupId ? (
                    /* Shown on both views, not just the group list: it hung on
                       `isListOpen`, which also turns true for All contacts, so
                       picking that tab took the button away. Only inside a
                       single group does "New Group" stop making sense.

                       The page's own secondary button, beside its own primary
                       one. The shared "outline" variant turns its text white on
                       hover and expects a blue fill underneath, which this page's
                       button reset removes - so hovering left an empty white
                       box with the label invisible. */
                    <Button type="button" className="btn ghost" onClick={handleAddLeadGroup}>
                      <Icon name="Plus" className="h-3 w-3 shrink-0" />
                      New Group
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* The filter row, in the place every other Directory page puts it:
                under the description, on the page itself, with the table below.
                It used to be a white band with its own bottom rule - a second
                header stacked under the real one - which is what made this page
                read as a different product from People, Groups and Roles. */}
            <div className="contacts-tbar">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Two ways to read the same book, as a switch you can see.
                    Everyone was reachable only through a full-width card that
                    sat above the table looking like a row of it, so "show me
                    everybody" read as a record rather than a view. Inside a
                    single group this gives way to that group's name and the
                    way back out. */}
                <div className="flex w-full min-w-0 shrink-0 items-center gap-2 lg:w-auto lg:shrink lg:flex-1">
                  {openGroupId ? (
                    <>
                      <button
                        type="button"
                        onClick={handleBackToGroups}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-700 hover:bg-gray-100"
                        title="Back to contact groups"
                      >
                        <ArrowLeft className="h-5 w-5" />
                      </button>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-gray-900">
                          {openGroupName}
                        </h3>
                        <p className="truncate text-xs text-gray-500">
                          Contacts in this group. Anything added here is a contact.
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="min-w-0">
                      <div
                        className="contacts-viewtabs"
                        role="tablist"
                        aria-label="What to show"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={showAllContacts}
                          className={showAllContacts ? 'is-on' : ''}
                          onClick={handleOpenAllContacts}
                        >
                          All contacts
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={!showAllContacts}
                          className={!showAllContacts ? 'is-on' : ''}
                          onClick={handleBackToGroups}
                        >
                          Groups
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="contacts-toolbar flex w-full flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-end sm:pb-0 md:max-lg:flex-row md:max-lg:flex-nowrap md:max-lg:items-center md:max-lg:pb-3 lg:w-auto lg:min-w-0 lg:flex-none lg:pb-0">
                  {!isListOpen && (
                    <Button
                      onClick={() => login()}
                      variant="outline"
                      /* Every control on this row is 40px. Left at the Button
                         default it sat 4px short of the search box beside it. */
                      className="btn ghost min-h-10 w-full rounded-xl sm:w-auto md:max-lg:shrink-0"
                    >
                      Sync With Google
                    </Button>
                  )}

                  <div className="flex w-full flex-col items-stretch gap-3 sm:flex-row sm:items-center md:max-lg:min-w-0 md:max-lg:flex-1 md:max-lg:flex-nowrap lg:w-auto lg:min-w-0 lg:flex-nowrap">
                    <Input
                      placeholder={isListOpen ? 'Search contacts' : 'Search groups'}
                      className="min-h-10 w-full rounded-xl pl-10 sm:min-w-[6rem] md:min-w-[8rem] md:max-lg:min-w-0 md:max-lg:flex-1 lg:min-w-[12rem] xl:min-w-[18rem]"
                      IconPosition="left-0 pl-2 inset-y-0"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                      }}
                      Icon={<SearchLine className="text-gray-700" />}
                    />
                    {showAllContacts && (
                      <>
                        <div className="w-full sm:w-44 md:max-lg:w-40 md:max-lg:shrink-0">
                          <CustomSelect
                            isClearable
                            placeholder="Group"
                            options={groupList?.map((group: any) => ({
                              label: group.groupName || group.name || '',
                              value: group._id,
                            }))}
                            handleChange={(e: any) => setSelectedGroupId(e ? e.value : null)}
                            value={
                              selectedGroupId
                                ? {
                                    label:
                                      groupList.find((g: any) => g._id === selectedGroupId)
                                        ?.groupName || '',
                                    value: selectedGroupId,
                                  }
                                : null
                            }
                            inputClass="team_chat"
                          />
                        </div>
                        <div className="w-full sm:w-40 md:max-lg:w-36 md:max-lg:shrink-0">
                          <CustomSelect
                            isClearable
                            placeholder="Tag"
                            options={[
                              { label: 'Standard', value: 'STANDARD' },
                              { label: 'VIP', value: 'VIP' },
                              { label: 'Blocked', value: 'BLOCK' },
                              { label: 'DNC', value: 'DNC' },
                            ]}
                            handleChange={(e: any) => setSelectedTag(e ? e.value : null)}
                            value={
                              selectedTag
                                ? {
                                    label:
                                      selectedTag === 'BLOCK'
                                        ? 'Blocked'
                                        : selectedTag === 'STANDARD'
                                          ? 'Standard'
                                          : selectedTag,
                                    value: selectedTag,
                                  }
                                : null
                            }
                            inputClass="team_chat"
                          />
                        </div>
                      </>
                    )}
                    <div className="flex items-center gap-3 md:max-lg:shrink-0">
                      {canAddContact ? (
                        <>
                          <Button
                            className="cursor-pointer flex items-center justify-center min-h-10 min-w-10 max-w-10 max-h-10 rounded-xl w-10 h-10 bg-white border border-primary text-primary hover:bg-primary hover:text-white"
                            type="button"
                            onClick={() =>
                              setDrawerState((prev) => ({ ...prev, updateContacts: true }))
                            }
                            title={
                              openGroupName
                                ? `Upload contacts into ${openGroupName}`
                                : 'Upload Contacts'
                            }
                          >
                            <Icon name="UploadLineIcon" className="w-5 h-5" />
                          </Button>
                          {isListOpen && (
                            <>
                              <Button
                                className="cursor-pointer flex items-center justify-center min-h-10 min-w-10 max-w-10 max-h-10 rounded-xl w-10 h-10 bg-white border border-primary text-primary hover:bg-primary hover:text-white"
                                type="button"
                                onClick={() =>
                                  setDrawerState((prev) => ({ ...prev, exportContacts: true }))
                                }
                                title="Export Contacts"
                              >
                                <Icon name="DownloadLine" className="w-5 h-5" />
                              </Button>
                            </>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Content area */}

            <div className="flex w-full min-h-0 flex-1 flex-col gap-2">
              {openGroupId ? (
                <LeadContactLogs
                  groupData={selectedGroupForContactLogs}
                  embedded
                  onBack={handleBackToGroups}
                  setDrawerState={setDrawerState}
                  setShowDeleteConfirmation={
                    canDeleteContact ? setShowDeleteConfirmation : () => void 0
                  }
                  contextType="new-contact"
                  search={normalizedSearch}
                />
              ) : showAllContacts ? (
                <AllNewContactsList
                  setDrawerState={setDrawerState}
                  setShowDeleteConfirmation={
                    canDeleteContact ? setShowDeleteConfirmation : () => void 0
                  }
                  payloadExtraParams={payloadExtraParams}
                  permissionAccess={{
                    canView: canViewContact,
                    canEdit: canEditContact,
                    canDelete: canDeleteContact,
                  }}
                  handleNotesOpen={(contact: any) => {
                    setNotesOpen(true);
                    setSelectedContact(contact);
                  }}
                  handleWhatsappOpen={(contact: any) => {
                    setWhatsappDrawerOpen(true);
                    setSelectedContact(contact);
                  }}
                  onOpenContact={setOpenContact}
                />
              ) : (
                <div className="flex w-full min-h-0 flex-1 flex-col gap-2">
                  <LeadsGroupList
                    {...{
                      setConfirmState,
                      setDrawerState,
                      isLead: false,
                      permissionAccess: {
                        canEdit: canEditContact,
                        canDelete: canDeleteContact,
                      },
                      onOpenContactLogs: handleOpenGroup,
                      search: normalizedSearch,
                    }}
                  />
                </div>
              )}
            </div>

            {/* <div className="w-full flex flex-col gap-2">
        
        </div> */}
          </>
        )}

        {/* Inside `.mcm-page`: the drawer's styles are scoped to it, and it is
            position:fixed so it still covers the viewport from here. */}
        <ContactDetailDrawer
          contact={openContact}
          onClose={() => setOpenContact(null)}
          onEdit={
            canEditContact
              ? (contact) => {
                  setOpenContact(null);
                  setDrawerState((prev) => ({
                    ...prev,
                    addContact: true,
                    selectedContact: contact,
                  }));
                }
              : undefined
          }
        />
      </section>

      <AlertConfirm {...addContactDiscardProps} />

      <AlertConfirm
        {...{
          apiLoading: isPendingDeleteGroup,
          onConfirm: () => {
            mutateDeleteGroup({ groupId: confirmModelState?.selectedGroupId, type: 'CONTACT' });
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

      {/* Adding a person is a short, focused job, so it holds the middle of
          the screen rather than sliding in from the edge - the same window
          Invite people uses, down to the 30% dim and 1px blur that keeps the
          list behind it faintly visible so nobody loses their place.
          Escape, the backdrop and the X all go through the discard check once
          something has been typed; the form's own Cancel asks for itself. */}
      {canAddContact && drawerState?.addContact && (
        <Dialog
          open={drawerState?.addContact}
          onOpenChange={(open) => !open && attemptCloseAddContact()}
        >
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,860px)] w-[min(680px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pb-4 pt-5">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <UserPlus className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] font-semibold leading-tight text-gray-900">
                  {drawerState?.selectedContact
                    ? `Edit ${[drawerState?.selectedContact?.name?.first, drawerState?.selectedContact?.name?.last].filter(Boolean).join(' ') || 'contact'}`
                    : openGroupName
                      ? `Add a contact to ${openGroupName}`
                      : 'Add a person'}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  {drawerState?.selectedContact
                    ? 'Change what your company has on file for them.'
                    : 'Someone outside your organisation. A name and a number is enough to start.'}
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={attemptCloseAddContact}
                aria-label="Close"
                className="-mr-1.5 -mt-1 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col px-6 pb-5 pt-3">
              <CreateContactNew
                contactData={drawerState?.selectedContact}
                isDisable={false}
                setIsDisable={() => void 0}
                setDrawerState={() => void 0}
                keepFormDataAfterSave
                isLead={false}
                defaultGroup={openGroupId ? { label: openGroupName, value: openGroupId } : null}
                onDirtyChange={setIsAddContactDirty}
                handleClose={closeAddContact}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Notes and WhatsApp are short, focused jobs about one person, so they
          hold the middle of the screen like the rest of them - not a panel
          sliding in from the edge with the row you came from still half
          visible behind it. */}
      {notesOpen && (
        <Dialog open={notesOpen} onOpenChange={(open) => !open && setNotesOpen(false)}>
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,760px)] w-[min(560px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <StickyNote className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                  Notes
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  {[selectedContact?.name?.first, selectedContact?.name?.last]
                    .filter(Boolean)
                    .join(' ') || 'This contact'}
                  {' · only your company sees these'}
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={() => setNotesOpen(false)}
                aria-label="Close"
                className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col px-5 pt-3 pb-4">
              <NotesWidget
                customClass="h-full"
                extraPayload={{ phone: selectedContact?.contact?.phone }}
                contactId={selectedContact?._id || ''}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {whatsappDrawerOpen && (
        <Dialog
          open={whatsappDrawerOpen}
          onOpenChange={(open) => !open && setWhatsappDrawerOpen(false)}
        >
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,760px)] w-[min(560px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-green-50 text-green-600"
              >
                <MessageCircle className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                  Send a WhatsApp message
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  Outside a 24-hour window WhatsApp only delivers an approved template.
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={() => setWhatsappDrawerOpen(false)}
                aria-label="Close"
                className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto px-5 pt-3 pb-4">
              <SendWhatsappMessage
                handleClose={() => setWhatsappDrawerOpen(false)}
                initialNumber={selectedContact?.contact?.phone}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete confirmation */}
      {canDeleteContact && !!showDeleteConfirmation && (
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
      {canAddContact && drawerState.addLead && (
        <CreateNewLeadGroup
          group={drawerState?.selectedGroup}
          selectedCreateType={LEAD_CREATE_TYPE.ADD_NEW}
          onAddInExistingGroup={() => void 0}
          selectedLeads={[]}
          /* A new group opens straight away, so whoever made it lands on the
             contacts they just put in it. */
          onCreated={(created: any) => {
            if (created?._id) handleOpenGroup(created);
          }}
          modalState={drawerState.addLead}
          setModalState={() =>
            setDrawerState((prev) => ({
              ...prev,
              addLead: false,
              selectedGroup: null,
            }))
          }
        />
      )}
      {canAddContact ? (
        <>
          <UploadContacts
            drawerState={drawerState.updateContacts}
            setDrawerState={(val) => setDrawerState((prev) => ({ ...prev, updateContacts: val }))}
            contactType="CONTACT"
            selectedGroupId={openGroupId || undefined}
            selectedGroupLabel={openGroupName || undefined}
            onUploaded={(group) => {
              /* Uploaded from the list of groups into a group that may be brand
                 new: open it, so the rows that just went in are on screen. */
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
        </>
      ) : null}
    </>
  );
};

const NewContactWithProvider = () => {
  const { user } = useUser();
  /* The same Google client the login page uses (from the build's env), so a
     site registered for sign-in is registered for contact sync too. The old
     hard-coded client only knew the QA address. */
  const DEFAULT_CLIENT_ID =
    getEnv().VITE_GOOGLE_CLIENT_ID ||
    '285675733526-2rrr5cskrljog7f9s6ndm85198d5es29.apps.googleusercontent.com';
  const googleClientId = user?.google_client_id || DEFAULT_CLIENT_ID;

  return (
    <GoogleOAuthProvider key={googleClientId} clientId={googleClientId}>
      <NewContact />
    </GoogleOAuthProvider>
  );
};

export default NewContactWithProvider;
