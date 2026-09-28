import { useEffect, useState, type FC } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { yupResolver } from '@hookform/resolvers/yup';
import {
  basicInitialState,
  ERROR_TYPES,
  ERROR_TYPES_MESSAGES,
  FORWARDING_TAB_CONSTANT,
  settingsInitialState,
  UPDATE_FORWARDING_INITIAL,
} from '../../constants';
import { FormProvider, useForm } from 'react-hook-form';
import { upsertUserSettingsSchema } from './schema';
import BasicInformation from './basic-information';
import GreetingNotification from './greetings';
import CallRules from './call-rules';
import { RING_TYPE_LABELS, RINGING_OPTIONS } from '@/constants/forwarding-consts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getRoleList, updateMemberForwading, userUpdateStatus } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { getHolidaysFormVal, getHolidaysPayload, handleAlert } from '@/lib/utils';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { CUSTOM_HOURS_SCHEDULE_OPTIONS } from '@/pages/admin-settings/numbers/set-number-forwarding/constants';
import Loader from '@/components/custom/loader';
import CommonSettingPermission from '@/components/common-settings';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';

// ========== Types =========
interface DeviceOption {
  type: string;
  name: string;
  status: boolean;
  label: string;
  timeout: string;
  value: string;
  isDefault: boolean;
}

interface GreetingValue {
  label: string;
  value: string;
}

interface GreetingState {
  enabled: boolean;
  value: GreetingValue;
}

interface Greetings {
  welcome_greeting: GreetingState;
  voicemail: GreetingState;
  ring_tone: GreetingState;
  on_hold_music: GreetingState;
}

interface FormValues {
  basic: {
    email: string;
    site: { label: string; value: string };
    extension: string;
    phone: string;
    caller_id: string;
    job_title: string;
    first_name: string;
    last_name: string;
  };
  settings: any;
  greetings: Greetings;
  callRules: any;
  templateName: string;
}

interface UpdateForwardingProps {
  drawerState: boolean;
  setDrawerState: (state: boolean) => void;
  data: any;
  setTabData?: any;
}

const TABS_ORDER = [
  FORWARDING_TAB_CONSTANT.BASIC_INFORMATION,
  FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS,
  FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION,
  FORWARDING_TAB_CONSTANT.CALL_RULES,
];

