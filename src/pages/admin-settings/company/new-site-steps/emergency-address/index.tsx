/* Step 3 of the guided office flow — the emergency address for this office.
 *
 * READ THIS BEFORE CHANGING ANY STRING BELOW.
 *
 * This screen captures, validates and stores an address. It does NOT register
 * that address with a carrier, and nothing in the call path reads it. Dialling
 * an emergency number from this platform will not send responders here.
 *
 * Module 1 of this programme found the sign-up screen already telling customers
 * their address is where emergency calls are sent, while nothing registers it.
 * That is an untrue safety claim, and it is the specific mistake this step
 * exists not to repeat. The warning is shown BEFORE the first field, not under
 * it; the tick box is mandatory; the wording is in src/lib/office-contacts.ts
 * so the same sentence is used by the form, the review step and the save toast
 * and cannot drift apart between them.
 *
 * Registering an address for real E911 needs provider access nobody on this
 * programme has. It is recorded as BLOCKED (sheet row 25). Do not build a
 * control that implies otherwise.
 */
import { useMemo } from 'react';
import { Controller } from 'react-hook-form';
import { Country, State } from 'country-state-city';
import { AlertTriangle, LifeBuoy } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import { EMERGENCY_COPY } from '@/lib/office-contacts';

const EmergencyAddress = ({ formInstance }: any) => {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = formInstance;

  const [skipped, country] = watch(['emergency_skip', 'emergency_country']);
  const isSkipped = skipped === true;

  const countryOptions = useMemo(
    () =>
      (Country.getAllCountries() || []).map((row) => ({ label: row.name, value: row.isoCode })),
    [],
  );

  const stateOptions = useMemo(() => {
    const code = country?.value;
    if (!code) return [];
    return (State.getStatesOfCountry(code) || []).map((row) => ({
      label: row.name,
      value: row.isoCode,
    }));
  }, [country?.value]);

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Before the first field, not after it. Somebody who fills the form in
          and only then reads what it does has already been misled once. */}
      <div
        role="alert"
        className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold text-gray-900">
            This address does not route emergency calls.
          </p>
          <p className="text-xs leading-5 text-gray-800">{EMERGENCY_COPY.whatItDoes}</p>
          <p className="text-xs leading-5 text-gray-800">{EMERGENCY_COPY.whatToDoInstead}</p>
          <p className="text-xs leading-5 text-gray-700">
            In the US, saving this does not make the account compliant with Kari&apos;s Law or the
            RAY BAUM&apos;S Act.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 sm:p-5">
        <h6 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          <LifeBuoy className="h-4.5 w-4.5 text-primary" />
          {EMERGENCY_COPY.heading}
        </h6>

        <div className="flex items-start gap-2.5 rounded-md border border-gray-200 bg-gray-50 p-3">
          <Controller
            control={control}
            name="emergency_skip"
            render={({ field }) => (
              <Checkbox
                id="emergency_skip"
                checked={field.value === true}
                onCheckedChange={(next: any) => field.onChange(next === true)}
                className="mt-0.5"
              />
            )}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="emergency_skip" className="cursor-pointer text-sm text-gray-900">
              Skip this for now
            </Label>
            <p className="text-xs text-gray-600">
              The office will be created without one. Because nothing routes on this address,
              skipping it changes nothing about how calls behave — you can add it later from the
              office&apos;s own page.
            </p>
          </div>
        </div>

        {!isSkipped && (
          <div className="flex flex-col gap-4 pt-1">
            <Input
              label="Street address (line 1)"
              placeholder="e.g. 12 Turner Road"
              maxLength={100}
              error={errors?.emergency_address_line_1?.message}
              {...register('emergency_address_line_1')}
              autoComplete="address-line1"
            />
            <Input
              label="Suite / floor / building (line 2, optional)"
              placeholder="e.g. Floor 3"
              maxLength={100}
              error={errors?.emergency_address_line_2?.message}
              {...register('emergency_address_line_2')}
              autoComplete="address-line2"
            />

            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="w-full md:w-1/2">
                <Controller
                  control={control}
                  name="emergency_country"
                  render={({ field }) => (
                    <CustomSelect
                      label="Country"
                      placeholder="Select country"
                      options={countryOptions}
                      autoComplete="country-name"
                      value={field.value}
                      handleChange={(option: any) => {
                        field.onChange(option);
                        setValue('emergency_state', null, { shouldDirty: true });
                      }}
                      error={errors?.emergency_country?.message}
                    />
                  )}
                />
              </div>
              <div className="w-full md:w-1/2">
                {stateOptions.length ? (
                  <Controller
                    control={control}
                    name="emergency_state"
                    render={({ field }) => (
                      <CustomSelect
                        label="State / province"
                        placeholder="Select state"
                        options={stateOptions}
                        autoComplete="address-level1"
                        value={field.value}
                        handleChange={(option: any) => field.onChange(option)}
                        error={errors?.emergency_state?.message}
                      />
                    )}
                  />
                ) : (
                  <Input
                    label="State / province (optional)"
                    placeholder="Enter state or province"
                    maxLength={50}
                    error={errors?.emergency_state_text?.message}
                    {...register('emergency_state_text')}
                    autoComplete="address-level1"
                  />
                )}
              </div>
            </div>

            <div className="flex w-full flex-col gap-4 md:flex-row">
              <div className="w-full md:w-1/2">
                <Input
                  label="City or town"
                  placeholder="e.g. Mumbai"
                  maxLength={50}
                  error={errors?.emergency_city?.message}
                  {...register('emergency_city')}
                  autoComplete="address-level2"
                />
              </div>
              <div className="w-full md:w-1/2">
                <Input
                  label="Postal or ZIP code"
                  placeholder="e.g. 400050"
                  maxLength={12}
                  error={errors?.emergency_postal_code?.message}
                  {...register('emergency_postal_code')}
                  autoComplete="postal-code"
                />
              </div>
            </div>

            <Input
              label="Callback number"
              placeholder="e.g. +91 22 4000 1200"
              maxLength={24}
              error={errors?.emergency_callback_number?.message}
              {...register('emergency_callback_number')}
            />
            <p className="-mt-2 text-xs text-gray-600">
              A number somebody at this office can be rung back on. It is stored with the address
              and is not dialled by anything today.
            </p>

            {/* Mandatory. The save is refused without it, in the tested module,
                not only here — see decideOfficeContactsSave. */}
            <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3">
              <Controller
                control={control}
                name="emergency_ack"
                render={({ field }) => (
                  <Checkbox
                    id="emergency_ack"
                    checked={field.value === true}
                    onCheckedChange={(next: any) => field.onChange(next === true)}
                    className="mt-0.5"
                  />
                )}
              />
              <Label htmlFor="emergency_ack" className="cursor-pointer text-xs text-gray-900">
                {EMERGENCY_COPY.acknowledgement}
              </Label>
            </div>
            {errors?.emergency_ack?.message ? (
              <p className="-mt-2 text-xs text-red-600">{errors.emergency_ack.message}</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};

export default EmergencyAddress;
