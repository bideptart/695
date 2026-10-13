import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { City, Country, State } from 'country-state-city';
import { postcodeValidator, postcodeValidatorExistsForCountry } from 'postcode-validator';
import { CheckCircle2, MapPin, X } from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import { useCompanyFeatures } from '@/hooks/rbac';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrField,
  CrPill,
  CrSection,
  CrSkeleton,
  sameValue,
  useCompanySave,
  useSaveUnit,
} from './rules-kit';
import './crb-calls2.css';

/**
 * Emergency address (E911) panel.
 *
 * STORAGE
 * There is no dedicated company-settings endpoint in this app. Company-wide
 * settings live on a reserved `user_template` row whose `name` is exactly
 * "Company Default"; its `settings` column is a free-form JSON blob. This panel
 * reads that row with `templateList` and writes it back with `upsertTemplate`,
 * touching only the namespaced `settings.emergency_address` key and preserving
 * every other key untouched. The row is created on first save if it is missing.
 *
 * Shape written to `settings.emergency_address`:
 * {
 *   schema_version: 1,
 *   address_line_1: string,
 *   address_line_2: string,   // suite / floor, optional
 *   city: string,             // city name
 *   state: string,            // ISO subdivision code, '' when country has none
 *   postal_code: string,
 *   country: string,          // ISO 3166-1 alpha-2 code
 *   callback_number: string,  // E.164-ish, digits with optional leading +
 *   routed: false,            // ALWAYS false - nothing consumes this yet
 *   acknowledged_not_routed: true,
 *   updated_at: string        // ISO timestamp
 * }
 */

const EMERGENCY_ADDRESS_KEY = 'emergency_address';
const EMERGENCY_ADDRESS_SCHEMA_VERSION = 1;

// established systems and most E911 address validators reject PO boxes: responders cannot
// be sent to a mailbox. Catches "PO Box", "P.O. Box", "Post Office Box", "PMB".
const PO_BOX_PATTERN =
  /(\bp\.?\s*o\.?\s*box\b)|(\bpost\s*office\s*box\b)|(\bpostal\s*box\b)|(\bpo\s*bx\b)|(\bp\.?\s*m\.?\s*b\.?\s*#?\s*\d)/i;

const CALLBACK_NUMBER_PATTERN = /^\+?[0-9]{7,15}$/;

const isPoBox = (value?: string | null) => PO_BOX_PATTERN.test(String(value || ''));

const parseJsonBlob = (value: any): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'object') return value as Record<string, any>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

interface ISelectOption {
  label: string;
  value: string;
}

interface IEmergencyAddressForm {
  address_line_1: string;
  address_line_2: string;
  city: ISelectOption | null;
  state: ISelectOption | null;
  postal_code: string;
  country: ISelectOption | null;
  callback_number: string;
}

const DEFAULT_FORM_VALUES: IEmergencyAddressForm = {
  address_line_1: '',
  address_line_2: '',
  city: null,
  state: null,
  postal_code: '',
  country: null,
  callback_number: '',
};

