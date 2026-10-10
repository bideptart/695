import CustomSelect from '@/components/custom/custom-select';
import { monthlyPriceLabel, priceNote } from '@/lib/number-price';
import TableManager from '@/components/custom/table-manager';
import { Input } from '@/components/ui/input';
import { useGetSite } from '@/hooks/common';
import {
  didGroupTypes,
  didRegionList,
  // getAreaCode,
  getDidCountryList,
  getFaxAvailableDid,
  getFaxDidCountryList,
  getDidGroup,
  getDidPrefixes,
} from '@/services/api';
import { useQueries, useQuery } from '@tanstack/react-query';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { getCompanyDefaultCountryOption } from '@/lib/company-default-country';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { featuresLookUp, featuresObj } from '../constants';
import { lookupInventory } from '@/lib/did-inventory';
import NumberPicker from '@/components/numbers/number-picker';
import { useUser } from '@/hooks/use-user';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { useWatch } from 'react-hook-form';
import Flag from '@/components/flag';
import {
  FAX_COUNTRY_ISO,
  FAX_COUNTRY_LABEL,
  FAX_NUMBER_TYPE_LABEL,
  offeredFaxCountries,
  offeredFaxTypes,
} from '@/lib/fax-offer';

const TOLL_FREE_NUMBER_TYPE_IDS = ['1b8076db-df6c-42ee-bdc0-392367b7e070'];

const isTollFreeNumberType = (numberType: any) => {
  const label = String(numberType?.label || '').toLowerCase();
  const value = String(numberType?.value || '').toLowerCase();

  return (
    label === 'toll free' ||
    label === 'toll-free' ||
    value === 'toll free' ||
    value === 'toll-free' ||
    TOLL_FREE_NUMBER_TYPE_IDS.includes(numberType?.value)
  );
};

