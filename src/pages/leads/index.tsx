/* ============================================================
   Leads — the owner's campaigns-role prototype (scrLeads, scrListDetail,
   peopleTable, personDrawer, uploadModal), on the existing APIs.

   One screen, three tabs (Lists / All people / Imports) and a list detail
   (?list=<id>). Everything that went in before still goes in the same way:
   the upload dialog, the list editor, the add-one-lead drawer, export, and
   the delete confirmations are the same components, re-hosted. What the
   server does not do yet is drawn and marked "Not live yet".
   ============================================================ */
import { TEAM_LEADS_UPDATE, serverRefusal } from '@/lib/server-reply';
import SmartListModal from './smart-list-modal';
import { isSmartList } from '@/lib/smart-list-rules';
import { FC, type ReactNode, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Download, ListPlus, PencilLine, Upload, UserPlus } from 'lucide-react';
import { handleAlert } from '@/lib/utils';
import { deleteContact, deleteLeadGroup, getImportList } from '@/services/api';
import AlertConfirm from '@/components/custom/alert-confirm.tsx';
import SideDrawer from '@/components/custom/side-drawer.tsx';
import { useGetExtensions, useGetGroupList } from '@/hooks/common';
import { useCompanyFeatures } from '@/hooks/rbac.tsx';
import { useUser } from '@/hooks/use-user';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import {
  BackLink,
  Btn,
  Card,
  CxPage,
  Denied,
  Kpis,
  PageHead,
  SearchBox,
  Seg,
  ViewOnly,
  fmtNum,
} from '@/pages/auto-dialer/shared/cx';
import { LEAD_CREATE_TYPE } from './const.ts';
import UploadContacts from './upload-contacts.tsx/index.tsx';
import ExportContacts from './export-contacts.tsx/index.tsx';
import CreateNewLeadGroup from './add-group-lead-modal/index.tsx';
import CreateContactNew from '../new-contact/create-new-contact.tsx';
import LeadsLists from './leads-lists';
import PeopleTable, { type PeopleGates } from './people-table';
import PersonDrawer from './person-drawer';
import { useLeadCount, useListUse } from './lead-people';
import '@/components/mcm/mcm-page.css';
import './leads.css';

type Tab = 'lists' | 'people' | 'imports';
const ROLE_NO = 'Your role does not allow this.';
const EXT_PARAMS = { page: 1, limit: 999999, filters: [], search: '', displayType: 'dropdown' as const };

const Leads: FC = () => {
  const access = useCampaignAccess();
  /* The Campaign layout supplies .mcm-page; CxPage scrolls itself there. */
  return access.can('leadsView') ? (
    <LeadsScreen />
  ) : (
    <CxPage>
      <Denied
        title="Contact lists are managed by supervisors"
        text="You see each person's details on your call screen when their call comes to you. People you own callbacks for are under My campaigns."
      />
    </CxPage>
  );
};