const EMERGENCY_ADDRESS_SCHEMA = yup.object({
  address_line_1: yup
    .string()
    .trim()
    .required('Street address is required')
    .min(3, 'Enter the full street address')
    .test(
      'no-po-box',
      'A PO box cannot be used. Emergency services need a street address.',
      (v) => !isPoBox(v),
    ),
  address_line_2: yup
    .string()
    .trim()
    .test(
      'no-po-box',
      'A PO box cannot be used. Emergency services need a street address.',
      (v) => !isPoBox(v),
    ),
  country: yup
    .object({
      label: yup.string().required(),
      value: yup.string().required(),
    })
    .nullable()
    .required('Country is required'),
  state: yup
    .object({
      label: yup.string().required(),
      value: yup.string().required(),
    })
    .nullable()
    .test('state-required', 'State / province is required', function (value) {
      const countryCode = String((this.parent as any)?.country?.value || '');
      if (!countryCode) return true;
      const hasStates = (State.getStatesOfCountry(countryCode) || []).length > 0;
      if (!hasStates) return true;
      return Boolean(value?.value);
    }),
  city: yup
    .object({
      label: yup.string().required(),
      value: yup.string().required(),
    })
    .nullable()
    .test('city-required', 'City is required', function (value) {
      const countryCode = String((this.parent as any)?.country?.value || '');
      const stateCode = String((this.parent as any)?.state?.value || '');
      if (!countryCode || !stateCode) return true;
      const hasCities = (City.getCitiesOfState(countryCode, stateCode) || []).length > 0;
      if (!hasCities) return true;
      return Boolean(value?.value);
    }),
  postal_code: yup
    .string()
    .trim()
    .required('Postal code is required')
    .test('valid-postal-code', 'Enter a valid postal code for the selected country', function (v) {
      const postalCode = String(v || '').trim();
      if (!postalCode) return false;
      const countryCode = String((this.parent as any)?.country?.value || '')
        .trim()
        .toUpperCase();
      if (!countryCode) return true;
      if (!postcodeValidatorExistsForCountry(countryCode)) return postalCode.length >= 3;
      return postcodeValidator(postalCode, countryCode);
    }),
  callback_number: yup
    .string()
    .trim()
    .required('Callback number is required')
    .test('valid-callback', 'Enter a valid phone number, digits only, e.g. +14155550123', (v) =>
      CALLBACK_NUMBER_PATTERN.test(String(v || '').replace(/[\s()-]/g, '')),
    ),
});

/* Labels for the review drawer, in the order the form asks. */
const FIELD_LABELS: [keyof IEmergencyAddressForm, string][] = [
  ['address_line_1', 'Street address'],
  ['address_line_2', 'Suite / floor / building'],
  ['country', 'Country'],
  ['state', 'State / province'],
  ['city', 'City'],
  ['postal_code', 'Postal code'],
  ['callback_number', 'Emergency callback number'],
];

/* What a field holds, as a string: select options compare by their value, so a
   re-hydrated option object is not mistaken for an edit. */
const fieldText = (value: unknown, key: keyof IEmergencyAddressForm) => {
  if (value && typeof value === 'object') {
    const option = value as ISelectOption;
    return key === 'country' || key === 'state' ? option.label || option.value : option.value;
  }
  return String(value ?? '').trim();
};

const comparable = (values: IEmergencyAddressForm) =>
  Object.fromEntries(
    FIELD_LABELS.map(([key]) => {
      const v = values?.[key] as unknown;
      return [key, v && typeof v === 'object' ? (v as ISelectOption).value : String(v ?? '')];
    }),
  );

const firstSchemaError = (values: IEmergencyAddressForm): string | null => {
  try {
    EMERGENCY_ADDRESS_SCHEMA.validateSync(values, { abortEarly: true });
    return null;
  } catch (error: any) {
    return error?.message || 'Check the emergency address.';
  }
};

const ACK_MESSAGE = 'Tick the box to confirm you understand before saving.';
const UNIT_ID = 'e911-address';

