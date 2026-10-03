import { Button } from '@/components/ui/button';
import { yupResolver } from '@hookform/resolvers/yup';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import * as yup from 'yup';
import DepartmentInfo from './department-info';
import {
  generateRandomExtension,
  getHolidaysFormVal,
  getHolidaysPayload,
  getObjectLength,
  handleAlert,
  parseJSON,
} from '@/lib/utils';
import { useUser } from '@/hooks/use-user';
import AddMembers from './add-members';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createDeparment } from '@/services/api';
import RingStrategy from './ring-strategy';
import {
  DEPARTMENT_DEFAULT_TIMEOUT,
  DEPARTMENT_DEFAULT_TIMEOUT_SECONDS,
  ERROR_TYPES,
  getDepartmentTimeoutOption,
  MEMBER_RING_STRATEGY_OPTIONS,
  readDepartmentTimeoutOption,
} from '../../../constants';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { requiredExtension } from '@/schema/common';
import { COMMON_SETTINGS_SCHEMA } from '@/components/common-settings/schema';
import { SETTINGS } from '@/components/common-settings/constants';
import CommonSettingPermission from '@/components/common-settings';
import Media from './media';
import { DEPARTMENT_ERROR_TYPES_MESSAGES, DEPARTMENT_TAB_CONSTANT } from './consts';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { requiredString } from '@/lib/schema';
import { useGetIVR, useGetSite } from '@/hooks/common';
import OpenClosedRouting from '@/components/custom/open-closed-routing';
import { initialRoutingOptions, readRoutingOptions } from '@/lib/routing-options';
import { closedHoursControls, legacyActionFromRouting } from '@/lib/routing-capability';
import { useRoutingOptionsCapability } from '@/hooks/use-routing-capability';
import { dedupeMembers } from '@/lib/queue-members';
import {
  EMPTY_MAILBOX,
  departmentMailboxPayload,
  readDepartmentMailbox,
} from '@/lib/department-mailbox';
import { RequiredFieldsProvider } from '@/components/ui/required-fields';

const baseValueSchema = yup.object({
  label: yup.string(),
  value: yup.string(),
});

const conditionalMediaValue = yup.lazy((_, context) => {
  const { parent } = context as yup.ValidateOptions & { parent: { enabled: boolean } };

  if (parent?.enabled) {
    return yup.object({
      label: yup.string().required('Label is required'),
      value: yup.string().required('Value is required'),
    });
  }
  return baseValueSchema;
});

const validationSchema: Record<string, yup.AnyObjectSchema> = {
  [DEPARTMENT_TAB_CONSTANT.BASIC_INFORMATION]: yup.object().shape({
    name: requiredString('Name', 2, 50),
    extension: requiredExtension(),
    timeout: yup.object().shape({
      value: yup.string().required('Ring time is required'),
    }),
    site: yup.object().shape({
      value: yup.string().required('Location is required'),
    }),
    description: yup
      .string()
      .max(500, 'Description cannot be more than 500 characters')
      .optional()
      .nullable(),
    failover: yup
      .object()
      .shape({
        type: yup.object().shape({
          value: yup.string().required('Failover actions type is required'),
        }),
        value: yup.object().shape({
          value: yup.string().required('Failover actions value is required'),
        }),
      })
      .test('phone-length', 'Phone number must be at least 8 digits', function (obj) {
        const forwardType = obj?.type?.value;
        const forwardValue = obj?.value?.value;
        if (forwardType === 'PHONE' && forwardValue && forwardValue.replace(/\D/g, '').length < 8) {
          return this.createError({
            path: `${this.path}.value.value`,
            message: 'Phone number must be at least 8 digits',
          });
        }
        return true;
      }),
  }),

  [DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS]: COMMON_SETTINGS_SCHEMA,
  [DEPARTMENT_TAB_CONSTANT.ADD_MEMBER]: yup.object().shape({
    manager: yup.object({
      value: yup.string().trim().required('Manager is required'),
    }),
    members: yup
      .array()
      .of(
        yup.object({
          value: yup.string().trim().required('Person is required'),
        }),
      )
      .min(1, 'Add at least one person'),
  }),
  [DEPARTMENT_TAB_CONSTANT.RING_STRETEGY]: yup.object().shape({
    ring_strategy: yup.object().shape({
      value: yup.string().required('Ring Strategy is required'),
    }),
    /* Call waiting for members: on (default) rings a member even while they
       are on a call; off leaves busy members out of the ring. */
    call_waiting: yup.boolean().optional(),
  }),
  [DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION]: yup.object().shape({
    media: yup.object({
      welcome: yup.object({
        enabled: yup.boolean().required(),
        value: conditionalMediaValue,
      }),
      hold: yup.object({
        enabled: yup.boolean().required(),
        value: conditionalMediaValue,
      }),
    }),
  }),
};

