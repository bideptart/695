import ErrorTooltip from '@/components/custom/error-tooltip';
import CustomSelect from '@/components/custom/custom-select';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { City, State } from 'country-state-city';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import countryList from '@/lib/countries.json';
import { handleAlert } from '@/lib/utils';
import { siteList } from '@/services/api';
import { checkClearDefault, checkDeleteOffice, isDefaultOffice } from '@/lib/default-office';
import type { OfficeRow } from '@/lib/default-office';
import { findPrefixOverlaps, officeRange } from '@/lib/extension-pool';
import {
  C12_AVAILABILITY_QUERY_KEY,
  NOT_YET_LABEL,
  describeC12Error,
  isC12Conflict,
  isC12Invalid,
  makeDefaultOffice,
  probeC12,
  readExtensionPool,
  writeOfficeExtensionRange,
} from '@/lib/c12-api';

/* Stored as an enum of three codes. An admin reading "BLANK" cannot tell that it
   means calls arrive with no number shown, so each is given its plain meaning. */
const CALLER_ID_OPTIONS = [
  { label: 'Company main number', value: 'MAIN' },
  { label: 'Custom name', value: 'CUSTOM' },
  { label: 'Withheld', value: 'BLANK' },
];

/* Stored, but not yet acted on. Nothing in the call path reads a location's
   caller ID — the number a person shows comes from their own record. Saying so
   is better than describing behaviour that does not happen. */
const CALLER_ID_HELP: Record<string, string> = {
  MAIN: 'Recorded against this location. Not applied to calls yet — see the note below.',
  CUSTOM: 'Recorded against this location. Not applied to calls yet — see the note below.',
  BLANK: 'Recorded against this location. Not applied to calls yet — see the note below.',
};

const CALLER_ID_NOTE =
  'What a person shows when calling out is currently taken from their own record, not from their location. This setting is saved for when location-level caller ID is switched on.';

/* C12. Saved against the location; nothing offers an extension from it yet.
   The rule, the suggestion and the refusals are written and tested in
   src/lib/extension-pool.ts, and the column is in the migration bundle at
   backend-patches/default-api/c12-structure-setups/. Neither has been
   installed, so this is a decision on file, not a behaviour. */
const EXTENSION_PREFIX_NOTE =
  'Saved here, and not offered to anybody yet. Extensions are still typed in by hand when a person is added.';

/* Read only on purpose. The flag exists and is set: every company already has
   exactly one default location. Moving it has to name the location that takes
   over IN THE SAME ACTION, or the company is left with none for the moment
   between two clicks, and that flow needs a server that does not have it yet. */
const DEFAULT_LOCATION_NOTE =
  'The default location is where numbers, people and phones with no location of their own belong. Changing which location is the default is not something this screen can do yet.';

/* The same two settings on a server that HAS the C12 routes - narrower, not softer. */
const EXTENSION_RANGE_LIVE_NOTE =
  'Saved on the server. An extension given to somebody at this location has to be inside this range, and two locations cannot be given ranges that overlap. Extensions people already have are not changed.';

const DEFAULT_LOCATION_LIVE_NOTE =
  'The default location is where numbers, people and phones with no location of their own belong. Moving it hands it to another location in the same action, so the company is never left without one.';

/* Both controls need a location that exists, and a new one has no uuid yet. */
const NEW_SITE_NOTE =
  'Save this location first. Its extension range, and whether it is the default, can be set here once it exists.';

