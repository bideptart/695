import { useEffect, useState, type FC } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CALL_DISTRIBUTION_DATA, CALL_QUEUE_INIITAL_VALUES, TAB_CONSTANT } from '../constant';
import { FormProvider, useForm } from 'react-hook-form';
import { upsertCallQueueSchema } from '../schema';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import BasicInformation from './basic-info';
import AddMembers from './add-members';
import GreetingNotification from './greetings';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callQueueInfo, getCallScript, upsertCallQueue } from '@/services/api';
import {
  generateRandomExtension,
  getHolidaysFormVal,
  getHolidaysPayload,
  getObjectLength,
  handleAlert,
} from '@/lib/utils';
import { CUSTOM_HOURS_SCHEDULE_OPTIONS } from '@/pages/admin-settings/numbers/set-number-forwarding/constants';
import { RINGING_OPTIONS } from '@/constants/forwarding-consts';
import CommonSettingPermission from '@/components/common-settings';
import RingStrategy from './ring-strategy';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import QueueSettings from './queue-settings';
import DispositionModal from '@/pages/auto-dialer/dispositions/add-edit-dispositions';
import { callForwardingOptions } from '@/components/custom/forwarding-actions';

interface AddCallQueueProps {
  drawerState: boolean;
  setDrawerState: (state: boolean) => void;
  queueDetails: any;
}

const TABS_ORDER = [
  TAB_CONSTANT.BASIC_INFORMATION,
  TAB_CONSTANT.SETTINGS,
  TAB_CONSTANT.QUEUE_SETTINGS,
  TAB_CONSTANT.ADD_MEMBERS,
  TAB_CONSTANT.RING_STRATEGY,
  TAB_CONSTANT.GREETING_NOTIFICATION,
];

const schemaIndex = {
  [TAB_CONSTANT.BASIC_INFORMATION]: 0,
  [TAB_CONSTANT.SETTINGS]: 1,
  [TAB_CONSTANT.QUEUE_SETTINGS]: 2,
  [TAB_CONSTANT.GREETING_NOTIFICATION]: 3,
  [TAB_CONSTANT.RING_STRATEGY]: 5,
  [TAB_CONSTANT.ADD_MEMBERS]: 4,
};

const DEFAULT_MEMBER_RING_TIME = RINGING_OPTIONS[0];

const getMemberRingTimeOption = (ringTime: any) => {
  const rawValue =
    ringTime && typeof ringTime === 'object' && typeof ringTime?.value !== 'undefined'
      ? ringTime.value
      : ringTime;

  if (rawValue === null || typeof rawValue === 'undefined' || rawValue === '') {
    return DEFAULT_MEMBER_RING_TIME;
  }

  const matchedOption = RINGING_OPTIONS.find((option) => String(option.value) === String(rawValue));

  if (matchedOption) return matchedOption;

  if (ringTime && typeof ringTime === 'object') {
    return {
      label: ringTime?.label || String(rawValue),
      value: String(rawValue),
    };
  }

  return {
    label: String(rawValue),
    value: String(rawValue),
  };
};

const getMemberRingTimeoutValue = (ringTime: any) => getMemberRingTimeOption(ringTime).value;