const LeadsScreen: FC = () => {
  const access = useCampaignAccess();
  const { features } = useCompanyFeatures();
  const leadsAccess = features?.plan_features?.campaign?.action || {};
  const queryClient = useQueryClient();
  const { user } = useUser();
  const me = user?.uuid || user?.user_info?.uuid || '';
  const [params, setParams] = useSearchParams();
  const tab: Tab = (['people', 'imports'].includes(params.get('tab') || '') ? params.get('tab') : 'lists') as Tab;
  const listId = params.get('list') || '';
  const [listSearch, setListSearch] = useState('');

  /* ---- who may do what: the old campaign.action.* gate AND the tier ---- */
  const tierEdit = access.why('leadsEdit');
  const addReason = tierEdit || (leadsAccess?.add ? '' : ROLE_NO);
  const editReason = tierEdit || (leadsAccess?.edit ? '' : ROLE_NO);
  const delReason = tierEdit || (leadsAccess?.delete ? '' : ROLE_NO);
  const peopleGates: PeopleGates = {
    edit: editReason,
    del: delReason,
    move: editReason,
    dnc: access.why('dncAdd'),
    reset: access.why('leadReset'),
  };

  /* ---- data ---- */
  const groups = useGetGroupList({ type: 'LEAD', generatedBy: null });
  const lists: any[] = useMemo(() => (Array.isArray(groups.data) ? groups.data : []), [groups.data]);
  const { data: extensions = [] } = useGetExtensions(EXT_PARAMS);
  const creatorOf = (l: any) => {
    const ext = (extensions as any[]).find((e) => e?.uuid === l?.createdBy);
    if (!ext) return '';
    const name = `${ext?.first_name || ''} ${ext?.last_name || ''}`.trim();
    return ext?.uuid === me ? `${name} (you)` : name;
  };
  const listUse = useListUse(access.can('list'));
  const uses = listUse.known ? listUse.byList : null;

  const openList = lists.find((l) => String(l?._id) === listId) || null;
  const openName = openList?.groupName || openList?.name || '';

  /* ---- dialogs ---- */
  const [upload, setUpload] = useState<{ open: boolean; id?: string; name?: string }>({ open: false });
  const [exportFor, setExportFor] = useState<{ open: boolean; id?: string }>({ open: false });
  const [listEditor, setListEditor] = useState<{ open: boolean; group: any }>({ open: false, group: null });
  /* Smart lists open their own editor (the rule), never the people picker. */
  const [smartEditor, setSmartEditor] = useState<{ open: boolean; group: any }>({ open: false, group: null });
  const editList = (group: any) =>
    isSmartList(group) ? setSmartEditor({ open: true, group }) : setListEditor({ open: true, group });
  const [deleteList, setDeleteList] = useState<string>('');
  const [personForm, setPersonForm] = useState<{ open: boolean; contact: any }>({ open: false, contact: null });
  const [deletePerson, setDeletePerson] = useState<any>(null);
  const [person, setPerson] = useState<any>(null);

  const goList = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set('list', id);
    else next.delete('list');
    setParams(next);
    setPerson(null);
  };
  const goTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    next.delete('list');
    if (t === 'lists') next.delete('tab');
    else next.set('tab', t);
    setParams(next);
  };

  const { mutate: mutateDeleteGroup, isPending: deletingGroup } = useMutation({
    mutationFn: deleteLeadGroup,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: data?.data?.data?.message || 'Lead group deleted successfully!', type: 'success' });
        if (deleteList === listId) goList('');
        setDeleteList('');
        queryClient.invalidateQueries({ queryKey: ['getGroupListQuery'] });
        queryClient.invalidateQueries({ queryKey: ['getGroupList'] });
      }
    },
  });

  const { mutate: mutateDeleteContact, isPending: deletingContact } = useMutation({
    mutationFn: deleteContact,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: data?.data?.data?.message || 'Lead deleted successfully!', type: 'success' });
        setDeletePerson(null);
        queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'] });
        queryClient.invalidateQueries({ queryKey: ['getGroupListQuery'] });
      }
    },
  });

  const viewOnly = access.can('leadsEdit') ? null : (
    <ViewOnly>Your role can open lists and see each person's history, but can't upload, edit or delete.</ViewOnly>
  );

  /* ---- list detail ---- */
  const renderDetail = () => {
    const used = (uses && uses.get(listId)) || [];
    const usedWords = uses ? (used.length ? used.map((u) => u.name).join(', ') : 'no campaign') : '';
    return (
      <ListDetail
        listId={listId}
        name={openName}
        found={Boolean(openList) || groups.isLoading}
        usedWords={usedWords}
        viewOnly={viewOnly}
        addReason={addReason}
        editReason={openList?.generatedBy === 'SYSTEM' ? 'Lists made by the system cannot be edited.' : editReason}
        gates={peopleGates}
        onBack={() => goList('')}
        onUpload={() => setUpload({ open: true, id: listId, name: openName })}
        onDownload={() => setExportFor({ open: true, id: listId })}
        onAddOne={() => setPersonForm({ open: true, contact: null })}
        onEditList={() => editList(openList)}
        onOpenPerson={setPerson}
        onEditPerson={(p) => setPersonForm({ open: true, contact: p })}
        onDeletePerson={setDeletePerson}
      />
    );
  };

  return (
    <CxPage className="cx-lead">
      {listId ? (
        renderDetail()
      ) : (
        <>
          <PageHead
            title="Leads"
            desc="The lists of people your campaigns call."
            info="Everyone your campaigns may call. A list is built once and can feed several campaigns. Do-not-call numbers and duplicates are checked on upload and again before every call."
            actions={
              <>
                <Btn icon={ListPlus} reason={addReason} onClick={() => setSmartEditor({ open: true, group: null })}>
                  New smart list
                </Btn>
                <Btn icon={PencilLine} reason={addReason} onClick={() => setListEditor({ open: true, group: null })}>
                  New list
                </Btn>
                <Btn icon={Upload} tone="primary" reason={addReason} onClick={() => setUpload({ open: true })}>
                  Upload people
                </Btn>
              </>
            }
          />
          {viewOnly}
          {/* On Lists and Imports the row is the head of the table card under
              it; All people brings its own search and filter row. */}
          <div className={`cx-lead-tabs${tab === 'people' ? '' : ' is-cardhead'}`}>
            <Seg<Tab>
              label="Leads view"
              value={tab}
              onChange={goTab}
              options={[
                { value: 'lists', label: 'Lists' },
                { value: 'people', label: 'All people' },
                { value: 'imports', label: 'Imports' },
              ]}
            />
            {tab === 'lists' ? (
              <SearchBox value={listSearch} onChange={setListSearch} placeholder="Search lists" />
            ) : null}
          </div>

          {tab === 'lists' ? (
            <LeadsLists
              lists={lists}
              loading={groups.isLoading}
              error={groups.isError}
              creatorOf={creatorOf}
              uses={uses}
              search={listSearch}
              gates={{ add: addReason, edit: editReason, del: delReason }}
              onOpen={(l) => goList(String(l?._id))}
              onUpload={(l) => setUpload({ open: true, id: String(l?._id), name: l?.groupName || l?.name })}
              onDownload={(l) => setExportFor({ open: true, id: String(l?._id) })}
              onEdit={(l) => editList(l)}
              onDelete={(l) => setDeleteList(String(l?._id))}
            />
          ) : null}

          {tab === 'people' ? (
            <PeopleTable
              withList
              gates={peopleGates}
              onOpenPerson={setPerson}
              onEdit={(p) => setPersonForm({ open: true, contact: p })}
              onDelete={setDeletePerson}
              emptyText="Upload people to a list and they show up here."
            />
          ) : null}

          {tab === 'imports' ? <ImportsTable /> : null}
        </>
      )}

      {/* ---- the existing dialogs, re-hosted ---- */}
      <UploadContacts
        key={`up-${upload.id || 'any'}`}
        stepLook
        drawerState={upload.open}
        setDrawerState={(val) => setUpload((prev) => ({ ...prev, open: Boolean(val) }))}
        contactType="LEAD"
        selectedGroupId={upload.id || undefined}
        selectedGroupLabel={upload.name || undefined}
        onUploaded={(group) => {
          /* Uploaded into a list chosen in the dialog (maybe a brand new one):
             open it, so the rows that just went in are on screen. */
          if (!upload.id && group?.value) goList(String(group.value));
        }}
      />
      <ExportContacts
        key={`ex-${exportFor.id || 'any'}`}
        drawerState={exportFor.open}
        setDrawerState={(val) => setExportFor((prev) => ({ ...prev, open: Boolean(val) }))}
        selectedGroupId={exportFor.id || undefined}
      />
      {personForm.open && (
        <SideDrawer
          width="min(500px, 94vw)"
          isHeader
          isOpen={personForm.open}
          title={
            personForm.contact
              ? `Update Lead (${personForm.contact?.name?.first || ''} ${personForm.contact?.name?.last || ''})`
              : openName
                ? `Add Lead to ${openName}`
                : 'Add Lead'
          }
          handleClose={() => setPersonForm({ open: false, contact: null })}
          content={
            <CreateContactNew
              contactData={personForm.contact}
              isDisable={false}
              setIsDisable={() => void 0}
              setDrawerState={() => void 0}
              keepFormDataAfterSave
              isLead={true}
              defaultGroup={listId && openName ? { label: openName, value: listId } : null}
              handleClose={() => setPersonForm({ open: false, contact: null })}
            />
          }
        />
      )}
      {!!deletePerson && (
        <AlertConfirm
          {...{
            apiLoading: deletingContact,
            onConfirm: () => mutateDeleteContact({ contact_uuid: [deletePerson?._id] }),
            open: !!deletePerson,
            setOpen: () => setDeletePerson(null),
          }}
        />
      )}
      <AlertConfirm
        {...{
          apiLoading: deletingGroup,
          onConfirm: () => mutateDeleteGroup({ groupId: deleteList, type: 'LEAD' }),
          open: Boolean(deleteList),
          setOpen: () => setDeleteList(''),
        }}
      />
      <SmartListModal
        open={smartEditor.open}
        group={smartEditor.group}
        onClose={() => setSmartEditor({ open: false, group: null })}
      />
      {listEditor.open && (
        <CreateNewLeadGroup
          group={listEditor.group}
          selectedCreateType={LEAD_CREATE_TYPE.ADD_NEW}
          onAddInExistingGroup={() => void 0}
          selectedLeads={[]}
          /* A new list opens straight away, so whoever made it lands on the
             people they just put in it. */
          onCreated={(created: any) => {
            if (created?._id) goList(String(created._id));
          }}
          modalState={listEditor.open}
          setModalState={() => setListEditor({ open: false, group: null })}
        />
      )}
      <PersonDrawer
        person={person}
        listName={listId ? openName : undefined}
        onClose={() => setPerson(null)}
        dncReason={access.why('dncAdd')}
        resetReason={access.why('leadReset')}
        bookReason={access.why('leadBook')}
      />
    </CxPage>
  );
};

