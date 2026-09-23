import CustomSelect from '@/components/custom/custom-select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useGetSite } from '@/hooks/common';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { Label } from '@/components/ui/label';

import { useFormContext } from 'react-hook-form';
import PhoneInput from 'react-phone-input-2';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FC, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getTemplateList } from '@/services/api';
import useDebounce from '@/hooks/use-debounce';
import { usePaginatedUsers } from '@/hooks/use-paginated-users';
import { handleAlert } from '@/lib/utils';
import ManagerPicker from '@/components/custom/manager-picker';
import {
  C12_AVAILABILITY_QUERY_KEY,
  NOT_YET_LABEL,
  c12RefusalHolder,
  checkExtension,
  describeC12Error,
  probeC12,
  readNextFreeExtension,
  writePersonExtension,
} from '@/lib/c12-api';

/* The Manager note in both states. The read-only one is the wording this screen
   has carried since the service half was written, and it does not soften while
   the endpoint is missing. */
const MANAGER_NOTE_NO_API =
  'Who this person reports to. Nobody can be given a manager from this screen yet — '
  + 'the part of the server that stores it has been written and has not been installed, '
  + 'and this form has no list of people to choose from.';

const MANAGER_NOTE_LIVE =
  'Who this person reports to. Saved as soon as you choose, and the list only offers '
  + 'people the save will accept. It sets the reporting line and nothing else: it does '
  + 'not change what this person can do, or where their calls go.';

const MANAGER_NOTE_NO_PERSON =
  'Who this person reports to. This form could not tell which record on the server is '
  + 'this person, so the manager cannot be changed from here. Nothing has been changed.';

const EXTENSION_NOTE_LIVE =
  'The number people dial to reach this person inside the company. Changing it moves '
  + 'the person only: their desk phone or app keeps its old sign-in name until it is '
  + 'set up again, and any ring group, queue or rule that names the old number still '
  + 'names the old number.';

/* The extension field once the C12 routes answer: a suggestion, an advisory
   check while typing, and a save the server decides. */
const PersonExtensionField: FC<{
  personUuid: string;
  siteUuid: string;
  saved: string;
  onSaved: (extension: string) => void;
}> = ({ personUuid, siteUuid, saved, onSaved }) => {
  const [draft, setDraft] = useState(saved);
  const debouncedDraft = useDebounce(draft, 400);
  const [refusal, setRefusal] = useState('');

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  const nextFree = useQuery({
    queryKey: ['c12NextFreeExtension', siteUuid],
    queryFn: () => readNextFreeExtension(siteUuid || null),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const typed = debouncedDraft.trim();
  const check = useQuery({
    queryKey: ['c12ExtensionCheck', personUuid, siteUuid, typed],
    queryFn: () =>
      checkExtension({ extension: typed, site_uuid: siteUuid || null, ignore_uuid: personUuid }),
    enabled: Boolean(typed) && typed !== saved.trim(),
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
  });

  const { mutate: save, isPending } = useMutation<unknown, any, string>({
    mutationFn: (extension) => writePersonExtension(personUuid, extension, siteUuid || null),
    onSuccess: (_result, extension) => {
      setRefusal('');
      onSaved(extension);
      handleAlert({ type: 'success', text: `Extension saved as ${extension}.` });
    },
    onError: (error) => {
      const message = describeC12Error(
        error,
        'The extension could not be saved. Nothing was changed.',
      );
      const holder = c12RefusalHolder(error);
      setRefusal(
        holder?.name && !message.includes(holder.name)
          ? `${message} ${holder.extension} is held by ${holder.name}.`
          : message,
      );
    },
  });

  const changed = draft.trim() !== saved.trim();
  /* The cached answer for a number that is now theirs would otherwise still be
     read out as advice about a number they could take. */
  const verdict = changed ? check.data : undefined;

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <Input
        id="person-extension"
        type="number"
        placeholder="—"
        value={draft}
        aria-describedby="person-extension-note"
        onChange={(event) => {
          setDraft(event.target.value);
          setRefusal('');
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          disabled={!changed || !draft.trim() || isPending}
          onClick={() => save(draft.trim())}
        >
          {isPending ? 'Saving…' : 'Save extension'}
        </Button>
        {nextFree.data ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setDraft(String(nextFree.data));
              setRefusal('');
            }}
          >
            Use next free ({nextFree.data})
          </Button>
        ) : null}
        {changed ? (
          <Button
            type="button"
            size="sm"
            variant="transparent"
            className="min-h-11"
            disabled={isPending}
            onClick={() => {
              setDraft(saved);
              setRefusal('');
            }}
          >
            Cancel
          </Button>
        ) : null}
      </div>

      {!nextFree.isLoading && !nextFree.data ? (
        <span className="mcm-field-note">
          No free number could be suggested for this location. Widen its range, or free one up.
        </span>
      ) : null}

      {refusal ? (
        <div
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {refusal}
        </div>
      ) : null}

      {check.isFetching ? <span className="mcm-field-note">Checking…</span> : null}

      {!check.isFetching && verdict && !verdict.ok && verdict.message ? (
        <span className="mcm-field-note text-red-600" role="alert">
          {verdict.message}
        </span>
      ) : null}

      {!check.isFetching && verdict?.ok ? (
        <span className="mcm-field-note">{draft.trim()} is free. Save to give it to them.</span>
      ) : null}

      {verdict?.partial ? (
        <span className="mcm-field-note">
          Some of the numbers already in use could not be read just now, so this check is not a
          promise. The save is what decides.
        </span>
      ) : null}

      <span id="person-extension-note" className="mcm-field-note">
        {EXTENSION_NOTE_LIVE}
      </span>
    </div>
  );
};