const AddCallQueue: FC<AddCallQueueProps> = ({ setDrawerState, queueDetails }) => {
  const [modalState, setModalState] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<string>(TAB_CONSTANT.BASIC_INFORMATION);
  const [schemaContext, setSchemaContext] = useState(null);
  const isEditMode = !!queueDetails?._id;
  const formInstance = useForm<any>({
    defaultValues: CALL_QUEUE_INIITAL_VALUES,
    resolver: yupResolver(upsertCallQueueSchema[schemaIndex[activeTab]] as yup.ObjectSchema<any>),
    mode: 'onChange',
    context: { schemaContext },
  });

  const { data: queueInfo, isFetched } = useQuery({
    queryKey: ['getQueueDetailInCallInEdit', queueDetails?._id],
    queryFn: () =>
      callQueueInfo({
        uuid: queueDetails?._id,
      }),
    enabled: !!queueDetails?._id,
    select: (data) => data?.data?.data?.result || {},
  });

  const { settings = {} } = queueDetails || {};

  const { data: scriptList = [] } = useQuery({
    queryKey: ['getScriptListAccToTypeForQueue'],
    queryFn: () => getCallScript(),
    select: (data) => data?.data?.data?.result?.rows?.filter((item: any) => item?.dialMethod === 'QUEUE') || [],
  });


  const queryClient: any = useQueryClient();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { watch, trigger, setValue, reset } = formInstance;
  const handleTabChange = async (nextTab: string) => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const nextIndex = TABS_ORDER.indexOf(nextTab);

    if (nextIndex <= currentIndex) {
      setActiveTab(nextTab); // Going backward, no validation
      return;
    }

    const isValid = await trigger();
    if (isValid) {
      setActiveTab(nextTab); // Forward only if valid
    }
  };

  const handleNext = async () => {
    const currentIndex = TABS_ORDER.indexOf(activeTab);
    const isValid = await trigger();

    if (isValid && currentIndex < TABS_ORDER.length - 1) {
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
    if (!isEditMode) {
      const defaultValues = structuredClone(CALL_QUEUE_INIITAL_VALUES);
      reset({
        ...defaultValues,
        extension: generateRandomExtension(),
        settings: {
          ...defaultValues.settings,
          ring_strategy: {
            ...defaultValues.settings.ring_strategy,
            max_wait_time: {
              ...defaultValues.settings.ring_strategy.max_wait_time,
              after_max_wait_time: {
                ...defaultValues.settings.ring_strategy.max_wait_time.after_max_wait_time,
                type: {
                  label: 'Send to voicemail',
                  value: 'VOICEMAIL',
                },
                value: {
                  label: 'Select',
                  value: '',
                },
              },
            },
          },
        },
      });
      setActiveTab(TAB_CONSTANT.BASIC_INFORMATION);
    }
  }, [isEditMode, reset]);

  useEffect(() => {
    if (getObjectLength(user) && !isEditMode) {
      const { user_info = {} } = user || {};
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('site_uuid', obj);
      setValue('settings.operational_hours.regional', user?.settings?.operational_hours?.regional);
      setValue('settings.ring_strategy.max_wait_time.after_max_wait_time.value', {
        label: 'Select',
        value: user?.user_info?.extension || '',
      });
    }
  }, [user, isEditMode, setValue]);

  useEffect(() => {
    const subscription = watch((value) => {
      setSchemaContext(value);
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const { mutate: callQueueCampaignMutate, isPending } = useMutation({
    mutationFn: upsertCallQueue,
    onSuccess: (data) => {
      if (data.status === 200) {
        if (queueDetails?.uuid) {
          socketEventsManager?.emit('update-queue', {
            data: {
              type: 'update-queue',
              action: 'update-queue',
              value: queueDetails?.extension,
              uuid: queueDetails?.uuid,
              domain: user?.sip_credentials?.domain,
            },
          });
        }
        handleAlert({
          text: data?.data?.message || 'Call queue saved successfully!',
          type: 'success',
        });
        queryClient.invalidateQueries(['callQueueListQueryFn'], { exact: true });
        setDrawerState(false);
      }
    },
  });

  const onSubmit = () => {
    const operational_hours = watch('settings.operational_hours');
    const display_number = watch('settings.display_number');
    const recording = watch('settings.recording');
    const siteUuid = watch('site_uuid');
    const afterMaxWaitTime = watch('settings.ring_strategy.max_wait_time.after_max_wait_time');
    const greetings = watch('greetings');
    const transcription = watch('settings.transcription');
    const ai_call_monitoring = watch('settings.ai_call_monitoring');
    const wrapupTime = watch('settings.wrapup_time');
    const {
      hold = {},
      welcome = {},
      waiting = {},
      ring_tone = {},
      no_agent_available = {},
      all_agent_busy = {},
    } = greetings;
    const { name: countryName, ...otherValues } = operational_hours.regional.country || {};
    const { name: countryCodeName, ...otherCountryCodeValues } =
      operational_hours.regional.country_code || {};
    console.info(countryName, countryCodeName);
    const settings = {
      operational_hours: {
        type: operational_hours?.type,
        value: operational_hours?.value || CUSTOM_HOURS_SCHEDULE_OPTIONS,
        holidays: operational_hours?.holidays?.length
          ? getHolidaysPayload(operational_hours.holidays)
          : [],
        regional: {
          timezone: {
            label: operational_hours?.regional?.timezone?.label || '',
            value: operational_hours?.regional?.timezone?.value || '',
          },
          time_format: parseInt(operational_hours?.regional?.time_format) || 12,
          country_code: otherCountryCodeValues,
          country: otherValues,
        },
        closed_hour_action: {
          type: operational_hours?.closed_hour_action?.type?.value || 'HANGUP',
          value: operational_hours?.closed_hour_action?.value?.value || 'HANGUP',
          enabled: operational_hours?.closed_hour_action?.enabled || false,
          personal: operational_hours?.closed_hour_action?.personal || false,
          type_label: operational_hours?.closed_hour_action?.type?.label,
          label: operational_hours?.closed_hour_action?.value?.label || 'Hangup',
          value_label: operational_hours?.closed_hour_action?.value?.label,
        },
        holidays_action: {
          type: operational_hours?.closed_hour_action?.type?.value || 'HANGUP',
          value: operational_hours?.closed_hour_action?.value?.value || 'HANGUP',
          enabled: operational_hours?.closed_hour_action?.enabled || false,
          personal: operational_hours?.closed_hour_action?.personal || false,
          type_label: operational_hours?.closed_hour_action?.type?.label,
          label: operational_hours?.closed_hour_action?.value?.label || 'Hangup',
          value_label: operational_hours?.closed_hour_action?.value?.label,
        },
      },
      wrapup_time: parseInt(wrapupTime),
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
      ring_strategy: {
        value: watch('settings.ring_strategy.value.value'),
        leave_room_if_no_agent: watch('settings.ring_strategy.leave_room_if_no_agent'),
        max_wait_time: {
          callers: watch('settings.ring_strategy.max_wait_time.callers').value,
          queue_timeout: watch('settings.ring_strategy.max_wait_time.queue_timeout')?.toString(),
          after_max_wait_time: {
            type: afterMaxWaitTime?.type?.value,
            value: afterMaxWaitTime?.value?.value,
            name: afterMaxWaitTime?.value?.label,
            personal: afterMaxWaitTime?.personal,
          },
        },
      },
      media: {
        welcome: {
          enabled: welcome?.enabled || false,
          value: welcome?.value?.value || '',
          label: welcome?.value?.label || '',
        },
        hold: {
          enabled: hold?.enabled || false,
          value: hold?.value?.value || '',
          label: hold?.value?.label || '',
        },
        waiting: {
          enabled: waiting?.enabled || false,
          value: waiting?.value?.value || '',
          label: waiting?.value?.label || '',
        },
        ring_tone: {
          enabled: ring_tone?.enabled || false,
          value: ring_tone?.value?.value || '',
          label: ring_tone?.value?.label || '',
        },
        no_agent_available: {
          enabled: no_agent_available?.enabled || false,
          value: no_agent_available?.value?.value || '',
          label: no_agent_available?.value?.label || '',
        },
        all_agent_busy: {
          enabled: all_agent_busy?.enabled || false,
          value: all_agent_busy?.value?.value || '',
          label: all_agent_busy?.value?.label || '',
        },
      },
    };

    // Remove duplicates from members array before sending payload for safety
    const members =
      watch('members')?.map((m: any) => {
        const { label, value, ring_time, timeout, ...rest } = m;
        console.info(label, value);
        return {
          ...rest,
          timeout: getMemberRingTimeoutValue(ring_time ?? timeout),
        };
      }) || [];
    const uniqueMembers = Array.from(new Map(members.map((m: any) => [m.user_uuid, m])).values());
    const { label, value, ...manager } = watch('manager');
    console.info(label, value);
    const payload = {
      name: watch('name'),
      extension: watch('extension')?.toString() || '',
      description: watch('description'),
      site: {
        name: siteUuid?.label ?? '',
        site_uuid: siteUuid?.value ?? null,
      },
      // site_uuid: siteUuid?.value ?? null,
      settings,
      members: uniqueMembers,
      manager: manager,
      script: watch('script')?.value || '',
      agentDisposition: watch('agentDisposition')?.map(({ _id, disposition }: any) => ({
        _id,
        disposition: {
          name: disposition?.name || '',
        },
      })),
      ...(queueDetails?._id && { uuid: queueDetails._id }),
    };

    callQueueCampaignMutate(payload);
  };

  useEffect(() => {
    if (!isEditMode || !isFetched || !getObjectLength(queueInfo)) return;

    const media = queueInfo?.settings?.media;
    setValue('name', queueInfo?.name);
    setValue('extension', queueInfo?.extension);
    setValue('script_data', queueInfo?.script_data);
    setValue('description', queueInfo?.description);
    setValue('settings.wrapup_time', queueInfo?.settings?.wrapup_time);
    setValue('site_uuid', {
      label: queueInfo?.site_uuid?.name || '',
      value: queueInfo?.site_uuid?.site_uuid || '',
    });
    // Reconstruct members with label and value for UI consistency
    const uniqueMembers = queueInfo?.members
      ? Array.from(new Map(queueInfo.members.map((m: any) => [m.user_uuid, m])).values()).map(
        (m: any) => ({
          ...m,
          label: m.label || m.name || `${m.first_name} ${m.last_name}`,
          value: m.value || m.extension,
          ring_time: getMemberRingTimeOption(m.ring_time ?? m.timeout),
        }),
      )
      : [];
    setValue('members', uniqueMembers);

    // Reconstruct manager with label and value
    if (queueInfo?.manager) {
      setValue('manager', {
        ...queueInfo.manager,
        label:
          queueInfo.manager.label ||
          queueInfo.manager.name ||
          `${queueInfo.manager.first_name} ${queueInfo.manager.last_name}`,
        value: queueInfo.manager.value || queueInfo.manager.extension,
      });
    }

    setValue('greetings', {
      welcome: {
        enabled: media?.welcome?.enabled || false,
        value: {
          label: media?.welcome?.label || '',
          value: media?.welcome?.value || '',
        },
      },
      hold: {
        enabled: media?.hold?.enabled || false,
        value: {
          label: media?.hold?.label || '',
          value: media?.hold?.value,
        },
      },
      waiting: {
        enabled: media?.waiting?.enabled || false,
        value: {
          label: media?.waiting?.label || '',
          value: media?.waiting?.value,
        },
      },
      ring_tone: {
        enabled: media?.ring_tone?.enabled || false,
        value: {
          label: media?.ring_tone?.label || '',
          value: media?.ring_tone?.value,
        },
      },
      no_agent_available: {
        enabled: media?.no_agent_available?.enabled || false,
        value: {
          label: media?.no_agent_available?.label || '',
          value: media?.no_agent_available?.value,
        },
      },
      all_agent_busy: {
        enabled: media?.all_agent_busy?.enabled || false,
        value: {
          label: media?.all_agent_busy?.label || '',
          value: media?.all_agent_busy?.value,
        },
      },
    });
    const operational_hours = queueInfo?.settings?.operational_hours;
    const recording = queueInfo?.settings?.recording;
    const display_number = queueInfo?.settings?.display_number;
    const ring_strategy = queueInfo?.settings?.ring_strategy;
    const transcription = queueInfo?.settings?.transcription;
    const ai_call_monitoring = queueInfo?.settings?.ai_call_monitoring;
    const wrapup_time = queueInfo?.settings?.wrapup_time;

    const ringStrategyLabel = CALL_DISTRIBUTION_DATA.find(
      (item: any) => item?.value === ring_strategy?.value,
    )?.label;
    console.log(ringStrategyLabel, 'ringStrategyLabelringStrategyLabel', queueInfo?.settings);

    const scriptLabel = scriptList?.find((item: any) => item._id === queueInfo?.script)?.name;
    setValue('script', { label: scriptLabel || '', value: queueInfo?.script || '' });
    setValue('script_enabled', !!queueInfo?.script);

    setValue('agentDisposition', queueInfo?.agentDisposition || []);

    const settingsValues = {
      operational_hours: {
        type: operational_hours?.type || '24_hours',
        value: operational_hours?.value,
        holidays:
          operational_hours?.holidays && operational_hours?.holidays?.length
            ? getHolidaysFormVal(operational_hours?.holidays)
            : [],
        regional: {
          ...operational_hours?.regional,
          timezone: {
            label:
              operational_hours?.regional?.timezone?.label ||
              operational_hours?.regional?.timezone ||
              '',
            value:
              operational_hours?.regional?.timezone?.value ||
              operational_hours?.regional?.timezone ||
              '',
          },
          country: {
            label:
              operational_hours?.regional?.country?.label ||
              operational_hours?.regional?.country?.value ||
              operational_hours?.regional?.country ||
              '',
            value:
              operational_hours?.regional?.country?.value ||
              operational_hours?.regional?.country ||
              '',
          },
          country_code: {
            label:
              operational_hours?.regional?.country_code?.label ||
              operational_hours?.regional?.country_code?.value ||
              operational_hours?.regional?.country_code ||
              '',
            value:
              operational_hours?.regional?.country_code?.value ||
              operational_hours?.regional?.country_code ||
              '',
          },
        },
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
        holidays_action: {
          type: {
            label: operational_hours?.holidays_action?.type_label || '',
            value: operational_hours?.holidays_action?.type || '',
          },
          value: {
            label: operational_hours?.holidays_action?.value_label || '',
            value: operational_hours?.holidays_action?.value || '',
          },
          enabled: operational_hours?.holidays_action?.enabled,
          personal: operational_hours?.holidays_action?.personal,
        },
      },
      recording: recording,
      display_number: {
        incoming: display_number?.incoming,
        masking: {
          type: {
            label: display_number?.masking?.label || 'None',
            value: display_number?.masking?.type || 'N',
          },
          value: display_number?.masking?.value || '',
        },
      },
      ring_strategy: {
        value: { label: ringStrategyLabel || '', value: ring_strategy?.value },
        leave_room_if_no_agent: ring_strategy?.leave_room_if_no_agent,
        max_wait_time: {
          callers: {
            label: ring_strategy?.max_wait_time?.callers,
            value: ring_strategy?.max_wait_time?.callers,
          },
          queue_timeout: Number(ring_strategy?.max_wait_time?.queue_timeout || 0),

          after_max_wait_time: {
            personal: ring_strategy?.max_wait_time?.after_max_wait_time?.personal,
            name: ring_strategy?.max_wait_time?.after_max_wait_time?.name || '',
            type: {
              label: callForwardingOptions?.find((option) => option.value === ring_strategy?.max_wait_time?.after_max_wait_time?.type)?.label || '',
              value: ring_strategy?.max_wait_time?.after_max_wait_time?.type || '',
            },
            value: {
              label: ring_strategy?.max_wait_time?.after_max_wait_time?.name || '',
              value: ring_strategy?.max_wait_time?.after_max_wait_time?.value || '',
            },
          },
        },
      },
      transcription: transcription,
      ai_call_monitoring: ai_call_monitoring,
      wrapup_time: wrapup_time,
    };

    setValue('settings', settingsValues);
  }, [isEditMode, isFetched, queueInfo, scriptList, setValue]);
  return (
    <>
      <FormProvider {...formInstance}>
        <form
          onSubmit={formInstance.handleSubmit(onSubmit)}
          className="flex h-full min-h-0 w-full flex-col justify-between gap-3 pt-2 sm:gap-4 sm:pt-3"
        >
          <Tabs
            value={activeTab}
            onValueChange={handleTabChange}
            className="flex min-h-0 w-full flex-1 flex-col gap-3"
          >
            <div className="w-full overflow-x-auto overflow-y-hidden border-b border-gray-200">
              <TabsList className="flex min-h-11 w-max min-w-full rounded-none p-0 text-center text-sm font-semibold">
                {Object.entries(TAB_CONSTANT).map(([key, value]) => (
                  <TabsTrigger
                    key={key}
                    value={value}
                    className="relative flex h-full shrink-0 cursor-pointer gap-1 rounded-none border-b-2 px-4 py-3 font-semibold whitespace-nowrap text-gray-700 data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:shadow-2xs sm:px-6"
                  >
                    {value}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value={TAB_CONSTANT.BASIC_INFORMATION} className="mt-0 min-h-0 flex-1">
              <BasicInformation {...{ queueDetails }} />
            </TabsContent>
            <TabsContent value={TAB_CONSTANT.ADD_MEMBERS} className="mt-0 min-h-0 flex-1">
              <AddMembers />
            </TabsContent>
            <TabsContent value={TAB_CONSTANT.SETTINGS} className="mt-0 min-h-0 flex-1">
              <div className="h-full min-h-0 overflow-y-auto pr-1">
                <CommonSettingPermission
                  isChooseTemplate={false}
                  customClass="h-full min-h-0"
                  data={{ settings }}
                />
              </div>
            </TabsContent>
            <TabsContent
              value={TAB_CONSTANT.GREETING_NOTIFICATION}
              className="mt-0 min-h-0 flex-1"
            >
              <GreetingNotification />
            </TabsContent>
            <TabsContent value={TAB_CONSTANT.RING_STRATEGY} className="mt-0 min-h-0 flex-1">
              <RingStrategy />
            </TabsContent>
            <TabsContent value={TAB_CONSTANT.QUEUE_SETTINGS} className="mt-0 min-h-0 flex-1">
              <QueueSettings {...{ scriptList, setModalState }} />
            </TabsContent>
          </Tabs>

          <div className="flex flex-nowrap items-center justify-between gap-2 border-t border-gray-200 pt-3 sm:justify-end sm:pt-4">
            <Button
              type="button"
              variant={'transparent'}
              onClick={() => setDrawerState(false)}
              className="min-w-0 flex-1 px-3 sm:flex-none"
            >
              Cancel
            </Button>
            <Button
              variant={'outline'}
              type="button"
              onClick={handlePrev}
              disabled={activeTab === TABS_ORDER[0]}
              className="min-w-0 flex-1 px-3 sm:flex-none"
            >
              Prev
            </Button>
            {activeTab !== TAB_CONSTANT.GREETING_NOTIFICATION && (
              <Button
                variant={'outline'}
                type="button"
                onClick={handleNext}
                className="min-w-0 flex-1 px-3 sm:flex-none"
              >
                Next
              </Button>
            )}
            {activeTab === TAB_CONSTANT.GREETING_NOTIFICATION && (
              <Button
                variant={'outline'}
                type="submit"
                disabled={isPending}
                className="min-w-0 flex-1 px-3 sm:flex-none"
              >
                {isPending ? 'Submiting...' : 'Submit'}
              </Button>
            )}
          </div>
        </form>
      </FormProvider>
      {modalState && (
        <DispositionModal modalState={modalState} setModalState={() => setModalState(false)} />
      )}
    </>
  );
};

export default AddCallQueue;