/* The prototype's Imports tab: one row per upload, as campaign-api's import
   log keeps them (import/list, MCM_CAMPAIGN_TEAM_LEADS_V1): uploads made here
   (contacts) and into a campaign's leads. A 404 means that update is not
   installed yet, and the table says so. */
const ImportsTable = () => {
  const imports = useQuery({
    queryKey: ['leadImportList'],
    queryFn: () => getImportList({ page: 1, limit: 50 }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    retry: false,
  });
  const rows = imports.data || [];
  const when = (value: unknown) => {
    const d = new Date(String(value || ''));
    return Number.isNaN(d.getTime()) ? 'Not recorded' : d.toLocaleString();
  };
  return (
    <Card foot={<span>Every upload is listed here once it has been read, newest first.</span>}>
      <div className="cx-tblwrap">
        <table className="cx-tbl cx-lead-imports">
          <thead>
            <tr>
              <th>File</th>
              <th>Into</th>
              <th>Added</th>
              <th>Duplicates kept once</th>
              <th>Do-not-call</th>
              <th>Couldn't read</th>
              <th>By</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row: any) => (
              <tr key={row?.id || row?._id}>
                <td>
                  <b>{row?.fileName || 'Unnamed file'}</b>
                  {row?.status && row.status !== 'done' ? (
                    <span className="cx-lead-quiet"> · {String(row.status).toLowerCase()}</span>
                  ) : null}
                </td>
                <td className="cx-lead-small">
                  {(Array.isArray(row?.lists) ? row.lists : []).map((l: any) => l?.name).filter(Boolean).join(', ') ||
                    (row?.source === 'campaign-leads' ? 'A campaign' : 'No list')}
                </td>
                <td className="mono">{fmtNum(Number(row?.added) || 0)}</td>
                <td className="mono">{fmtNum(Number(row?.duplicates) || 0)}</td>
                <td className="mono">{fmtNum(Number(row?.dnc) || 0)}</td>
                <td className="mono">{fmtNum(Number(row?.unreadable) || 0)}</td>
                <td className="cx-lead-small">{row?.by?.name || 'Not recorded'}</td>
                <td className="cx-lead-small">{when(row?.at || row?.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? (
          <div className="cx-lead-impempty">
            <b className="cx-lead-emptyh">
              {imports.isLoading ? 'Loading uploads…' : imports.isError ? 'Uploads are not listed yet' : 'No uploads yet'}
            </b>
            <span className="cx-lead-quiet">
              {imports.isError
                ? serverRefusal(imports.error, 'The upload history could not be read.', TEAM_LEADS_UPDATE)
                : 'Every upload lists here with how many were added, kept once as duplicates, put on do-not-call, and the rows that could not be read.'}
            </span>
          </div>
        ) : null}
      </div>
    </Card>
  );
};

/* scrListDetail: one list, its figures, its people. */
const ListDetail = ({
  listId,
  name,
  found,
  usedWords,
  viewOnly,
  addReason,
  editReason,
  gates,
  onBack,
  onUpload,
  onDownload,
  onAddOne,
  onEditList,
  onOpenPerson,
  onEditPerson,
  onDeletePerson,
}: {
  listId: string;
  name: string;
  found: boolean;
  usedWords: string;
  viewOnly: ReactNode;
  addReason: string;
  editReason: string;
  gates: PeopleGates;
  onBack: () => void;
  onUpload: () => void;
  onDownload: () => void;
  onAddOne: () => void;
  onEditList: () => void;
  onOpenPerson: (p: any) => void;
  onEditPerson: (p: any) => void;
  onDeletePerson: (p: any) => void;
}) => {
  const all = useLeadCount(listId, 'all');
  const dnc = useLeadCount(listId, 'DNC');
  const blocked = useLeadCount(listId, 'BLOCK');
  const n = all.data;
  const show = (v: number | null | undefined, loading: boolean) =>
    v == null ? (loading ? '…' : 'Not known') : fmtNum(v);

  if (!found) {
    return (
      <>
        <BackLink label="All lists" onClick={onBack} />
        <PageHead
          eyebrow="Leads · list"
          title="This list was not found"
          desc="It may have been deleted, or it is not a lead list."
        />
      </>
    );
  }

  return (
    <>
      <BackLink label="All lists" onClick={onBack} />
      <PageHead
        eyebrow="Leads · list"
        title={name || 'Lead list'}
        desc={[n == null ? '' : `${fmtNum(n)} ${n === 1 ? 'person' : 'people'}`, usedWords ? `used by ${usedWords}` : '']
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Btn icon={Download} title="Names, email and number. Call results are not in the file yet." onClick={onDownload}>
              Download list
            </Btn>
            <Btn icon={PencilLine} reason={editReason} onClick={onEditList}>
              Edit list
            </Btn>
            <Btn icon={UserPlus} reason={addReason} onClick={onAddOne}>
              Add a person
            </Btn>
            <Btn icon={Upload} tone="primary" reason={addReason} onClick={onUpload}>
              Add people
            </Btn>
          </>
        }
      />
      {viewOnly}
      <div className="cx-lead-kpis">
      <Kpis
        cols={5}
        items={[
          { label: 'Still callable', value: 'Not recorded', compact: true, sub: 'not shown on lists yet' },
          { label: 'Callbacks booked', value: 'Not recorded', compact: true, sub: 'not shown on lists yet' },
          { label: 'Attempts used up', value: 'Not recorded', compact: true, sub: 'not shown on lists yet' },
          {
            label: 'Do-not-call',
            value: show(dnc.data, dnc.isLoading),
            tone: dnc.data ? 'bad' : undefined,
            sub: blocked.data ? `marked on their record · ${fmtNum(blocked.data)} blocked` : 'marked on their record',
          },
          { label: 'Done', value: 'Not recorded', compact: true, sub: 'not shown on lists yet' },
        ]}
      />
      </div>
      <PeopleTable
        groupId={listId}
        groupName={name}
        gates={gates}
        onOpenPerson={onOpenPerson}
        onEdit={onEditPerson}
        onDelete={onDeletePerson}
        emptyText="Upload a file or add a person to fill this list."
      />
    </>
  );
};

export default Leads;
