import CustomSelect from '@/components/custom/custom-select';
import countriesData from '@/assets/json/countries.json';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { useFormContext } from 'react-hook-form';
import { useEffect, useMemo, useState } from 'react';
import { useUser } from '@/hooks/use-user';
import parsePhoneNumberFromString from 'libphonenumber-js';
import { Input } from '@/components/ui/input';
import { getTodayInTimezone } from '@/lib/utils';
import { describeWindow } from '@/lib/campaign-dates';
import { chooseCampaignTimezone, isZoneKept, readBrowserZone } from '@/lib/campaign-timezone';
import { effectiveCampaignCountry } from '@/lib/campaign-country';
import { hoursCompliance, zoneCountryMismatch } from '@/lib/campaign-compliance';
import { getCountryName, resolveCompanyDefaultCountry } from '@/lib/company-default-country';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { campaignRecordingByPolicy } from '@/lib/recording-policy';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import { useHomeCountry } from '@/lib/home-country';
import { useGetSite } from '@/hooks/common';
import { getCallingRules } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import ErrorTooltip from '@/components/custom/error-tooltip';
import moment from 'moment';
import { Switch } from '@/components/ui/switch';
import { X } from 'lucide-react';
import CampaignGreetings from '../greetings';

/* A short chip for a switch that saves a preference the product does not act
   on yet. The design system's own SettingFlag is scoped to `.mcm-page`, which
   this wizard is not inside, so the same idea is drawn locally. */
const ComingSoonChip = () => (
  <span className="mcm-cw-tag mcm-cw-tag--soon rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-amber-700">
    Coming soon
  </span>
);