const BasicInformation: FC<any> = ({
  isChooseTemplate = true,
  chooseTemplate,
  setChooseTemplate,
  /* `isSiteDisabled` used to live here. Nothing ever passed it, and the
     Location select is now read-only unconditionally, so the prop only
     offered a way to turn the honesty back off. */
  customClass = 'xxl:max-h-[calc(100vh-450px)] xxl:h-[calc(100vh_-_21rem)]',
  /* Optional: the person's own record, when a caller has it to hand. */
  person = null,
}) => {
  const { data: dataSiteList = [], isLoading } = useGetSite();

  const { data: templatesList = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => getTemplateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: isChooseTemplate,
  });
  const {
    register,
    formState: { errors },
    watch,
    setValue,
    clearErrors,
  } = useFormContext();

  /* Asked once per page load: are the C12 routes on the server this screen is
     talking to? Absent, the two fields below keep today's read-only labels. */
  const availability = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasApi = availability.data?.present === true;

  /* This form is handed the person's fields, never their uuid, and both C12
     writes need one. The sign-in address is what identifies the record; an
     ambiguous match resolves to nothing rather than to the wrong person. */
  const personEmail = String(watch('basic.email') || '').trim();
  const { users: emailMatches = [] } = usePaginatedUsers({
    search: personEmail,
    enabled: hasApi && !person?.uuid && personEmail.length > 0,
    queryKey: ['personRecordByEmail'],
  });
  const personUuid = useMemo(() => {
    if (person?.uuid) return String(person.uuid);
    if (!personEmail) return '';
    const exact = emailMatches.filter(
      (row: any) => String(row?.email || '').trim().toLowerCase() === personEmail.toLowerCase(),
    );
    return exact.length === 1 ? String(exact[0]?.uuid || exact[0]?.user_uuid || '') : '';
  }, [person?.uuid, emailMatches, personEmail]);

  /* Repair a site that arrived with a name but no uuid: match it against the
     site list so the select holds a real value. Without this the field looks
     correct but saves as empty, silently clearing the person's location. */
  const site = watch('basic.site');
  useEffect(() => {
    if (!site?.label || site?.value || !dataSiteList?.length) return;
    const match = dataSiteList.find(
      (entry: { name: string; uuid: string }) => entry?.name === site.label,
    );
    if (match?.uuid) {
      setValue('basic.site', { label: match.name, value: match.uuid });
    }
  }, [site?.label, site?.value, dataSiteList]);

  /* A location sets the clock for the people at it.
     
     Established systems work this way — the office or site timezone is what
     opening hours are read in — and our own Company & Locations screen tells
     customers a location decides "the clock". It did not: a location's timezone
     was stored, shown, and never used, while opening hours were read from each
     person's own regional setting. A London queue could run on Mumbai time.
     
     So choosing a location now fills in that person's timezone from it. Only
     when the person has none: a timezone somebody deliberately set is theirs,
     and someone who genuinely sits in a different zone from their office must
     keep it. Country is filled the same way when blank, since the timezone list
     is derived from it. */
  const siteValue = site?.value;
  useEffect(() => {
    if (!siteValue || !dataSiteList?.length) return;

    const chosen = dataSiteList.find((entry: any) => entry?.uuid === siteValue);
    const zone = `${chosen?.timezone || ''}`.trim();
    if (!zone) return;

    if (!watch('settings.operational_hours.regional.timezone')?.value) {
      setValue('settings.operational_hours.regional.timezone', { label: zone, value: zone });
    }

    const country = `${chosen?.country || ''}`.trim();
    if (country && !watch('settings.operational_hours.regional.country')?.value) {
      setValue('settings.operational_hours.regional.country', { label: country, value: country });
    }
  }, [siteValue, dataSiteList]);

  const handleTemplateChange = (e: ISELECTVALUE | null) => {
    const tempIndex = templatesList.findIndex((item: { uuid: string }) => item.uuid === e?.value);
    if (tempIndex != -1) {
      setChooseTemplate((prev: typeof chooseTemplate) => ({
        ...prev,
        selectedTemplate: templatesList[tempIndex],
      }));
      clearErrors('basic.selectedTemplate');
    }
  };

  return (
    <div className={`flex flex-col overflow-y-auto pr-1 pt-1 ${customClass}`}>
      {/* Identity is the only part of this step the platform lets you change;
          everything below it is provisioned elsewhere. Splitting them makes
          that obvious instead of leaving three greyed boxes unexplained. */}
      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Identity</div>
          <div className="mcm-fsec-d">
            The name shown across the console, directory and caller ID.
          </div>
        </div>
        <div className="mcm-fgrid">
          <div className="mcm-field">
            <Input
              label="First Name"
              placeholder="Enter first name"
              {...register('basic.first_name')}
              error={(errors.basic as any)?.first_name?.message}
              maxLength={50}
            />
          </div>
          <div className="mcm-field">
            <Input
              label="Last Name"
              placeholder="Enter last name"
              {...register('basic.last_name')}
              error={(errors.basic as any)?.last_name?.message}
              maxLength={50}
            />
          </div>
          {/* The save payload has always carried job_title and the server
              returns it, but no screen ever offered a way to set it. */}
          <div className="mcm-field wide">
            <Input
              label="Job Title"
              placeholder="e.g. Support Team Lead"
              {...register('basic.job_title')}
              error={(errors.basic as any)?.job_title?.message}
              maxLength={80}
            />
          </div>
        </div>
      </section>

      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Workplace</div>
          <div className="mcm-fsec-d">
            {hasApi && personUuid
              ? 'Which location this person belongs to, and the number people dial to reach them. The location is set when the person is added and cannot be changed here.'
              : 'Which location this person belongs to. The location and the extension are both set when the person is added and cannot be changed here.'}
          </div>
        </div>
        <div className="mcm-fgrid">
          <div className="mcm-field">
            <div className="mcm-field-h">
              <Label>Location</Label>
              {/* Read only, and said so, because it was not.
                  This select was editable and this form has always put the
                  chosen `site_uuid` into the body it posts to
                  `/api/user/update`. The server never reads it: `update`
                  destructures ten keys from the body and `site_uuid` is not
                  one of them, so the office was dropped and the reply was
                  still "User details updated successfully". An admin moved
                  somebody between offices, was told it worked, and nothing
                  moved.

                  Moving a person is also not one column. Their number and
                  their desk phone each carry an office of their own
                  (`did_numbers.site_uuid`, `sip_devices.site_uuid`), and
                  neither is derived from the person's — so writing only the
                  person's office would leave somebody in Leeds whose number
                  and handset are still in London. `src/lib/person-transfer.ts`
                  is the plan that transfer needs; until the server can carry
                  it out, offering the control here is a lie.
                  Evidence and the server patch: docs/LANE-M-PEOPLE-LIFECYCLE-2026-09-20.md */}
              <span className="mcm-lock">Read only</span>
            </div>
            <CustomSelect
              options={dataSiteList.map((site: { name: string; uuid: string }) => ({
                label: site?.name,
                value: site?.uuid,
              }))}
              handleChange={() => {
                /* Deliberately inert. See the note above: the value is
                   displayed and carried through the save untouched, but it
                   cannot be changed from here. */
              }}
              value={watch('basic.site')}
              isLoading={isLoading}
              isDisabled
            />
            <span className="mcm-field-note">
              Set when the person was added. Moving someone to another location is not something
              this screen can do yet.
            </span>
          </div>
          <div className="mcm-field">
            <div className="mcm-field-h">
              <Label htmlFor="person-extension">Extension</Label>
              {/* C12. Editable only where PUT /api/c12/extension/:user_uuid
                  answers; everywhere else it keeps the old read-only label. */}
              {!hasApi || !personUuid ? <span className="mcm-lock">Read only</span> : null}
            </div>
            {hasApi && personUuid ? (
              <PersonExtensionField
                personUuid={personUuid}
                siteUuid={String(watch('basic.site')?.value || '')}
                saved={String(watch('basic.extension') || '')}
                onSaved={(extension) => setValue('basic.extension', extension)}
              />
            ) : (
              <>
                <Input
                  id="person-extension"
                  placeholder="—"
                  type="number"
                  disabled
                  value={watch('basic.extension')}
                />
                <span className="mcm-field-note">Set when the person was added.</span>
                {hasApi && !personUuid ? (
                  <span className="mcm-field-note">
                    This form could not tell which record on the server is this person, so the
                    extension cannot be changed from here.
                  </span>
                ) : null}
              </>
            )}
          </div>
          <div className="mcm-field">
            <div className="mcm-field-h">
              <Label id="person-manager-label" htmlFor="person-manager">
                Manager
              </Label>
              {/* C12. PUT /api/user/:uuid/manager is one field on its own route:
                  /api/user/update replaces the record and eight callers share it. */}
              {!hasApi || !personUuid ? <span className="mcm-lock">Read only</span> : null}
            </div>
            {hasApi && personUuid ? (
              <ManagerPicker
                personUuid={personUuid}
                currentManagerName={String(watch('basic.manager_name') || '')}
                labelledBy="person-manager-label"
                describedBy="person-manager-note"
                onSaved={(managerName) => setValue('basic.manager_name', managerName)}
              />
            ) : (
              <Input
                id="person-manager"
                placeholder="—"
                disabled
                value={watch('basic.manager_name') || ''}
                aria-describedby="person-manager-note"
              />
            )}
            <span id="person-manager-note" className="mcm-field-note">
              {hasApi && personUuid
                ? MANAGER_NOTE_LIVE
                : hasApi
                  ? MANAGER_NOTE_NO_PERSON
                  : MANAGER_NOTE_NO_API}
            </span>
            {!hasApi ? (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2.5">
                <p className="text-xs text-amber-900">{NOT_YET_LABEL}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="mcm-fsec">
        <div className="mcm-fsec-h">
          <div className="mcm-fsec-t">Contact</div>
          <div className="mcm-fsec-d">
            How this person is reached. Both are managed on the person&rsquo;s own account and are
            shown here for reference.
          </div>
        </div>
        <div className="mcm-fgrid">
          <div className="mcm-field">
            <div className="mcm-field-h">
              <Label>Phone</Label>
              <span className="mcm-lock">Read only</span>
            </div>
            <PhoneInput country={'us'} value={watch(`basic.phone`)} disabled />
          </div>
          <div className="mcm-field">
            <div className="mcm-field-h">
              <Label>Email</Label>
              <span className="mcm-lock">Read only</span>
            </div>
            <Input placeholder="—" disabled value={watch('basic.email')} />
            <span className="mcm-field-note">Also the sign-in address.</span>
          </div>
        </div>
      </section>

      {isChooseTemplate && (
        <section className="mcm-fsec">
          <div className="mcm-fsec-h">
            <div className="mcm-fsec-t">Provisioning</div>
            <div className="mcm-fsec-d">
              Apply a saved template to fill the remaining steps, or configure them yourself.
            </div>
          </div>
          <div className="mcm-fgrid">
            <div className="mcm-field">
              <div className="mcm-field-h">
                <span className="mcm-field-l">Use an existing template?</span>
              </div>
              <RadioGroup
                className="flex flex-wrap items-center gap-5"
                value={chooseTemplate?.isChooseTemplate}
                onValueChange={(value) => {
                  setChooseTemplate((prev: any) => ({
                    ...prev,
                    isChooseTemplate: value,
                    selectedTemplate: null,
                  }));
                  clearErrors('basic.selectedTemplate');
                }}
                style={{ minHeight: 38 }}
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="Yes" id="yes" className="cursor-pointer" />
                  <Label htmlFor="yes" className="cursor-pointer">
                    Yes
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="No" id="no" className="cursor-pointer" />
                  <Label htmlFor="no" className="cursor-pointer">
                    No
                  </Label>
                </div>
              </RadioGroup>
            </div>
            {chooseTemplate?.isChooseTemplate === 'Yes' && (
              <div className="mcm-field">
                <div className="mcm-field-h">
                  <Label>Template</Label>
                </div>
                <CustomSelect
                  options={templatesList.map((site: { name: string; uuid: string }) => ({
                    label: site?.name,
                    value: site?.uuid,
                  }))}
                  handleChange={(e: ISELECTVALUE | null) => {
                    handleTemplateChange(e);
                  }}
                  value={{
                    label: chooseTemplate?.selectedTemplate?.name || '',
                    value: chooseTemplate?.selectedTemplate?.uuid || '',
                  }}
                  error={(errors.basic as any)?.selectedTemplate?.message}
                />
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};

export default BasicInformation;
