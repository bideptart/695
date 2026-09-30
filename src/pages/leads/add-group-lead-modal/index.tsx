import { readSavedContactGroup } from '@/lib/contact-group-response';
import {
  createLeadGroup,
  getGroupContactLeadList,
  getGroupContactsById,
  updateLeadGroup,
  uploadContactInLead,
} from '@/services/api';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import * as yup from 'yup';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { handleAlert } from '@/lib/utils';
import { requiredString } from '@/lib/schema';
import { LEAD_CREATE_TYPE } from '../const';
import {
  CONTACT_KIND,
  type ContactKind,
  defaultKindForLocation,
  groupLabel,
  isLeadKind,
  toContactKind,
} from '@/lib/contact-kind';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Plus, Trash2, UploadIcon } from 'lucide-react';
import '../leads-polish.css';
import { Download } from '@/assets/icons';
import countriesData from '@/assets/json/countries.json';
import sampleCSVFIle from '@/assets/json/sampleCSVFIle.csv?raw';
import sampleLeadCSVFile from '@/assets/json/sampleLeadCSVFile.csv?raw';
import CustomSelect from '@/components/custom/custom-select';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  type UploadRowError,
  readUploadMessage,
  readUploadRowErrors,
} from '@/lib/upload-row-errors';
import {
  type TypedPersonRow,
  emptyPersonRow,
  parsePastedPeople,
  typedPeopleToCsvFile,
  usablePeopleRows,
} from '@/lib/typed-people';
import { SearchLine } from '@/assets/icons';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import CustomAvatar from '@/components/custom/custom-avatar';
import { Skeleton } from '@/components/ui/skeleton';
import CreateContactNew from '../../new-contact/create-new-contact';
import { RequiredFieldsProvider } from '@/components/ui/required-fields';

/* -------------------- VALIDATION -------------------- */

const schema = yup.object().shape({
  name: yup.string().when('$selectedCreateType', (val: any, schema) => {
    return val?.[0] === LEAD_CREATE_TYPE.ADD_NEW ? requiredString('Name') : schema.nullable();
  }),
});

type LeadGroupMutationData = {
  groupName: string;
  groupId?: string;
  contactIds: string[];
  leadIds: string[];
  idsToBeRemoved?: string[];
  type: ContactKind;
};

/* -------------------- MAIN COMPONENT -------------------- */

/* The three ways a list gets filled. "pick" was the only one there was, which
   is why a company whose directory is still empty could make a group and put
   nobody in it: every name has to exist before it can be ticked. */
type FillMode = 'type' | 'upload' | 'pick';