const SiteInfo = ({ formInstance, site }: any) => {
  const {
    register,
    setValue,
    watch,
    formState: { errors },
  } = formInstance;

  const queryClient = useQueryClient();
  const siteUuid = String(site?.uuid || '');

  const [
    watchedCountry,
    watchedState,
    watchedCity,
    watchedTimezone,
    watchedCallerIdType,
    watchedExtensionPrefix,
    watchedIsDefault,
  ] = watch([
    'country',
    'state',
    'city',
    'timezone',
    'caller_id_type',
    'extension_prefix',
    'is_default',
  ]);
  const shouldShowState = watchedState !== 'N/A';
  const shouldShowCity = watchedCity !== 'N/A';
  const previousCountryValueRef = useRef<string | null>(null);
  const previousStateValueRef = useRef<string | null>(null);

  const selectedCountryCode = useMemo(() => {
    return countryList?.find((country) => country?.name === watchedCountry?.value)?.isoCode || '';
  }, [watchedCountry?.value]);

  const stateOptions = useMemo(() => {
    if (!selectedCountryCode) return [];
    return State.getStatesOfCountry(selectedCountryCode)?.map((stateItem) => ({
      label: stateItem.name,
      value: stateItem.isoCode,
    }));
  }, [selectedCountryCode]);

  const selectedStateCode = useMemo(() => {
    return stateOptions?.find((stateItem: any) => stateItem?.label === watchedState)?.value || '';
  }, [stateOptions, watchedState]);

  const cityOptions = useMemo(() => {
    if (!selectedCountryCode || !selectedStateCode) return [];
    return City.getCitiesOfState(selectedCountryCode, selectedStateCode)?.map((cityItem) => ({
      label: cityItem.name,
      value: cityItem.name,
    }));
  }, [selectedCountryCode, selectedStateCode]);

  const timezonesList = useMemo(() => {
    if (!selectedCountryCode) return [];
    return (
      countryList?.find((country) => country?.isoCode === selectedCountryCode)?.timezones || []
    );
  }, [selectedCountryCode]);

  useEffect(() => {
    const currentCountry = watchedCountry?.value || '';
    const previousCountry = previousCountryValueRef.current;
    previousCountryValueRef.current = currentCountry;

    if (!currentCountry) return;

    /* Distinguishes a person changing the country from the form being filled in
       with a saved location. The guard used to fire on both, because loading an
       existing record looks like ''  ->  'India' — which cleared the state and
       city that had just been loaded, and overwrote the saved timezone with the
       country's first zone. That is why editing a location showed "Select State"
       and "Select City" on a record that had both. */
    const isRealCountryChange = Boolean(previousCountry) && previousCountry !== currentCountry;

    if (isRealCountryChange) {
      setValue('state', '');
      setValue('city', '');
    }

    const countryCode =
      countryList?.find((country) => country?.name === currentCountry)?.isoCode || '';
    const timezones =
      countryList?.find((country) => country?.isoCode === countryCode)?.timezones || [];

    /* Only filled in when there is nothing there, or when the country genuinely
       changed. A saved location keeps the timezone it was given — several
       countries have more than one, and picking the first would quietly move a
       branch to the wrong clock. */
    const hasTimezone = Boolean(watch('timezone')?.value);
    if (isRealCountryChange || !hasTimezone) {
      if (timezones.length > 0) {
        setValue(
          'timezone',
          { label: timezones[0].zoneName, value: timezones[0].zoneName },
          { shouldValidate: true, shouldDirty: true },
        );
      } else if (isRealCountryChange) {
        setValue('timezone', null);
      }
    }
  }, [watchedCountry?.value, setValue, watch]);

  useEffect(() => {
    const currentState = watchedState || '';
    const previousState = previousStateValueRef.current;
    previousStateValueRef.current = currentState;

    /* Same distinction as the country guard: '' -> 'Maharashtra' is a saved
       record being loaded, not somebody picking a different state, and clearing
       the city on load is what emptied it on every edit. */
    const isRealStateChange = Boolean(previousState) && previousState !== currentState;

    if (isRealStateChange && stateOptions?.length > 0) setValue('city', '');
  }, [watchedState, stateOptions?.length, setValue]);

  useEffect(() => {
    if (!watchedCountry?.value) return;

    const noStates = stateOptions?.length === 0;
    const noCities = cityOptions?.length === 0;
    const hasSelectedState = Boolean(String(watchedState || '').trim());

    if (noStates) {
      setValue('state', 'N/A', { shouldDirty: false, shouldValidate: false });
      setValue('city', 'N/A', { shouldDirty: false, shouldValidate: false });
      return;
    }

    // Only mark city as N/A when a real state is selected and it has no cities.
    if (hasSelectedState && noCities) {
      setValue('city', 'N/A', { shouldDirty: false, shouldValidate: false });
    }
  }, [watchedCountry?.value, watchedState, stateOptions?.length, cityOptions?.length, setValue]);

  /* Asked once: this build meets servers with the C12 routes and servers without. */
  const availability = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasApi = availability.data?.present === true;
  const liveHere = hasApi && Boolean(siteUuid);

  const poolQuery = useQuery({
    queryKey: ['c12ExtensionPool'],
    queryFn: readExtensionPool,
    enabled: liveHere,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  /* The list the rest of the app uses, so no location is missing from the picker. */
  const officeQuery = useQuery({
    queryKey: ['siteList'],
    queryFn: () => siteList({ page: 1, limit: 1000 }),
    select: (response: any) => response?.data?.data?.result?.rows || [],
    enabled: liveHere,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const pool = poolQuery.data?.pool || null;
  const savedOffice = useMemo(
    () => (poolQuery.data?.offices || []).find((office) => office.site_uuid === siteUuid) || null,
    [poolQuery.data, siteUuid],
  );

  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [rangeDirty, setRangeDirty] = useState(false);
  const [rangeError, setRangeError] = useState('');

  useEffect(() => {
    if (rangeDirty || !savedOffice) return;
    setRangeStart(String(savedOffice.range_start || ''));
    setRangeEnd(String(savedOffice.range_end || ''));
  }, [savedOffice, rangeDirty]);

  const pendingOffice = useMemo(
    () => ({
      site_uuid: siteUuid,
      name: String(site?.name || 'This location'),
      prefix: watchedExtensionPrefix || null,
      range_start: rangeStart || null,
      range_end: rangeEnd || null,
    }),
    [siteUuid, site?.name, watchedExtensionPrefix, rangeStart, rangeEnd],
  );

  /* What the prefix works out to, so nobody has to guess what "20" covers. */
  const impliedRange = useMemo(() => officeRange(pendingOffice, pool), [pendingOffice, pool]);

  /* Caught here so a save is not spent on a range the server would refuse. */
  const rangeShapeError = useMemo(() => {
    const start = rangeStart.trim();
    const end = rangeEnd.trim();
    if (!start && !end) return '';
    if (!start || !end) return 'A range needs both a first and a last extension.';
    if (!/^[0-9]+$/.test(start) || !/^[0-9]+$/.test(end)) return 'A range is digits only.';
    if (Number(start) > Number(end)) return 'The first extension has to be lower than the last.';
    return '';
  }, [rangeStart, rangeEnd]);

  /* The same rule the server refuses on, in the same words, before the save. */
  const overlaps = useMemo(() => {
    if (!liveHere) return [];
    const others = (poolQuery.data?.offices || []).filter((office) => office.site_uuid !== siteUuid);
    return findPrefixOverlaps([pendingOffice, ...others], pool);
  }, [liveHere, poolQuery.data, siteUuid, pendingOffice, pool]);

  const { mutate: saveRange, isPending: savingRange } = useMutation({
    mutationFn: () =>
      writeOfficeExtensionRange(siteUuid, {
        prefix: watchedExtensionPrefix || null,
        range_start: rangeStart || null,
        range_end: rangeEnd || null,
      }),
    onSuccess: () => {
      setRangeError('');
      setRangeDirty(false);
      handleAlert({ text: 'Extension range saved', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['c12ExtensionPool'] });
    },
    onError: (error: any) => {
      /* A 409 names both locations and a 422 names the field: both belong inline. */
      const text = describeC12Error(error, 'The extension range could not be saved.');
      setRangeError(text);
      if (!isC12Conflict(error) && !isC12Invalid(error)) handleAlert({ text, type: 'error' });
    },
  });

  const offices: OfficeRow[] = useMemo(
    () =>
      (officeQuery.data || []).map((row: any) => ({
        uuid: String(row?.uuid || ''),
        name: String(row?.name || ''),
        is_default: row?.is_default,
        deleted_at: row?.deleted_at ?? null,
      })),
    [officeQuery.data],
  );
  const currentOffice = offices.find((office) => office.uuid === siteUuid) || null;
  const isDefault = currentOffice ? isDefaultOffice(currentOffice) : Boolean(watchedIsDefault);
  const otherOffices = offices.filter((office) => office.uuid !== siteUuid && !office.deleted_at);

  const [moveOpen, setMoveOpen] = useState(false);
  const [successor, setSuccessor] = useState('');
  const [defaultError, setDefaultError] = useState('');

  /* The only location cannot hand the default anywhere - the LAST_OFFICE refusal. */
  const lastOfficeNote =
    isDefault && currentOffice && !otherOffices.length
      ? checkDeleteOffice(siteUuid, offices).message || ''
      : '';

  const { mutate: setDefault, isPending: settingDefault } = useMutation({
    mutationFn: (uuid: string) => makeDefaultOffice(uuid),
    onSuccess: (_result, uuid) => {
      setDefaultError('');
      setMoveOpen(false);
      setSuccessor('');
      setValue('is_default', uuid === siteUuid, { shouldDirty: false });
      handleAlert({
        text:
          uuid === siteUuid
            ? 'This is now the default location'
            : 'The default location has been moved',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['siteList'] });
      queryClient.invalidateQueries({ queryKey: ['c12ExtensionPool'] });
    },
    onError: (error: any) =>
      setDefaultError(describeC12Error(error, 'The default location could not be changed.')),
  });

  /* One confirm does both halves, or the company has no default in between. */
  const confirmMove = () => {
    const verdict = checkClearDefault(siteUuid, offices, successor || null);
    if (!verdict.ok) {
      setDefaultError(verdict.message || '');
      return;
    }
    setDefault(successor);
  };

  return (
    // <div className="flex flex-col gap-2 h-[calc(100vh_-_19rem)] overflow-auto">
    <div className="flex w-full flex-col gap-5">
      <div className="flex flex-col gap-5 border-b border-gray-200 py-4 sm:py-5">
        <div className="flex flex-col gap-1">
          <h5 className="font-semibold text-gray-900 text-md">General Location Info</h5>
          <p className="text-gray-500 text-sm">
            The name of this place — <span className="font-medium">Mumbai Office</span>,{' '}
            <span className="font-medium">London Branch</span>. Not your company name, which is
            shown at the top of Company &amp; Locations.
          </p>
        </div>
        <div className="flex w-full items-center gap-3">
          <div className="flex w-full gap-4">
            <div className="relative flex w-full gap-1">
              <Input
                label="Location Name"
                {...register('name')}
                error={errors?.name?.message}
                placeholder={'Enter name'}
                maxLength={50}
              />
            </div>
            {/* <div className="flex flex-col w-full"></div> */}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h5 className="font-semibold text-gray-900 text-md">Physical Address</h5>
          <p className="text-gray-500 text-sm">Enter the geographical address for this site.</p>
        </div>
        <div className="flex flex-col gap-5 sm:gap-6">
          <div className="flex w-full items-center gap-3">
            <div className="relative flex w-full gap-1">
              <div className="flex w-full flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Street Address</Label>
                  {errors?.address?.message && <ErrorTooltip text={errors?.address?.message} />}
                </div>
                <textarea
                  placeholder="Enter address"
                  {...register('address')}
                  rows={3}
                  className={`border w-full ${errors?.address?.message ? 'border-red-500' : 'border-gray-300'} rounded-xl text-sm resize-none p-3 hover:border-primary focus:border-primary focus-visible:border-primary focus-visible:outline-none text-gray-700`}
                />
              </div>
            </div>
          </div>

          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div
                className={`relative flex w-full gap-1 ${shouldShowState ? 'md:w-1/2' : 'md:w-full'}`}
              >
                <CustomSelect
                  label={'Country'}
                  options={countryList?.map((country) => ({
                    label: country?.name || '',
                    value: country?.name || '',
                  }))}
                  handleChange={(value) => {
                    setValue('country', value, { shouldValidate: true, shouldDirty: true });
                  }}
                  value={watchedCountry}
                  placeholder={'Select Country'}
                  error={errors?.country?.message}
                />
              </div>
              {shouldShowState && (
                <div className="relative flex w-full gap-1 md:w-1/2">
                  <CustomSelect
                    label="State"
                    placeholder="Select State"
                    options={stateOptions || []}
                    handleChange={(value) => {
                      setValue('state', value?.label || '', {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                    }}
                    value={
                      stateOptions?.find((stateItem: any) => stateItem?.label === watchedState) ||
                      (watchedState ? { label: watchedState, value: watchedState } : null)
                    }
                    error={errors?.state?.message}
                  />
                </div>
              )}
            </div>
          </div>
          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              {shouldShowCity && (
                <div className="relative flex w-full gap-1 md:w-1/2">
                  <CustomSelect
                    label="City"
                    placeholder="Select City"
                    options={cityOptions || []}
                    handleChange={(value) => {
                      setValue('city', value?.value || '', {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                    }}
                    value={
                      cityOptions?.find((cityItem: any) => cityItem?.value === watchedCity) ||
                      (watchedCity ? { label: watchedCity, value: watchedCity } : null)
                    }
                    error={errors?.city?.message}
                    menuPlacement="top"
                  />
                </div>
              )}
              <div
                className={`relative flex w-full gap-1 ${shouldShowCity ? 'md:w-1/2' : 'md:w-full'}`}
              >
                <Input
                  label="Postal Code"
                  {...register('postal_code')}
                  error={errors?.postal_code?.message}
                  placeholder={'Enter Postal Code'}
                  maxLength={10}
                />
              </div>
            </div>
          </div>

          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="relative flex w-full gap-1 md:w-1/2">
                <CustomSelect
                  label="Timezone"
                  placeholder="Select Timezone"
                  options={timezonesList?.map((item: any) => ({
                    label: item?.zoneName,
                    value: item?.zoneName,
                  }))}
                  handleChange={(value) => {
                    setValue('timezone', value, { shouldValidate: true, shouldDirty: true });
                  }}
                  value={watchedTimezone}
                  error={errors?.timezone?.message}
                  menuPlacement="top"
                />
              </div>
              <div className="relative flex w-full gap-1 md:w-1/2">
                <CustomSelect
                  label="Outbound caller ID"
                  placeholder="Select caller ID"
                  options={CALLER_ID_OPTIONS}
                  handleChange={(option: any) => {
                    const nextType = option?.value ?? option;
                    setValue('caller_id_type', nextType, {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                    /* A name only means something for CUSTOM. Clearing it on the
                       way out stops a hidden value being saved against a type
                       that never shows it. */
                    if (nextType !== 'CUSTOM') {
                      setValue('caller_id_name', '', { shouldValidate: true });
                    }
                  }}
                  value={
                    CALLER_ID_OPTIONS.find((option) => option.value === watchedCallerIdType) || null
                  }
                  error={errors?.caller_id_type?.message}
                  menuPlacement="top"
                />
              </div>
            </div>
          </div>

          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="relative flex w-full gap-1 md:w-1/2">
                {watchedCallerIdType === 'CUSTOM' && (
                  <Input
                    label="Name to show"
                    {...register('caller_id_name')}
                    error={errors?.caller_id_name?.message}
                    placeholder="Enter caller ID name"
                    maxLength={15}
                  />
                )}
              </div>
              <div className="relative flex w-full gap-1 md:w-1/2" />
            </div>
          </div>

          <div className="rounded-md border border-gray-200 bg-gray-50 p-2.5">
            <p className="text-xs text-gray-700">
              {CALLER_ID_HELP[watchedCallerIdType] || CALLER_ID_HELP.MAIN}
            </p>
            <p className="mt-1 text-xs text-gray-500">{CALLER_ID_NOTE}</p>
          </div>

          <h5 className="mt-2">Extensions</h5>

          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="relative flex w-full gap-1 md:w-1/2">
                <Input
                  label="Extension prefix"
                  {...register('extension_prefix')}
                  error={errors?.extension_prefix?.message}
                  placeholder="20"
                  inputMode="numeric"
                  maxLength={4}
                  aria-describedby="site-extension-prefix-note"
                />
              </div>
              <div className="relative flex w-full items-end gap-1 md:w-1/2">
                {liveHere ? (
                  <div className="flex w-full flex-col gap-1.5">
                    <Label>Default location</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-gray-700">{isDefault ? 'Yes' : 'No'}</span>
                      {isDefault ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={!otherOffices.length || settingDefault}
                          onClick={() => {
                            setDefaultError('');
                            setMoveOpen(true);
                          }}
                        >
                          Move the default to…
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={settingDefault}
                          onClick={() => {
                            setDefaultError('');
                            setDefault(siteUuid);
                          }}
                        >
                          {settingDefault ? 'Saving…' : 'Make this the default location'}
                        </Button>
                      )}
                    </div>
                    {lastOfficeNote ? (
                      <p className="text-xs text-gray-500">{lastOfficeNote}</p>
                    ) : null}
                    {defaultError && !moveOpen ? (
                      <p
                        role="alert"
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                      >
                        {defaultError}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <Label>Default location</Label>
                    <div className="flex items-center gap-2">
                      <span className="mcm-lock">{watchedIsDefault ? 'Yes' : 'No'}</span>
                      <span className="mcm-lock">Read only</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {liveHere ? (
            <div className="flex w-full items-center gap-3">
              <div className="flex w-full flex-col gap-4 md:flex-row">
                <div className="relative flex w-full gap-1 md:w-1/2">
                  <Input
                    id="site-extension-range-start"
                    label="First extension"
                    value={rangeStart}
                    placeholder="2000"
                    inputMode="numeric"
                    maxLength={6}
                    aria-describedby="site-extension-prefix-note"
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      setRangeStart(event.target.value);
                      setRangeDirty(true);
                    }}
                  />
                </div>
                <div className="relative flex w-full gap-1 md:w-1/2">
                  <Input
                    id="site-extension-range-end"
                    label="Last extension"
                    value={rangeEnd}
                    placeholder="2099"
                    inputMode="numeric"
                    maxLength={6}
                    aria-describedby="site-extension-prefix-note"
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      setRangeEnd(event.target.value);
                      setRangeDirty(true);
                    }}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {liveHere ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-gray-700">
                {impliedRange
                  ? `This location covers ${impliedRange.start}–${impliedRange.end}.`
                  : 'Give a prefix, or a first and last extension, to give this location a range of its own.'}
                {pool ? ` The company's extensions run ${pool.start}–${pool.end}.` : ''}
              </p>
              {rangeShapeError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {rangeShapeError}
                </p>
              ) : null}
              {overlaps.length ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {overlaps[0].message}
                </p>
              ) : null}
              {rangeError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {rangeError}
                </p>
              ) : null}
              <div className="flex">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={
                    savingRange || Boolean(rangeShapeError) || Boolean(errors?.extension_prefix?.message)
                  }
                  onClick={() => saveRange()}
                >
                  {savingRange ? 'Saving…' : 'Save extension range'}
                </Button>
              </div>
            </div>
          ) : null}

          <div
            id="site-extension-prefix-note"
            className="rounded-md border border-gray-200 bg-gray-50 p-2.5"
          >
            {/* Dropped where the range is live: the saved range is printed above. */}
            {!liveHere ? (
              <p className="text-xs text-gray-700">
                {watchedExtensionPrefix
                  ? `People added here will be offered extensions starting ${watchedExtensionPrefix}.`
                  : 'Give each location its own prefix and two locations cannot hand out the same extension.'}
              </p>
            ) : null}
            {liveHere ? (
              <>
                <p className="mt-1 text-xs text-gray-500">{EXTENSION_RANGE_LIVE_NOTE}</p>
                <p className="mt-1 text-xs text-gray-500">{DEFAULT_LOCATION_LIVE_NOTE}</p>
              </>
            ) : (
              <>
                <p className="mt-1 text-xs text-gray-500">{EXTENSION_PREFIX_NOTE}</p>
                <p className="mt-1 text-xs text-gray-500">{DEFAULT_LOCATION_NOTE}</p>
                {hasApi ? (
                  <p className="mt-1 text-xs text-gray-500">{NEW_SITE_NOTE}</p>
                ) : (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2.5">
                    <p className="text-xs text-amber-900">{NOT_YET_LABEL}</p>
                  </div>
                )}
              </>
            )}
          </div>

          <Dialog
            open={moveOpen}
            onOpenChange={(next) => {
              if (next) return;
              setMoveOpen(false);
              setDefaultError('');
            }}
          >
            <DialogContent className="max-w-md">
              <DialogTitle>Move the default location</DialogTitle>
              <p className="text-sm text-gray-700">
                Choose the location that takes over. It happens in one step, so the company is never
                left without a default.
              </p>
              <label className="flex flex-col gap-1.5 text-sm" htmlFor="site-default-successor">
                <span className="font-medium">New default location</span>
                <select
                  id="site-default-successor"
                  className="min-h-11 rounded-lg border border-gray-300 px-3"
                  value={successor}
                  onChange={(event) => setSuccessor(event.target.value)}
                >
                  <option value="">Choose a location…</option>
                  {otherOffices.map((office) => (
                    <option key={office.uuid} value={office.uuid}>
                      {office.name}
                    </option>
                  ))}
                </select>
              </label>
              {defaultError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {defaultError}
                </p>
              ) : null}
              <DialogFooter>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="transparent"
                    disabled={settingDefault}
                    onClick={() => setMoveOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!successor || settingDefault}
                    onClick={confirmMove}
                  >
                    {settingDefault ? 'Moving…' : 'Move the default'}
                  </Button>
                </div>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </div>
  );
};

export default SiteInfo;