const TABS_ORDER = [
  DEPARTMENT_TAB_CONSTANT.BASIC_INFORMATION,
  DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS,
  DEPARTMENT_TAB_CONSTANT.ADD_MEMBER,
  DEPARTMENT_TAB_CONSTANT.RING_STRETEGY,
  DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION,
];

/* `initialStep` opens the drawer on a named step, the way the queue editor
   opens on the tab in its URL. Absent means the first step, as before. */
const NewDepartment = ({
  rowData,
  setDrawerState,
  setTabData,
  onCancel,
  onDirtyChange,
  initialStep,
}: any) => {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const { user_info } = user || {};
  const isEdit = getObjectLength(rowData);
  const [currentStep, setCurrentStep] = useState<string>(
    TABS_ORDER.includes(initialStep) ? initialStep : DEPARTMENT_TAB_CONSTANT.BASIC_INFORMATION,
  );
  const [schemaContext, setSchemaContext] = useState<any>(null);
  const { forward_call_actions = {} } = rowData || {};
  const { data: dataSiteList, isLoading } = useGetSite();

  /* The company record, on the cache key every other company-level screen
     shares. Only ever used to start a brand new department off. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });
  const greetingsInitialState = {
    welcome: {
      enabled: false,
      value: { label: '', value: '' },
    },
    hold: {
      enabled: false,
      value: { label: '', value: '' },
    },
  };

  const initialState = {
    name: '',
    description: '',
    extension: generateRandomExtension(),
    /* C13. Null, not an empty shape: a group that sets nothing must be stored
       exactly as it is today. */
    routing_options: null,
    members: [],
    manager: {
      label: '',
      value: '',
    },
    ring_strategy: {
      label: 'Ring All',
      value: 'ring_all',
    },
    call_waiting: true,
    failover: {
      type: { label: 'Send to Voicemail', value: 'VOICEMAIL' },
      value: { label: 'Select', value: user_info?.extension },
      personal: true,
    },
    closed_hours: {
      type: { label: '', value: '' },
      value: { label: '', value: '' },
      personal: false,
    },
    timeout: DEPARTMENT_DEFAULT_TIMEOUT,
    /* C10 / AUDIT D-12. Off for a brand new department, exactly as every
       department on the platform is today. */
    voicemail: EMPTY_MAILBOX,
    media: greetingsInitialState,
    // callerId: {
    //   enabled: false,
    //   value: [],
    // },
    site: { label: user_info?.site_detail?.name, value: user_info?.site_uuid },
    ...SETTINGS,
  };

  const formInstance = useForm<any>({
    defaultValues: initialState,
    resolver: yupResolver(validationSchema[currentStep]),
    mode: 'onChange',
    context: { schemaContext },
  });
  const {
    handleSubmit,
    reset,
    watch,
    trigger,
    setValue,
    formState: { errors, isDirty },
  } = formInstance;

  /* Not `isDirty` alone: the member picker, ring-strategy and manager
     pickers all write through `setValue` with no `shouldDirty`, so adding or
     removing someone from the list would not otherwise register. Comparing
     the member count against what this department actually opened with
     catches that without needing to diff every field. */
  const openedWithMemberCount =
    dedupeMembers(
      (typeof rowData?.members === 'string' ? parseJSON(rowData?.members) : rowData?.members) || [],
    )?.length || 0;
  const watchedMemberCount = (watch('members') || []).length;
  const hasUnsavedChanges = isDirty || watchedMemberCount !== openedWithMemberCount;

  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges);
  }, [hasUnsavedChanges]);

  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(currentStep);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setCurrentStep(nextTab);
      return;
    }
    const values = formInstance.getValues();

    for (let i = currentIndex; i < nextIndex; i++) {
      const tabKey = TABS_ORDER[i];
      const schema = validationSchema[tabKey];

      try {
        await schema.validate(values, {
          abortEarly: false,
          context: { activeTab: tabKey, schemaContext },
        });
      } catch (err: any) {
        if (err?.inner) {
          err.inner.forEach((validationError: any) => {
            if (validationError.path) {
              formInstance.setError(validationError.path as any, {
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

  const { mutate: createDepartmentMutate, isPending } = useMutation({
    mutationKey: ['createDepartment'],
    mutationFn: createDeparment,
    onSuccess: (data) => {
      handleAlert({
        text: data?.data?.data?.message,
        type: 'success',
      });
      setDrawerState(false);
      queryClient.invalidateQueries({ queryKey: ['getDepartmentList'] });
      setTabData(data?.data?.data?.result);
    },
  });

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  /* Seeding the ring timeout of a department being created.
   *
   * The form's default values are fixed on the first render, and the company
   * record may not have arrived by then, so the company number is applied here
   * once it does. Three guards keep it from ever taking a decision away:
   *
   *   - editing is left alone entirely; a saved department already has a number,
   *   - it happens once, so a later refetch cannot walk over a choice made in
   *     the meantime,
   *   - and it only writes while the field still holds the shipped 10, which is
   *     the closest this field has to "nobody has chosen yet" — unlike a queue
   *     member, it is never empty.
   *
   * With no company ring time saved, `getDepartmentTimeoutOption` hands back the
   * very same default object the form already holds, so nothing is written and
   * the tenant sees no change at all. */
  const hasSeededTimeout = useRef(false);

  useEffect(() => {
    if (isEdit || hasSeededTimeout.current || !companyDefaults) return;

    const seeded = getDepartmentTimeoutOption(companyDefaults?.settings);
    hasSeededTimeout.current = true;

    if (Number(formInstance.getValues('timeout')?.value) !== DEPARTMENT_DEFAULT_TIMEOUT_SECONDS) {
      return;
    }
    if (Number(seeded?.value) === DEPARTMENT_DEFAULT_TIMEOUT_SECONDS) return;

    setValue('timeout', seeded, { shouldValidate: true });
  }, [companyDefaults, isEdit, formInstance, setValue]);

  /* C13: which closed-hours control this screen may show. Same rule as the
     office and the contact centre. */
  const closedHours = closedHoursControls(useRoutingOptionsCapability());

  /* C13: what a closed-hours configuration may point at. Menus come from the
     real list, so "hears a menu" is never a control with nothing behind it. */
  const { data: ivrMenus = [] } = useGetIVR();
  const departmentMenus = (ivrMenus as any[]).map((menu: any) => ({
    label: menu?.name || menu?.extension || menu?.uuid,
    value: String(menu?.uuid || ''),
    type: 'IVR',
  }));
  const departmentDestinations = [
    ...(watch('members') || []).map((member: any) => ({
      label: `${member?.label || member?.name || member?.value} (extension)`,
      value: String(member?.value || ''),
      type: 'EXTENSION',
    })),
    ...departmentMenus,
    { label: "This group's voicemail", value: String(watch('extension') || ''), type: 'VOICEMAIL' },
    { label: 'Hang up', value: 'HANGUP', type: 'HANGUP' },
  ].filter((option) => option.value);

  const stepLookUp: any = {
    [DEPARTMENT_TAB_CONSTANT.BASIC_INFORMATION]: (
      <DepartmentInfo {...{ isEdit, dataSiteList, isLoading }} />
    ),
    [DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS]: (
      <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto">
        <CommonSettingPermission
          isChooseTemplate={false}
          data={{ settings: forward_call_actions }}
          customClass="min-h-0"
          origin="department"
          closedHoursOwnedElsewhere={!closedHours.legacyPickerVisible}
        />
        {/* C13: the closed-hours behaviour as a thing to set, not an absence.
            Read-only, behind its own label, until the server reads it. */}
        {closedHours.panelVisible ? (
          <OpenClosedRouting
            objectType="department"
            objectId={rowData?.uuid || 'new'}
            hours={watch('settings.operational_hours')}
            timezone={watch('settings.operational_hours.regional.timezone.value')}
            value={watch('routing_options')}
            onChange={(next) => setValue('routing_options', next, { shouldDirty: true })}
            operatorOptions={(watch('members') || []).map((member: any) => ({
              label: `${member?.label || member?.name || member?.value} (${member?.value})`,
              value: String(member?.value || ''),
            }))}
            destinationOptions={departmentDestinations}
            menuOptions={departmentMenus}
            readOnly={closedHours.panelReadOnly}
            note={closedHours.note}
          />
        ) : null}
      </div>
    ),
    [DEPARTMENT_TAB_CONSTANT.ADD_MEMBER]: <AddMembers groupId={rowData?.uuid || ''} />,
    [DEPARTMENT_TAB_CONSTANT.RING_STRETEGY]: <RingStrategy />,
    [DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION]: <Media />,
  };

  const onSubmit = (data: any) => {
    const {
      site,
      timeout,
      failover,
      settings,
      media,
      ring_strategy,
      members,
      call_waiting,
      routing_options,
      voicemail,
      ...rest
    } = data || {};
    /* Keyed on the id, falling back to the extension. Keying on user_uuid alone
       collapsed the whole group to one person whenever the people list came
       back under the other id spelling and every member's was blank. */
    const uniqueMembers = dedupeMembers(members);
    /* C13. Normalised, never the raw form value: configuring only the Closed
       half used to persist a junk Open half. Written only once the server says
       it reads the field. */
    const c13 = closedHours.writesRoutingOptions
      ? readRoutingOptions(routing_options)
      : null;
    /* Dual-write, so rolling the switch patch back cannot leave this group
       with no closed-hours behaviour at all. */
    const legacyClosed = {
      type: settings?.operational_hours?.closed_hour_action?.type?.value,
      value: settings?.operational_hours?.closed_hour_action?.value?.value,
      enabled: settings?.operational_hours?.closed_hour_action?.enabled,
      personal: settings?.operational_hours?.closed_hour_action?.personal,
      type_label: settings?.operational_hours?.closed_hour_action?.type?.label,
      value_label: settings?.operational_hours?.closed_hour_action?.value?.label,
    };
    /* N3: built over the block above, so `personal` survives the dual-write. */
    const c13Legacy =
      c13 && closedHours.writesLegacyAction ? legacyActionFromRouting(c13, legacyClosed) : null;
    /* C10 / AUDIT D-12. null when this department has no mailbox, which is
       every department on the platform today. */
    const c10Mailbox = departmentMailboxPayload(voicemail);
    const payload = {
      site: JSON.stringify(site),
      forward_call_actions: {
        ring_strategy: ring_strategy?.value,
        operational_hours: {
          ...settings?.operational_hours,
          holidays: settings?.operational_hours?.holidays?.length
            ? getHolidaysPayload(settings?.operational_hours.holidays)
            : [],
          regional: settings?.operational_hours?.regional,
          closed_hour_action: c13Legacy || legacyClosed,
        },
        /* Omitted entirely when the admin has set neither side, so a group that
           never opens this screen is stored exactly as it is today. */
        ...(c13 ? { routing_options: c13 } : {}),
        /* C10 / AUDIT D-12: the department's OWN mailbox, at the only place
           `department_record` and `group_mailbox.py` look for it. Omitted
           entirely when nobody has given this department one, so a department
           that never touches this control is stored byte-identically to today.
           Its no-answer failover below is untouched and stays the second
           choice, exactly as the switch patch orders them. */
        ...(c10Mailbox ? { voicemail: c10Mailbox } : {}),
        recording: settings?.recording,
        display_number: {
          incoming: settings?.display_number?.incoming,
          masking: {
            type: settings?.display_number?.masking?.type?.value || '',
            label: settings?.display_number?.masking?.type?.label || '',
            value: settings?.display_number?.masking?.value || '',
          },
        },
        call_handling: {
          timeout: timeout?.value,
          failover: {
            type: failover?.type?.value,
            value: failover?.value?.value,
            label: failover?.value?.label,
            name: failover?.value?.name,
          },
          /* Read by the router's group branch: false leaves members already
             on a call out of the ring. Anything else rings everybody. */
          call_waiting: call_waiting !== false,
        },
        media: {
          welcome: {
            enabled: media?.welcome?.enabled,
            value: media?.welcome?.value?.value,
            label: media?.welcome?.value?.label,
          },
          hold: {
            enabled: media?.hold?.enabled,
            value: media?.hold?.value?.value,
            label: media?.hold?.value?.label,
          },
        },
        transcription: settings?.transcription,
        ai_call_monitoring: settings?.ai_call_monitoring,
      },
      members: uniqueMembers,
      // caller_id: JSON.stringify({
      //   enabled: callerId?.enabled,
      //   value: callerId?.value,
      // }),
      ...(isEdit && { uuid: rowData?.uuid }),
      ...rest,
    };
    createDepartmentMutate(payload);
  };

  useEffect(() => {
    if (isEdit) {
      const {
        name = '',
        site = '',
        description,
        forward_call_actions = {},
        // caller_id,
        members = '',
        manager = '',
        extension = '',
      } = rowData || {};
      const {
        operational_hours = {},
        media = {},
        call_handling = {},
        ring_strategy = '',
        recording = {},
        display_number = {},
        transcription = false,
        ai_call_monitoring = false,
        routing_options = null,
      } = forward_call_actions || {};
      const parsedMembers = typeof members === 'string' ? parseJSON(members) : members;
      const uniqueMembers = dedupeMembers(parsedMembers);
      reset({
        name,
        extension,
        site: {
          ...parseJSON(site),
        },
        description: description ?? '',
        /* A saved department keeps its own number, whatever it is. The company
           value is never applied here: this department already made a choice. */
        timeout: readDepartmentTimeoutOption(call_handling?.timeout),
        members: uniqueMembers,
        manager: typeof manager === 'string' ? parseJSON(manager) : manager,
        failover: {
          type: {
            label: call_handling?.failover?.type,
            value: call_handling?.failover?.type,
          },
          value: {
            label: call_handling?.failover?.label,
            value: call_handling?.failover?.value,
          },
          personal: false,
        },
        /* C13: the new field if this group has one, otherwise its existing
           closed-hours destination read as a closed configuration. */
        routing_options: initialRoutingOptions(routing_options, operational_hours),
        /* C10 / AUDIT D-12: the department's own mailbox. Absent reads as off. */
        voicemail: readDepartmentMailbox(forward_call_actions),
        settings: {
          operational_hours: {
            ...operational_hours,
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
          recording,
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
        },
        media: Object.fromEntries(
          Object.entries(media).map(([key, val]: any) => [
            key,
            {
              enabled: val?.enabled,
              value: { value: val?.value, label: val?.label },
            },
          ]),
        ),

        // callerId: {
        //   ...parseJSON(caller_id),
        // },
        ring_strategy: MEMBER_RING_STRATEGY_OPTIONS.find(({ value }) => value === ring_strategy),
        call_waiting: call_handling?.call_waiting !== false,
      });
    } else {
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('site', obj);
      setValue('settings.operational_hours.regional', user?.settings?.operational_hours?.regional);
    }
  }, [rowData, isEdit, user_info]);
  return (
    <>
      <div className="flex h-full min-h-0 w-full flex-col justify-between gap-3 pt-2 sm:pt-3">
        {/* The four-line blurb that used to sit here said "department" - a word
            the product retired for "group" - and repeated what the window's own
            heading says. The heading carries it in one line now. */}
        <Tabs
          value={currentStep}
          onValueChange={handleTabChange}
          className="flex w-full flex-col overflow-x-hidden overflow-y-hidden"
        >
          <div className="w-full overflow-x-auto overflow-y-hidden border-b border-gray-200">
            <TabsList className="flex min-w-max min-h-12 items-stretch overflow-y-hidden rounded-none bg-transparent p-0 text-center text-sm font-semibold">
              {Object.entries(DEPARTMENT_TAB_CONSTANT).map(([key, value]) => (
                <TabsTrigger
                  className="relative flex h-full shrink-0 items-center gap-1 rounded-none border-b-2 bg-transparent px-4 py-3 text-sm font-semibold text-gray-700 data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-2xs sm:px-6 focus-visible:outline-0 focus-visible:ring-0 focus-visible:border-0 "
                  key={key}
                  value={value}
                >
                  {value}{' '}
                  {(errors as any)[ERROR_TYPES[value]] && (
                    <div className="flex justify-end">
                      <ErrorTooltip text={DEPARTMENT_ERROR_TYPES_MESSAGES[value]} />
                    </div>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <FormProvider {...formInstance}>
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex h-full min-h-0 w-full flex-col justify-between gap-4"
          >
            <RequiredFieldsProvider schema={validationSchema[currentStep]}>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">{stepLookUp?.[currentStep]}</div>
            <div className="border-t border-gray-200 pt-2 sm:pt-3">
              <div className="hidden items-center justify-between gap-2 lg:flex">
                  <Button
                    variant={'transparent'}
                    type="button"
                    onClick={() => (onCancel ? onCancel() : setDrawerState(false))}
                  >
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant={'outline'}
                    type="button"
                    onClick={handlePrev}
                    disabled={currentStep === TABS_ORDER[0]}
                  >
                    Prev
                  </Button>
                  {currentStep !== DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION && (
                    <Button variant={'outline'} type="button" onClick={handleNext}>
                      Next
                    </Button>
                  )}
                  {currentStep === DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION && (
                    <Button variant={'primary'} type="submit" disabled={isPending}>
                      {isPending ? 'Submiting...' : 'Submit'}
                    </Button>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto overflow-y-hidden pb-1 lg:hidden">
                <div className="flex min-w-max items-center gap-2">
                  <Button
                    variant={'transparent'}
                    type="button"
                    onClick={() => (onCancel ? onCancel() : setDrawerState(false))}
                    className="shrink-0"
                  >
                    Cancel
                  </Button>
                  <Button
                    variant={'outline'}
                    type="button"
                    onClick={handlePrev}
                    disabled={currentStep === TABS_ORDER[0]}
                    className="shrink-0"
                  >
                    Prev
                  </Button>
                  {currentStep !== DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION && (
                    <Button
                      variant={'outline'}
                      type="button"
                      onClick={handleNext}
                      className="shrink-0"
                    >
                      Next
                    </Button>
                  )}
                  {currentStep === DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION && (
                    <Button
                      variant={'primary'}
                      type="submit"
                      disabled={isPending}
                      className="shrink-0"
                    >
                      {isPending ? 'Submiting...' : 'Submit'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            </RequiredFieldsProvider>
          </form>
        </FormProvider>
      </div>
    </>
  );
};

export default NewDepartment;
