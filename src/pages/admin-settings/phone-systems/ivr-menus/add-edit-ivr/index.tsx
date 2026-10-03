import { FC, useEffect, useMemo, useState } from 'react';
import { joinMenuTarget, splitMenuTarget } from '@/lib/menu-target';
import { useNavigate } from 'react-router-dom';
import { IVR_PATH, IVR_DEFAULT_TAB, ivrSlugFromTab, ivrTabFromSlug } from '../ivr-tabs';
import { Button } from '@/components/ui/button';
import { FormProvider, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';

import {
  INITIAL_IVR_MENU_VLAUES,
  IVR_ERROR_TYPES_MESSAGES,
  IVR_RETRY_DEFAULTS,
  IVR_TAB_CONSTANT,
} from '../constants';
import IvrBasicInfo from './basic-info';
import { upsertIVRSchemaValidation } from '../schema';
import IvrKeyPresses from './key-presses';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ivrList, upsertIVR } from '@/services/api';
import { checkIvrMenu, hasBlockingIvrFinding } from '@/lib/ivr-menu-checks';
import { getHolidaysFormVal, getHolidaysPayload, getObjectLength, handleAlert } from '@/lib/utils';
import { CUSTOM_HOURS_SCHEDULE_OPTIONS } from '@/pages/admin-settings/numbers/set-number-forwarding/constants';
import CommonSettingPermission from '@/components/common-settings';
import Media from './media';
import { Tabs } from '@radix-ui/react-tabs';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ERROR_TYPES } from '@/pages/admin-settings/constants';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { useUser } from '@/hooks/use-user';
import { RequiredFieldsProvider } from '@/components/ui/required-fields';
interface AddEditIvrProps {
  drawerState: boolean;
  setDrawerState: (state: boolean) => void;
  initialData?: Record<string, unknown> | null;
  /** The tab from the URL. Absent while creating, where the wizard gates forward steps. */
  tabSlug?: string;
}

/** Inputs give us strings; fall back to the historical default if unusable. */
const toRetryNumber = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
};

const TABS_ORDER = [
  IVR_TAB_CONSTANT.BASIC_INFORMATION,
  IVR_TAB_CONSTANT.SETTING_PERMISSIONS,
  IVR_TAB_CONSTANT.GREETING_NOTIFICATION,
  IVR_TAB_CONSTANT.KEY_PRESSES,
];

const STEP_COMPONENTS: Record<string, FC<any>> = {
  [IVR_TAB_CONSTANT.BASIC_INFORMATION]: IvrBasicInfo,
  [IVR_TAB_CONSTANT.SETTING_PERMISSIONS]: CommonSettingPermission,
  [IVR_TAB_CONSTANT.GREETING_NOTIFICATION]: Media,
  [IVR_TAB_CONSTANT.KEY_PRESSES]: IvrKeyPresses,
};