const UpdateForwarding: FC<UpdateForwardingProps> = ({ setDrawerState, data, setTabData }) => {
  const [activeTab, setActiveTab] = useState<string>(FORWARDING_TAB_CONSTANT.BASIC_INFORMATION);
  const queryClient: any = useQueryClient();
  const { socketEventsManager } = useSocketEvents();
  const [chooseTemplate, setChooseTemplate] = useState<{
    isChooseTemplate: 'Yes' | 'No';
    selectedTemplate: { uuid: string; settings?: any; greetings?: any } | null;
  }>({
    isChooseTemplate: 'No',
    selectedTemplate: null,
  });

  console.log(chooseTemplate, 'chooseTemplatechooseTemplate');


  const [schemaContext, setSchemaContext] = useState<any>(null);

  const selectedUser = {
    name: `${data?.first_name}${data?.last_name ? ` ${data?.last_name}` : ''}`,
    extension: data?.extension || '',
  };

  const { data: roleList = [], isFetched } = useQuery({
    queryKey: ['useRolesList'],
    queryFn: () => getRoleList(true),
    select: (res) => res?.data?.data?.result?.rows,
  });

  const formInstance = useForm<FormValues>({
    defaultValues: UPDATE_FORWARDING_INITIAL,
    resolver: yupResolver(upsertUserSettingsSchema[activeTab]),
    mode: 'onChange',
    context: { activeTab, schemaContext },
  });

  useEffect(() => {
    const subscription = formInstance.watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [formInstance.watch]);

  const { user } = useUser();
  const { user_info, company_info, uuid } = user || {};
  const IS_ADMIN = user_info?.role === 'ADMIN';
  const isAdminAccount = IS_ADMIN && uuid === data?.uuid;
  const {
    setValue,
    trigger,
    formState: { errors },
    watch,
  } = formInstance;
  const isSelectedTemplate = !!chooseTemplate?.selectedTemplate?.uuid;

  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setActiveTab(nextTab);
      return;
    }

    if (activeTab === FORWARDING_TAB_CONSTANT.BASIC_INFORMATION) {
      if (chooseTemplate?.isChooseTemplate === 'Yes' && !chooseTemplate?.selectedTemplate?.uuid) {
        formInstance.setError('basic.selectedTemplate' as any, {
          type: 'manual',
          message: 'Template is required',
        });
        return;
      }
    }

    const values = formInstance.getValues();

    for (let i = currentIndex; i < nextIndex; i++) {
      const tabKey = TABS_ORDER[i];
      const schema = upsertUserSettingsSchema[tabKey];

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

    setActiveTab(nextTab);
  };

  const handleNext = async () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const isValid = await trigger();

    let hasError = false;
    if (activeTab === FORWARDING_TAB_CONSTANT.BASIC_INFORMATION) {
      if (chooseTemplate?.isChooseTemplate === 'Yes' && !chooseTemplate?.selectedTemplate?.uuid) {
        formInstance.setError('basic.selectedTemplate' as any, {
          type: 'manual',
          message: 'Template is required',
        });
        hasError = true;
      }
    }

    if (isValid && !hasError && currentIndex < TABS_ORDER.length - 1) {
      setActiveTab(TABS_ORDER[currentIndex + 1]);
    }
  };

  const handlePrev = () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    if (currentIndex > 0) {
      setActiveTab(TABS_ORDER[currentIndex - 1]);
    }
  };

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const { mutate: mutateUpdateMember, isPending: isPendingUpdateMember } = useMutation({
    mutationFn: updateMemberForwading,
    onSuccess: (data) => {
      handleAlert({ text: data?.data?.message || 'User updated successfully!', type: 'success' });
      queryClient.invalidateQueries(['fetchUsersList']);
      invalidateGlobalUsersDirectory(queryClient);
      setDrawerState(false);
      setTabData(data?.data?.data?.result);
    },
  });

  const onSubmit = () => {
    const { basic = basicInitialState, greetings = {}, settings, callRules = {} } = watch();
    const {
      display_number: { masking = {}, incoming = {}, show_number_if_blocked = 'NO' } = {},
      role = {},
      operational_hours = {},
      ...restSettings
    } = settings;
    const tempSettings = {
      ...restSettings,
      display_number: {
        incoming,
        masking: {
          type: masking?.type?.value,
          label: masking?.type?.label,
          value: masking?.value,
        },
        show_number_if_blocked,
      },
      role: {
        label: IS_ADMIN && isAdminAccount ? 'ADMIN' : role?.label,
        value: IS_ADMIN && isAdminAccount ? 'ADMIN' : role?.value,
      },

      operational_hours: {
        type: operational_hours?.type,
        value: operational_hours?.value || CUSTOM_HOURS_SCHEDULE_OPTIONS,
        holidays: operational_hours?.holidays?.length
          ? getHolidaysPayload(operational_hours.holidays)
          : [],

        regional: {
          country: operational_hours?.regional?.country,
          timezone: operational_hours?.regional?.timezone,
          time_format: operational_hours?.regional?.time_format,
          country_code: operational_hours?.regional?.country_code,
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
    };
    const deviceOptionsSorted = Object.entries(callRules?.incomingCall?.deviceOptions || {})
      .map(([key, value]) => {
        const typedValue = value as { order: number;[key: string]: any };
        return { key, ...typedValue };
      })
      .sort((a, b) => a.order - b.order);

    const callRuleRequest = {
      forward_calls: {
        enabled: callRules?.forwardCall?.enabled,
        type: callRules?.forwardCall?.type?.value,
        value:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.extension
            : callRules?.forwardCall?.value?.value,

        value_label: callRules?.forwardCall?.value?.label || 'Select',
        label:
          callRules?.forwardCall?.type?.value === 'VOICEMAIL' && callRules?.forwardCall?.personal
            ? selectedUser?.name
            : callRules?.forwardCall?.value?.name || selectedUser?.name,
        type_label: callRules?.forwardCall?.type?.label,
        personal: callRules?.forwardCall?.personal,
      },
      dnd: callRules?.doNotDisturb,
      incoming_calls: {
        enabled: callRules?.incomingCall?.enabled,
        device_options: transformPayloadNew(deviceOptionsSorted),
        type: callRules?.incomingCall?.deviceOptionValue?.value,
        failure_action: {
          enabled: true,
          type: callRules?.failureAction?.type?.value,
          value_label: callRules?.failureAction?.value?.label || 'Select',
          value:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
              callRules?.failureAction?.personal
              ? selectedUser?.extension || ''
              : callRules?.failureAction?.value?.value,
          label:
            callRules?.failureAction?.type?.value === 'VOICEMAIL' &&
              callRules?.failureAction?.personal
              ? selectedUser?.name
              : callRules?.failureAction?.value?.name || selectedUser?.name,
          type_label: callRules?.failureAction?.type?.label,
          personal: callRules?.failureAction?.personal,
        },
      },
      outgoing_calls: {
        enabled: callRules?.outgoingCall?.enabled,
        default_caller_id: callRules?.outgoingCall?.defaultCallerId?.value,
        default_fax_id: callRules?.outgoingCall?.defaultFaxId,
        default_text_id: callRules?.outgoingCall?.defaultTextId,
        ring_out: callRules?.outgoingCall?.ringOut,
        region: callRules?.outgoingCall?.region,
      },
    };

    const greetingsRequest = {
      welcome_greeting: getGreetingConfig('welcome_greeting', greetings),
      voicemail: getGreetingConfig('voicemail', greetings),
      ring_tone: getGreetingConfig('ring_tone', greetings),
      on_hold_music: getGreetingConfig('on_hold_music', greetings),
    };

    const payload = {
      first_name: basic?.first_name,
      last_name: basic?.last_name,
      job_title: basic?.job_title,
      caller_id: basic?.caller_id,
      site_uuid: basic?.site?.value,
      call_forwarding: callRuleRequest,
      [['MANAGER', 'ADMIN', 'AGENT', 'SUB-ADMIN'].includes(role?.label)
        ? 'role_uuid'
        : 'custom_role_uuid']: role?.value || null,
      greetings: greetingsRequest,
      settings: removeOverride(tempSettings),
      uuid: data?.uuid,
      userID: data?.uuid,
    };
    handleStatusChange(callRules?.doNotDisturb ? 'dnd' : 'online');
    mutateUpdateMember(payload);
  };

  function statusChangeEvent(status: string, timeObj: any = undefined) {
    socketEventsManager?.emit(
      'user-presence-update',
      {
        doc: {
          userId: user?.user_info?.extension,
          domain: user?.sip_credentials?.domain,
          uuid: user?.uuid,
          status: status,
          onCall: false,
          timeObj,
        },
      },
      (response: any) => {
        console.log('User-presence-update:', response);
      },
    );
  }

  const { mutate: mutateUserUpdateStatus } = useMutation({
    mutationFn: userUpdateStatus,
    onSuccess: (data, variables) => {
      console.log('data', data);
      queryClient.invalidateQueries(['getUsersDetails']);
      statusChangeEvent(variables?.socket_status, {
        holiday_start_date: null,
        holiday_end_date: null,
      });
    },
  });

  const handleStatusChange = async (status: string) => {
    if (user?.socket_status === status) return;
    mutateUserUpdateStatus({ socket_status: status });
  };

  const getGreetingConfig = (
    key: string,
    greetings: Record<string, { enabled?: boolean; value?: { label?: string; value?: string } }>,
  ) => ({
    enabled: greetings?.[key]?.enabled,
    label: greetings?.[key]?.value?.label,
    value: greetings?.[key]?.value?.value,
  });

  function transformPayloadNew(res: any[]) {
    return res.map((item) => ({
      type: item?.type || 'web',
      status: item.status ?? false,
      label: item.value.label || '',
      value: item?.key === 'web' ? selectedUser?.extension || '' : item.option?.value || '',
      name: item?.key === 'web' ? selectedUser?.name || '' : item.option?.label || '',
      timeout: item.value.value,
      isDefault: item.isDefault ?? false,
    }));
  }

  function removeOverride<T>(obj: T): T {
    if (Array.isArray(obj)) {
      return obj.map(removeOverride) as unknown as T;
    } else if (typeof obj === 'object' && obj !== null) {
      return Object.fromEntries(
        Object.entries(obj)
          .filter(([key]) => key !== 'override')
          .map(([key, value]) => [key, removeOverride(value)]),
      ) as unknown as T;
    }
    return obj;
  }

  useEffect(() => {
    if (!data?.uuid || !roleList.length || isSelectedTemplate) return;
    try {
      if (data?.uuid) {
        const roleID = data?.custom_role_uuid || data?.role_uuid;
        const selectedRole = roleList.find(
          (item: { role_uuid: string; uuid: string }) =>
            item?.role_uuid === roleID || item?.uuid === roleID,
        );
        const settingsData =
          typeof data?.settings === 'string'
            ? JSON.parse(data?.settings || '{}')
            : data?.settings || {};

        const greetingsData =
          typeof data?.greetings === 'string' ? JSON.parse(data?.greetings) : data?.greetings || {};

        const callHandlingData =
          typeof data?.call_forwarding === 'string'
            ? JSON.parse(data.call_forwarding || '{}')
            : data?.call_forwarding;

        let tempObj: any = {};
        let tempDeviceOptions: DeviceOption[] = [];

        if (callHandlingData?.incoming_calls?.device_options?.length) {
          tempDeviceOptions = callHandlingData.incoming_calls.device_options;

          // Build initial tempObj
          tempDeviceOptions.forEach((item) => {
            const typeKey =
              data?.extension !== item?.value ? item?.name || 'web' : item?.type || 'web';
            tempObj[typeKey] = {
              status: item?.status,
              isDefault: item?.isDefault,
              type: item?.type || 'web',
              value: {
                label: item?.label,
                value: item?.timeout,
              },
              option: {
                label: item?.name,
                value: item?.value,
              },
            };
          });

          // Ensure 'mobile' is added if not present
          if (!tempObj.mobile) {
            tempObj.mobile = {
              status: true,
              value: RINGING_OPTIONS?.[0],
              type: 'mobile',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            };
          }

          // Ensure 'pstn' is added if not present
          if (!tempObj.pstn) {
            tempObj.pstn = {
              status: true,
              value: RINGING_OPTIONS?.[0],
              type: 'pstn',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            };
          }
        } else {
          // Default case if no device_options
          tempObj = {
            web: {
              status: true,
              value: RINGING_OPTIONS?.[0],
              type: 'web',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
            mobile: {
              status: true,
              value: RINGING_OPTIONS?.[0],
              type: 'mobile',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
            pstn: {
              status: true,
              value: RINGING_OPTIONS?.[0],
              type: 'pstn',
              option: {
                label: selectedUser?.name || '',
                value: selectedUser?.extension || '',
              },
            },
          };
        }

        setValue('callRules.forwardCall', {
          enabled: callHandlingData?.forward_calls?.enabled || false,
          type: {
            label: callHandlingData?.forward_calls?.type_label || 'Send to Voicemail',
            value: callHandlingData?.forward_calls?.type || 'VOICEMAIL',
          },
          value: {
            label: callHandlingData?.forward_calls?.value_label || 'Select',
            value: callHandlingData?.forward_calls?.value || user_info?.extension,
          },
          personal: !!callHandlingData?.forward_calls?.personal,
        });

        setValue('callRules.incomingCall', {
          enabled: true,
          deviceOptions: tempObj,
          deviceOptionValue: {
            label:
              RING_TYPE_LABELS[
              callHandlingData?.incoming_calls?.type as keyof typeof RING_TYPE_LABELS
              ] || RING_TYPE_LABELS?.sequential,
            value: callHandlingData?.incoming_calls?.type || 'sequential',
          },
          type: 'number',
          number: '',
          name: '',
          extension: Object.keys(tempObj)
            .filter((key: any) => tempObj?.[key]?.option?.value !== data.extension)
            .map((key: any) => ({
              label: tempObj?.[key]?.option?.label || '',
              value: tempObj?.[key]?.option?.value || '',
            })),
        });

        setValue(`callRules.doNotDisturb`, callHandlingData?.dnd || false);

        setValue('callRules.outgoingCall', {
          enabled: callHandlingData?.outgoing_calls?.enabled || false,
          defaultCallerId: {
            label: callHandlingData?.outgoing_calls?.default_caller_id
              ? `${`${callHandlingData?.outgoing_calls?.default_caller_id.startsWith('+') ? `${callHandlingData?.outgoing_calls?.default_caller_id}` : `+${callHandlingData?.outgoing_calls?.default_caller_id}`}`}`
              : '',
            value: callHandlingData?.outgoing_calls?.default_caller_id || '',
          },
          defaultFaxId: callHandlingData?.outgoing_calls?.default_fax_id || '',
          defaultTextId: callHandlingData?.outgoing_calls?.default_text_id || '',
          ringOut: callHandlingData?.outgoing_calls?.ring_out || false,
          region: callHandlingData?.outgoing_calls?.region || '',
        });

        ['failureAction'].forEach((key) => {
          const action =
            callHandlingData?.incoming_calls?.[
            key === 'failureAction' ? 'failure_action' : 'closed_hour_action'
            ];
          setValue(`callRules.${key}`, {
            enabled: action?.enabled || false,
            type: {
              label: action?.type_label || 'Send to Voicemail',
              value: action?.type || 'VOICEMAIL',
            },
            value: {
              label: action?.value_label || 'Select',
              value: action?.value || user_info?.extension,
            },
            personal: action?.personal || true,
          });
        });

        setValue('templateName', data?.name || '');

        setValue(
          'settings',
          settingsData?.operational_hours?.regional?.timezone?.value
            ? settingsData
            : settingsInitialState,
        );
        setValue('settings.role', {
          label: selectedRole?.name || '',
          value: selectedRole?.type === 'custom' ? selectedRole?.uuid : selectedRole?.role_uuid,
        });
        setValue('settings.display_number.masking.type', {
          label: settingsData?.display_number?.masking?.label || '',
          value: settingsData?.display_number?.masking?.type || '',
        });

        const holidays =
          settingsData?.operational_hours?.holidays &&
            settingsData?.operational_hours?.holidays?.length
            ? getHolidaysFormVal(settingsData?.operational_hours?.holidays)
            : [];

        setValue('settings.operational_hours.holidays', holidays);

        setValue('settings.operational_hours.closed_hour_action', {
          type: {
            label: settingsData?.operational_hours?.closed_hour_action?.type_label || '',
            value: settingsData?.operational_hours?.closed_hour_action?.type || '',
          },
          value: {
            label: settingsData?.operational_hours?.closed_hour_action?.value_label || '',
            value: settingsData?.operational_hours?.closed_hour_action?.value || '',
          },
          enabled: settingsData?.operational_hours?.closed_hour_action?.enabled,
          personal: settingsData?.operational_hours?.closed_hour_action?.personal,
        });

        const welcomeGreetingData = greetingsData?.welcome_greeting || greetingsData?.welcome;
        const onHoldMusicData = greetingsData?.on_hold_music || greetingsData?.hold;

        setValue('greetings', {
          welcome_greeting: {
            enabled: welcomeGreetingData?.enabled || false,
            value: {
              label: welcomeGreetingData?.label || 'Select',
              value: welcomeGreetingData?.value || '',
            },
          },
          voicemail: {
            enabled: greetingsData?.voicemail?.enabled || false,
            value: {
              label: greetingsData?.voicemail?.label || 'Select',
              value: greetingsData?.voicemail?.value || '',
            },
          },
          ring_tone: {
            enabled: greetingsData?.ring_tone?.enabled || false,
            value: {
              label: greetingsData?.ring_tone?.label || 'Select',
              value: greetingsData?.ring_tone?.value || '',
            },
          },
          on_hold_music: {
            enabled: onHoldMusicData?.enabled || false,
            value: {
              label: onHoldMusicData?.label || 'Select',
              value: onHoldMusicData?.value || '',
            },
          },
        });
        setValue('settings.transcription', settingsData?.transcription?.override ? settingsData?.transcription?.enabled : false);
        setValue('settings.ai_call_monitoring', settingsData?.ai_call_monitoring?.override ? settingsData?.ai_call_monitoring?.enabled : false);

        setValue('basic', {
          email: data?.email || '',
          site: { label: data?.site?.name, value: data?.site_uuid },
          extension: data?.extension || '',
          phone: data?.phone || '',
          caller_id: data?.caller_id || '',
          job_title: data?.job_title || '',
          first_name: data?.first_name || '',
          last_name: data?.last_name || '',
        });
      }
    } catch (error: any) {
      console.error('Something went wrong', error?.message);
    }
  }, [data, roleList, isSelectedTemplate]);

  useEffect(() => {
    if (!data?.uuid || !isSelectedTemplate) return;
    try {
      const settingsData =
        typeof chooseTemplate.selectedTemplate?.settings === 'string'
          ? JSON.parse(chooseTemplate.selectedTemplate.settings)
          : chooseTemplate.selectedTemplate?.settings;

      const greetingsData =
        typeof chooseTemplate.selectedTemplate?.greetings === 'string'
          ? JSON.parse(chooseTemplate.selectedTemplate.greetings || '{}')
          : chooseTemplate.selectedTemplate?.greetings;
      seSettingsData(settingsData);
      setGreetingsData(greetingsData);
    } catch (error: any) {
      console.error('Something went wrong', error?.message);
    }
  }, [isSelectedTemplate, chooseTemplate?.selectedTemplate]);

  const seSettingsData = (settingsData: any) => {
    if (settingsData?.operational_hours?.regional?.override)
      setValue('settings.operational_hours.regional', settingsData?.operational_hours?.regional);
    if (settingsData?.display_number?.override || chooseTemplate?.isChooseTemplate === 'Yes') {
      const maskingType = settingsData?.display_number?.masking?.type;
      const typeValue = typeof maskingType === 'object' ? maskingType?.value : maskingType;
      const typeLabel = typeof maskingType === 'object' ? maskingType?.label : settingsData?.display_number?.masking?.label;

      setValue('settings.display_number', {
        incoming: settingsData?.display_number?.incoming || { label: 'Yes', value: true },
        masking: {
          type: {
            label: typeLabel || 'None',
            value: typeValue || 'N',
          },
          value: settingsData?.display_number?.masking?.value || '',
        },
        show_number_if_blocked: settingsData?.display_number?.show_number_if_blocked || 'NO',
      });
    }
    if (settingsData?.operational_hours?.override) {
      setValue('settings.operational_hours', settingsData?.operational_hours);
      const holidays =
        settingsData?.operational_hours?.holidays &&
          settingsData?.operational_hours?.holidays?.length
          ? getHolidaysFormVal(settingsData?.operational_hours?.holidays)
          : [];
      setValue('settings.operational_hours.holidays', holidays);
      setValue('settings.operational_hours.closed_hour_action', {
        type: {
          label: settingsData?.operational_hours?.closed_hour_action?.type_label || '',
          value: settingsData?.operational_hours?.closed_hour_action?.type || '',
        },
        value: {
          label: settingsData?.operational_hours?.closed_hour_action?.value_label || '',
          value: settingsData?.operational_hours?.closed_hour_action?.value || '',
        },
        enabled: settingsData?.operational_hours?.closed_hour_action?.enabled,
        personal: settingsData?.operational_hours?.closed_hour_action?.personal,
      });
    }
    if (settingsData?.voicemail_pin?.override) {
      setValue('settings.voicemail_pin', settingsData?.voicemail_pin);
    }
    if (settingsData?.recording?.override) {
      setValue('settings.recording', settingsData?.recording);
    }
    if (settingsData?.transcription?.override) {
      setValue('settings.transcription', settingsData?.transcription?.enabled || false);
    }
    if (settingsData?.ai_call_monitoring?.override) {
      setValue('settings.ai_call_monitoring', settingsData?.ai_call_monitoring?.enabled || false);
    }
  };

  const setGreetingsData = (greetingsData: any) => {
    const welcomeGreetingData = greetingsData?.welcome_greeting || greetingsData?.welcome;
    const onHoldMusicData = greetingsData?.on_hold_music || greetingsData?.hold;

    if (welcomeGreetingData?.override) {
      setValue('greetings.welcome_greeting', {
        enabled: welcomeGreetingData?.enabled || false,
        value: {
          label: welcomeGreetingData?.label || 'Select',
          value: welcomeGreetingData?.value || '',
        },
      });
    }
    if (greetingsData?.voicemail?.override) {
      setValue('greetings.voicemail', {
        enabled: greetingsData?.voicemail?.enabled || false,
        value: {
          label: greetingsData?.voicemail?.label || 'Select',
          value: greetingsData?.voicemail?.value || '',
        },
      });
    }
    if (greetingsData?.ring_tone?.override) {
      setValue('greetings.ring_tone', {
        enabled: greetingsData?.ring_tone?.enabled || false,
        value: {
          label: greetingsData?.ring_tone?.label || 'Select',
          value: greetingsData?.ring_tone?.value || '',
        },
      });
    }
    if (onHoldMusicData?.override) {
      setValue('greetings.on_hold_music', {
        enabled: onHoldMusicData?.enabled || false,
        value: {
          label: onHoldMusicData?.label || 'Select',
          value: onHoldMusicData?.value || '',
        },
      });
    }
  };

  return (
    <FormProvider {...formInstance}>
      <form
        onSubmit={formInstance.handleSubmit(onSubmit)}
        className="flex h-full min-h-0 w-full flex-col gap-4 overflow-hidden"
      >
        {isFetched ? (
          <>
            <Tabs
              value={activeTab}
              onValueChange={handleTabChange}
              className="flex min-h-0 w-full flex-1 flex-col overflow-hidden"
            >
              <div className="w-full overflow-x-auto overflow-y-hidden border-b border-gray-200">
                <TabsList className="flex min-h-10 min-w-max bg-transparent p-0 text-center text-sm font-semibold rounded-none">
                  {Object.entries(FORWARDING_TAB_CONSTANT).map(([key, value]) => (
                    <TabsTrigger
                      className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary m-auto flex h-full min-w-max shrink-0 gap-1 rounded-none border-b-2 bg-transparent px-3 text-gray-700 font-semibold cursor-pointer relative data-[state=active]:shadow-2xs sm:px-6"
                      key={key}
                      value={value}
                    >
                      {value}{' '}
                      {(errors as any)[ERROR_TYPES[value]] && (
                        <div className="flex justify-end">
                          <ErrorTooltip text={ERROR_TYPES_MESSAGES[value]} />
                        </div>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>

              <TabsContent
                value={FORWARDING_TAB_CONSTANT.BASIC_INFORMATION}
                className="mt-0 min-h-0 flex-1 overflow-y-auto"
              >
                <BasicInformation {...{ chooseTemplate, setChooseTemplate }} customClass="h-full" />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.SETTING_PERMISSIONS}
                className="mt-0 min-h-0 flex-1 overflow-y-auto"
              >
                <CommonSettingPermission
                  {...{
                    chooseTemplate,
                    setChooseTemplate,
                    IS_ADMIN,
                    data,
                    origin: 'user_extension',
                    company_info,
                    isShowRole: true,
                    // isShowVoicemail: true,
                    isAdminAccount,
                  }}
                  customClass="h-full"
                />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.GREETING_NOTIFICATION}
                className="mt-0 min-h-0 flex-1 overflow-y-auto"
              >
                <GreetingNotification customClass="h-full" />
              </TabsContent>
              <TabsContent
                value={FORWARDING_TAB_CONSTANT.CALL_RULES}
                className="mt-0 min-h-0 flex-1 overflow-y-auto"
              >
                <CallRules {...{ UUID: data?.uuid, userData: data }} customClass="h-full" />
              </TabsContent>
            </Tabs>
            <div className="overflow-x-auto overflow-y-hidden pb-1">
              <div className="flex min-w-max items-center gap-2 lg:ml-auto lg:w-fit">
                <Button
                  variant={'transparent'}
                  type="button"
                  className="shrink-0"
                  onClick={() => setDrawerState(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant={'outline'}
                  type="button"
                  className="shrink-0"
                  onClick={handlePrev}
                  disabled={activeTab === TABS_ORDER[0]}
                >
                  Prev
                </Button>
                {activeTab !== FORWARDING_TAB_CONSTANT.CALL_RULES && (
                  <Button variant={'outline'} type="button" className="shrink-0" onClick={handleNext}>
                    Next
                  </Button>
                )}
                {activeTab === FORWARDING_TAB_CONSTANT.CALL_RULES && (
                  <Button
                    variant={'outline'}
                    type="submit"
                    className="shrink-0"
                    disabled={isPendingUpdateMember}
                  >
                    {isPendingUpdateMember ? 'Submiting...' : 'Submit'}
                  </Button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col justify-center items-center gap-2 h-[calc(100%_-_45px)] w-full mx-auto">
            <Loader variant="blue" />
          </div>
        )}
      </form>
    </FormProvider>
  );
};

export default UpdateForwarding;