function CreateNewLeadGroup({
  modalState,
  setModalState,
  group,
  selectedCreateType = LEAD_CREATE_TYPE.ADD_NEW,
  selectedLeads = [],
  onCreated,
}: any) {
  console.log(group, 'contactIdscontactIds');

  const queryClient = useQueryClient();

  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>(selectedLeads);

  /* A new list starts on the way most lists are actually made — typing the
     people in. An existing one opens on who is already in it. */
  const [fillMode, setFillMode] = useState<FillMode>(group?._id ? 'pick' : 'type');
  /* One blank row. Two and three were standing room: they filled the window
     before anybody had typed anything, which is what made it feel cramped.
     "Add another" is right underneath, and pasting a column makes its own
     rows, so nothing is harder to reach. */
  const [people, setPeople] = useState<TypedPersonRow[]>([emptyPersonRow()]);
  /* The sheet, when that is the way in. It is picked here rather than in a
     window that opens afterwards: making the list and filling it is one job,
     and splitting it across two dialogs is what the owner called out. */
  const [file, setFile] = useState<File | null>(null);
  const [country, setCountry] = useState<any>(null);
  /* Validate the numbers against the country, or rewrite them all to it. The
     safe one is the default: rewriting a number nobody checked is how a list
     ends up dialling the wrong people. */
  const [strictCountryCode, setStrictCountryCode] = useState<boolean>(true);
  /* What the import refused, row by row, shown under the rows so the list can
     be fixed rather than guessed at. */
  const [uploadErrors, setUploadErrors] = useState<UploadRowError[]>([]);
  const [uploadMessage, setUploadMessage] = useState('');
  /* Set the moment the group exists on the server. Everything after that —
     adding the typed rows — can fail on its own, and pressing Save again must
     not make a second group with the same name. */
  const [savedGroup, setSavedGroup] = useState<{ _id: string; groupName: string } | null>(null);

  /* Lead or Contact is asked, not guessed. The route only supplies the opening
     default; an existing group keeps the kind it was saved with, because
     flipping it would strand every member. See src/lib/contact-kind.ts. */
  const isEditing = Boolean(group?._id);
  const [kind, setKind] = useState<ContactKind>(() =>
    group?.type ? toContactKind(group.type) : defaultKindForLocation(),
  );
  const isLead = isLeadKind(kind);
  const [activeTab, setActiveTab] = useState<'contact' | 'leads'>(
    defaultKindForLocation() === CONTACT_KIND.LEAD ? 'leads' : 'contact',
  );

  /* -------- QUERY FOR PREFILLING -------- */
  const { data: groupContactsResponse } = useQuery({
    queryKey: ['getGroupContactLeadList', group?._id],
    queryFn: () =>
      getGroupContactLeadList({
        groupId: group?._id,
        page: 1,
        limit: 100,
      }),
    enabled: !!group?._id,
  });

  /* -------- MERGE IDS -------- */
  const mergedSelectedIds = useMemo(
    () => Array.from(new Set([...selectedContactIds, ...selectedLeadIds])),
    [selectedContactIds, selectedLeadIds],
  );

  /* -------- FORM -------- */
  const {
    watch,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    defaultValues: { name: '' },
    resolver: yupResolver(schema),
    context: { selectedCreateType },
    mode: 'onChange',
  });

  /* -------- MUTATIONS -------- */

  const typedCount = usablePeopleRows(people).length;
  const countryPrefixRaw = country?.prefix?.split('-')?.[0] || '';
  const countryPrefix = countryPrefixRaw
    ? countryPrefixRaw.startsWith('+')
      ? countryPrefixRaw
      : `+${countryPrefixRaw}`
    : '';

  const ALLOWED_FILE_TYPES = [
    'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
  ];

  const onFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    if (chosen && ALLOWED_FILE_TYPES.includes(chosen.type)) {
      setFile(chosen);
      return;
    }
    handleAlert({ text: 'Please upload a valid file (CSV, XLS, or XLSX)', type: 'error' });
  };

  /* Leads get the sample with the Skill column; contacts keep the plain one. */
  const handleDownloadSample = () => {
    const blob = new Blob([isLead ? sampleLeadCSVFile : sampleCSVFIle], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = isLead ? 'sample-leads.csv' : 'sampleCSVFIle.csv';
    link.click();
  };

  const finish = (created: { _id: string; groupName: string }) => {
    setModalState(false);
    /* The page opens the new list, so whoever just made it lands on what they
       put in it rather than back on a table of lists. */
    onCreated?.(created);
  };

  const updatePerson = (index: number, field: keyof TypedPersonRow, value: string) =>
    setPeople((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));

  const addPersonRow = () => setPeople((prev) => [...prev, emptyPersonRow()]);

  /* Enter belongs to the list being typed, not to the form: someone halfway
     through entering ten people should get an eleventh row, not a save. */
  const handlePersonKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addPersonRow();
  };

  const removePersonRow = (index: number) =>
    setPeople((prev) =>
      prev.length <= 1 ? [emptyPersonRow()] : prev.filter((_, i) => i !== index),
    );

  /* A list being copied in is the normal case, not the clever one: a column
     from a spreadsheet, a block from an email. Pasting it into a row fills as
     many rows as there are lines instead of stuffing it all into one field. */
  const handlePastePeople = (index: number) => (event: React.ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text');
    if (!/[\n\t;,]/.test(text)) return;

    const parsed = parsePastedPeople(text);
    if (!parsed.length) return;

    event.preventDefault();
    setPeople((prev) => {
      const next = [...prev];
      next.splice(index, 1, ...parsed);
      return next;
    });
  };

  /* One save, two steps: the group, then the people typed into it. The typed
     rows travel as the CSV the upload dialog already sends, so a name typed
     here and a name in a spreadsheet reach the server the same way — same
     number cleaning, same duplicate handling, same per-row answer. */
  const { mutate: mutateAddGroup, isPending } = useMutation({
    mutationFn: async (data: LeadGroupMutationData) => {
      let groupId = group?._id || savedGroup?._id || '';
      let saveResponse: any = null;

      if (!groupId || group?._id) {
        saveResponse = group?._id
          ? await updateLeadGroup({ ...data, groupId: group._id })
          : await createLeadGroup(data);

        if (!groupId) {
          /* contact-api returns the saved list under `data.data.group`; this
             read looked only at `data.data` and `data.data.result`, found no
             id, and refused to add the people to a list that had in fact been
             saved (lib/contact-group-response.ts). */
          const saved = readSavedContactGroup(saveResponse, data.groupName);
          groupId = saved.id;
          if (!groupId) {
            throw new Error(
              'The list was saved but the server did not say which one it is, so the people could not be added to it.',
            );
          }
          setSavedGroup({ _id: groupId, groupName: saved.name || data.groupName });
        }
      }

      /* One importer, two ways to reach it: rows typed into the dialog become
         the same CSV a spreadsheet would have been. */
      const typedRows = fillMode === 'type' ? usablePeopleRows(people) : [];
      const fileToSend =
        fillMode === 'upload'
          ? file
          : typedRows.length
            ? typedPeopleToCsvFile(typedRows, `${data.groupName || 'list'}.csv`)
            : null;

      const uploadResponse = fileToSend
        ? await uploadContactInLead({
            belongsTo: groupId,
            type: kind,
            file: fileToSend,
            ...(countryPrefix && { countryPrefix, strictCountryCode }),
          })
        : null;

      return {
        saveResponse,
        uploadResponse,
        groupId,
        groupName: data.groupName,
        typedRows,
        sentFile: fillMode === 'upload' && Boolean(fileToSend),
      };
    },
    onSuccess: ({ saveResponse, uploadResponse, groupId, groupName, typedRows, sentFile }) => {
      queryClient.invalidateQueries({ queryKey: ['getGroupList'] });
      queryClient.invalidateQueries({ queryKey: ['getGroupListQuery'] });
      queryClient.invalidateQueries({ queryKey: ['getGroupContactsById'] });

      /* Rows the server took the file but would not import stay on screen: the
         rest of the list is in, and these can be corrected and sent again. */
      const rowErrors = uploadResponse ? readUploadRowErrors(uploadResponse) : [];
      if (rowErrors.length) {
        setSavedGroup({ _id: groupId, groupName });
        setUploadErrors(rowErrors);
        setUploadMessage(
          `${groupName} was saved. ${rowErrors.length} ${
            rowErrors.length === 1 ? 'row was' : 'rows were'
          } not added — the rest are in.`,
        );
        return;
      }

      handleAlert({
        text: typedRows.length
          ? `${groupName} saved with ${typedRows.length} ${typedRows.length === 1 ? 'person' : 'people'}.`
          : sentFile
            ? `${groupName} saved. The file is being imported into it.`
            : saveResponse?.data?.data?.message || `${groupName} saved.`,
        type: 'success',
      });

      finish({ _id: groupId, groupName });
    },
    onError: (error: any) => {
      const message = readUploadMessage(error) || error?.message || 'The list could not be saved.';
      setUploadErrors(readUploadRowErrors(error));
      setUploadMessage(message);
      if (!readUploadRowErrors(error).length) handleAlert({ text: message, type: 'error' });
    },
  });

  /* -------- HANDLERS -------- */

  // ✅ SAFE STATE UPDATE (no infinite loop)
  /* `fromLeadsTab`, not `isLead`: this says which tab the tick came from, and
     the component now has an `isLead` of its own meaning the group's kind.
     Shadowing the two would be an easy way to reintroduce the original bug. */
  const handleSelect = useCallback((id: string, checked: boolean, fromLeadsTab: boolean) => {
    const setter = fromLeadsTab ? setSelectedLeadIds : setSelectedContactIds;

    setter((prev) => {
      if (checked && prev.includes(id)) return prev;
      if (!checked && !prev.includes(id)) return prev;

      return checked ? [...prev, id] : prev.filter((item) => item !== id);
    });
  }, []);

  const onSubmit = () => {
    if (fillMode === 'upload' && !file) {
      handleAlert({ text: 'Choose a file, or switch to "Type them in".', type: 'warning' });
      return;
    }
    setUploadErrors([]);
    setUploadMessage('');
    const idsToBeRemoved: string[] = [];
    if (group?._id) {
      /* Anything the group held that is no longer ticked — on either tab —
         comes out. Comparing each original against the MERGED selection
         matters now that a lead list may be built from the contacts tab:
         checking contactIds against selectedContactIds alone would drop a
         member that simply moved from one tab to the other. */
      const originals = [...(group.contactIds || []), ...(group.leadIds || [])];
      originals.forEach((item: any) => {
        const id = typeof item === 'string' ? item : item?._id || item;
        if (id && !mergedSelectedIds.includes(String(id))) {
          idsToBeRemoved.push(String(id));
        }
      });
    }

    /* The group's kind decides which field its members travel in, whichever
       tab they were ticked on. A lead list's members must reach the API as
       leads or campaign-api will not dial them. */
    mutateAddGroup({
      groupName: watch('name'),
      ...(group?._id && { groupId: group._id }),
      contactIds: isLead ? [] : mergedSelectedIds,
      leadIds: isLead ? mergedSelectedIds : [],
      ...(group?._id && { idsToBeRemoved }),
      type: kind,
    });
  };

  /* -------- EFFECT -------- */

  useEffect(() => {
    if (group) {
      reset({ name: group.groupName });
      /* The modal is reused across rows, so the kind has to follow the group
         being edited — the useState initialiser only runs on first mount. */
      if (group.type) setKind(toContactKind(group.type));
    }
  }, [group, reset]);

  useEffect(() => {
    if (group) {
      const contactIds: string[] = [];
      const leadIds: string[] = [];

      const result = groupContactsResponse?.data?.data?.result;
      if (result) {
        const responseContactIds = result.contactIds || [];
        const responseLeadIds = result.leadIds || [];

        responseContactIds.forEach((item: any) => {
          contactIds.push(typeof item === 'string' ? item : item?._id || item);
        });
        responseLeadIds.forEach((item: any) => {
          leadIds.push(typeof item === 'string' ? item : item?._id || item);
        });
      } else {
        group?.leadIds?.forEach((item: any) => {
          leadIds.push(typeof item === 'string' ? item : item?._id || item);
        });
        group?.contactIds?.forEach((item: any) => {
          contactIds.push(typeof item === 'string' ? item : item?._id || item);
        });
      }

      setSelectedContactIds(contactIds);
      setSelectedLeadIds(leadIds);
    }
  }, [group, groupContactsResponse]);

  /* -------------------- UI -------------------- */

  return (
    <Dialog open={modalState} onOpenChange={setModalState}>
      <DialogContent className="mcm-leads-dialog mcm-leads-group sm:w-1/2 md:w-1/3 w-full p-4 max-h-[99%] overflow-y-auto">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-2.5">
          <RequiredFieldsProvider schema={schema} context={{ selectedCreateType }}>
            {/* HEADER */}
            <div className="mcm-ld-title flex justify-between font-semibold">
              {isEditing
                ? `Update ${groupLabel(kind, { lower: true })}`
                : `New ${groupLabel(kind, { lower: true })}`}
              {/* <div onClick={() => setModalState(false)} className="cursor-pointer">
              <CloseIcon className="w-3 h-3" />
            </div> */}
            </div>

            {/* Only the middle scrolls. The whole card used to, which carried the
              close button out of reach and put the Save row below the fold once
              the window was capped. */}
            <div className="mcm-ld-scroll flex flex-col gap-3.5">
              {/* KIND — asked, never inferred from the URL */}
              <div className="flex flex-col gap-1.5">
                <span className="mcm-ld-label text-sm font-medium text-gray-700">
                  What is this list for?
                </span>
                {isEditing ? (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-1 text-sm font-medium text-gray-700">
                      {groupLabel(kind)}
                    </span>
                    <span className="text-xs text-gray-500">
                      A saved list keeps its kind — changing it would strand everyone already in it.
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {[CONTACT_KIND.LEAD, CONTACT_KIND.CONTACT].map((option) => {
                      const active = kind === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setKind(option)}
                          aria-pressed={active}
                          className={`mcm-ld-option flex flex-col items-start rounded-lg border p-2.5 text-left transition ${
                            active
                              ? 'is-active border-primary bg-primary/5'
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <span className="text-sm font-semibold text-gray-800">
                            {groupLabel(option)}
                          </span>
                          <span className="mt-0.5 text-xs text-gray-500">
                            {option === CONTACT_KIND.LEAD
                              ? 'People a campaign can dial'
                              : 'People you keep in the directory'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* INPUT */}
              <Input
                placeholder={isLead ? 'e.g. UCaas team lead' : 'e.g. Suppliers'}
                {...register('name')}
                label={`${groupLabel(kind)} name`}
                error={errors?.name?.message}
              />

              {/* HOW THE LIST GETS FILLED */}
              <div className="flex flex-col gap-1.5">
                <span className="mcm-ld-label text-sm font-medium text-gray-700">
                  Who goes in it?
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'type', title: 'Type them in', hint: 'Names and numbers' },
                      { value: 'upload', title: 'Upload a file', hint: 'CSV or Excel' },
                      { value: 'pick', title: 'Pick existing', hint: 'Already saved' },
                    ] as { value: FillMode; title: string; hint: string }[]
                  ).map((option) => {
                    const active = fillMode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setFillMode(option.value)}
                        aria-pressed={active}
                        className={`mcm-ld-option flex flex-col items-start rounded-lg border p-2 text-left transition ${
                          active
                            ? 'is-active border-primary bg-primary/5'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <span className="text-sm font-semibold text-gray-800">{option.title}</span>
                        <span className="mt-0.5 text-xs text-gray-500">{option.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {fillMode === 'type' && (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-[1fr_1fr_2rem] gap-2 text-xs font-medium text-gray-500">
                    <span>Name</span>
                    <span>Phone number</span>
                    <span />
                  </div>
                  <div className="flex max-h-[184px] flex-col gap-2 overflow-y-auto">
                    {people.map((row, index) => (
                      <div key={index} className="grid grid-cols-[1fr_1fr_2rem] items-center gap-2">
                        <input
                          className="mcm-ld-input h-9 w-full rounded-md border border-gray-200 px-2 text-sm"
                          placeholder="John Doe"
                          value={row.name}
                          onChange={(e) => updatePerson(index, 'name', e.target.value)}
                          onPaste={handlePastePeople(index)}
                          onKeyDown={handlePersonKeyDown}
                        />
                        <input
                          className="mcm-ld-input h-9 w-full rounded-md border border-gray-200 px-2 text-sm"
                          placeholder="+91 98765 43210"
                          inputMode="tel"
                          value={row.phone}
                          onChange={(e) => updatePerson(index, 'phone', e.target.value)}
                          onPaste={handlePastePeople(index)}
                          onKeyDown={handlePersonKeyDown}
                        />
                        <button
                          type="button"
                          onClick={() => removePersonRow(index)}
                          title="Remove this row"
                          className="mcm-ld-row-remove flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={addPersonRow}
                    className="mcm-ld-add flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
                  >
                    <Plus className="h-4 w-4" /> Add another
                  </button>
                  <p className="text-xs text-gray-500">
                    Include the country code, e.g. +91. Paste a column from a spreadsheet to fill a
                    row per line. A number with no name is saved under the number.
                  </p>
                </div>
              )}

              {fillMode === 'upload' && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs text-gray-500">
                    Any CSV or Excel file with a phone column works. Names, email and consent
                    columns are optional; common headings such as "Mobile" or "Phone Number" are
                    understood.
                  </p>
                  {isLead ? (
                    <p className="text-xs text-gray-500">
                      Columns: firstName, lastName, email, phone, skill. A Skill column names the
                      skill or language a lead needs, as it is spelt under Skills; that lead is then
                      only offered to people rated on it. Leave the cell empty for a lead anyone can
                      take.
                    </p>
                  ) : null}

                  <CustomSelect
                    label="Country"
                    isClearable
                    options={countriesData?.map((item: any) => ({
                      label: item?.name || '',
                      value: item?.isoCode || '',
                      prefix: item?.phonecode || '',
                    }))}
                    handleChange={(value: any) => setCountry(value)}
                    value={country}
                    placeholder="Select Country"
                  />

                  {country?.value ? (
                    <>
                      <div className="mcm-ld-note w-full rounded-md border border-amber-400/20 bg-yellow-50 p-2.5">
                        <p className="text-xs text-gray-600">
                          <span className="font-medium">Note:</span> add phone numbers with the
                          appropriate country prefix (e.g., {countryPrefix} XXXXXXXXXX).
                        </p>
                      </div>
                      <RadioGroup
                        value={strictCountryCode ? 'only' : 'all'}
                        onValueChange={(value) => setStrictCountryCode(value === 'only')}
                        className="mt-1 flex flex-col gap-2 sm:flex-row sm:gap-4"
                      >
                        <div className="flex items-center gap-2">
                          <RadioGroupItem value="only" id="group-country-only" />
                          <Label htmlFor="group-country-only" className="text-sm font-normal">
                            Validate country code only
                          </Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <RadioGroupItem value="all" id="group-country-all" />
                          <Label htmlFor="group-country-all" className="text-sm font-normal">
                            Auto-convert all numbers to selected country
                          </Label>
                        </div>
                      </RadioGroup>
                    </>
                  ) : null}

                  <label
                    htmlFor="group-file-upload"
                    className={`mcm-ld-drop ${file ? 'has-file' : ''} flex h-40 w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white hover:border-gray-400`}
                  >
                    <div className="flex flex-col items-center">
                      <UploadIcon className="mcm-ld-drop-icon h-5 w-5" />
                      <p className="mcm-ld-drop-title pt-2 text-sm text-gray-900">Upload File</p>
                      <p className="mcm-ld-drop-hint mt-2 text-sm text-gray-700">
                        Supported Format .csv, .xlsx, .xls
                      </p>
                      {file ? (
                        <p className="mcm-ld-file mt-2 text-sm text-primary">{file.name}</p>
                      ) : null}
                    </div>
                    <input
                      id="group-file-upload"
                      type="file"
                      className="hidden"
                      accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                      onChange={onFileChange}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleDownloadSample}
                    className="mcm-ld-sample flex items-center justify-end gap-1 text-right text-primary hover:text-primary/90"
                  >
                    <Download className="h-5 w-5" />
                    <small className="underline underline-offset-2">Sample File</small>
                  </button>
                </div>
              )}

              {/* WHO IS ALREADY SAVED — only mounted when that is the way in, so
              the directory is not fetched to build a list nobody picked from */}
              {fillMode === 'pick' && (
                <Tabs
                  value={activeTab}
                  onValueChange={(value) => setActiveTab(value as 'contact' | 'leads')}
                  className=""
                >
                  <TabsList className="mcm-ld-tabs flex h-12 w-full justify-start bg-transparent p-0 text-sm font-semibold text-center rounded-none border-b border-gray-200">
                    <TabsTrigger
                      value="contact"
                      className="relative flex h-full min-w-[100px] cursor-pointer gap-1 rounded-none border-b-2 border-transparent bg-transparent px-4 font-semibold text-gray-700 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-none"
                    >
                      Contacts {selectedContactIds.length > 0 && `(${selectedContactIds.length})`}
                    </TabsTrigger>
                    <TabsTrigger
                      value="leads"
                      className="relative flex h-full min-w-[100px] cursor-pointer gap-1 rounded-none border-b-2 border-transparent bg-transparent px-4 font-semibold text-gray-700 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-none"
                    >
                      Leads {selectedLeadIds.length > 0 && `(${selectedLeadIds.length})`}
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="contact" className="mt-3">
                    <ContactSelectionList
                      isLeadList={false}
                      selectedIds={selectedContactIds}
                      onSelect={(id: any, checked: any) => handleSelect(id, checked, false)}
                    />
                  </TabsContent>
                  <TabsContent value="leads" className="mt-3">
                    <ContactSelectionList
                      isLeadList={true}
                      selectedIds={selectedLeadIds}
                      onSelect={(id: any, checked: any) => handleSelect(id, checked, true)}
                    />
                  </TabsContent>
                </Tabs>
              )}

              {/* Say the consequence out loud rather than letting it happen
              quietly: campaign-api only dials LEAD-typed records, so a contact
              joining a lead list is promoted to a lead on save.
              There is no warning the other way because there is no other way —
              adding a lead to a contact group leaves it a lead, deliberately.
              Demoting it would stop campaigns dialling it with nothing on
              screen to say so. */}
              {isLead && selectedContactIds.length > 0 && (
                <p className="mcm-ld-warn rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {selectedContactIds.length === 1
                    ? '1 contact becomes a lead when you save, so the dialer can call them.'
                    : `${selectedContactIds.length} contacts become leads when you save, so the dialer can call them.`}
                </p>
              )}

              {/* WHAT THE SERVER REFUSED — a toast cannot hold a list of rows */}
              {uploadMessage || uploadErrors.length ? (
                <div
                  className="mcm-ld-error flex w-full flex-col gap-1 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700"
                  role="alert"
                >
                  {uploadMessage ? <p className="font-medium">{uploadMessage}</p> : null}
                  {uploadErrors.length ? (
                    <ul className="max-h-32 list-disc overflow-y-auto pl-4">
                      {uploadErrors.slice(0, 50).map((item, index) => (
                        <li key={`${item.row ?? 'x'}-${index}`}>
                          {item.row ? `Row ${item.row}: ` : ''}
                          {item.message}
                        </li>
                      ))}
                      {uploadErrors.length > 50 ? (
                        <li>and {uploadErrors.length - 50} more</li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {/* ACTIONS */}
            </div>

            <div className="mcm-ld-foot mt-2 flex items-center justify-between gap-2">
              <div className="mcm-ld-count text-sm font-medium text-gray-500">
                {fillMode === 'pick'
                  ? `${mergedSelectedIds.length} ${mergedSelectedIds.length === 1 ? 'item' : 'items'} selected`
                  : fillMode === 'type'
                    ? `${typedCount} ${typedCount === 1 ? 'person' : 'people'} to add`
                    : file?.name || ''}
              </div>
              <div className="flex gap-2">
                {/* The group already exists, so Save is not offered again — a
                  second press would make a second group with the same name.
                  Sending the rows again is still allowed: they are what failed,
                  and the group they go into is now fixed. */}
                {savedGroup ? (
                  <>
                    {fillMode === 'type' && typedCount > 0 ? (
                      <Button variant="transparent" type="submit" disabled={isPending}>
                        {isPending ? 'Sending...' : 'Send these again'}
                      </Button>
                    ) : null}
                    <Button type="button" onClick={() => finish(savedGroup)}>
                      Done
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="transparent"
                      type="button"
                      onClick={() => setModalState(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={isPending}>
                      {isPending ? 'Saving...' : 'Save'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </RequiredFieldsProvider>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------- LIST COMPONENT -------------------- */

const ContactSelectionList = React.memo(({ isLeadList, selectedIds, onSelect }: any) => {
  console.log(selectedIds);

  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateContact, setShowCreateContact] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['getGroupContactsByIdQuery', isLeadList],
    queryFn: () =>
      getGroupContactsById({
        page: 1,
        limit: 200,
        isLeadList,
      }),
  });

  const contacts = data?.data?.data?.result?.rows || [];

  const filteredContacts = useMemo(() => {
    return contacts.filter((c: any) => {
      const name = `${c?.name?.first || ''} ${c?.name?.last || ''}`.toLowerCase();
      const phone = (c?.contact?.phone || '').toLowerCase();

      return name.includes(searchTerm.toLowerCase()) || phone.includes(searchTerm.toLowerCase());
    });
  }, [contacts, searchTerm]);

  const isContactsEmpty = contacts.length === 0;

  return (
    <div className="flex flex-col gap-3">
      {!isContactsEmpty && (
        <Input
          placeholder="Search by name or number"
          /* Same height and radius as the fields above it in this window; the
             magnifier at the size the rest of the product uses. */
          className="mcm-ld-input mcm-ld-searchinput h-9 min-h-9 w-full rounded-md text-sm"
          IconPosition="left-0 pl-2.5 inset-y-0"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          Icon={<SearchLine className="h-4 w-4 text-gray-400" />}
        />
      )}

      {!isContactsEmpty && filteredContacts.length > 0 && (
        <div className="flex items-center gap-3 p-2 border-b border-gray-100">
          <Checkbox
            checked={
              filteredContacts.every((c: any) => selectedIds.includes(c._id))
                ? true
                : filteredContacts.some((c: any) => selectedIds.includes(c._id))
                  ? 'indeterminate'
                  : false
            }
            onCheckedChange={(checked) => {
              if (checked) {
                filteredContacts.forEach((c: any) => {
                  if (!selectedIds.includes(c._id)) {
                    onSelect(c._id, true);
                  }
                });
              } else {
                filteredContacts.forEach((c: any) => {
                  if (selectedIds.includes(c._id)) {
                    onSelect(c._id, false);
                  }
                });
              }
            }}
          />
          <span className="text-sm font-semibold text-gray-700">Select All</span>
        </div>
      )}

      {/* The window already scrolls. This list scrolled too, so the picker sat
          in a box inside a box with a scrollbar down each - two bars a few
          pixels apart, and neither one obviously the one you wanted. */}
      <div>
        {isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : isContactsEmpty ? (
          <div className="flex flex-col items-center justify-center p-6 gap-4">
            <p className="text-sm text-gray-500 font-medium">
              {isLeadList ? 'No lead available' : 'No contact available'}
            </p>
            <Button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowCreateContact(true);
              }}
            >
              {isLeadList ? 'Add Lead' : 'Add Contact'}
            </Button>
          </div>
        ) : (
          filteredContacts.map((contact: any) => {
            const isSelected = selectedIds.includes(contact._id);

            return (
              <div
                key={contact._id}
                className="mcm-ld-pick-row flex items-center gap-3 p-2 cursor-pointer"
              >
                {/* ✅ ONLY checkbox triggers update */}
                <Checkbox
                  checked={isSelected}
                  onCheckedChange={(checked) => onSelect(contact._id, !!checked)}
                />

                <CustomAvatar
                  size="36"
                  name={`${contact?.name?.first} ${contact?.name?.last}`}
                  image={contact?.profile?.contactPic}
                />

                <div className="flex items-start flex-col">
                  <div>
                    {contact?.name?.first} {contact?.name?.last}
                  </div>
                  <div className="text-xs text-gray-500">
                    {contact?.contact?.number || contact?.contact?.phone || ''}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showCreateContact && (
        <Dialog open={showCreateContact} onOpenChange={setShowCreateContact}>
          <DialogContent className="sm:max-w-[700px] h-[85vh] flex flex-col p-6">
            <div className="flex justify-between font-semibold text-lg border-b pb-2">
              {isLeadList ? 'Add Lead' : 'Add Contact'}
            </div>
            <div className="flex-1 overflow-auto pr-2 mt-2" onSubmit={(e) => e.stopPropagation()}>
              <CreateContactNew
                isDisable={false}
                setIsDisable={() => void 0}
                setDrawerState={() => void 0}
                keepFormDataAfterSave={true}
                isLead={isLeadList}
                handleClose={() => setShowCreateContact(false)}
                setTabData={(data: any) => {
                  queryClient.invalidateQueries({
                    queryKey: ['getGroupContactsByIdQuery', isLeadList],
                  });
                  // Also auto-select the newly created contact/lead
                  if (data?._id) {
                    onSelect(data._id, true);
                  }
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
});

export default CreateNewLeadGroup;