const StepOne = ({
  formInstance,
  setStatus,
  setFeatures,
  isFaxNumber,
  billingDetails,
}: any) => {
  const {
    register,
    control,
    formState: { errors },
    setValue,
    clearErrors,
    getValues,
    reset,
  } = formInstance;

  const { data: siteListData, isLoading: siteListLoading } = useGetSite();

  /* The company's default country, used only to open the Location box on
     something sensible. It never replaces a country the admin has chosen. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });
  const seededForFaxModeRef = useRef<boolean | null>(null);
  const { user } = useUser();
  const { user_info = {} } = user || {};
  const [
    watchNumberType,
    watchStateProvince,
    watchAreaCode,
    watchLocation,
    watchVirtualNumbers,
    watchGroupId,
    watchSite,
    watchIsQuantity,
    watchDidName,
    watchFaxAreaCode,
  ] = useWatch({
    control,
    name: [
      'numberType',
      'state',
      'areaCode',
      'location',
      'virtualNumbers',
      'groupId',
      'site',
      'isQuantity',
      'did_name',
      /* Its own field, not the `areaCode` select above: that one holds an
         option object chosen from a state's prefix list, this one holds the
         three digits somebody typed. Sharing a field would mean two shapes in
         one value. */
      'faxAreaCode',
    ],
  });

  const hideStateAreaCode =
    ['US', 'CA', 'GB'].includes(watchLocation?.value) && isTollFreeNumberType(watchNumberType);
  // Voice numbers come only from our own stock.
  const stockOnly = !isFaxNumber;
  /* The area code actually in force: only local numbers have geography, so a
     code left over from a local search must not narrow a toll-free one. The
     search and the empty-state message both read this, so they cannot
     disagree about what was asked. */
  const typedFaxAreaCode =
    isFaxNumber && watchNumberType?.value === 'local'
      ? String(watchFaxAreaCode ?? '').replace(/\D/g, '')
      : '';

  const [
    { data: locationData = [], isLoading: locationLoading },
    { data: numberTypesData, isLoading: numberTypesLoading },
    { data: stateProvinceData, isLoading: stateProvinceLoading },
    { data: prefixesData, isLoading: prefixLoading },
    { data: didAvailableData, isFetching },
  ]: any = useQueries({
    queries: [
      // 1
      {
        queryKey: [isFaxNumber ? 'getFaxDidCountryList' : 'getDidCountryList'],
        queryFn: () =>
          isFaxNumber
            ? getFaxDidCountryList({ limit: 200, page: 1 })
            : getDidCountryList({
                /* 200 is the API's max page size (the request layer clamps
                   anything higher); 100 dropped countries past the first page. */
                limit: 200,
                page: 1,
                filter: [
                  {
                    key: 'status',
                    value: 1,
                  },
                ],
              }),
        select: (data: any) => {
          const result = data?.data?.data?.result ?? data?.data?.result ?? data?.result;

          return Array.isArray(result) ? result : result?.rows || [];
        },
      },
      // 2
      {
        queryKey: ['groupTypesAllNumbers', watchLocation?.value, isFaxNumber],
        queryFn: () => didGroupTypes(watchLocation?.value),
        select: (data: any) => data?.data?.data?.result?.rows || [],
        enabled: !isFaxNumber && !!watchLocation?.value,
      },
      //3
      {
        queryKey: ['didRegionListAllNumbers', watchLocation?.value, watchNumberType?.value],
        queryFn: () => didRegionList({ country_iso: watchLocation?.value }),
        select: (data: any) => data?.data?.data?.result?.rows || [],
        enabled:
          isFaxNumber || hideStateAreaCode
            ? false
            : !!(watchLocation?.region_available && watchNumberType?.value),
      },
      //4
      {
        queryKey: ['didPrefixesAllNumbers', watchLocation?.value, watchStateProvince?.value],
        queryFn: () =>
          getDidPrefixes({
            country_iso: watchLocation?.value,
            region_id: watchStateProvince?.value,
            /* Explicit max page size — the list was relying on an unknown
               server default and area codes past it were unreachable. */
            limit: 200,
            page: 1,
          }),
        select: (data: any) => data?.data?.data?.result?.rows || [],
        enabled: !isFaxNumber && !!(watchLocation?.value && watchStateProvince?.value),
      },
      //5
      {
        queryKey: [
          'getAvailableDid',
          watchLocation?.value,
          watchNumberType?.value,
          stockOnly ? 'stock' : watchStateProvince?.label,
          stockOnly ? 'stock' : watchGroupId?.value,
          isFaxNumber,
          typedFaxAreaCode,
        ],
        // Voice numbers come from our own stock only.
        queryFn: async () => {
          if (isFaxNumber) {
            /* Three digits narrow a national shelf to the customer's own town.
               Optional: blank asks for anything the country has. The validator
               already accepts national_destination_code, so this needs nothing
               new on the server. */
            return getFaxAvailableDid({
              country_code: watchLocation?.value,
              number_type: watchNumberType?.value,
              did_filter_type: 'fax',
              ...(typedFaxAreaCode
                ? { national_destination_code: Number(typedFaxAreaCode) }
                : {}),
            });
          }

          /* Country and number type is the whole question now. We stock a
             handful of states, so asking somebody to choose one from a list of
             fifty - most of which we hold nothing for - was asking a question
             we already know the answer to. The five come back spread across
             the states we do hold. A state is still honoured if one was
             picked, which is what the carrier fallback below needs. */
          const stock = await lookupInventory({
            countryIso: watchLocation?.value,
            numberType: watchNumberType,
            /* No state. Scoping to whatever happened to be selected - often
               a state we hold nothing for - is what sent these lookups to
               the carrier. The five come back spread across our states. */
            regionName: null,
            noTypeMeans: 'local',
          });
          return { data: { data: { result: { rows: stock.rows } } } };
        },
        select: (data: any) => {
          const result = data?.data?.data?.result ?? data?.data?.result ?? data?.result;

          if (isFaxNumber) {
            return Array.isArray(result) ? result : result?.rows || [];
          }

          return result?.rows || [];
        },
        /* Stock is held per state, not per area code, so this may now answer
           before an area code has been chosen. Toll-free has no state at all. */
        /* Country + type is enough to ask the shelf. Only the carrier fallback
           needs a state and an area code. */
        /* The country is enough to show a sample of the shelf; picking a type
           narrows it. Waiting for a type meant the screen opened on a red
           "no number available" before the customer had answered anything. */
        enabled: isFaxNumber
          ? !!(watchLocation?.value && watchNumberType?.value)
          : !!watchLocation?.value,
      },
    ],
  });

  const monthlyPriceText = monthlyPriceLabel(billingDetails);
  const monthlyPriceNote = priceNote(billingDetails);

  const columns = useMemo(
    () => [
      {
        id: 'select_prefix',
        header: 'Select',
        accessorKey: 'prefix',
        cell: ({ row: { original } = {} }: any) => {
          const features = original?.features;
          const radioValue = {
            name: original?.prefix,
            value: original?.id,
            sku_id: original?.sku_id,
            needs_registration: original?.needs_registration,
          };
          return (
            <div className="flex justify-center items-center">
              <input
                type="radio"
                name="did-group-selection"
                className="h-4 w-4 cursor-pointer accent-primary"
                checked={watchGroupId?.value === radioValue.value}
                onChange={() => {
                  setValue('groupId', radioValue, { shouldValidate: true });
                  setFeatures(features);
                }}
              />
            </div>
          );
        },
        meta: {
          textAlign: 'center',
        },
      },
      {
        id: 'display_prefix',
        header: 'Prefix',
        accessorKey: 'prefix',
        cell: ({ row }: any) => {
          const elem = row?.original;
          return (
            <div>
              {elem?.area_name} ({elem?.prefix})
            </div>
          );
        },
      },
      {
        header: 'Features',
        accessorKey: 'features',
        cell: ({ getValue }: any) => {
          const features = getValue();
          return (
            <div className="flex justify-center items-center gap-2 px-4">
              {features?.map((v: any, index: number) => {
                if (!featuresLookUp[v]) return;
                return (
                  <CustomTooltip key={`${v}_${index}`} text={featuresObj[v]} side="top">
                    <img
                      src={featuresLookUp[v]}
                      alt={`${featuresLookUp[v]}`}
                      width={24}
                      height={24}
                    />
                  </CustomTooltip>
                );
              })}
            </div>
          );
        },
        meta: {
          textAlign: 'center',
        },
      },
      {
        header: 'Is Registration',
        accessorKey: 'needs_registration',
        cell: ({ getValue }: any) => {
          return <div>{getValue() ? 'Yes' : 'No'}</div>;
        },
      },
      {
        id: 'monthly_price',
        header: 'Monthly price',
        accessorKey: 'monthly_price',
        /* Every number in a group costs the package price for this country and
           type - the figure the checkout charges - so that is what is quoted.
           Unknown is said as unknown, never as $0 (lib/number-price.ts). */
        cell: () => <div className="whitespace-nowrap">{monthlyPriceText}</div>,
      },
    ],
    [setFeatures, setValue, watchGroupId?.value, monthlyPriceText],
  );

  // const handleCheckboxChange = (e: any) => {
  //   const value = JSON.parse(e.target.value);
  //   const virtualNumbers = watch('virtualNumbers');
  //   if (e.target.checked) {
  //     if (!virtualNumbers.some((item: any) => item.value === value.value)) {
  //       setValue('virtualNumbers', [...virtualNumbers, value], {
  //         shouldValidate: true,
  //       });
  //     }
  //   } else {
  //     setValue(
  //       'virtualNumbers',
  //       virtualNumbers.filter((item: any) => item.value !== value.value),
  //       { shouldValidate: true },
  //     );
  //   }
  // };


  /* True once the numbers on screen came from our own stock. The state and
     area-code pickers exist only to narrow a carrier search; with stock there
     is nothing to narrow, so they are hidden and the table shows immediately. */
  const servedFromStock = Boolean((didAvailableData || [])[0]?.from_inventory);
  const hideLocationPickers = hideStateAreaCode || servedFromStock || stockOnly;

  const availableDidSignature = useMemo(
    () =>
      (didAvailableData || [])
        .map((item: any) => item?.id || item?.number || item?.phone_number || '')
        .join('|'),
    [didAvailableData],
  );
  const prevAvailableDidSignatureRef = useRef('');


  useEffect(() => {
    if (prevAvailableDidSignatureRef.current !== availableDidSignature) {
      setValue('virtualNumbers', [], { shouldValidate: false });
      prevAvailableDidSignatureRef.current = availableDidSignature;
    }

    const shouldBeQuantity = (didAvailableData?.length || 0) === 0;
    if (watchIsQuantity !== shouldBeQuantity) {
      setValue('isQuantity', shouldBeQuantity, { shouldValidate: false });
    }
  }, [availableDidSignature, didAvailableData?.length, setValue, watchIsQuantity]);

  // useEffect(() => {
  //     if (siteListData?.length && !watch('site')?.value) {
  //       const firstSite = siteListData[0] || {};
  //       setValue(
  //         'site',
  //         { label: firstSite?.name, value: firstSite?.uuid },
  //         { shouldValidate: true },
  //       );
  //     }
  //   }, [siteListData, watch, setValue]);
  useEffect(() => {
    if (user_info && !watchSite?.value) {
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('site', obj, { shouldValidate: false });
    }
  }, [setValue, user_info, watchSite]);

  /* `isShowTable` drives the PREFIX table - the Abbeville/Aberdeen list used to
     narrow a carrier search. When the numbers come off our own shelf there is
     nothing to narrow, so showing it puts a second, contradictory picker next to
     the real one. It belongs only to the carrier fallback. */
  const isShowTable = isFaxNumber
    ? false
    : servedFromStock || stockOnly
      ? false
      : hideStateAreaCode
        ? true
        : watchLocation?.region_available
          ? watchStateProvince?.value && watchAreaCode?.value
          : watchNumberType?.value;

  const resetNumberSelectionState = useCallback(() => {
    // Reset all dependent fields in a single call to avoid 5-6 separate
    // re-renders that cause visible flashing in the downstream dropdowns.
    reset(
      {
        ...getValues(),
        state: null,
        areaCode: null,
        groupId: {},
        virtualNumbers: [],
        isQuantity: false,
      },
      {
        keepErrors: false,
        keepDirty: false,
        keepTouched: false,
        keepIsValid: false,
        keepIsSubmitted: false,
      },
    );
  }, [getValues, reset]);

  const siteOptions = useMemo(
    () =>
      siteListData?.map((site: any) => ({
        label: site?.name,
        value: site?.uuid,
      })) || [],
    [siteListData],
  );

  const locationOptions = useMemo(() => {
    const locations = [...(locationData || [])];

    return locations
      .sort((a: any, b: any) => a?.country_name.localeCompare(b?.country_name))
      .map((location: any) => ({
        label: location?.country_name || location?.name,
        value: location?.country_code_iso2 || location?.country_iso || location?.code,
        fax_number_types: isFaxNumber
          ? {
              local: Boolean(location?.local?.isAvailable),
              toll_free: Boolean(location?.toll_free?.isAvailable),
            }
          : undefined,
        fax_package_uuid: isFaxNumber ? location?.uuid : undefined,
        /* The prices the checkout has to quote. `isAvailable` above answers
           whether we can sell this type at all; these answer what it costs -
           a different question, and the one checkout was getting wrong by
           pricing the voice package instead (lib/fax-pricing.ts). */
        fax_costs: isFaxNumber
          ? { local: location?.local, toll_free: location?.toll_free }
          : undefined,
        region_available:
          !isFaxNumber &&
          ['CA', 'US', 'GB'].includes(
            location?.country_code_iso2 || location?.country_iso || location?.code,
          ),
      }))
      /* Fax is sold as a United States local number and nothing else, so the
         country list collapses to one entry - or to none, when even that cannot
         be filled, which the step says out loud rather than rendering an empty
         picker. The rule lives in lib/fax-offer.ts because the type list, the
         empty state and the copy all have to agree with it. */
      .filter((option: any) => !isFaxNumber || offeredFaxCountries([option]).length > 0);
  }, [isFaxNumber, locationData]);

  const usOption = useMemo(
    () => (locationOptions || []).find((o: any) => o?.value === 'US'),
    [locationOptions],
  );

  useEffect(() => {
    if (isFaxNumber || !usOption || watchLocation?.value) return;
    setValue('location', usOption, { shouldValidate: true });
  }, [isFaxNumber, usOption, watchLocation?.value, setValue]);

  /* Hidden only while the United States is the selection and we have stock for
     it - never hidden in a way that could strand somebody on a country they
     cannot change. */
  /* Never in fax mode. Fax availability is a different question from voice
     stock - it comes from the fax package list, not the inventory shelf - and
     the stock query is disabled while fax is on, so `hasUsStock` here is only
     ever a leftover cached answer from the last time this wizard was open in
     ordinary mode. Hiding the picker on that basis stranded the step with no
     country control and no way to change it. */
  const hideCountryPicker = !isFaxNumber && watchLocation?.value === 'US';

  /* We sell fax in one country, so the country is not a question. Choose it and
     take the control off the screen - but only while it really is the single
     option, so opening a second country brings the picker straight back. */
  const soleFaxCountry = useMemo(
    () => (isFaxNumber && locationOptions.length === 1 ? locationOptions[0] : null),
    [isFaxNumber, locationOptions],
  );

  useEffect(() => {
    if (!soleFaxCountry || watchLocation?.value === soleFaxCountry.value) return;
    setValue('location', soleFaxCountry, { shouldValidate: true });
    setValue('numberType', null, { shouldValidate: false });
  }, [soleFaxCountry, watchLocation?.value, setValue]);

  const hideFaxCountryPicker = Boolean(
    soleFaxCountry && watchLocation?.value === soleFaxCountry.value,
  );



  /* Opens the Location box on the company's default country. Seeded once per
     fax mode and only once the country list has arrived, because the seed has
     to be a country this account can actually buy in. A country the admin has
     already chosen is never touched. */
  useEffect(() => {
    if (seededForFaxModeRef.current === isFaxNumber) return;
    if (!locationOptions.length) return;

    /* The country list is rebuilt when fax mode flips, and only the fax build
       carries `fax_number_types` / `fax_package_uuid`. A country chosen before
       the toggle is still the country the admin wants, but its option object is
       now the wrong shape: `numberTypeOptions` reads `fax_number_types` and
       comes back empty, so no type can be picked and the numbers table - which
       needs a type - never renders. The step goes blank.

       `getCompanyDefaultCountryOption` cannot fix this for us: it never
       overrides a country somebody has already chosen, by design. So re-resolve
       the selection against the fresh list ourselves - same country, correct
       shape - and drop it only when that country is absent from the new list,
       which puts the admin back in front of a picker rather than a dead end. */
    const current = getValues('location');
    if (current?.value) {
      const refreshed = locationOptions.find((option: any) => option?.value === current.value);
      seededForFaxModeRef.current = isFaxNumber;
      setValue('location', refreshed ?? null, { shouldValidate: true });
      setValue('numberType', null, { shouldValidate: false });
      return;
    }

    const seed = getCompanyDefaultCountryOption({
      companySettings: companyDefaults?.settings,
      sites: siteListData,
      options: locationOptions,
      current: watchLocation,
    });

    seededForFaxModeRef.current = isFaxNumber;
    if (seed) setValue('location', seed, { shouldValidate: true });
  }, [companyDefaults, getValues, isFaxNumber, locationOptions, setValue, siteListData]);

  /* This wizard sells LOCAL numbers off our own inventory. Nothing else.

     Toll-free is deliberately not offered here: what the shelf actually holds
     is local stock, so a toll-free choice leads to an empty list at best and a
     carrier order we cannot fill at worst.

     Filtered here rather than in `isSellableNumberType`, which looks like the
     tidier place and is not: that predicate is shared with the sign-up flow
     (`signup/phone-lines.tsx`, `lib/get-started-flow.ts`) and has its own test.
     Narrowing it would silently change what a new customer is offered on the
     way in, which is somebody else's screen and somebody else's decision. */
  const isLocalNumberType = (item: any): boolean =>
    String(item?.name ?? item?.label ?? '')
      .trim()
      .toLowerCase() === 'local';

  const numberTypeOptions = useMemo(
    () =>
      (isFaxNumber
        ? offeredFaxTypes(watchLocation)
        : (numberTypesData || []).filter(isLocalNumberType)
      )?.map((item: any) => ({
        label: item?.name,
        value: item?.id,
      })) || [],
    [isFaxNumber, numberTypesData, watchLocation?.fax_number_types],
  );

  // Pre-select Local.
  useEffect(() => {
    if (watchNumberType?.value || !numberTypeOptions.length) return;
    const initial =
      numberTypeOptions.find((o: any) => /local/i.test(String(o?.label || ''))) ||
      numberTypeOptions[0];
    setValue('numberType', initial, { shouldValidate: false });
    if (isFaxNumber) {
      setValue(
        'groupId',
        { value: initial.value, needs_registration: false },
        { shouldValidate: false },
      );
    }
  }, [isFaxNumber, numberTypeOptions, setValue, watchNumberType?.value]);

  /* The one country we sell fax in cannot fill a local order today. Not the
     same thing as "still loading", which is why the loading flag is in here -
     an empty list on the way to being full must not be announced as a fault. */
  const faxOfferUnavailable = isFaxNumber && !locationLoading && locationOptions.length === 0;

  const stateOptions = useMemo(
    () =>
      stateProvinceData?.map((location: any) => ({
        label: location?.name,
        value: location?.id,
      })) || [],
    [stateProvinceData],
  );

  const areaCodeOptions = useMemo(
    () =>
      prefixesData?.map((v: any) => ({
        label: v?.npanxx,
        value: v?.id,
      })) || [],
    [prefixesData],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto">
      <div className="flex flex-col">
        <div className="flex flex-col gap-4">
          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="relative flex w-full gap-1 md:w-1/2">
                <Input
                  label="Name"
                  {...register('did_name')}
                  type="text"
                  value={watchDidName || ''}
                  placeholder="Enter DID Name"
                  error={errors?.did_name?.message}
                />
              </div>
              <div className="relative flex w-full gap-1 md:w-1/2">
                <CustomSelect
                  label="Location"
                  {...register('site')}
                  options={siteOptions}
                  handleChange={(value) => {
                    setValue('site', value || {}, {
                      shouldValidate: true,
                    });
                  }}
                  value={watchSite}
                  placeholder="Select location"
                  error={errors?.site?.message}
                  isLoading={siteListLoading}
                />
              </div>
            </div>
          </div>
          {/* The Fax Yes/No question used to sit here.

              It asked which number, and never asked for whom - so a fax line
              bought here landed on whoever happened to be signed in. Fax
              attaches to a person and needs a fax licence, so it is added from
              its own dialog: "Add fax line" on Numbers, or People > (person) >
              Add a fax line (docs/FAX-LICENCE-MODEL.md).

              The fax branches further down this file are NOT removed. They are
              reached only when `isFaxNumber` is true, and the wizard no longer
              passes it at all, so they are inert - a number search and some
              wording, with nothing behind them that can charge a card or order
              a number: the wizard's fax reservation, its fax price and the
              checkout's fax purchase have all been taken out. Leaving them
              inert is the cheaper, safer state than unpicking forty-two
              conditionals out of a step that also sells every voice number we
              have. */}

          {/* Says what answering "Yes" just bought you.

              Fax collapses the two questions above it - country and type - to a
              single possible answer, so both controls hide themselves. Hiding
              them silently left the step looking like it had simply lost its
              pickers, and nothing on screen said the number would be American
              or local until the tiles arrived. Stating the offer is the whole
              point of the panel: it replaces two controls with one sentence
              that cannot be got wrong. */}
          {isFaxNumber && !faxOfferUnavailable ? (
            <div className="flex w-full items-center gap-3">
              {/* Hugs its content rather than filling the row: with the
                  explanation gone there is not enough in here to justify a
                  full-width bar, and a mostly-empty panel reads as something
                  that failed to load rather than as a statement. */}
              <div className="flex w-auto items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
                <Flag countryCode={FAX_COUNTRY_ISO} className="text-base leading-none" />
                <span className="text-sm font-semibold text-gray-900">
                  {FAX_COUNTRY_LABEL}
                </span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                  {FAX_NUMBER_TYPE_LABEL}
                </span>
              </div>
            </div>
          ) : null}
          <div className="flex w-full items-center gap-3">
            <div className="flex w-full flex-col gap-4 md:flex-row">
              {/* One country in stock means one possible answer, so the picker
                  is not shown. It returns the moment we have no stock, because
                  the carrier does sell other countries. */}
              <div
                className={`relative flex w-full gap-1 md:w-1/2 ${
                  hideCountryPicker || hideFaxCountryPicker ? 'hidden' : ''
                }`}
              >
                <CustomSelect
                  label="Location"
                  options={locationOptions}
                  handleChange={(data) => {
                    setValue(
                      'location',
                      {
                        label: data?.label,
                        value: data?.value,
                        region_available: data?.region_available,
                        fax_number_types: data?.fax_number_types,
                        fax_package_uuid: data?.fax_package_uuid,
                      },
                      { shouldValidate: true },
                    );
                    setValue('numberType', null, { shouldValidate: false });
                    resetNumberSelectionState();
                    setStatus(1);
                  }}
                  value={watchLocation}
                  placeholder="Select Location"
                  error={errors?.location?.message}
                  isLoading={locationLoading}
                />
              </div>
              {/* The number type is asked as two cards inside the picker below,
                  matching the sign-up screen. Asking it here as well would be the
                  same question twice, with two answers possible. The field stays
                  mounted so the form state and its validation are untouched. */}
              <div className="hidden">
                {/*
                  key={watchLocation?.value} forces CustomSelect to fully
                  remount when location changes, clearing any stale internal
                  react-select state (selected option highlight, menu position, etc.).
                */}
                <CustomSelect
                  key={`number-type-${watchLocation?.value ?? 'none'}`}
                  label="Number Type"
                  options={numberTypeOptions}
                  handleChange={(data) => {
                    setValue(
                      'numberType',
                      {
                        label: data?.label,
                        value: data?.value,
                      },
                      { shouldValidate: true },
                    );
                    resetNumberSelectionState();
                    if (isFaxNumber) {
                      setValue(
                        'groupId',
                        { value: data?.value, needs_registration: false },
                        { shouldValidate: true },
                      );
                    }
                    setStatus(1);
                  }}
                  value={watchNumberType}
                  placeholder="Select Number Type"
                  error={errors?.numberType?.message}
                  isLoading={numberTypesLoading}
                  isDisabled={!watchLocation?.value}
                />
              </div>
              {/* Outside the hidden container on purpose. This message used to
                  sit beside the Number Type box, which is hidden because the
                  type is asked as cards further down - so on a country with no
                  fax numbers the step rendered nothing at all: no picker, no
                  list, no reason why. The one thing that explains an empty step
                  must not be hidden by the thing that empties it. */}
              {faxOfferUnavailable && (
                <p className="w-full text-xs font-medium text-red-500 md:w-1/2">
                  No fax numbers are free right now. Please try again shortly, or contact
                  support.
                </p>
              )}
            </div>
          </div>
        </div>
        {hideLocationPickers
          ? null
          : watchLocation?.region_available &&
            watchNumberType?.value && (
              <div className="w-full flex items-center gap-3 pt-4">
                <div className="flex w-full flex-col gap-4 md:flex-row">
                  <div className="relative flex w-full gap-1 md:w-1/2">
                    {/*
                      key forces remount when location changes so the select
                      never shows a stale highlighted option.
                    */}
                    <CustomSelect
                      key={`state-${watchLocation?.value ?? 'none'}`}
                      label="State/Province"
                      options={stateOptions}
                      handleChange={(data) => {
                        setValue(
                          'state',
                          {
                            label: data?.label,
                            value: data?.value,
                          },
                          { shouldValidate: true },
                        );
                        setValue('groupId', {}, { shouldValidate: false });
                        setValue('areaCode', {}, { shouldValidate: false });
                        setValue('virtualNumbers', [], { shouldValidate: false });
                        clearErrors(['groupId', 'virtualNumbers', 'areaCode']);
                      }}
                      value={watchStateProvince}
                      placeholder="Select State or Province"
                      error={errors?.state?.value?.message}
                      isLoading={stateProvinceLoading}
                    />
                  </div>
                  <div className="relative flex w-full gap-1 md:w-1/2">
                    <CustomSelect
                      key={`area-code-${watchStateProvince?.value ?? 'none'}`}
                      label="Area Code"
                      options={areaCodeOptions}
                      handleChange={(data) => {
                        setValue(
                          'areaCode',
                          {
                            label: data?.label,
                            value: data?.value,
                          },
                          { shouldValidate: true },
                        );
                        setValue('groupId', {}, { shouldValidate: false });
                        setValue('virtualNumbers', [], { shouldValidate: false });
                        clearErrors(['groupId', 'virtualNumbers']);
                        setStatus(3);
                      }}
                      value={watchAreaCode}
                      placeholder="Select Area Code"
                      error={errors?.areaCode?.value?.message}
                      isLoading={prefixLoading}
                    />
                  </div>
                </div>
              </div>
            )}
        <div className="flex w-full items-center gap-3">
          <div className="flex w-full flex-col gap-4 lg:flex-row">
            {isShowTable ? (
              <div className="relative pt-7 w-full lg:w-3/4">
                {errors?.groupId?.value?.message && (
                  <div className="text-red-500 font-medium text-xs pb-1 absolute top-2">
                    {errors?.groupId?.value?.message}
                  </div>
                )}
                {monthlyPriceNote ? (
                  <p className="pb-2 text-xs text-gray-600">{monthlyPriceNote}</p>
                ) : null}
                <TableManager
                  {...{
                    fetcherKey: [
                      'getDidGroup',
                      watchLocation?.value,
                      watchNumberType?.value,
                      watchStateProvince?.value,
                      watchAreaCode?.value,
                    ],
                    fetcherFn: () =>
                      getDidGroup({
                        country_iso: watchLocation?.value,
                        group_type_id: [watchNumberType?.value],
                        region_id: watchStateProvince?.value,
                        nanpa_prefix_id: watchAreaCode?.value,
                      }),
                    enabled: Boolean(isShowTable),
                    columns,
                    showPagination: false,
                    customClass: 'min-h-[80px]',
                  }}
                />
              </div>
            ) : null}

            {/* Choosing the number. A wall of large tiles, because people scan
                for one that reads well rather than working down a list - and
                the same component runs on sign-up, so a customer buying their
                second number recognises the screen. */}
            <div className="w-full pt-2 lg:pt-7">
              {/* The country is enough to open the picker, in both modes.
                  Fax used to wait for a number type here - but the only control
                  that sets one is the card row INSIDE this block, so the block
                  waited for something only it could produce. Fax numbers were
                  unreachable: pick a country, get an empty step, forever. */}
              {watchLocation?.value && (
                <>
                  {errors?.virtualNumbers?.message && (
                    <p className="pb-2 text-center text-xs font-medium text-red-500">
                      {errors.virtualNumbers.message}
                    </p>
                  )}
                  <NumberPicker
                    loading={isFetching}
                    heading="Choose your number"
                    subheadings={[
                      'The number your customers call and see. It is yours as soon as you add it.',
                    ]}
                    numbers={(didAvailableData || []).map((item: any) => ({
                      id: String(isFaxNumber ? item?.phone_number : item?.id),
                      number: String(isFaxNumber ? item?.phone_number : item?.number),
                      area_code: item?.area_code ?? null,
                      area_name: item?.area_name ?? null,
                      region_name: item?.region_name ?? null,
                      from_inventory: Boolean(item?.from_inventory),
                      features: Array.isArray(item?.features) ? item.features : null,
                    }))}
                    selectedId={
                      watchVirtualNumbers?.length ? String(watchVirtualNumbers[0]?.value) : null
                    }
                    onSelect={(item) => {
                      /* One number at a time here, matching what the wizard
                         already enforced through the old checkbox handler. */
                      setValue('virtualNumbers', [{ name: item.number, value: item.id }], {
                        shouldValidate: true,
                      });
                    }}
                    /* The United States only. We hold stock nowhere else, and
                       offering two hundred countries we cannot fill is a list of
                       dead ends. */
                    /* Voice: the United States only - we hold stock nowhere
                       else. Fax: whatever the fax packages actually sell, which
                       is a different question and a different list. Offering
                       only the US here while the form above says United Kingdom
                       was two screens disagreeing about the same choice. */
                    countries={
                      isFaxNumber
                        ? locationOptions.map((c: any) => ({ label: c.label, value: c.value }))
                        : usOption
                          ? [{ label: usOption.label, value: usOption.value }]
                          : []
                    }
                    selectedCountry={watchLocation?.value ?? ''}
                    onCountryChange={(value) => {
                      const next = (locationOptions as any[]).find((c) => c.value === value);
                      if (next) setValue('location', next, { shouldValidate: true });
                    }}
                    /* Both modes. `numberTypeOptions` already knows the
                       difference: in fax mode it is built from the country's
                       `fax_number_types` (so the United Kingdom offers Toll
                       Free only, which is what the carrier actually sells),
                       and in voice mode from the carrier's group types.
                       Passing undefined here was the second half of the
                       deadlock - no cards, so no type, so no numbers. */
                    /* Fax, and only on a local number. A voice number's area
                       code is chosen from a state's prefix list further up; fax
                       has no state step, so three typed digits is the whole
                       narrowing. Toll-free has no geography - the carrier
                       returns nothing for "800 numbers in 415" - so the field
                       is not offered there rather than being a trap. */
                    {...(isFaxNumber && watchNumberType?.value === 'local'
                      ? {
                          areaCodeValue: String(watchFaxAreaCode ?? ''),
                          onAreaCodeChange: (value: string) =>
                            setValue('faxAreaCode', value, { shouldValidate: false }),
                        }
                      : {})}
                    types={numberTypeOptions.map((t: any) => ({
                      label: t.label,
                      value: t.value,
                    }))}
                    selectedType={watchNumberType?.value ? watchNumberType : null}
                    onTypeChange={(t) => {
                      setValue('numberType', t, { shouldValidate: true });
                      setValue('virtualNumbers', [], { shouldValidate: false });
                    }}
                    /* An area code that finds nothing is ordinary scarcity,
                       not a fault - 212 has no fax stock today while 415 has
                       plenty - so say which answer to change. Blaming "this
                       location" sends people to the country picker, which is
                       not where the problem is. */
                    emptyMessage={
                      isFaxNumber
                        ? typedFaxAreaCode
                          ? `No fax numbers are free in area code ${typedFaxAreaCode} right now. Try another area code, or clear it to see numbers from anywhere in the US.`
                          : 'No US local fax numbers are free right now. Please try again shortly, or contact support.'
                        : 'No numbers are available in our inventory right now. Please contact support to get a number.'
                    }
                  />
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StepOne;