const CompanyEmergencyAddress = () => {
  const queryClient = useQueryClient();
  const { features, IS_ADMIN } = useCompanyFeatures();
  const siteAccess = features?.plan_features?.account_setting?.access?.SITE?.action;
  const canView = Boolean(siteAccess?.view) || IS_ADMIN;
  const canEdit = Boolean(siteAccess?.edit) || IS_ADMIN;
  const { problem } = useCompanySave();

  const [acknowledged, setAcknowledged] = useState(false);
  /* What the form was last filled with from the server. Dirty means "differs
     from this", not react-hook-form's isDirty, which hydration confuses. */
  const [loaded, setLoaded] = useState<IEmergencyAddressForm>(DEFAULT_FORM_VALUES);
  /* Set once the header has tried to save and stopped here, so the box's own
     message shows rather than only the header's. */
  const [attempted, setAttempted] = useState(false);

  const formInstance = useForm<any>({
    defaultValues: DEFAULT_FORM_VALUES,
    resolver: yupResolver(EMERGENCY_ADDRESS_SCHEMA),
    mode: 'onChange',
  });

  const {
    control,
    register,
    reset,
    setValue,
    watch,
    trigger,
    getValues,
    formState: { errors },
  } = formInstance;

  const values = watch() as IEmergencyAddressForm;
  const watchedCountry = values?.country;
  const watchedState = values?.state;

  // Reserved company-wide settings row. There is no company-settings endpoint;
  // the "Company Default" user_template row is the agreed home for these.
  const {
    data: companyDefaultRow,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    enabled: canView,
    queryFn: fetchCompanyDefaults,
  });

  const storedSettings = useMemo(
    () => parseJsonBlob(companyDefaultRow?.settings),
    [companyDefaultRow?.settings],
  );

  const storedAddress = useMemo(
    () => parseJsonBlob(storedSettings?.[EMERGENCY_ADDRESS_KEY]),
    [storedSettings],
  );

  const countryOptions = useMemo(
    () =>
      (Country.getAllCountries() || []).map((country) => ({
        label: country.name,
        value: country.isoCode,
      })),
    [],
  );

  const stateOptions = useMemo(() => {
    const countryCode = watchedCountry?.value;
    if (!countryCode) return [];
    return (State.getStatesOfCountry(countryCode) || []).map((stateItem) => ({
      label: stateItem.name,
      value: stateItem.isoCode,
    }));
  }, [watchedCountry?.value]);

  /* Offered as suggestions under a typed city rather than a fixed list: the
     prototype asks for the city as text, and what is saved is the name either
     way. */
  const cityOptions = useMemo(() => {
    const countryCode = watchedCountry?.value;
    const stateCode = watchedState?.value;
    if (!countryCode || !stateCode) return [];
    return (City.getCitiesOfState(countryCode, stateCode) || []).map((cityItem) => cityItem.name);
  }, [watchedCountry?.value, watchedState?.value]);

  const hasStates = stateOptions.length > 0;

  // Hydrate the form once the reserved row has loaded.
  useEffect(() => {
    if (isLoading) return;

    const countryCode = String(storedAddress?.country || '');
    const countryOption = countryOptions.find((option) => option.value === countryCode) || null;

    const stateCode = String(storedAddress?.state || '');
    const stateOption = countryCode
      ? (State.getStatesOfCountry(countryCode) || [])
          .map((stateItem) => ({ label: stateItem.name, value: stateItem.isoCode }))
          .find((option) => option.value === stateCode) || null
      : null;

    const cityName = String(storedAddress?.city || '');

    const next: IEmergencyAddressForm = {
      address_line_1: storedAddress?.address_line_1 || '',
      address_line_2: storedAddress?.address_line_2 || '',
      city: cityName ? { label: cityName, value: cityName } : null,
      state: stateOption,
      postal_code: storedAddress?.postal_code || '',
      country: countryOption,
      callback_number: storedAddress?.callback_number || '',
    };
    reset(next);
    setLoaded(next);
    setAcknowledged(false);
    setAttempted(false);
  }, [isLoading, storedAddress, countryOptions, reset]);

  const { mutateAsync: saveEmergencyAddress, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Emergency address saved. It is recorded, not routed.',
        type: 'success',
      });
      /* Every company-level card reads this one row, so they all re-read after
         a save. Without this a sibling card would merge onto a stale blob and
         wipe what was just written here. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || 'Could not save the emergency address',
        type: 'error',
      });
    },
  });

  const submit = async (formValues: IEmergencyAddressForm): Promise<boolean> => {
    if (!canEdit) {
      handleAlert({
        text: 'You do not have permission to change the emergency address',
        type: 'error',
      });
      return false;
    }
    if (!acknowledged) {
      setAttempted(true);
      handleAlert({
        text: 'Please confirm you understand this address does not route emergency calls',
        type: 'error',
      });
      return false;
    }

    const emergencyAddress = {
      schema_version: EMERGENCY_ADDRESS_SCHEMA_VERSION,
      address_line_1: String(formValues.address_line_1 || '').trim(),
      address_line_2: String(formValues.address_line_2 || '').trim(),
      city: String(formValues.city?.value || '').trim(),
      state: String(formValues.state?.value || '').trim(),
      postal_code: String(formValues.postal_code || '').trim(),
      country: String(formValues.country?.value || '').trim(),
      callback_number: String(formValues.callback_number || '').replace(/[\s()-]/g, ''),
      // Nothing in the call path reads this yet. Keep it false until the
      // carrier / switch work lands and something actually routes on it.
      routed: false,
      acknowledged_not_routed: true,
      updated_at: new Date().toISOString(),
    };

    // Merge, never replace: the blob holds other company-wide settings.
    const nextSettings = {
      ...storedSettings,
      [EMERGENCY_ADDRESS_KEY]: emergencyAddress,
    };

    const storedGreetings = parseJsonBlob(companyDefaultRow?.greetings);

    try {
      await saveEmergencyAddress({
        uuid: companyDefaultRow?.uuid,
        settings: nextSettings,
        greetings: storedGreetings,
        only: [EMERGENCY_ADDRESS_KEY],
      });
    } catch {
      return false;
    }
    /* Settled at once, rather than when the re-read lands, so the header does
       not show the address as unsaved for the moment in between. */
    const saved = getValues() as IEmergencyAddressForm;
    reset(saved);
    setLoaded(saved);
    setAcknowledged(false);
    setAttempted(false);
    return true;
  };

  const dirty = !isLoading && !isError && !sameValue(comparable(values), comparable(loaded));
  const schemaError = dirty ? firstSchemaError(values) : null;

  /* The header stopped on this section: show every field's message, not just
     the ones already typed in. */
  useEffect(() => {
    if (problem?.unit.id === UNIT_ID) {
      setAttempted(true);
      trigger();
    }
  }, [problem, trigger]);

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: UNIT_ID,
    label: 'Emergency address',
    anchor: 'e911-address',
    dirty,
    saving: isSaving,
    blockedReason: isLoading
      ? 'Still loading the saved emergency address.'
      : isError
        ? 'The saved emergency address could not be loaded. Reload the page first.'
        : !canEdit
          ? 'You do not have permission to change the emergency address.'
          : null,
    invalid: schemaError || (!acknowledged ? ACK_MESSAGE : null),
    save: async () => {
      const ok = await trigger();
      if (!ok) return false;
      return submit(getValues() as IEmergencyAddressForm);
    },
    discard: () => {
      reset(loaded);
      setAcknowledged(false);
      setAttempted(false);
    },
    changes: () =>
      FIELD_LABELS.filter(
        ([key]) => fieldText(values?.[key], key) !== fieldText(loaded?.[key], key),
      ).map(([key, label]) => ({
        label,
        from: fieldText(loaded?.[key], key) || 'Empty',
        to: fieldText(values?.[key], key) || 'Empty',
        anchor: 'e911-address',
      })),
  });

  const savedAt = storedAddress?.updated_at ? new Date(storedAddress.updated_at) : null;
  const hasSavedAddress = Boolean(storedAddress?.address_line_1);
  const savedCountry = storedAddress?.country
    ? Country.getCountryByCode(String(storedAddress.country))?.name || String(storedAddress.country)
    : '';
  const savedState =
    storedAddress?.country && storedAddress?.state
      ? State.getStateByCodeAndCountry(String(storedAddress.state), String(storedAddress.country))
          ?.name || String(storedAddress.state)
      : '';

  if (!canView) {
    return (
      <CrEmpty
        icon={<MapPin size={20} />}
        title="You do not have permission to view the emergency address"
      />
    );
  }

  const fieldError = (name: keyof IEmergencyAddressForm) =>
    (errors?.[name]?.message as string | undefined) || undefined;
  const ackError = attempted && dirty && !acknowledged ? ACK_MESSAGE : undefined;

  return (
    <div className="cr-stack crb-e911">
      {/* Red, and first. Everywhere else a "recorded, not yet used" note costs
          somebody a setting that does not apply; here it is whether an
          ambulance arrives. */}
      <CrBanner tone="danger" title="Recorded only. 911 and 999 calls do not use this address.">
        Keep another phone available for emergencies, and make sure staff know. Storing an address
        here does <b>not</b> route or locate emergency calls.
      </CrBanner>

      <div className="crb-e9-compare">
        <div className="crb-e9-c">
          <b>
            <CheckCircle2 size={14} aria-hidden />
            What this stores
          </b>
          <p>The street address and callback number kept on record for your company.</p>
        </div>
        <div className="crb-e9-c no">
          <b>
            <X size={14} aria-hidden />
            What it does not do
          </b>
          <p>
            It does not route emergency calls, tell responders where a caller is, or replace a
            dedicated emergency phone.
          </p>
        </div>
      </div>

      <CrCard>
        <div className="crb-e9-head">
          <span className="crb-e9-i" aria-hidden>
            <MapPin size={18} />
          </span>
          <div className="crb-e9-body">
            <div className="crb-e9-t">Stored company emergency address</div>
            {isLoading ? (
              <div className="cr-mut">Loading…</div>
            ) : hasSavedAddress ? (
              <div className="crb-e9-a">
                {[
                  storedAddress.address_line_1,
                  storedAddress.address_line_2,
                  [storedAddress.city, savedState, storedAddress.postal_code]
                    .filter(Boolean)
                    .join(' '),
                  savedCountry,
                ]
                  .filter(Boolean)
                  .join(', ')}
                <br />
                Callback {storedAddress.callback_number}
                {savedAt ? (
                  <span className="crb-e9-when"> · Last saved {savedAt.toLocaleString()}</span>
                ) : null}
              </div>
            ) : (
              <div className="cr-mut">Nothing saved yet</div>
            )}
          </div>
          {hasSavedAddress ? (
            <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
              On record
            </CrPill>
          ) : (
            <CrPill>Nothing saved yet</CrPill>
          )}
        </div>
      </CrCard>

      <CrSection
        id="e911-address"
        icon={<MapPin />}
        title="Emergency address"
        desc="Required to save once you start entering an address."
      >
        <CrCard>
          {isLoading ? (
            <CrSkeleton lines={6} />
          ) : isError ? (
            <CrEmpty
              title="Could not load the saved emergency address"
              body="Nothing has been changed. Saving is off until it loads."
              actions={
                <button type="button" className="cr-btn sm" onClick={() => refetch()}>
                  Try again
                </button>
              }
            />
          ) : (
            <form
              className="crb-form"
              noValidate
              onSubmit={(event) => event.preventDefault()}
              aria-label="Emergency address"
            >
              <CrField
                label="Street address"
                htmlFor="e911-line1"
                required
                error={fieldError('address_line_1')}
              >
                <input
                  id="e911-line1"
                  className="cr-inp"
                  placeholder="100 Market Street"
                  maxLength={120}
                  disabled={!canEdit}
                  aria-invalid={!!fieldError('address_line_1') || undefined}
                  {...register('address_line_1')}
                />
              </CrField>

              <CrField
                label="Suite / floor / building (optional)"
                htmlFor="e911-line2"
                error={fieldError('address_line_2')}
              >
                <input
                  id="e911-line2"
                  className="cr-inp"
                  placeholder="Suite 400, 4th floor"
                  maxLength={120}
                  disabled={!canEdit}
                  aria-invalid={!!fieldError('address_line_2') || undefined}
                  {...register('address_line_2')}
                />
              </CrField>

              <div className={hasStates ? 'cr-grid2' : undefined}>
                <Controller
                  control={control}
                  name="country"
                  render={({ field }) => (
                    <CrField
                      label="Country"
                      htmlFor="e911-country"
                      required
                      error={fieldError('country')}
                    >
                      <select
                        id="e911-country"
                        className="cr-sel"
                        disabled={!canEdit}
                        value={field.value?.value || ''}
                        aria-invalid={!!fieldError('country') || undefined}
                        onChange={(event) => {
                          const option =
                            countryOptions.find((o) => o.value === event.target.value) || null;
                          field.onChange(option);
                          setValue('state', null, { shouldValidate: true, shouldDirty: true });
                          setValue('city', null, { shouldValidate: true, shouldDirty: true });
                        }}
                      >
                        <option value="">Select country…</option>
                        {countryOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </CrField>
                  )}
                />
                {hasStates ? (
                  <Controller
                    control={control}
                    name="state"
                    render={({ field }) => (
                      <CrField
                        label="State / province"
                        htmlFor="e911-state"
                        required
                        error={fieldError('state')}
                      >
                        <select
                          id="e911-state"
                          className="cr-sel"
                          disabled={!canEdit}
                          value={field.value?.value || ''}
                          aria-invalid={!!fieldError('state') || undefined}
                          onChange={(event) => {
                            const option =
                              stateOptions.find((o) => o.value === event.target.value) || null;
                            field.onChange(option);
                            setValue('city', null, { shouldValidate: true, shouldDirty: true });
                          }}
                        >
                          <option value="">Select state…</option>
                          {stateOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </CrField>
                    )}
                  />
                ) : null}
              </div>

              <div className="cr-grid2">
                <Controller
                  control={control}
                  name="city"
                  render={({ field }) => (
                    <CrField label="City" htmlFor="e911-city" required error={fieldError('city')}>
                      <input
                        id="e911-city"
                        className="cr-inp"
                        maxLength={60}
                        disabled={!canEdit}
                        list={cityOptions.length ? 'e911-city-list' : undefined}
                        autoComplete="off"
                        value={field.value?.value || ''}
                        aria-invalid={!!fieldError('city') || undefined}
                        onChange={(event) => {
                          const cityName = event.target.value;
                          field.onChange(cityName ? { label: cityName, value: cityName } : null);
                        }}
                      />
                      {cityOptions.length ? (
                        <datalist id="e911-city-list">
                          {cityOptions.map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      ) : null}
                    </CrField>
                  )}
                />
                <CrField
                  label="Postal code"
                  htmlFor="e911-postal"
                  required
                  error={fieldError('postal_code')}
                >
                  <input
                    id="e911-postal"
                    className="cr-inp"
                    maxLength={12}
                    disabled={!canEdit}
                    aria-invalid={!!fieldError('postal_code') || undefined}
                    {...register('postal_code')}
                  />
                </CrField>
              </div>

              <CrField
                label="Emergency callback number"
                htmlFor="e911-callback"
                required
                hint="International format."
                error={fieldError('callback_number')}
              >
                <input
                  id="e911-callback"
                  className="cr-inp"
                  placeholder="+14155550123"
                  inputMode="tel"
                  maxLength={20}
                  disabled={!canEdit}
                  aria-invalid={!!fieldError('callback_number') || undefined}
                  {...register('callback_number')}
                />
              </CrField>

              <div className={ackError ? 'crb-ack has-error' : 'crb-ack'}>
                <label className="crb-ack-l">
                  <input
                    type="checkbox"
                    className="crb-chk"
                    checked={acknowledged}
                    disabled={!canEdit}
                    aria-invalid={!!ackError || undefined}
                    aria-describedby="e911-ack-h"
                    onChange={(event) => setAcknowledged(event.target.checked)}
                  />
                  <span>
                    <b>I understand this address does not route emergency calls.</b>
                    <small id="e911-ack-h">Required to save.</small>
                  </span>
                </label>
                {ackError ? (
                  <div className="cr-fld-e" role="alert">
                    {ackError}
                  </div>
                ) : null}
              </div>
            </form>
          )}
        </CrCard>
      </CrSection>
    </div>
  );
};

export default CompanyEmergencyAddress;
