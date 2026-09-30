import AlertConfirm from '@/components/custom/alert-confirm';
import CustomSelect from '@/components/custom/custom-select';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  buyVirtualDID,
  countryList,
  didGroupTypes,
  getPlanInfo,
  reserveDid,
  reserveDidQuantity,
  getInventoryOptions
} from '@/services/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import * as yup from 'yup';
import AccountCreatedPopup from './account-created-popup';
import { getDeviceId, getEnv, handleAlert, SESSION_NAME } from '@/lib/utils';
import { useUser } from '@/hooks/use-user';
import { getPlanDidCountries, normalizeDidCountries } from '@/lib/did-countries';
import {
  isSignupNumberCountry,
  isSignupNumberType,
  prettyNumber,
  SIGNUP_NUMBER_COUNTRY_FALLBACK,
} from '@/lib/get-started-flow';
import { lookupInventory } from '@/lib/did-inventory';

const PURCHASE_WINDOW_SECONDS = 2 * 60;

export const phoneLinesValidationSchema = yup.object({
  did_type: yup
    .object({
      value: yup.string().required('DID type is required.'),
    })
    .nonNullable('DID type is required'),
  region: yup
    .object({
      value: yup.string().required('Region is required.'),
    })
    .nonNullable('Region is required'),
  city: yup
    .object({
      value: yup.string().required('City is required.'),
    })
    .nonNullable('City is required'),
  did_number: yup
    .object({
      value: yup.string().required('DID number is required.'),
    })
    .nonNullable('DID number is required'),
});

const initialValues = {
  location: { label: '', value: '', region_available: false },
  did_type: { label: 'Select', value: '' },
  region: { label: 'Select', value: '' },
  city: { label: 'Select', value: '' },
  did_number: { label: '', value: '' },
  /* Every number the customer is taking. `did_number` stays as it was and holds
     the first of them - it is the main number, the one that becomes the account
     caller ID, and a good deal of this screen (the submit gate, the carrier
     path, the confirm dialog) was written against it. Keeping it authoritative
     for "the main one" and adding a list beside it is a smaller change than
     rewriting those, and it keeps the single-number carrier flow working
     untouched. */
  did_numbers: [] as { label: string; value: string }[],
  /* Which state to draw stock from. Empty means "no preference", which is what
     the shelf answers with a spread - one number per state we hold. */
  stock_region: '',
  groupId: { label: '', value: '', sku_id: '' },
  quantity: { label: 1, value: 1 },
  isQuantity: false,
};