const AddEditIvrMenu: FC<AddEditIvrProps> = ({ setDrawerState, initialData = null, tabSlug }) => {
  const navigate = useNavigate();
  const isEditMode = Boolean(initialData?.uuid);

  /* Editing reads the tab from the URL so it can be linked and reloaded.
     Creating keeps it in state: the create flow refuses to move forward until
     the current tab validates, and a URL would be an open door past that. */
  const [wizardStep, setWizardStep] = useState<string>(IVR_TAB_CONSTANT.BASIC_INFORMATION);
  const stepFromUrl = ivrTabFromSlug(tabSlug);
  const currentStep = isEditMode ? stepFromUrl || IVR_TAB_CONSTANT.BASIC_INFORMATION : wizardStep;

  const setCurrentStep = (nextStep: string) => {
    if (!isEditMode) {
      setWizardStep(nextStep);
      return;
    }
    navigate(`${IVR_PATH}/${initialData?.uuid}/${ivrSlugFromTab(nextStep)}`, { replace: true });
  };

  /* An unrecognised tab is corrected in the address bar rather than quietly
     showing the first tab, so the URL never claims to be somewhere it is not. */
  useEffect(() => {
    if (isEditMode && tabSlug && !stepFromUrl) {
      navigate(`${IVR_PATH}/${initialData?.uuid}/${IVR_DEFAULT_TAB.slug}`, { replace: true });
    }
  }, [isEditMode, tabSlug, stepFromUrl, initialData?.uuid, navigate]);
  const [validationContext, setValidationContext] = useState<any>(null);
  const queryClient: any = useQueryClient();
  const form = useForm<any>({
    mode: 'onChange',
    defaultValues: INITIAL_IVR_MENU_VLAUES,
    resolver: yupResolver(upsertIVRSchemaValidation[currentStep] as yup.AnyObjectSchema),
    context: { validationContext },
  });
  const { user } = useUser();

  /* Set when the admin asks to go back to the previous version. It loads those
     settings into the form so they can be looked at before anything is saved -
     a restore that wrote straight to the record would be one wrong click away
     from replacing a menu that was actually fine. Saving is still the explicit
     step it always was. */
  const [restoreRequested, setRestoreRequested] = useState(false);
  const {
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = form;

  /* The same menu checks the Key Presses step shows as advice, run here too so
     an error-level finding (a key pointing at a deleted target, a loop, a
     duplicate digit) blocks Submit instead of only being coloured red. The
     query key matches useIvrMenuChecks, so the menu list is fetched once. */
  const ivrActionsWatch = watch('ivrActions');
  const { data: menusForChecks } = useQuery({
    queryKey: ['ivrMenusForChecks'],
    queryFn: () => ivrList({ page: 1, limit: 500 } as any),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const hasBlockingIvr = useMemo(() => {
    const rows =
      (menusForChecks as any)?.data?.data?.result?.rows ??
      (menusForChecks as any)?.data?.data?.rows ??
      [];
    const findings = checkIvrMenu({
      menu: {
        uuid: initialData?.uuid as string | undefined,
        name: initialData?.name as string | undefined,
        ivrActions: ivrActionsWatch,
      },
      allMenus: Array.isArray(rows) && rows.length ? rows : undefined,
    });
    return hasBlockingIvrFinding(findings);
  }, [menusForChecks, ivrActionsWatch, initialData]);

  /** Going backward is always allowed. */

  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(currentStep);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setCurrentStep(nextTab);
      return;
    }
    const values = form.getValues();

    for (let i = currentIndex; i < nextIndex; i++) {
      const tabKey = TABS_ORDER[i];
      const schema = upsertIVRSchemaValidation[tabKey];

      try {
        await schema.validate(values, {
          abortEarly: false,
          context: { activeTab: tabKey, validationContext },
        });
      } catch (err: any) {
        if (err?.inner) {
          err.inner.forEach((validationError: any) => {
            if (validationError.path) {
              form.setError(validationError.path as any, {
                type: 'manual',
                message: validationError.message,
              });
            }
          });
        }

        return;
      }
    }

    setCurrentStep(nextTab);
  };

  const handleNext = async () => {
    const currentIndex = TABS_ORDER.indexOf(currentStep);
    const isValid = await trigger();

    if (isValid && currentIndex < TABS_ORDER.length - 1) {
      setCurrentStep(TABS_ORDER[currentIndex + 1]);
    }
  };

  const handlePrev = () => {
    const currentIndex = TABS_ORDER.indexOf(currentStep);
    if (currentIndex > 0) {
      setCurrentStep(TABS_ORDER[currentIndex - 1]);
    }
  };

  const ActiveStep = STEP_COMPONENTS[currentStep];

  const { mutate: mutateUpsertIVR, isPending: isPendingUpsertIVR } = useMutation({
    mutationFn: upsertIVR,
    onSuccess: (data) => {
      /* The list is cached under 'fetchIvrList' (TableManager fetcherKey), not
         'ivrList' — the old key matched nothing, so the list never refreshed. */
      queryClient.invalidateQueries({ queryKey: ['fetchIvrList'] });
      handleAlert({ text: data?.data?.message || 'IVR saved successfully!', type: 'success' });
      setDrawerState(false);
    },
  });

  const onSubmit = () => {
    if (hasBlockingIvr) {
      handleAlert({
        text: 'A key press points at something that no longer exists, or the menu loops. Fix the highlighted key presses before saving.',
        type: 'error',
      });
      return;
    }
    const {
      extension = '',
      name = '',
      description = '',
      language,
      site,
      ivrActions = [],
      settings: {
        operational_hours,
        recording = '',
        display_number,
        transcription = false,
        ai_call_monitoring = false,
      } = {},
      generic,
      greetings,
      max_failures,
      max_timeouts,
      timeout,
    }: any = watch();

    const nextSettings: any = {
      operational_hours: {
        type: operational_hours?.type,
        value: operational_hours?.value || CUSTOM_HOURS_SCHEDULE_OPTIONS,
        holidays: operational_hours?.holidays?.length
          ? getHolidaysPayload(operational_hours.holidays)
          : [],
        regional: {
          timezone: operational_hours?.regional?.timezone,
          time_format: operational_hours?.regional?.time_format,
          country_code: operational_hours?.regional?.country_code,
          country: operational_hours?.regional?.country,
        },
        closed_hour_action: {
          type: operational_hours?.closed_hour_action?.type?.value,
          value: operational_hours?.closed_hour_action?.value?.value,
          enabled: operational_hours?.closed_hour_action?.enabled,
          personal: operational_hours?.closed_hour_action?.personal,
          type_label: operational_hours?.closed_hour_action?.type?.label,
          value_label: operational_hours?.closed_hour_action?.value?.label,
        },
      },
      recording,
      display_number: {
        incoming: display_number?.incoming,
        masking: {
          type: display_number?.masking?.type?.value || '',
          label: display_number?.masking?.type?.label || '',
          value: display_number?.masking?.value || '',
        },
      },
      transcription: transcription,
      ai_call_monitoring: ai_call_monitoring,
      media: {
        welcome: getGreetingConfig('welcome', greetings),
        menu: getGreetingConfig('menu', greetings),
        invalid: getGreetingConfig('invalid', greetings),
      },
    };

    /* An IVR menu is live the moment it is saved. There is no draft and no publish
       step, so a wrong turn taken at midday is answering real callers straight
       away, with nothing to fall back to.

       Two things happen here. Anything the stored menu already had that this
       builder does not rebuild is carried through - the builder writes every field
       out by hand, so a key the backend starts storing would otherwise be dropped
       the next time anybody pressed Save. And the settings as they were before
       this save are kept under `previous_version`, with who changed them and when,
       so the edit screen can offer to put them back.

       One step of history, not a full trail. It turns "the main menu is broken and
       nobody remembers what it said" into one click. The snapshot never nests -
       the previous version's own snapshot is dropped - so the record cannot grow
       without limit. */
    let storedSettings: any = {};
    try {
      storedSettings =
        typeof initialData?.settings === 'string'
          ? JSON.parse(initialData.settings as string)
          : (initialData?.settings as any) || {};
    } catch {
      storedSettings = {};
    }

    Object.keys(storedSettings).forEach((key) => {
      if (key !== 'previous_version' && !(key in nextSettings)) {
        nextSettings[key] = storedSettings[key];
      }
    });

    if (isEditMode && Object.keys(storedSettings).length) {
      const settingsBeforeThisSave = { ...storedSettings };
      delete settingsBeforeThisSave.previous_version;
      nextSettings.previous_version = {
        settings: settingsBeforeThisSave,
        changed_at: new Date().toISOString(),
        changed_by:
          [user?.user_info?.first_name, user?.user_info?.last_name].filter(Boolean).join(' ') ||
          user?.user_info?.email ||
          '',
      };
    }

    const payload: any = {
      extension,
      name,
      description,
      language: language?.value,
      site: JSON.stringify(site),
      settings: JSON.stringify(nextSettings),
      ivr_option: ivrActions?.map((item: any) => {
        /* A queue key may also say what the caller needs; the skill rides
           inside the value, see src/lib/menu-target.ts. */
        const skill = item?.forwardType?.value === 'QUEUE' ? item?.skill?.value || '' : '';
        return {
          key: item?.key?.value,
          type: item?.forwardType?.value,
          value: joinMenuTarget(item?.forwardValue?.value, skill),
          label: item?.forwardValue?.label,
          ...(skill ? { skill, skill_label: item?.skill?.label || '' } : {}),
          /* Only an announcement key can bring the caller back, and the flag is
             written only when it is on, so every key saved before this existed
             keeps playing the recording and ending the call. */
          ...(item?.forwardType?.value === 'MESSAGE' && item?.returnToMenu
            ? { return_to_menu: true }
            : {}),
        };
      }),

      generic_keys: JSON.stringify({
        enabled: generic?.enabled,
        keyboard_shortcuts: generic?.keyboard_shortcuts,
        press_hash: generic?.press_hash?.value,
        press_asterisk: generic?.press_asterisk?.value,
        timeout_action: {
          status: generic?.timeout_action?.status,
          type: generic?.timeout_action?.type?.value,
          value: generic?.timeout_action?.value?.value,
          label: generic?.timeout_action?.value?.label,
          name: generic?.timeout_action?.value?.name,
        },
        failure_action: {
          status: generic?.failure_action?.status,
          type: generic?.failure_action?.type?.value,
          value: generic?.failure_action?.value?.value,
          name: generic?.failure_action?.value?.name,
          label: generic?.failure_action?.value?.label,
        },
      }),
      max_failures: toRetryNumber(max_failures, IVR_RETRY_DEFAULTS.max_failures),
      max_timeouts: toRetryNumber(max_timeouts, IVR_RETRY_DEFAULTS.max_timeouts),
      /* `timeout_limit`, not `timeout`. The column is timeout_limit and the
         repository reads that name; `timeout` matches nothing, so the value was
         silently discarded on every save. Confirmed against the live dialplan
         generator, which reads timeout_limit. */
      timeout_limit: toRetryNumber(timeout, IVR_RETRY_DEFAULTS.timeout),
    };
    if (initialData?.uuid) payload['uuid'] = initialData.uuid;
    mutateUpsertIVR(payload);
  };

  const getGreetingConfig = (
    key: string,
    greetings: Record<
      string,
      {
        enabled?: boolean;
        value?: { label?: string; value?: string; uuid?: string; is_default?: boolean | number };
      }
    >,
  ) => ({
    enabled: greetings?.[key]?.enabled,
    label: greetings?.[key]?.value?.label,
    value: greetings?.[key]?.value?.value,
    /* Without these two, a stock recording plays fine right after picking it
       and says "Unable to load this recording." the moment the page reloads -
       the player only knows to fetch from the shared default path (not this
       menu's own folder, where a stock file does not exist) when it can see
       is_default or a recognised uuid. See greeting-select.tsx's own note. */
    uuid: greetings?.[key]?.value?.uuid,
    is_default: greetings?.[key]?.value?.is_default,
  });

  useEffect(() => {
    if (getObjectLength(user) && !initialData?.uuid) {
      const { user_info = {} } = user || {};
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('site', obj);
      setValue('settings.operational_hours.regional', user?.settings?.operational_hours?.regional);
    }
  }, [user, initialData]);

  useEffect(() => {
    if (!initialData?.uuid) return;
    const {
      extension = '',
      name = '',
      description,
      language = '',
      site = '{}',
      ivr_option = '[]',
      generic_keys = '{}',
      settings = '{}',
    }: any = initialData;
    let settingsData, siteData, ivrOptionsData, genericKeysData;
    try {
      settingsData = JSON.parse(settings);
      /* Restoring reads the stored snapshot instead of the current settings.
         Everything below then behaves exactly as it does on a normal open. */
      if (restoreRequested && settingsData?.previous_version?.settings) {
        settingsData = settingsData.previous_version.settings;
      }
      siteData = JSON.parse(site);
      ivrOptionsData = ivr_option;
      genericKeysData = JSON.parse(generic_keys);
    } catch (error: any) {
      console.error('INVALID JSON FORMAT: ', error?.message);
    }

    const {
      operational_hours = {},
      recording = '',
      display_number = {},
      media = {},
      transcription = false,
      ai_call_monitoring = false,
    } = settingsData || {};

    const ivrOptionValues = ivrOptionsData?.map((item: any) => ({
      key: { label: item?.key?.toString() || '', value: item?.key ?? '' },
      forwardType: { label: '', value: item?.type || '' },
      forwardValue: { label: item?.label, value: splitMenuTarget(item?.value).target },
      skill: splitMenuTarget(item?.value).skill
        ? { label: item?.skill_label || '', value: splitMenuTarget(item?.value).skill }
        : null,
      returnToMenu: item?.return_to_menu === true,
    }));

    const genericValues = {
      enabled: genericKeysData?.enabled || false,
      keyboard_shortcuts: genericKeysData?.keyboard_shortcuts || 'default',
      press_hash: {
        label: genericKeysData?.press_hash || 'Return to Previous Menu',
        value: genericKeysData?.press_hash || 'Return to Previous Menu',
      },
      press_asterisk: {
        label: genericKeysData?.press_asterisk || 'Repeat Menu Greeting',
        value: genericKeysData?.press_asterisk || 'Repeat Menu Greeting',
      },
      timeout_action: {
        status: genericKeysData?.timeout_action?.status || 'HANGUP',
        type: { label: '', value: genericKeysData?.timeout_action?.type || '' },
        value: {
          label: genericKeysData?.timeout_action?.label || '',
          value: genericKeysData?.timeout_action?.value || '',
        },
      },
      failure_action: {
        status: genericKeysData?.failure_action?.status || 'HANGUP',
        type: { label: '', value: genericKeysData?.failure_action?.type || '' },
        value: {
          label: genericKeysData?.failure_action?.label || '',
          value: genericKeysData?.failure_action?.value || '',
        },
      },
    };
    const settingsValues = {
      operational_hours: {
        type: operational_hours?.type || '24_hours',
        value: operational_hours?.value,
        holidays:
          operational_hours?.holidays && operational_hours?.holidays?.length
            ? getHolidaysFormVal(operational_hours?.holidays)
            : [],
        regional: operational_hours?.regional,
        closed_hour_action: {
          type: {
            label: operational_hours?.closed_hour_action?.type_label || '',
            value: operational_hours?.closed_hour_action?.type || '',
          },
          value: {
            label: operational_hours?.closed_hour_action?.value_label || '',
            value: operational_hours?.closed_hour_action?.value || '',
          },
          enabled: operational_hours?.closed_hour_action?.enabled,
          personal: operational_hours?.closed_hour_action?.personal,
        },
      },
      recording: recording,
      display_number: {
        incoming: display_number?.incoming,
        masking: {
          type: {
            label: display_number?.masking?.label,
            value: display_number?.masking?.type || 'N',
          },
          value: display_number?.masking?.value || '',
        },
      },
      transcription: transcription,
      ai_call_monitoring: ai_call_monitoring,
    };

    setValue('extension', extension);
    setValue('name', name);
    setValue('description', description ?? '');
    setValue('language', { label: '', value: language });
    setValue('site', siteData);
    setValue('settings', settingsValues);

    setValue('ivrActions', ivrOptionValues);
    setValue('generic', genericValues);

    // These live at the top level of the IVR row. `timeout_limit` is the column
    // name; some responses expose it as `timeout`, so accept either.
    const initial: any = initialData;
    setValue('max_failures', toRetryNumber(initial?.max_failures, IVR_RETRY_DEFAULTS.max_failures));
    setValue('max_timeouts', toRetryNumber(initial?.max_timeouts, IVR_RETRY_DEFAULTS.max_timeouts));
    setValue(
      'timeout',
      toRetryNumber(initial?.timeout ?? initial?.timeout_limit, IVR_RETRY_DEFAULTS.timeout),
    );

    setValue('greetings', {
      welcome: {
        enabled: media?.welcome?.enabled || false,
        value: {
          label: media?.welcome?.label || 'Select',
          value: media?.welcome?.value || '',
          uuid: media?.welcome?.uuid,
          is_default: media?.welcome?.is_default,
        },
      },
      menu: {
        enabled: true,
        value: {
          label: media?.menu?.label || 'Select',
          value: media?.menu?.value || '',
          uuid: media?.menu?.uuid,
          is_default: media?.menu?.is_default,
        },
      },
      invalid: {
        enabled: media?.invalid?.enabled || false,
        value: {
          label: media?.invalid?.label || 'Select',
          value: media?.invalid?.value || '',
          uuid: media?.invalid?.uuid,
          is_default: media?.invalid?.is_default,
        },
      },
    });
  }, [initialData, restoreRequested]);

  useEffect(() => {
    setValidationContext({ currentStep, fields: watch() });
  }, [currentStep, JSON.stringify(watch())]);

  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex h-full min-h-0 flex-col gap-3 pt-2 sm:pt-3"
      >
        <RequiredFieldsProvider schema={upsertIVRSchemaValidation[currentStep]}>
          {/* Stepper */}
          {/* <Stepper steps={stepperSteps} currentStep={currentStep} /> */}
          <Tabs value={currentStep} onValueChange={handleTabChange} className="flex w-full">
            <div className="w-full overflow-x-auto overflow-y-hidden border-b border-gray-200">
              <TabsList className="flex min-h-11 w-max min-w-full rounded-none bg-transparent p-0 text-center text-sm font-semibold">
                {Object.entries(IVR_TAB_CONSTANT).map(([key, value]) => (
                  <TabsTrigger
                    className="relative flex h-full shrink-0 cursor-pointer gap-1 rounded-none border-b-2 bg-transparent px-4 py-3 font-semibold whitespace-nowrap text-gray-700 data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-2xs sm:px-6"
                    key={key}
                    value={value}
                  >
                    {value}{' '}
                    {((errors as any)[ERROR_TYPES[value]] ||
                      (value === IVR_TAB_CONSTANT.KEY_PRESSES && hasBlockingIvr)) && (
                      <div className="flex justify-end">
                        <ErrorTooltip text={IVR_ERROR_TYPES_MESSAGES[value]} />
                      </div>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>

          <div className="flex h-full min-h-0 w-full flex-col justify-between gap-3">
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {/* Active step’s content */}

              <ActiveStep
                initialData={initialData}
                isChooseTemplate={false}
                onRestorePrevious={() => setRestoreRequested(true)}
                restoreRequested={restoreRequested}
                // customClass="h-full min-h-0"
              />
            </div>
            {/* Footer buttons */}
            <div className="flex flex-nowrap items-center justify-between gap-2 border-t border-gray-200 pt-3 sm:justify-end sm:pt-4">
              <Button
                variant={'transparent'}
                type="button"
                onClick={() => setDrawerState(false)}
                className="min-w-0 flex-1 px-3 sm:flex-none"
              >
                Cancel
              </Button>
              <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
                <Button
                  variant={'outline'}
                  type="button"
                  onClick={handlePrev}
                  disabled={currentStep === TABS_ORDER[0]}
                  className="min-w-0 flex-1 px-3 sm:flex-none"
                >
                  Prev
                </Button>
                {currentStep !== IVR_TAB_CONSTANT.KEY_PRESSES && (
                  <Button
                    variant={'outline'}
                    type="button"
                    onClick={handleNext}
                    className="min-w-0 flex-1 px-3 sm:flex-none"
                  >
                    Next
                  </Button>
                )}
                {currentStep === IVR_TAB_CONSTANT.KEY_PRESSES && (
                  <Button
                    variant={'outline'}
                    type="submit"
                    disabled={isPendingUpsertIVR || hasBlockingIvr}
                    className="min-w-0 flex-1 px-3 sm:flex-none"
                  >
                    {isPendingUpsertIVR ? 'Submiting...' : 'Submit'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </RequiredFieldsProvider>
      </form>
    </FormProvider>
  );
};

export default AddEditIvrMenu;