const SettingsAndPermission = ({
  campaignStatus,
  dialMethod,
}: {
  campaignStatus: string;
  dialMethod?: string;
}) => {
  const {
    watch,
    setValue,
    register,
    formState: { errors },
  } = useFormContext();
  const { user } = useUser();
  const { user_info } = user || {};
  const [timezonesList, setTimezonesList] = useState<any>([]);
  const watchRegionalSettings = watch('settings.operational_hours.regional');
  const selectedTimezone = watch('settings.operational_hours.regional.timezone')?.value;
  const isAutomaticRecordingEnabled = watch('settings.recording.automatic.enabled');
  const isAiCallMonitoringEnabled = watch('settings.ai_call_monitoring.enabled');
  const isTranscriptionEnabled = watch('settings.transcription.enabled');
  /* Every control on this side is frozen while the campaign is running. It
     used to fail silently - the owner clicked switches on a PROCESSING
     campaign and nothing happened, with nothing on screen to say why. */
  const isLockedWhileRunning = campaignStatus === 'PROCESSING';
  /* Outbound campaigns place the calls, so they are the ones that decide what
     the person who answers hears. An inbound campaign's greeting and hold
     music stay on the Inbound & callbacks step. */
  const isOutboundCampaign = String(dialMethod || '').trim().toUpperCase() !== 'INBOUND';

  const parsedNumber = useMemo(() => {
    if (user_info?.phone || user_info?.phone) {
      return parsePhoneNumberFromString(`+${user_info?.phone || user_info?.phone}`);
    }
    return null;
  }, [user_info?.phone || user_info?.phone]);

  const today = useMemo(() => {
    if (!selectedTimezone) return new Date().toISOString().split('T')[0];
    return getTodayInTimezone(selectedTimezone);
  }, [selectedTimezone]);

  /* Which country a campaign that has not been told one should open on.
   *
   * This line used to end in `|| 'US'`. A campaign created without touching
   * the field was therefore stored country US, timezone America/New_York -
   * and the dialer then held every lead to the United States window in the
   * lead's own local time, which it cannot work out for a +91 number. On
   * 13 Sep a campaign with three Indian leads sat still all day, telling its
   * owner the numbers were not valid US numbers. Nobody had chosen the
   * United States; the form had.
   *
   * The order below only ever uses something the account actually told us:
   * the company's own default country (Admin > Company > Policies, else the
   * main location), then the signed-in person's country, then the country of
   * their own phone number. If the account has said none of those, the field
   * stays empty and asks - which is honest, and is what the required-field
   * rule is for. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });
  const { data: siteListData } = useGetSite();
  /* What the company's own recording rule does to this campaign's calls. A
     switch that looked off on a campaign the company records anyway is what
     the owner reported on 3 Nov 2026 (lib/recording-policy.ts). */
  const recordingByPolicy = campaignRecordingByPolicy(
    (companyDefaults?.settings as any)?.recording,
    !isOutboundCampaign ? 'inbound' : isServerDialed(dialMethod) ? 'server_dialled' : 'preview',
  );
  const { homeCountry } = useHomeCountry();
  const seededCountry =
    resolveCompanyDefaultCountry({ companySettings: companyDefaults?.settings, sites: siteListData })
      ?.iso2 ||
    homeCountry ||
    parsedNumber?.country ||
    '';

  useEffect(() => {
    const countryCode = watchRegionalSettings?.country_code?.value
      ? watchRegionalSettings?.country_code?.value
      : seededCountry;
    if (!countryCode) return;
    const index = countriesData?.findIndex((item) => item?.isoCode === countryCode);
    if (index !== -1) {
      const countryData = countriesData[index];
      const countryLabel = `${countryData.name} (${countryData.phonecode?.startsWith('+') ? countryData.phonecode : `+${countryData.phonecode}`})`;

      setValue('settings.operational_hours.regional.country_code', {
        label: countryLabel,
        value: countryData.isoCode,
        name: countryData.name || '',
      });
      setValue(
        'settings.operational_hours.regional.country',
        {
          label: countryData.name,
          value: countryData.name,
          name: countryData.name || '',
        },
        { shouldValidate: true },
      );
    }
    /* The company default arrives after the first render, so the seed is part
       of the dependency list; a country already in the form is left alone by
       the check at the top, whoever put it there. */
  }, [parsedNumber, seededCountry]);
  const onCountryChange = (value: ISELECTVALUE | null) => {
    const index = countriesData?.findIndex((item: any) => item?.isoCode === value?.value);

    setValue('settings.operational_hours.regional.country', value, {
      shouldValidate: true,
    });

    const countryData = countriesData[index];
    const countryLabel = `${countryData.name} (${countryData.phonecode?.startsWith('+') ? countryData.phonecode : `+${countryData.phonecode}`})`;
    setValue(
      'settings.operational_hours.regional.country_code',
      { label: countryLabel, value: countryData.isoCode, name: countryData.name || '' },
      {
        shouldValidate: true,
      },
    );
    setValue('settings.operational_hours.regional.timezone', {
      label: 'Select',
      value: '',
    });
  };
  useEffect(() => {
    const selectedCountry = watchRegionalSettings?.country_code?.value;
    if (selectedCountry) {
      const country = countriesData.find((item) => item?.isoCode === selectedCountry);
      setTimezonesList(country?.timezones || []);
    } else {
      setTimezonesList([]);
    }
  }, [watchRegionalSettings?.country_code?.value]);

  /* Which zone the campaign gets once a country is chosen. It used to be the
     first in the country's list - alphabetical, so America/Adak for the
     United States - and it ran on every edit, replacing whatever was saved.
     The rule now lives in src/lib/campaign-timezone.ts: a saved zone that
     belongs to the country is kept; else the browser's zone if it is in the
     list; else the country's most common zone; never first-in-list. */
  useEffect(() => {
    if (!timezonesList?.length) return;
    const names: string[] = timezonesList.map((zone: any) => String(zone?.zoneName || ''));
    if (isZoneKept(selectedTimezone, names)) return;
    const chosen = chooseCampaignTimezone({
      saved: selectedTimezone,
      browserZone: readBrowserZone(),
      countryIso: watchRegionalSettings?.country_code?.value,
      zones: names,
    });
    if (!chosen) return;
    setValue(
      'settings.operational_hours.regional.timezone',
      { label: chosen, value: chosen },
      { shouldValidate: true },
    );
  }, [timezonesList, selectedTimezone, watchRegionalSettings?.country_code?.value, setValue]);

  // const today = new Date().toISOString().split('T')[0];
  const _start_date = watch('startDate');
  const _end_date = watch('endDate');
  const _holidays = watch('settings.operational_hours.holidays');

  const watchBusinessHour = watch('settings.operational_hours');
  const selectedDays = watch('settings.operational_hours.value');

  const startDate = watch('startDate') ? moment(watch('startDate')) : null;
  const endDate = watch('endDate') ? moment(watch('endDate')) : null;
  /* Both numbers: the calendar days in the window and the days the hours
     grid lets the campaign call on. The chip used to show only the second,
     labelled "Days", so a one-month window read "22 Days". */
  const windowChip = describeWindow(_start_date, _end_date, selectedDays);

  /* The grid against the CALLED country's rule. The dialer only calls a lead
     inside that country's window, in the lead's own time, whatever this grid
     says; so a day switched on that the rule skips, or hours that run past
     its limit, are said here as soon as the switch is flipped. Nothing is
     blocked and no day is disabled - the person may still want Saturday for
     the other countries in the lead list. Same country rule and query key as
     the Calling rules and Review steps, so the three share one fetch. */
  const complianceCountry = effectiveCampaignCountry(
    watch('country'),
    watchRegionalSettings?.country_code,
  );
  const { data: callingRules } = useQuery({
    queryKey: ['campaign-calling-rules', complianceCountry.iso2],
    queryFn: async () => {
      const response: any = await getCallingRules(complianceCountry.iso2);
      return response?.data?.data?.result || null;
    },
    staleTime: 60 * 60 * 1000,
  });
  /* Not memoised on purpose: the form mutates the day objects in place when a
     time is typed, so a memo keyed on the grid object would go stale. Seven
     rows, nothing to save. */
  const complianceWarnings = hoursCompliance(
    callingRules,
    selectedDays,
    getCountryName(complianceCountry.iso2),
  );
  const complianceWarnLines = complianceWarnings.filter((w) => w.level === 'warn');
  const complianceInfoLines = complianceWarnings.filter((w) => w.level === 'info');

  /* The two country questions are independent, and nothing compared them: on
     11 Sep a campaign dialling +91 leads kept its hours in New York, so this
     grid described a working day nobody it called was awake for. A warning,
     never a block - a team in one place calling customers in another is the
     ordinary case. */
  const calledCountryZones = useMemo(
    () =>
      ((countriesData.find((item: any) => item?.isoCode === complianceCountry.iso2) as any)
        ?.timezones || [])
        .map((zone: any) => String(zone?.zoneName || ''))
        .filter(Boolean),
    [complianceCountry.iso2],
  );
  const zoneMismatch = zoneCountryMismatch({
    timezone: selectedTimezone,
    countryName: getCountryName(complianceCountry.iso2),
    countryZones: calledCountryZones,
  });

  const isDayWithinRange = (day: string) => {
    if (!startDate || !endDate) return true;
    const dayIndex = moment().day(day).day();

    const checkDay = (current: moment.Moment): boolean =>
      current.isAfter(endDate, 'day')
        ? false
        : current.day() === dayIndex || checkDay(current.clone().add(1, 'day'));

    return checkDay(startDate.clone());
  };

  const handleChangeScheduleOption = (checked: boolean, day: string) => {
    const currentScheduleOptions = watchBusinessHour?.value || {};
    const updatedScheduleOptions = {
      ...currentScheduleOptions,
      [day]: {
        ...currentScheduleOptions[day],
        open: checked,
        start: '10:00',
        end: '23:00',
      },
    };
    setValue('settings.operational_hours.value', updatedScheduleOptions);
  };

  return (
    <div className="mcm-cw-body mcm-cw-body--hours flex max-h-[calc(100vh_-_22.5rem)] w-full flex-col gap-4 overflow-auto pr-1 md:flex-row">
      <div className="mcm-cw-card mcm-cw-hours-main flex h-full w-full flex-col gap-4 xl:w-[70%]">
        <div className="mcm-cw-field-row flex flex-col gap-2 md:flex-row md:items-center">
          <CustomSelect
            label={'Country'}
            isDisabled={campaignStatus == 'PROCESSING'}
            placeholder="Select Country"
            options={countriesData.map((country: { name: string; isoCode: string }) => ({
              label: country?.name,
              value: country?.isoCode,
            }))}
            handleChange={(e: ISELECTVALUE | null) => {
              onCountryChange(e);
            }}
            value={watch('settings.operational_hours.regional.country')}
            error={(errors.settings as any)?.operational_hours?.regional?.country?.value?.message}
          />
          <CustomSelect
            label={'Timezone'}
            isDisabled={campaignStatus == 'PROCESSING'}
            placeholder="Select Timezone"
            options={timezonesList.map((timezone: { zoneName: string }) => ({
              label: timezone?.zoneName,
              value: timezone?.zoneName,
            }))}
            handleChange={(e: ISELECTVALUE | null) => {
              setValue('settings.operational_hours.regional.timezone', e || {}, {
                shouldValidate: true,
              });
            }}
            value={watch('settings.operational_hours.regional.timezone')}
            error={(errors.settings as any)?.operational_hours?.regional?.timezone?.value?.message}
          />
        </div>
        <div className="mcm-cw-field-row flex w-full flex-col gap-2 md:flex-row">
          <div className="flex flex-col gap-1.5 w-full">
            <Input
              disabled={campaignStatus === 'PROCESSING'}
              label="Start Date"
              placeholder="Enter start date"
              type="date"
              /* A one-day campaign is a real thing - a single Saturday push -
                 and the server stores the window as midnight to midnight in
                 the campaign's zone, so start == end is valid. It used to be
                 refused with "Start date must be before end date". */
              {...register('startDate', {
                required: 'Start date is required',
                validate: (value) =>
                  !_end_date ||
                  moment(value).isSameOrBefore(moment(_end_date), 'day') ||
                  'Start date must be on or before the end date',
              })}
              error={errors?.startDate?.message}
              min={today}
              max={_end_date ? moment(_end_date).format('YYYY-MM-DD') : undefined}
            />
          </div>

          <div className="flex items-end gap-1.5 w-full">
            <Input
              label="End Date"
              disabled={campaignStatus === 'PROCESSING'}
              placeholder="Enter end date"
              type="date"
              {...register('endDate', {
                required: 'End date is required',
                validate: (value) =>
                  !_start_date ||
                  moment(value).isSameOrAfter(moment(_start_date), 'day') ||
                  'End date must be on or after the start date',
              })}
              error={errors?.endDate?.message}
              min={_start_date ? moment(_start_date).format('YYYY-MM-DD') : today}
            />

            <span
              className="mcm-cw-chip bg-gray-100 rounded-lg text-gray-700 text-sm font-medium px-3 py-2 inline-flex items-center justify-center min-w-[140px] max-h-[40px] min-h-[40px] whitespace-nowrap"
              title="Calendar days in the window, and how many of them the hours below allow calling on"
            >
              {windowChip}
            </span>
          </div>
        </div>
        {/* The dates are days in the campaign's zone, which is not always the
            person's own: said here, with that zone's today, so a date that
            looks like yesterday or tomorrow is not a surprise. */}
        {selectedTimezone ? (
          <p className="mcm-cw-field-note -mt-2 text-xs text-gray-500">
            Dates are in {selectedTimezone}, where today is {today}.
          </p>
        ) : null}
        {/* The hours below are the team's, and they are only half the answer.
            The owner set every day to 00:00-23:59 and was still told the
            campaign could not call, because the country being called has its
            own legal window and the dialer applies both. Said plainly here,
            once, before the grid. */}
        <p className="mcm-cw-note-box rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs leading-snug text-gray-600">
          A lead is dialled only when two windows are open: the hours your team
          works, below, in {selectedTimezone || 'the campaign’s timezone'}, and the calling
          hours {getCountryName(complianceCountry.iso2) || 'the country you are calling'} allows,
          measured in that lead&rsquo;s own local time. Opening every day here does not open the
          second one.
        </p>
        <div className="w-full">
          <div
            className={`mcm-cw-days flex flex-col gap-2 ${
              campaignStatus === 'PROCESSING' ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(
              (day, index) => {
                const currentDayData = watchBusinessHour?.value?.[day];
                if (!currentDayData) return null;

                const { open } = currentDayData;
                const disabledDay = !isDayWithinRange(day);
                return (
                  <div
                    key={`${day}-${index}`}
                    className="mcm-cw-day flex flex-col gap-4 xl:flex-row xl:items-center"
                  >
                    <div className="inline-flex w-full md:w-auto">
                      <div className="mcm-cw-day-pill bg-primary/20 rounded-xl py-3 px-4 flex gap-4 min-w-40 justify-between w-full">
                        <div className="flex gap-2">
                          <Label className={`capitalize ${disabledDay ? 'text-gray-400' : ''}`}>
                            {day}
                          </Label>
                        </div>
                        <Switch
                          onCheckedChange={(checked) => {
                            if (disabledDay) return;
                            handleChangeScheduleOption(checked, day);
                          }}
                          checked={open}
                          disabled={disabledDay}
                        />
                      </div>
                    </div>
                    <div className="mcm-cw-day-times flex w-full flex-col gap-4 md:flex-row">
                      <Input
                        disabled={disabledDay || !open}
                        placeholder="Enter start"
                        type="time"
                        {...register(`settings.operational_hours.value.${day}.start`)}
                      />

                      <Input
                        disabled={disabledDay || !open}
                        placeholder="Enter end"
                        type="time"
                        {...register(`settings.operational_hours.value.${day}.end`)}
                      />
                      {(errors?.settings as any)?.operational_hours?.value?.[day]?.end?.message && (
                        <ErrorTooltip
                          text={
                            (errors?.settings as any)?.operational_hours?.value?.[day]?.end?.message
                          }
                        />
                      )}

                      <div className="mcm-cw-day-full flex gap-2 items-center w-full">
                        <Checkbox
                          disabled={disabledDay || !open}
                          checked={watch(`settings.operational_hours.value.${day}.is_checked`)}
                          onCheckedChange={(checked: boolean) => {
                            setValue(`settings.operational_hours.value.${day}.is_checked`, checked);
                            if (checked) {
                              setValue(`settings.operational_hours.value.${day}.start`, '00:00');
                              setValue(`settings.operational_hours.value.${day}.end`, '23:59');
                            } else {
                              setValue(`settings.operational_hours.value.${day}.start`, '10:00');
                              setValue(`settings.operational_hours.value.${day}.end`, '23:00');
                            }
                          }}
                          id={`check-${index}`}
                        />
                        <Label htmlFor={`check-${index}`} className="cursor-pointer">
                          Full day
                        </Label>
                      </div>
                    </div>
                  </div>
                );
              },
            )}
          </div>
        </div>
        {/* What the dialer will do differently from the grid above, for the
            country being called. Amber for a day it will skip or an hour it
            will cut; grey for a weekend day it will call, with the country's
            note. Saving is never blocked by either. */}
        {zoneMismatch ? (
          <div
            className="mcm-cw-alert rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-700"
            role="status"
            data-testid="hours-zone-country-warn"
          >
            {zoneMismatch.text}
          </div>
        ) : null}
        {complianceWarnLines.length ? (
          <div
            className="mcm-cw-alert flex flex-col gap-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-700"
            role="status"
            data-testid="hours-compliance-warn"
          >
            {complianceWarnLines.map((line) => (
              <p key={`${line.day}-${line.text}`}>{line.text}</p>
            ))}
          </div>
        ) : null}
        {complianceInfoLines.length ? (
          <div
            className="mcm-cw-note-box flex flex-col gap-1 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs leading-snug text-gray-600"
            data-testid="hours-compliance-info"
          >
            {complianceInfoLines.map((line) => (
              <p key={`${line.day}-${line.text}`}>{line.text}</p>
            ))}
          </div>
        ) : null}
        <div className="mcm-cw-holidays p-3 rounded-lg gap-3 flex flex-col px-0">
          <div className="flex flex-col items-start gap-3">
            <div className="flex w-full flex-col gap-1.5 md:w-2/4">
              <Label>Select Holidays</Label>
              <div className="w-full flex flex-col">
                <Input
                  type="date"
                  disabled={isLockedWhileRunning}
                  onChange={(e) => {
                    const _val = e.target.value;
                    const _selectedVal = moment(_val).format('YYYY-MM-DD');
                    e.target.value = '';
                    return setValue(
                      'settings.operational_hours.holidays',
                      _holidays.includes(_selectedVal)
                        ? _holidays.filter((_value: any) => _selectedVal !== _value)
                        : [..._holidays, _selectedVal],
                    );
                  }}
                />
              </div>
            </div>
            {_holidays && _holidays?.length ? (
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-sm">Holidays:</span>
                <div className="flex flex-wrap gap-2">
                  {_holidays?.map((day: any) => (
                    <div
                      key={day}
                      className="mcm-cw-holiday flex items-center gap-1.5 min-h-10 border border-gray-300 border-dashed px-3 py-2 rounded-md bg-gray-50 relative"
                    >
                      <Label>{moment(day)?.format('MMM DD, YYYY')}</Label>
                      <span className="text-sm text-gray-600">{moment(day).format('ddd')}</span>

                      <button
                        type="button"
                        onClick={() =>
                          setValue(
                            'settings.operational_hours.holidays',
                            _holidays?.filter((_value: any) => _value !== day),
                          )
                        }
                        className="mcm-cw-holiday-remove absolute -top-1 -right-1 p-0.5 rounded-full bg-red-500 text-white hover:bg-red-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* What the person who answers actually hears.
            These three slots (settings.media.welcome / hold /
            no_agent_available) have always been saved and read back by
            campaign-mappers.ts, and the dialer and the switch already look for
            them - but no wizard tab mounted the control, so every outbound
            campaign shipped with them empty and the switch fell through to its
            own stock prompts. On 13 Sep a live test played "to wait, stay on
            the line", then "please return our call at" with the caller ID read
            out digit by digit. An inbound campaign keeps its welcome and hold
            on the Inbound & callbacks step, which is where they have always
            been. */}
        {isOutboundCampaign ? (
          <section className="mcm-cw-greetings flex flex-col gap-2">
            <div className="mcm-cw-card-head">
              <p className="mcm-cw-card-title text-sm font-medium text-gray-900">What callers hear</p>
              <p className="mcm-cw-card-help text-xs text-gray-500">
                Played to the person who answers this campaign's calls. Leave a slot off and the
                phone system uses its own stock recording.
              </p>
            </div>
            <CampaignGreetings customClass="h-auto" />
          </section>
        ) : null}
      </div>

      <div className="mcm-cw-card mcm-cw-side w-full rounded-xl border border-gray-200 bg-gray-50 xl:w-[30%] h-full">
        {isLockedWhileRunning ? (
          <div className="mcm-cw-side-lock border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Pause the campaign to change recording, monitoring or transcription.
          </div>
        ) : null}
        <div
          className={`mcm-cw-side-row flex justify-between p-3 cursor-pointer ${isAutomaticRecordingEnabled ? 'items-start' : 'items-center'}`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-4">
              <div className="flex gap-2">
                <Label>Call Recording</Label>
                <Switch
                  disabled={isLockedWhileRunning || recordingByPolicy.forced}
                  aria-label={recordingByPolicy.forced ? recordingByPolicy.label : 'Call Recording'}
                  title={recordingByPolicy.forced ? recordingByPolicy.detail : undefined}
                  onCheckedChange={(checked) => {
                    setValue(
                      'settings.recording.automatic',
                      {
                        enabled: checked,
                        value: 'all',
                        label: 'All',
                        recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
                      },
                      { shouldDirty: true, shouldValidate: true },
                    );
                  }}
                  /* Shown on when the company records these calls anyway; the
                     campaign's own saved choice is left as it is. */
                  checked={Boolean(isAutomaticRecordingEnabled) || recordingByPolicy.forced}
                />
              </div>
            </div>
            {recordingByPolicy.label ? (
              <div
                className={`mcm-cw-rec-policy rounded-md border px-2 py-1.5 text-xs ${recordingByPolicy.forced ? 'border-blue-200 bg-blue-50 text-blue-900' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
                role="note"
                data-testid="campaign-recording-policy"
              >
                <b className="font-semibold">{recordingByPolicy.label}</b>
                <span className="block">{recordingByPolicy.detail}</span>
              </div>
            ) : null}
            {recordingByPolicy.forced ? null : (
              <p className="mcm-cw-side-help text-gray-900 text-sm">
                Turn on this feature to automatically record this campaign call. The recording will be
                accessible in your campaign call logs.{' '}
              </p>
            )}
          </div>
        </div>

        <div className="mcm-cw-side-divider border-t border-gray-200" />
        <div
          className={`mcm-cw-side-row flex justify-between p-3 cursor-pointer ${isAiCallMonitoringEnabled ? 'items-start' : 'items-center'}`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Label>Call Monitoring</Label>
                <ComingSoonChip />
                <Switch
                  disabled={isLockedWhileRunning}
                  onCheckedChange={(checked) => {
                    setValue(
                      'settings.ai_call_monitoring',
                      {
                        enabled: checked,
                      },
                      { shouldDirty: true, shouldValidate: true },
                    );
                    if (checked) {
                      setValue(
                        'settings.transcription',
                        {
                          enabled: true,
                        },
                        { shouldDirty: true, shouldValidate: true },
                      );
                    }
                  }}
                  checked={isAiCallMonitoringEnabled}
                />
              </div>
            </div>
            {/* The old sentence promised the monitoring would be "accessible
                in your campaign call logs". Checked on the server 13 Sep 2026:
                nothing reads this flag - no monitoring or recap is produced
                from it. The preference is saved; say only that. */}
            <p className="mcm-cw-side-help text-gray-900 text-sm">
              Saved with the campaign, ready for automatic monitoring. Nothing is monitored from
              this switch yet. Supervisors can still listen in live from Monitoring.
            </p>
          </div>
        </div>

        <div className="mcm-cw-side-divider border-t border-gray-200" />
        <div
          className={`mcm-cw-side-row flex justify-between p-3 cursor-pointer ${isTranscriptionEnabled ? 'items-start' : 'items-center'}`}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Label>Transcription</Label>
                <Switch
                  disabled={isLockedWhileRunning}
                  onCheckedChange={(checked) => {
                    setValue(
                      'settings.transcription',
                      {
                        enabled: checked,
                      },
                      { shouldDirty: true, shouldValidate: true },
                    );
                    if (!checked) {
                      setValue(
                        'settings.ai_call_monitoring',
                        {
                          enabled: false,
                        },
                        { shouldDirty: true, shouldValidate: true },
                      );
                    }
                  }}
                  checked={isTranscriptionEnabled}
                />
              </div>
            </div>
            {/* What this actually does today (checked on the server 13 Sep
                2026): it starts the LIVE transcript in the agent's own app,
                OR-ed with that person's own setting, so the campaign switch
                can turn it on but never off. No stored transcript is produced
                from it - the post-call transcription policy reads company and
                personal settings only. */}
            <p className="mcm-cw-side-help text-gray-900 text-sm">
              Starts the live transcript in the agent's app for this campaign's calls. A person who
              has transcription on for themselves keeps it either way. No stored transcript is
              produced from this switch.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsAndPermission;