const PhoneLines = () => {
  const { user, handleSetUser } = useUser();
  console.log('🚀 ~ PhoneLines ~ user:', user);
  const [features, setFeatures] = useState<any>([]);
  const [isDIDBuy, setIsDIDBuy] = useState(false);
  const [isAccountCreated, setIsAccountCreated] = useState(false);

  const location = useLocation();
  const { state } = location;
  const navigate = useNavigate();
  const { signUpResponseData } = state || {};
  const isAuthenticatedOnboarding = location.pathname === '/phone-lines-auth';
  const isLoginFlow = Boolean(state?.isLogin || isAuthenticatedOnboarding);
  const onboardingAccessToken = String(
    state?.accessToken ||
      localStorage.getItem(SESSION_NAME) ||
      signUpResponseData?.current?.token ||
      signUpResponseData?.token ||
      '',
  ).trim();
  const onboardingCompanyUuid = String(
    signUpResponseData?.current?.company_uuid ||
      signUpResponseData?.current?.auth?.company_uuid ||
      signUpResponseData?.company_uuid ||
      signUpResponseData?.auth?.company_uuid ||
      user?.company_uuid ||
      user?.company_info?.uuid ||
      '',
  ).trim();
  const onboardingRequestConfig = useMemo(
    () => ({
      headers: onboardingAccessToken
        ? { Authorization: `Bearer ${onboardingAccessToken}` }
        : undefined,
    }),
    [onboardingAccessToken],
  );

  useEffect(() => {
    if (!isAuthenticatedOnboarding && !Object.keys(state || {}).length) {
      navigate('/');
    }
  }, [isAuthenticatedOnboarding, navigate, state]);

  const {
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    // resolver: yupResolver(phoneLinesValidationSchema),
    mode: 'all',
  });

  const [
    watchLocation,
    watchDIDType,
    watchDIDNumber,
    watchRegion,
    watchCity,
    watchGroupId,
    watchQuantity,
    watchIsQuantity,
    watchDIDNumbers,
    watchStockRegion,
  ] = watch([
    'location',
    'did_type',
    'did_number',
    'region',
    'city',
    'groupId',
    'quantity',
    'isQuantity',
    'did_numbers',
    'stock_region',
  ]);

  /* Read through this everywhere rather than `watchDIDNumbers` directly: the
     field starts undefined on the very first render and a `.length` on that is
     a white screen at the top of sign-up. */
  const selectedNumbers: { label: string; value: string }[] = Array.isArray(watchDIDNumbers)
    ? watchDIDNumbers
    : [];

  const planUuid = String(
    state?.planUuid ||
      state?.plan_uuid ||
      signUpResponseData?.current?.plan_uuid ||
      signUpResponseData?.plan_uuid ||
      signUpResponseData?.current?.auth?.plan_uuid ||
      signUpResponseData?.auth?.plan_uuid ||
      user?.plan_uuid ||
      user?.company_info?.plan_uuid ||
      '',
  ).trim();

  const { data: planInfo, isLoading: isPlanInfoLoading } = useQuery({
    queryKey: ['getPlanInfoQuery', planUuid],
    queryFn: () => getPlanInfo(planUuid),
    select: (res: any) => res?.data?.data?.result,
    enabled: Boolean(planUuid),
  });

  const planDidCountries = useMemo(() => {
    const planCountrySources = [
      planInfo,
      state?.didCountries || state?.did_countries,
      signUpResponseData,
    ];

    for (const source of planCountrySources) {
      const countries = getPlanDidCountries(source);
      if (countries.length) return countries;
    }

    return normalizeDidCountries(user?.company_info?.allow_did_countries);
  }, [planInfo, signUpResponseData, state?.didCountries, state?.did_countries, user]);

  const { data: fallbackCountryList = [], isLoading: isFallbackCountryListLoading } = useQuery({
    queryKey: ['countryList', 'phoneLinesFallback'],
    queryFn: () => countryList(onboardingRequestConfig),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: !isPlanInfoLoading && planDidCountries.length === 0 && Boolean(onboardingAccessToken),
    retry: 1,
  });
  /* Sign-up only sells a main number in the countries on the allow-list
     (SIGNUP_NUMBER_COUNTRIES in get-started-flow.ts): the plan's list and the
     general list are narrowed to it, and the United States stands alone when
     that leaves nothing. */
  const locationOptions = useMemo(() => {
    if (planUuid && isPlanInfoLoading) return [];

    const rows: any[] = planDidCountries.length
      ? planDidCountries.map((country) => ({
        label: country.country_name,
        value: country.country_code_iso2,
        country_prefix: country.country_prefix,
        region_available: ['CA', 'US', 'GB'].includes(country.country_code_iso2),
      }))
      : fallbackCountryList
      .map((country: any) => ({
        label: country?.country_name || country?.name,
        value: String(
          country?.country_code_iso2 ||
            country?.country_iso ||
            country?.isoCode ||
            country?.iso ||
            country?.code ||
            '',
        ).toUpperCase(),
        country_prefix: country?.country_prefix || country?.phonecode || country?.prefix || '',
        region_available:
          country?.region_available ??
          ['CA', 'US', 'GB'].includes(
            String(
              country?.country_code_iso2 ||
                country?.country_iso ||
                country?.isoCode ||
                country?.iso ||
                country?.code ||
                '',
            ).toUpperCase(),
          ),
      }))
      .filter((country: any) => country.label && country.value);
    const allowed = rows.filter((country) => isSignupNumberCountry(country.value));
    return allowed.length
      ? allowed
      : [{ ...SIGNUP_NUMBER_COUNTRY_FALLBACK, country_prefix: '1', region_available: true }];
  }, [fallbackCountryList, isPlanInfoLoading, planDidCountries, planUuid]);

  const selectedCountryIso = watchLocation?.value || '';

  const { data: dataDIDTypeList = [], isLoading: didTypeListLoading } = useQuery({
    queryKey: ['didGroupTypes', selectedCountryIso],
    queryFn: () => didGroupTypes(selectedCountryIso, onboardingRequestConfig),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: Boolean(selectedCountryIso),
  });

  const didTypeOptions = useMemo(
    () =>
      dataDIDTypeList
        /* Was local + mobile. Mobile does not exist in the US - the carrier
           returns zero mobile groups for it - so that filter offered one real
           choice and one that could never be filled.
           Then local + toll-free, and since 15 Sep 2026 local alone: sign-up
           no longer sells a toll-free main number. The Add Number wizard still
           does, which is why this is isSignupNumberType and not the wider
           isSellableNumberType that screen uses. */
        .filter(isSignupNumberType)
        .map((item: any) => ({
          label: item?.name,
          value: item?.id,
        })),
    [dataDIDTypeList],
  );

  /* The type is chosen on the cards inside the number picker, and the picker
     only appears once numbers have loaded - but numbers are only looked up once
     a type is chosen. With the old DID Type dropdown hidden, nothing ever made
     that first choice, so the Virtual DID Numbers panel stayed empty for ever.
     Start on Local (the ordinary main number); the cards still switch it. */
  useEffect(() => {
    if (watchDIDType?.value || !didTypeOptions.length) return;
    const defaultType =
      didTypeOptions.find((option: any) => /local/i.test(String(option?.label || ''))) ||
      didTypeOptions[0];
    setValue('did_type', defaultType, { shouldValidate: false });
  }, [didTypeOptions, setValue, watchDIDType?.value]);

  const {
    data: didAvailableData,
    isPending: isPendingAvailableDID,
    isFetching: isFetchingAvailableDID,
    refetch: refetchAvailableDids,
  } = useQuery({
    queryKey: [
      'didList',
      selectedCountryIso,
      watchDIDType?.value,
      watchRegion?.value,
      watchRegion?.label,
      watchCity?.value,
      watchGroupId?.value,
      watchStockRegion,
    ],
    /* Our own stock first, the carrier only when a state has run dry.
       This is the sign-up path, so it is the one that matters most: a number
       we already own is handed over immediately, where asking DIDWW means a
       search and then an order placed inside the customer's first payment -
       the slowest and most fragile moment we have. */
    queryFn: async () => {
      /* Country and number type only. Sign-up is the worst place to ask a
         question we can answer ourselves, and we stock a handful of states, so
         the five come back spread across those. A region is still honoured if
         one was chosen, which the carrier fallback below needs. */
      const stock = await lookupInventory({
        countryIso: selectedCountryIso,
        numberType: watchDIDType,
        /* The state the customer asked for, or none. What must not happen is
           scoping to `watchRegion` - that is the carrier search's own state
           picker, and reusing it here emptied the shelf result and fell through
           to the carrier. This is a separate, stock-only choice. */
        regionName: String(watchStockRegion || '') || null,
        /* This lookup runs on country alone, before a type is chosen and even
           if the type list never loads (see `enabled` below). Untyped, the
           shelf would answer with a spread across every kind we hold, and
           sign-up no longer sells toll-free - so say local. */
        noTypeMeans: 'local',
        limit: 50,
        config: onboardingRequestConfig,
      });
      if (stock.source === 'inventory') {
        /* Shaped like the carrier's reply so `select` and everything below it
           stay unchanged - a row is a row whichever shelf it came from. */
        return { data: { data: { result: { rows: stock.rows } } } };
      }
      /* Onboarding requires Free stock. No carrier fallback and no skip. */
      return { data: { data: { result: { rows: [] } } } };
    },
    select: (data: any) => data?.data?.data?.result?.rows || [],
    /* Stock is held per state, not per area code, so this can now answer before
       an area code is picked. */
    /* Country + type is enough to ask the shelf; only the carrier fallback
       needs a region and an area code. */
    /* Country alone is enough to ask the shelf: with no type yet it answers
       with local stock (noTypeMeans above), so the panel is never empty just
       because the type list (a carrier call) was slow or failed. The carrier
       fallback still needs a type, region and area code - it cannot run
       without a group, and a group needs a type. */
    enabled: Boolean(selectedCountryIso),
  });
  /* Numbers that came off our own shelf need no narrowing, so the region and
     area-code pickers are not shown at all - they exist only to scope a carrier
     search. If the shelf is empty they come back and the old flow applies. */
  /* We stock the United States and nothing else, so the country picker is a
     question with a single answer. Asked once on mount: with stock, the United
     States is chosen for the customer and the picker is not shown. No stock and
     it comes straight back, because the carrier does sell other countries. */
  const { data: inventoryOptions } = useQuery({
    queryKey: ['didInventoryOptions', 'US'],
    queryFn: () => getInventoryOptions({ country_iso: 'US' }, onboardingRequestConfig),
    select: (res: any) => res?.data?.data?.result ?? res?.data?.result ?? null,
    staleTime: 60000,
  });
  /* Only states we actually hold local stock in, with their counts, straight
     from the shelf's own options call. A state we hold nothing for is not
     offered - the whole point of asking the shelf rather than the carrier. */
  const stockRegionOptions = useMemo(() => {
    const local = (inventoryOptions?.types || []).find((t: any) => t?.did_type === 'local');
    return (local?.regions || [])
      .filter((r: any) => r?.name && Number(r?.available) > 0)
      .map((r: any) => ({
        label: `${r.name} (${r.available} available)`,
        value: String(r.name),
      }));
  }, [inventoryOptions]);

  const usCountryOption = useMemo(
    () => (locationOptions || []).find((o: any) => o?.value === 'US'),
    [locationOptions],
  );
  useEffect(() => {
    if (!usCountryOption || watchLocation?.value) return;
    setValue('location', usCountryOption, { shouldValidate: true });
  }, [usCountryOption, watchLocation?.value, setValue]);
  const hideCountryPicker = watchLocation?.value === 'US';

  const hasAvailableDidNumbers = Boolean(didAvailableData?.length);
  const stockListLoading = Boolean(selectedCountryIso) && (isPendingAvailableDID || isFetchingAvailableDID);
  const stockShelfEmpty =
    Boolean(selectedCountryIso) && !stockListLoading && !hasAvailableDidNumbers;
  /* The countdown is no longer shown - the picker has no "complete within"
     header - but the timer itself stays: it refreshes the offered numbers every
     two minutes, which keeps a lapsed hold from being presented as available. */
  const [, setPurchaseSecondsRemaining] = useState(PURCHASE_WINDOW_SECONDS);

  useEffect(() => {
    if (!hasAvailableDidNumbers) {
      setPurchaseSecondsRemaining(PURCHASE_WINDOW_SECONDS);
      return;
    }

    let isCancelled = false;
    let purchaseDeadline = Date.now() + PURCHASE_WINDOW_SECONDS * 1000;
    let countdownInterval: number | undefined;

    const updateCountdown = async () => {
      const secondsRemaining = Math.max(0, Math.ceil((purchaseDeadline - Date.now()) / 1000));

      setPurchaseSecondsRemaining(secondsRemaining);

      if (secondsRemaining === 0) {
        if (countdownInterval !== undefined) {
          window.clearInterval(countdownInterval);
          countdownInterval = undefined;
        }

        setValue('did_number', { label: '', value: '' }, { shouldValidate: false });
        setValue('did_numbers', [], { shouldValidate: false });
        await refetchAvailableDids();

        if (isCancelled) return;

        purchaseDeadline = Date.now() + PURCHASE_WINDOW_SECONDS * 1000;
        setPurchaseSecondsRemaining(PURCHASE_WINDOW_SECONDS);
        countdownInterval = window.setInterval(() => void updateCountdown(), 1000);
      }
    };

    void updateCountdown();
    countdownInterval = window.setInterval(() => void updateCountdown(), 1000);

    return () => {
      isCancelled = true;
      if (countdownInterval !== undefined) window.clearInterval(countdownInterval);
    };
  }, [hasAvailableDidNumbers, refetchAvailableDids, setValue]);

  const { mutate: mutateBuyVirtualDID, isPending: isPendingBuyVirtualDID } = useMutation({
    mutationFn: (data: any) => buyVirtualDID(data, onboardingRequestConfig),
    onSuccess: (response: any) => {
      const { data } = response;
      if (isLoginFlow) {
        handleAlert({ text: data?.data?.message, type: 'success' });
        handleSetUser({
          ...data?.data?.result,
          token: data?.data?.result?.token || onboardingAccessToken,
        });
        navigate('/dashboard', { replace: true });
        window.location.reload();
      } else {
        setIsAccountCreated(true);
      }
    },
  });

  /* Reserving is deliberately NOT done on the buy path.

     DIDWW removes a reserved DID from `available_dids`, and the order path
     (createOrderInternal -> findDID) looks the DID up in `available_dids` to
     resolve its SKU. So reserving a number three seconds before ordering it
     made every purchase fail - as a 404 that the backend then reported as
     "DID provider timeout", which it never was.

     Proven 7 Sep 2026 against the live provider: a DID holding a live
     reservation returns 404, and the very same DID returns 200 once the hold
     lapses. There is no payment step between Add Number and Confirm, so a hold
     buys nothing here anyway.

     The mutation is kept rather than deleted: once the backend resolves the SKU
     from the reservation instead of from `available_dids`, reserving becomes
     safe again and this is a one-line restore. */
  const { isPending } = useMutation({
    mutationKey: ['reserveDid'],
    mutationFn: (data: any) => reserveDid(data, onboardingRequestConfig),
    onSuccess: () => {
      setIsDIDBuy(true);
    },
  });

  const { mutate: mutateReserveDidQuantity, isPending: quantityPending } = useMutation({
    mutationKey: ['reserveDidQuantity'],
    mutationFn: (data: any) => reserveDidQuantity(data, onboardingRequestConfig),
    onSuccess: () => {
      setIsDIDBuy(true);
    },
  });
  const isLoading = [isPending, quantityPending].some((v) => v);

  const onSubmit = () => {
    if (watchIsQuantity) {
      mutateReserveDidQuantity({
        sku_id: watchGroupId?.sku_id,
        quantity: watchQuantity?.value,
        did_id: watchGroupId?.value,
      });
    } else {
      // Straight to the confirm step - no reservation, for the reason above.
      setIsDIDBuy(true);
    }
  };

  /* One chosen number is enough to continue. The old gate also opened on the
     quantity path, whose button could never be pressed because it required a
     `did_number` that path never sets - so it only ever rendered a dead
     control. It is gone; the quantity reservation is unreachable from this
     screen and is not what "take five numbers" means here. */
    const showSubmitBtn = selectedNumbers.length > 0;

  useEffect(() => {
    setValue('did_number', { label: '', value: '' });
    setValue('did_numbers', []);
    if (didAvailableData?.length === 0) {
      setValue('isQuantity', true);
    } else {
      setValue('isQuantity', false);
    }
  }, [didAvailableData]);

  useEffect(() => {
    if (!watchLocation?.value) return;

    const selectedLocation = locationOptions.find(
      (location: any) => location.value === watchLocation?.value,
    );
    if (selectedLocation) return;

    setValue('location', initialValues.location, { shouldValidate: false });
    setValue('did_type', { label: 'Select', value: '' }, { shouldValidate: false });
    setValue('region', { label: 'Select', value: '' }, { shouldValidate: false });
    setValue('city', { label: 'Select', value: '' }, { shouldValidate: false });
    setValue('groupId', { label: '', value: '', sku_id: '' }, { shouldValidate: false });
    setValue('did_number', { label: '', value: '' }, { shouldValidate: false });
    setValue('did_numbers', [], { shouldValidate: false });
    setFeatures([]);
  }, [locationOptions, setValue, watchLocation?.value]);

  return (
    <div className="w-full flex h-full bg-gray-100">
      <section className="w-2/5 bg-white">
        <div className="m-auto h-full flex flex-col gap-16 items-center justify-center">
          <form className="flex flex-col pb-8 p-8 bg-white gap-3">
            <h3 className="text-2xl font-semibold">Choose a main number for your account</h3>
            <div className={`flex flex-col border border-gray-200 bg-white rounded-xl p-3 gap-2`}>
              <div className="flex flex-col gap-4 py-4">
                {!hideCountryPicker && (
                <CustomSelect
                  label="Country"
                  placeholder="Select Country"
                  options={locationOptions}
                  handleChange={(location) => {
                    setValue('location', location, { shouldValidate: true });
                    setValue('did_type', { label: 'Select', value: '' });
                    setValue('region', { label: 'Select', value: '' });
                    setValue('city', { label: 'Select', value: '' });
                    setValue('groupId', { label: '', value: '', sku_id: '' });
                    setValue('did_number', { label: '', value: '' });
                    setValue('did_numbers', []);
                    setFeatures([]);
                  }}
                  value={watchLocation}
                  isLoading={isPlanInfoLoading || isFallbackCountryListLoading}
                />
                )}

                {/* The type is asked as two cards inside the picker below, the
                    same way /get-started asks it. Kept mounted but hidden so the
                    form state and validation are untouched. */}
                <div className="hidden">
                <CustomSelect
                  label="DID Type"
                  placeholder="Select DID Type"
                  options={didTypeOptions}
                  handleChange={(didType) => {
                    setValue('did_type', didType, { shouldValidate: true });
                    setValue('region', { label: 'Select', value: '' });
                    setValue('city', { label: 'Select', value: '' });
                    setValue('groupId', { label: '', value: '', sku_id: '' });
                    setValue('did_number', { label: '', value: '' });
                    setValue('did_numbers', []);
                    setFeatures([]);
                  }}
                  error={errors?.did_type?.message || errors?.did_type?.value?.message}
                  value={watchDIDType}
                  isLoading={didTypeListLoading}
                  isDisabled={!selectedCountryIso}
                />
                </div>

                {stockRegionOptions.length > 0 ? (
                  <CustomSelect
                    label="State"
                    placeholder="All states"
                    options={[{ label: 'All states', value: '' }, ...stockRegionOptions]}
                    handleChange={(val) => {
                      setValue('stock_region', val?.value || '');
                      setValue('did_numbers', []);
                      setValue('did_number', { label: '', value: '' });
                    }}
                    value={
                      watchStockRegion
                        ? stockRegionOptions.find((r: any) => r.value === watchStockRegion) || {
                            label: watchStockRegion,
                            value: watchStockRegion,
                          }
                        : { label: 'All states', value: '' }
                    }
                  />
                ) : null}
              </div>
            </div>
          </form>
        </div>
      </section>
      <section className="w-3/5 h-full flex items-center overflow-auto">
        <div className="p-8 flex flex-col gap-4  w-full  m-auto">
          <h3 className="text-xl font-semibold">Choose your main number</h3>
          <p className="text-sm text-gray-600">
            Pick a number from our stock. It is required to finish set-up — you cannot skip this step.
          </p>

          <div className="w-full flex flex-col gap-4">
            {errors?.did_number?.value?.message ? (
              <p className="text-xs font-medium text-red-500">{errors.did_number.value.message}</p>
            ) : null}

            {stockListLoading ? (
              <p className="text-sm text-gray-600">Loading numbers from stock…</p>
            ) : null}

            {stockShelfEmpty ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p>
                  No numbers are free in stock right now. An administrator must refill Number Stock
                  before you can finish set-up.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3"
                  onClick={() => refetchAvailableDids()}
                  disabled={stockListLoading}
                >
                  Check stock again
                </Button>
              </div>
            ) : null}

            {!stockListLoading && hasAvailableDidNumbers ? (
              <label className="flex flex-col gap-2 text-sm font-medium text-gray-800">
                <span>Available numbers</span>
                <select
                  className="h-10 rounded-md border border-gray-300 bg-white px-3 text-sm font-normal"
                  value={watchDIDNumber?.value || ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    const row = (didAvailableData || []).find((n: any) => String(n.id) === id);
                    if (!row) {
                      setValue('did_numbers', []);
                      setValue('did_number', { label: '', value: '' });
                      return;
                    }
                    setValue(
                      'did_numbers',
                      [{ label: String(row.number), value: String(row.id) }],
                      { shouldValidate: true },
                    );
                    setValue(
                      'did_number',
                      { label: String(row.number), value: String(row.id) },
                      { shouldValidate: true },
                    );
                  }}
                  required
                >
                  <option value="">Select a number</option>
                  {(didAvailableData || []).map((item: any) => {
                    const place = [item?.area_name, item?.region_name].filter(Boolean).join(', ');
                    return (
                      <option key={`${item.id}-${item.number}`} value={String(item.id)}>
                        {prettyNumber(String(item.number))}
                        {place ? ` — ${place}` : ''}
                      </option>
                    );
                  })}
                </select>
                <span className="text-xs font-normal text-gray-500">
                  Choose one number to continue. You can add more later under Numbers.
                </span>
              </label>
            ) : null}
          </div>

          {showSubmitBtn && (
            <Button
              onClick={() => onSubmit()}
              className="m"
              disabled={isLoading || selectedNumbers.length === 0 || stockShelfEmpty}
              variant={'outline'}
            >
              {selectedNumbers.length > 0
                ? `Add ${prettyNumber(String(selectedNumbers[0]?.label || ''))} as my main number`
                : 'Pick a number'}
            </Button>
          )}
        </div>
      </section>

      <AlertConfirm
        {...{
          apiLoading: isPendingBuyVirtualDID,
          onCancel: () => {
            setIsDIDBuy(false);
            // navigate('/');
          },
          onConfirm: () => {
            if (!onboardingCompanyUuid) {
              handleAlert({
                text: 'Company information is unavailable. Please refresh and try again.',
                type: 'error',
              });
              return;
            }

            const payload = {
              /* The account's outbound caller ID is the main number - the first
                 one picked - even when several are being bought. */
              caller_id: String(watchDIDNumber?.label),
              did_id: selectedNumbers.map((n) => String(n.value)),
              uuid: signUpResponseData?.current?.uuid || user?.uuid,
              company_uuid: onboardingCompanyUuid,
              type: isLoginFlow ? 'login' : 'signup',
              device_id: getDeviceId(),
              // country: selectedCountryIso,
              // did_type: 'FREE',
              // state: watchRegion?.value,
              // city: watchCity?.value,
              // site: '5d65c3f1-e9dc-4c22-abec-f674e7ddb7a3',
              callback_url: `${getEnv()?.VITE_API_BASE_URL}/api/didw/callback`,
              features: Array.isArray(features) ? features : [],
            };
            mutateBuyVirtualDID(payload);
          },
          open: !!isDIDBuy,
          setOpen: setIsDIDBuy,
          headerText: selectedNumbers.length > 1 ? 'Confirm numbers' : 'Confirm number',
          /* Buying five at once is the point at which "proceed with this DID
             number?" stops being an honest question - it names one thing and
             charges for several. List them, and mark which one becomes the
             caller ID. */
          descriptionTextComp: (
            <div className="text-md">
              {selectedNumbers.length > 1 ? (
                <>
                  <p>Add these {selectedNumbers.length} numbers to your account?</p>
                  <ul className="mt-2 flex flex-col gap-1">
                    {selectedNumbers.map((n, i) => (
                      <li key={n.value} className="font-medium">
                        {n.label}
                        {i === 0 ? (
                          <span className="ml-2 text-xs font-normal text-gray-500">main number</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>Do you want to proceed with this DID number?</>
              )}
            </div>
          ),
        }}
      />

      <Dialog open={isAccountCreated} onOpenChange={setIsAccountCreated}>
        <DialogContent
          className="w-2/5 p-3"
          showCloseButton={false}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
        >
          <AccountCreatedPopup />
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PhoneLines;
