import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Icon } from '@/assets/icons/icon';
import {
  BookOpen,
  ChevronDown,
  Clock3,
  MessageSquare,
  Settings,
  Zap,
  Globe,
  Check,
  FileText,
  Upload,
  Info,
  HelpCircle,
  Stethoscope,
  Home,
  type LucideIcon,
  Briefcase,
  Edit3,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useForm, FormProvider } from 'react-hook-form';
import { useQuery, useMutation, useQueries } from '@tanstack/react-query';
import {
  AIUserKnowledgeBase,
  siteList,
  forwardActionType,
  getGreetings,
  createAIAgent,
  getAIAgentToken,
  updateAIAgent,
  getAIAgentType,
} from '@/services/api';
import {
  voiceOptions,
  languageOptions,
  spanishVoiceOptions,
  hindiVoiceOptions,
} from '../constants';
import RegionalModal from '@/components/common-settings/regional-dialog';
import BussinessHoursModal from '@/components/custom/bussiness-hours-dialog';
import { OPERATIONAL_HOURS } from '@/components/common-settings/constants';
import { getWeeklyScheduleName } from '@/components/common-settings';
import ForwardingActions, {
  callForwardAgentAI,
  callForwardingOptions,
} from '@/components/custom/forwarding-actions';
import { handleAlert } from '@/lib/utils';
import {
  hasCompleteRegionalSettings,
  normalizeRegionalSettings,
  withRegionalSettingsFallback,
} from '@/lib/regional-settings';
import { useUser } from '@/hooks/use-user';
import moment from 'moment';
import CustomSelect from '@/components/custom/custom-select';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type DetailField = 'name' | 'dob' | 'phone' | 'email' | 'address';
type ForwardCallState = {
  enabled?: boolean;
  type?: {
    label?: string;
    value?: string;
  };
  value?: {
    label?: string;
    value?: string;
  };
  personal?: boolean;
};
const cloneForwardCallState = (value?: ForwardCallState | null): ForwardCallState =>
  value ? (JSON.parse(JSON.stringify(value)) as ForwardCallState) : {};
const DETAIL_FIELDS: DetailField[] = ['name', 'dob', 'phone', 'email', 'address'];
const ensureNameMandatory = (details: DetailField[] = []) => {
  const set = new Set<DetailField>(['name', ...details]);
  return DETAIL_FIELDS.filter((field) => set.has(field));
};
const ensureNameAndPhoneMandatory = (details: DetailField[] = []) => {
  const set = new Set<DetailField>(['name', 'phone', ...details]);
  return DETAIL_FIELDS.filter((field) => set.has(field));
};

const REALTIME_PREVIEW_VOICES = [
  'alloy',
  'ash',
  'ballad',
  'coral',
  'echo',
  'sage',
  'shimmer',
  'verse',
] as const;

const LEGACY_PERSONA_TO_REALTIME_VOICE: Record<string, (typeof REALTIME_PREVIEW_VOICES)[number]> = {
  'en-us-avamultilingualneural': 'alloy',
  'en-us-andrewmultilingualneural': 'ash',
  'en-us-amandamultilingualneural': 'ballad',
  'en-us-adammultilingualneural': 'coral',
  'en-us-christophermultilingualneural': 'echo',
  'en-us-derekmultilingualneural': 'sage',
  'en-us-steffanmultilingualneural': 'shimmer',
  'en-us-nancymultilingualneural': 'verse',
  'es-es-abrilneural': 'alloy',
  'es-es-eliasneural': 'ash',
  'es-es-arnauneural': 'ballad',
  'es-es-laianeural': 'coral',
  'es-es-estrellaneural': 'echo',
  'es-es-darioneural': 'sage',
  'hi-in-aaravneural': 'alloy',
  'hi-in-ananyaneural': 'ash',
  'hi-in-kavyaneural': 'ballad',
  'hi-in-madhurneural': 'coral',
  'hi-in-rehaanneural': 'echo',
  'hi-in-aartineural': 'sage',
  'hi-in-arjunneural': 'shimmer',
  'hi-in-kunalneural': 'verse',
};

const isRealtimePreviewVoice = (
  voiceValue: string,
): voiceValue is (typeof REALTIME_PREVIEW_VOICES)[number] => {
  return (REALTIME_PREVIEW_VOICES as readonly string[]).includes(voiceValue);
};

const normalizeStoredVoiceValue = (voiceValue: unknown) => {
  const normalized = String(voiceValue || '')
    .trim()
    .toLowerCase();
  if (!normalized) return voiceOptions[0].value;
  if (isRealtimePreviewVoice(normalized)) return normalized;
  const mapped = LEGACY_PERSONA_TO_REALTIME_VOICE[normalized];
  if (mapped) return mapped;
  return voiceOptions[0].value;
};

const DEFAULT_WIDGET_COLORS = {
  headerBackground: '#171717',
  bubbleBackground: '#e9e9e9',
  bubbleText: '#171717',
  chatIcon: '#171717',
  sendButton: '#171717',
  loader: '#171717',
};

type AiAgentDraftState = {
  currentStep: number;
  agentName: string;
  greetingText: string;
  systemPrompt: string;
  enableTranscripts: boolean;
  enableCallMonitoring: boolean;
  temperature: string;
  maxSessionDuration: number;
  idleReminder: number;
  idleReminderRetry: number;
  detailsToCollect: {
    data_agent_uuid: string;
    details_to_collect: DetailField[];
  };
  isDataCollectionEnabled: boolean;
  selectedLanguage: string;
  selectedPersona: string;
  selectedCompanyDetailsKb: string[];
  selectedWebsiteKb: string[];
  selectedDocumentKb: string[];
  selectedLocationId: string;
  selectedTopicId: string;
  enableHumanHandoff: boolean;
  enableCallbackScheduling: boolean;
  widgetColors: {
    headerBackground: string;
    bubbleBackground: string;
    bubbleText: string;
    chatIcon: string;
    sendButton: string;
    loader: string;
  };
  formValues?: any;
  selectedManagerId?: string;
};

const STEP_ITEMS: Array<{ title: string; subtitle: string; icon: LucideIcon }> = [
  { title: 'Welcome greeting', subtitle: 'First message', icon: MessageSquare },
  // { title: 'Tone and personality', subtitle: 'Select AI voice', icon: UserRound },
  { title: 'Company description', subtitle: 'Business details', icon: BookOpen },
  { title: 'Location & hours', subtitle: 'When and where', icon: Clock3 },
  { title: 'Hand Off & Callback', subtitle: 'Forwarding rules', icon: Zap },
  { title: 'Advanced config', subtitle: 'Data & tracking', icon: Settings },
];

const TEMPERATURE_OPTIONS = ['Low (More consistent)', 'Medium (Balanced)', 'High (More creative)'];
const MAX_SESSION_DURATION_OPTIONS = [5, 10, 15, 30, 45, 60, 0];
const DEFAULT_MAX_SESSION_DURATION_MINUTES = 30;
const IDLE_REMINDER_OPTIONS = [60, 120, 180, 240, 300, 360, 420, 480, 540, 600];
const DEFAULT_IDLE_REMINDER_SECONDS = 60;
const IDLE_REMINDER_RETRY_OPTIONS = [0, 1, 2, 3, 4, 5];
const DEFAULT_IDLE_REMINDER_RETRY = 2;

const TEMPERATURE_MAP: Record<string, string> = {
  'Low (More consistent)': 'low',
  'Medium (Balanced)': 'medium',
  'High (More creative)': 'high',
};

const normalizeTemperatureOption = (value: unknown): string => {
  const normalizedValue = String(value || '').trim();
  if (TEMPERATURE_OPTIONS.includes(normalizedValue)) return normalizedValue;
  if (normalizedValue === 'Balanced') return 'Medium (Balanced)';

  return (
    Object.entries(TEMPERATURE_MAP).find(
      ([, mappedValue]) => mappedValue === normalizedValue,
    )?.[0] || TEMPERATURE_OPTIONS[0]
  );
};

const getClosestSessionDurationOption = (value: number): number =>
  MAX_SESSION_DURATION_OPTIONS.filter((minutes) => minutes > 0).reduce((closest, current) =>
    Math.abs(current - value) < Math.abs(closest - value) ? current : closest,
  );

const normalizeMaxSessionDurationMinutes = (value: unknown): number => {
  const normalizedValue = Number(value);
  if (!Number.isFinite(normalizedValue)) return DEFAULT_MAX_SESSION_DURATION_MINUTES;
  if (MAX_SESSION_DURATION_OPTIONS.includes(normalizedValue)) return normalizedValue;

  // Backward compatibility for second-based stored values.
  const convertedMinutes = normalizedValue / 60;
  if (normalizedValue >= 300 && MAX_SESSION_DURATION_OPTIONS.includes(convertedMinutes)) {
    return convertedMinutes;
  }

  if (normalizedValue >= 300) return getClosestSessionDurationOption(convertedMinutes);
  return getClosestSessionDurationOption(normalizedValue);
};

const formatMaxSessionDuration = (minutes: number): string => {
  if (minutes === 0) return 'No limit';
  if (minutes === 60) return '1 hour';
  return `${minutes} min`;
};

const getClosestIdleReminderOption = (value: number): number =>
  IDLE_REMINDER_OPTIONS.filter((seconds) => seconds > 0).reduce((closest, current) =>
    Math.abs(current - value) < Math.abs(closest - value) ? current : closest,
  );

const normalizeIdleReminderSeconds = (value: unknown): number => {
  const normalizedValue = Number(value);
  if (!Number.isFinite(normalizedValue)) return DEFAULT_IDLE_REMINDER_SECONDS;
  if (IDLE_REMINDER_OPTIONS.includes(normalizedValue)) return normalizedValue;
  if (normalizedValue <= 0) return DEFAULT_IDLE_REMINDER_SECONDS;

  return getClosestIdleReminderOption(normalizedValue);
};

const formatIdleReminder = (seconds: number): string => {
  return `${seconds / 60} min`;
};

const getClosestIdleReminderRetryOption = (value: number): number =>
  IDLE_REMINDER_RETRY_OPTIONS.reduce((closest, current) =>
    Math.abs(current - value) < Math.abs(closest - value) ? current : closest,
  );

const normalizeIdleReminderRetry = (value: unknown): number => {
  const normalizedValue = Number(value);
  if (!Number.isFinite(normalizedValue)) return DEFAULT_IDLE_REMINDER_RETRY;
  if (IDLE_REMINDER_RETRY_OPTIONS.includes(normalizedValue)) return normalizedValue;
  if (normalizedValue <= 0) return 0;

  return getClosestIdleReminderRetryOption(normalizedValue);
};

const formatIdleReminderRetry = (count: number): string => {
  if (count === 0) return 'No retries';
  return String(count);
};

// const VOICE_EMOJI_MAP: Record<string, string> = {
//   Ava: '👩',
//   Andrew: '👨',
//   Amanda: '👩‍💼',
//   Adam: '👨‍💼',
//   Christopher: '👨‍💻',
//   Derek: '👨‍🔬',
//   Steffan: '👨‍🎨',
//   Nancy: '👩‍🏫',
//   // Spanish
//   Abril: '👩',
//   Elias: '👨',
//   Arnau: '👨',
//   Laia: '👩',
//   Estrella: '👩',
//   Dario: '👨',
//   // Hindi
//   Aarav: '👨',
//   Ananya: '👩',
//   Kavya: '👩',
//   Madhur: '👨',
//   Rehaan: '👨',
//   Aarti: '👩',
//   Arjun: '👨',
//   Kunal: '👨',
// };

const ICON_MAP: Record<string, LucideIcon> = {
  'customer-support-chat': MessageSquare,
  'healthcare-chat': Stethoscope,
  'real-estate-chat': Home,
  'legal-services-chat': Briefcase,
  'finance-banking-chat': Briefcase,
  voice: Briefcase,
};

const DEFAULT_GREETING =
  'Thanks for calling Western Care Dental. I am an AI Agent and can help answer any questions you have about our clinic, the services we provide or direct the call to specific users or departments. How can I help you?';

const DEFAULT_DETAILS_TO_COLLECT = {
  data_agent_uuid: '',
  details_to_collect: ['dob', 'email', 'address'] as DetailField[],
};

const normalizeKnowledgeBaseSelection = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const getForwardValueFieldLabel = (type?: string) => {
  switch (type) {
    case 'GREETING':
      return 'Announcement';
    case 'EXTENSION':
      return 'Extension';
    case 'VOICEMAIL':
      return 'Voicemail';
    case 'DEPARTMENT':
      return 'Group';
    case 'IVR':
      return 'IVR';
    case 'QUEUE':
      return 'Queue';
    case 'PHONE':
      return 'Phone Number';
    default:
      return 'Destination';
  }
};
const getForwardDestinationValue = (forwardCall?: ForwardCallState | any) =>
  String((forwardCall as any)?.value?.value ?? (forwardCall as any)?.value ?? '').trim();
const getConfigureForwardTypeLabel = (type?: string) =>
  (callForwardAgentAI as any[]).find((opt: any) => opt.value === type)?.label || type || 'Hangup';

import { useLocation, useNavigate } from 'react-router-dom';
import { useGetExtensions } from '@/hooks/common';
import useDebounce from '@/hooks/use-debounce';
import { usePaginatedUsers } from '@/hooks/use-paginated-users';

const getManagerUserRole = (user: any) =>
  String(
    user?.custom_role_data?.name ||
      user?.customRoleData?.name ||
      user?.role_data?.name ||
      user?.roleData?.name ||
      user?.role?.name ||
      user?.role_name ||
      (typeof user?.role === 'string' ? user.role : ''),
  )
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-');

const getManagerUserId = (user: any) =>
  String(user?.uuid || user?.user_uuid || user?.userId || user?.id || user?._id || '').trim();

const ConfigureAiAgent = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useUser();
  // const onClose = () => navigate(-1);

  const {
    rowData = {},
    initialTemplateName = '',
    initialTopicId = '',
    systemPrompt: locSystemPrompt = '',
    firstMessage = '',
    ingestionIdCreated = '',
    sourceType = '',
    hasWebsite,
    hasPdf,
    openConfigureAiAgent = false,
    returnToStep = 0,
    preselectKnowledgeBase = null,
    aiAgentDraft = null,
  } = location.state || {};

  console.log(location?.state, 'initialTopicId');

  const { formData: initialData = {} } = rowData || {};

  const isEdit = Boolean(initialData?.id || initialData?.agent_uuid || rowData?.isEdit);
  const [currentStep, setCurrentStep] = useState(
    Number.isFinite(aiAgentDraft?.currentStep) ? Number(aiAgentDraft?.currentStep) : 0,
  );
  console.log(currentStep, 'currentStepcurrentStep', initialData);

  const [agentName, setAgentName] = useState(
    aiAgentDraft?.agentName ?? initialData?.agentName ?? initialTemplateName ?? '',
  );
  const [greetingText, setGreetingText] = useState(
    aiAgentDraft?.greetingText ?? initialData?.firstMessage ?? firstMessage ?? '',
  );
  const [systemPrompt, setSystemPrompt] = useState(
    aiAgentDraft?.systemPrompt ?? initialData?.systemPrompt ?? locSystemPrompt ?? '',
  );

  const [enableTranscripts, setEnableTranscripts] = useState(
    aiAgentDraft?.enableTranscripts ?? initialData?.forward_call_actions?.transcription ?? true,
  );
  const [enableCallMonitoring] = useState(
    aiAgentDraft?.enableCallMonitoring ??
      initialData?.forward_call_actions?.ai_call_monitoring ??
      true,
  );
  const [temperature, setTemperature] = useState(
    normalizeTemperatureOption(
      aiAgentDraft?.temperature ?? initialData?.forward_call_actions?.temperature,
    ),
  );
  const [maxSessionDuration, setMaxSessionDuration] = useState<number>(() => {
    if (
      aiAgentDraft?.maxSessionDuration !== undefined &&
      aiAgentDraft?.maxSessionDuration !== null
    ) {
      return normalizeMaxSessionDurationMinutes(aiAgentDraft.maxSessionDuration);
    }

    return normalizeMaxSessionDurationMinutes(
      initialData?.forward_call_actions?.maxSessionDuration ??
        initialData?.forward_call_actions?.max_session_duration,
    );
  });
  const [idleReminder, setIdleReminder] = useState<number>(() => {
    if (aiAgentDraft?.idleReminder !== undefined && aiAgentDraft?.idleReminder !== null) {
      return normalizeIdleReminderSeconds(aiAgentDraft.idleReminder);
    }

    return normalizeIdleReminderSeconds(
      initialData?.forward_call_actions?.idleReminder ??
        initialData?.forward_call_actions?.idle_reminder,
    );
  });
  const [idleReminderRetry, setIdleReminderRetry] = useState<number>(() => {
    if (aiAgentDraft?.idleReminderRetry !== undefined && aiAgentDraft?.idleReminderRetry !== null) {
      return normalizeIdleReminderRetry(aiAgentDraft.idleReminderRetry);
    }

    return normalizeIdleReminderRetry(
      initialData?.forward_call_actions?.idleReminderRetry ??
        initialData?.forward_call_actions?.idle_reminder_retry,
    );
  });

  const initialDetails = useMemo(() => {
    const detailsArr =
      initialData?.forward_call_actions?.data_agent?.details_to_collect ||
      initialData?.forward_call_actions?.detailsToCollect ||
      DEFAULT_DETAILS_TO_COLLECT.details_to_collect;

    return {
      data_agent_uuid: '',
      details_to_collect: ensureNameAndPhoneMandatory(detailsArr as DetailField[]),
    };
  }, [initialData]);

  const initialDataCollectionEnabled = useMemo(() => {
    const savedEnabled = initialData?.forward_call_actions?.data_agent?.data_collection;
    if (typeof savedEnabled === 'boolean') return savedEnabled;

    const dataAgentDetails = initialData?.forward_call_actions?.data_agent?.details_to_collect;
    if (Array.isArray(dataAgentDetails)) return dataAgentDetails.some((field) => field !== 'name');

    const legacyDetails = initialData?.forward_call_actions?.detailsToCollect;
    if (Array.isArray(legacyDetails)) return legacyDetails.some((field) => field !== 'name');

    return true;
  }, [initialData]);

  const [isDataCollectionEnabled, setIsDataCollectionEnabled] = useState(
    aiAgentDraft?.isDataCollectionEnabled ??
      (Array.isArray(aiAgentDraft?.detailsToCollect?.details_to_collect)
        ? aiAgentDraft.detailsToCollect.details_to_collect.some(
            (field: DetailField) => field !== 'name',
          )
        : initialDataCollectionEnabled),
  );

  const [detailsToCollect, setDetailsToCollect] = useState(
    aiAgentDraft?.detailsToCollect
      ? {
          ...aiAgentDraft.detailsToCollect,
          details_to_collect: ensureNameAndPhoneMandatory(
            (aiAgentDraft.detailsToCollect.details_to_collect || []) as DetailField[],
          ),
        }
      : initialDetails,
  );
  const [selectedLanguage, setSelectedLanguage] = useState(
    aiAgentDraft?.selectedLanguage ?? initialData?.language ?? languageOptions[0].value,
  );
  const [selectedPersona, setSelectedPersona] = useState(() =>
    normalizeStoredVoiceValue(
      aiAgentDraft?.selectedPersona ?? initialData?.agentVoice ?? voiceOptions[0].value,
    ),
  );
  const [selectedCompanyDetailsKb, setSelectedCompanyDetailsKb] = useState(
    aiAgentDraft?.selectedCompanyDetailsKb ??
      normalizeKnowledgeBaseSelection(initialData?.text_uuid),
  );
  const [selectedWebsiteKb, setSelectedWebsiteKb] = useState(
    aiAgentDraft?.selectedWebsiteKb ?? normalizeKnowledgeBaseSelection(initialData?.url_uuid),
  );
  const [selectedDocumentKb, setSelectedDocumentKb] = useState(
    aiAgentDraft?.selectedDocumentKb ?? normalizeKnowledgeBaseSelection(initialData?.pdf_uuid),
  );
  const [selectedLocationId, setSelectedLocationId] = useState(
    aiAgentDraft?.selectedLocationId ?? initialData?.site_uuid ?? '',
  );

  const [selectedTopicId, setSelectedTopicId] = useState(
    aiAgentDraft?.selectedTopicId ?? initialTopicId ?? '',
  );
  const initialEnableHumanHandoff =
    aiAgentDraft?.enableHumanHandoff ??
    initialData?.forward_call_actions?.enableHumanHandoff ??
    initialData?.forward_call_actions?.enable_human_handoff ??
    true;
  const initialEnableCallbackScheduling =
    aiAgentDraft?.enableCallbackScheduling ??
    initialData?.forward_call_actions?.enableCallbackScheduling ??
    initialData?.forward_call_actions?.enable_callback_scheduling ??
    false;
  const [enableHumanHandoff, setEnableHumanHandoff] = useState(initialEnableHumanHandoff);
  const [enableCallbackScheduling, setEnableCallbackScheduling] = useState(
    initialEnableCallbackScheduling,
  );
  const [selectedManagerId, setSelectedManagerId] = useState<string>(
    aiAgentDraft?.selectedManagerId ??
      initialData?.forward_call_actions?.manager?.id ??
      initialData?.forward_call_actions?.manager?.manager_id ??
      '',
  );
  const [managerSearch, setManagerSearch] = useState('');

  // console.log(selectedTopicId, 'selectedTopicId', initialData);

  const [isTemplateDropdownOpen, setIsTemplateDropdownOpen] = useState(false);
  const [widgetColors] = useState({
    headerBackground:
      aiAgentDraft?.widgetColors?.headerBackground ||
      initialData?.widgetHeaderColor ||
      DEFAULT_WIDGET_COLORS.headerBackground,
    bubbleBackground:
      aiAgentDraft?.widgetColors?.bubbleBackground ||
      initialData?.widgetBubbleBackground ||
      DEFAULT_WIDGET_COLORS.bubbleBackground,
    bubbleText:
      aiAgentDraft?.widgetColors?.bubbleText ||
      initialData?.widgetBubbleTextColor ||
      DEFAULT_WIDGET_COLORS.bubbleText,
    chatIcon:
      aiAgentDraft?.widgetColors?.chatIcon ||
      initialData?.widgetIconColor ||
      DEFAULT_WIDGET_COLORS.chatIcon,
    sendButton:
      aiAgentDraft?.widgetColors?.sendButton ||
      initialData?.widgetSendButtonColor ||
      DEFAULT_WIDGET_COLORS.sendButton,
    loader:
      aiAgentDraft?.widgetColors?.loader ||
      initialData?.widgetLoaderColor ||
      DEFAULT_WIDGET_COLORS.loader,
  });

  const [isLanguageDropdownOpen, setIsLanguageDropdownOpen] = useState(false);

  const [modalState, setModalState] = useState({
    regionalModal: false,
    bussinessHoursModal: false,
    humanHandoffModal: false,
  });
  const [isForwardDestinationModalOpen, setIsForwardDestinationModalOpen] = useState(false);
  const [forwardDestinationSnapshot, setForwardDestinationSnapshot] =
    useState<ForwardCallState | null>(null);
  const isForwardModalSavingRef = useRef(false);
  const [bussinessHourError, setBussinessHourError] = useState<string | null>('');
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [invalidStepIndexes, setInvalidStepIndexes] = useState<number[]>([]);
  const userRegionalSettings = user?.settings?.operational_hours?.regional;
  const formattedOperationalHours = useMemo(() => {
    const rawHours = initialData?.forward_call_actions?.condition?.operational_hours;
    const operationalHours = rawHours
      ? {
          ...rawHours,
          closed_hour_action: {
            enabled: rawHours.closed_hour_action?.enabled ?? false,
            personal: rawHours.closed_hour_action?.personal ?? true,
            type:
              typeof rawHours.closed_hour_action?.type === 'object'
                ? rawHours.closed_hour_action.type
                : {
                    value: rawHours.closed_hour_action?.type || '',
                    label:
                      rawHours.closed_hour_action?.type_label ||
                      rawHours.closed_hour_action?.type ||
                      '',
                  },
            value:
              typeof rawHours.closed_hour_action?.value === 'object'
                ? rawHours.closed_hour_action.value
                : {
                    value: rawHours.closed_hour_action?.value || '',
                    label:
                      rawHours.closed_hour_action?.value_label ||
                      rawHours.closed_hour_action?.value ||
                      '',
                  },
          },
        }
      : OPERATIONAL_HOURS;

    return withRegionalSettingsFallback(operationalHours, userRegionalSettings);
  }, [initialData, userRegionalSettings]);
  const draftForwardCall = aiAgentDraft?.formValues?.callRules?.forwardCall;
  const draftOperationalHours = aiAgentDraft?.formValues?.settings?.operational_hours;
  const initialOperationalHours = useMemo(
    () =>
      withRegionalSettingsFallback(
        draftOperationalHours || formattedOperationalHours,
        userRegionalSettings,
      ),
    [draftOperationalHours, formattedOperationalHours, userRegionalSettings],
  );

  const formInstance = useForm({
    defaultValues: {
      settings: {
        operational_hours: initialOperationalHours,
      },
      callRules: {
        forwardCall: {
          enabled: draftForwardCall?.enabled ?? true,
          type: {
            label:
              draftForwardCall?.type?.label ||
              (initialData?.forward_call_actions?.call_handling?.business_hours?.type
                ? (callForwardingOptions as any[]).find(
                    (opt: any) =>
                      opt.value ===
                      initialData?.forward_call_actions?.call_handling?.business_hours?.type,
                  )?.label || 'Forward to Queue'
                : 'Forward to Queue'),
            value:
              draftForwardCall?.type?.value ||
              initialData?.forward_call_actions?.call_handling?.business_hours?.type ||
              'QUEUE',
          },
          value: {
            label:
              draftForwardCall?.value?.label ||
              initialData?.forward_call_actions?.call_handling?.business_hours?.label ||
              '',
            value:
              draftForwardCall?.value?.value ||
              initialData?.forward_call_actions?.call_handling?.business_hours?.value ||
              '',
          },
          personal:
            typeof draftForwardCall?.personal === 'boolean'
              ? draftForwardCall.personal
              : !initialData?.forward_call_actions?.call_handling?.business_hours?.value,
        },
      },
    },
    mode: 'onChange',
  });

  const { data: agentTypeData } = useQuery({
    queryKey: ['getAIAgentType'],
    queryFn: () => getAIAgentType({ type: 'chat' }),
    select: (data: any) => {
      return data?.data || [];
    },
  });

  const dynamicTopics = useMemo(() => {
    const rawApiData = agentTypeData || [];
    if (rawApiData.length === 0) return [];

    return rawApiData.map((item: any) => ({
      id: item.value,
      agentType: item.value,
      title: item.label,
      icon: ICON_MAP[item.value] || Briefcase,
      description: item.welcome_greeting,
      systemPrompt: item.systemPrompt,
    }));
  }, [agentTypeData]);

  useEffect(() => {
    if (isEdit && initialData && dynamicTopics.length > 0) {
      const topic = dynamicTopics.find((t: any) => t.agentType === initialData.agentType);
      if (topic) setSelectedTopicId(topic.id);
    }
  }, [isEdit, initialData, dynamicTopics]);

  const {
    watch,
    setValue,
    formState: { errors },
    reset,
  } = formInstance;

  useEffect(() => {
    if (selectedLocationId === 'none' || !hasCompleteRegionalSettings(userRegionalSettings)) {
      return;
    }

    const regionalFieldName = 'settings.operational_hours.regional' as const;
    const currentRegionalSettings = formInstance.getValues(regionalFieldName);
    if (
      hasCompleteRegionalSettings(currentRegionalSettings) ||
      formInstance.getFieldState(regionalFieldName).isDirty
    ) {
      return;
    }

    setValue(regionalFieldName, normalizeRegionalSettings(userRegionalSettings), {
      shouldDirty: false,
      shouldValidate: true,
    });
    setStepErrors((prev) => ({ ...prev, regionalSettings: '' }));
  }, [formInstance, selectedLocationId, setValue, userRegionalSettings]);
  const [committedForwardState, setCommittedForwardState] = useState<ForwardCallState>(() =>
    cloneForwardCallState(formInstance.getValues('callRules.forwardCall') as ForwardCallState),
  );
  const queueSiteUuid =
    selectedLocationId && selectedLocationId !== 'none' ? selectedLocationId : undefined;
  const forwardTypeQueries = useQueries({
    queries: ['EXTENSION', 'DEPARTMENT', 'IVR', 'QUEUE'].map((type) => ({
      queryKey: ['aiAgentForwardTypeOptions', queueSiteUuid || 'all', type],
      queryFn: () =>
        forwardActionType({
          page: 1,
          limit: 1000,
          filters: [],
          search: '',
          site_uuid: queueSiteUuid,
          type,
        }),
      select: (data: any) => data?.data?.data?.result?.rows || [],
    })),
  });
  const [extensionOptions = [], departmentOptions = [], IVROptions = [], queueOptions = []] =
    forwardTypeQueries.map((query: any) => query.data || []);
  const { data: greetingOptions = [] } = useQuery({
    queryKey: ['aiAgentForwardGreetingOptions'],
    queryFn: () => getGreetings({ page: 1, limit: 1000, search: '', type: 'greeting' }),
    select: (res: any) => res?.data?.data?.result?.rows ?? [],
  });

  const { data: extensionList = [] } = useGetExtensions({
    page: 1,
    limit: 1000,
    filters: [],
    search: '',
  });
  const debouncedManagerSearch = useDebounce(managerSearch, 300);
  const {
    users: managerUserList,
    fetchNextPage: fetchNextManagerPage,
    hasNextPage: hasNextManagerPage = false,
    isFetchingNextPage: isFetchingNextManagerPage,
    isLoading: isLoadingManagerUsers,
  } = usePaginatedUsers({
    search: debouncedManagerSearch,
    queryKey: ['legacyChatAgentManagerUsers'],
    params: { role: ['MANAGER', 'SUB-ADMIN', 'ADMIN'] },
  });

  const managerExtensions = useMemo(() => {
    const managers = managerUserList.filter((user: any) =>
      ['MANAGER', 'SUB-ADMIN', 'ADMIN'].includes(getManagerUserRole(user)),
    );
    const selectedManager = extensionList.find(
      (user: any) => getManagerUserId(user) === String(selectedManagerId),
    );

    if (
      selectedManager &&
      !managers.some((user: any) => getManagerUserId(user) === getManagerUserId(selectedManager))
    ) {
      managers.unshift(selectedManager);
    }

    return managers;
  }, [extensionList, managerUserList, selectedManagerId]);

  const forwardingOptionsData = useMemo(
    () => ({
      extensionList: extensionOptions,
      departmentList: departmentOptions,
      IVRList: IVROptions,
      queueList: queueOptions,
      greetingList: greetingOptions,
    }),
    [extensionOptions, departmentOptions, IVROptions, queueOptions, greetingOptions],
  );

  useEffect(() => {
    if (aiAgentDraft) return;
    if (isEdit && initialData) {
      setAgentName(initialData.agentName || '');
      setGreetingText(initialData.firstMessage || DEFAULT_GREETING);
      setEnableTranscripts(initialData.forward_call_actions?.transcription ?? true);
      const initialMaxSessionDuration = normalizeMaxSessionDurationMinutes(
        initialData.forward_call_actions?.maxSessionDuration ??
          initialData.forward_call_actions?.max_session_duration,
      );
      setMaxSessionDuration(initialMaxSessionDuration);
      setIdleReminder(
        normalizeIdleReminderSeconds(
          initialData.forward_call_actions?.idleReminder ??
            initialData.forward_call_actions?.idle_reminder,
        ),
      );
      setIdleReminderRetry(
        normalizeIdleReminderRetry(
          initialData.forward_call_actions?.idleReminderRetry ??
            initialData.forward_call_actions?.idle_reminder_retry,
        ),
      );
      setTemperature(normalizeTemperatureOption(initialData.forward_call_actions?.temperature));
      setSelectedLanguage(initialData.language || languageOptions[0].value);
      setSelectedPersona(
        normalizeStoredVoiceValue(initialData.agentVoice || voiceOptions[0].value),
      );
      setSelectedCompanyDetailsKb(normalizeKnowledgeBaseSelection(initialData.text_uuid));
      setSelectedWebsiteKb(normalizeKnowledgeBaseSelection(initialData.url_uuid));
      setSelectedDocumentKb(normalizeKnowledgeBaseSelection(initialData.pdf_uuid));
      setSelectedLocationId(initialData.site_uuid || '');
      setEnableHumanHandoff(
        initialData.forward_call_actions?.enableHumanHandoff ??
          initialData.forward_call_actions?.enable_human_handoff ??
          true,
      );
      setEnableCallbackScheduling(
        initialData.forward_call_actions?.enableCallbackScheduling ??
          initialData.forward_call_actions?.enable_callback_scheduling ??
          false,
      );
      setSelectedManagerId(
        initialData.forward_call_actions?.manager?.id ||
          initialData.forward_call_actions?.manager?.manager_id ||
          '',
      );
      setSelectedTopicId(
        dynamicTopics.find((t: any) => t.agentType === initialData.agentType)?.id || '',
      );

      const detailsArr =
        initialData.forward_call_actions?.data_agent?.details_to_collect ||
        initialData.forward_call_actions?.detailsToCollect ||
        DEFAULT_DETAILS_TO_COLLECT.details_to_collect;
      const savedDataCollectionEnabled =
        initialData.forward_call_actions?.data_agent?.data_collection;
      setIsDataCollectionEnabled(
        typeof savedDataCollectionEnabled === 'boolean'
          ? savedDataCollectionEnabled
          : Array.isArray(detailsArr)
            ? detailsArr.some((field: DetailField) => field !== 'name')
            : initialDataCollectionEnabled,
      );

      setDetailsToCollect({
        data_agent_uuid: '',
        details_to_collect: ensureNameAndPhoneMandatory(detailsArr as DetailField[]),
      });

      const resetForwardCall: ForwardCallState = {
        enabled: initialEnableHumanHandoff,
        type: {
          label: initialData?.forward_call_actions?.call_handling?.business_hours?.type
            ? (callForwardAgentAI as any[]).find(
                (opt: any) =>
                  opt.value ===
                  initialData?.forward_call_actions?.call_handling?.business_hours?.type,
              )?.label || 'Hangup'
            : 'Hangup',
          value: initialData?.forward_call_actions?.call_handling?.business_hours?.type || 'QUEUE',
        },
        value: {
          label: initialData?.forward_call_actions?.call_handling?.business_hours?.label || '',
          value: initialData?.forward_call_actions?.call_handling?.business_hours?.value || '',
        },
        personal: !initialData?.forward_call_actions?.call_handling?.business_hours?.value,
      };

      reset({
        settings: {
          operational_hours: formattedOperationalHours,
        },
        callRules: {
          forwardCall: resetForwardCall,
        },
      });
      setCommittedForwardState(cloneForwardCallState(resetForwardCall));
    }
  }, [
    aiAgentDraft,
    initialData,
    initialDataCollectionEnabled,
    isEdit,
    reset,
    initialEnableHumanHandoff,
  ]);

  const operational_hours = watch('settings.operational_hours');
  const forwardCallState = watch('callRules.forwardCall') as ForwardCallState;
  const selectedForwardType = forwardCallState?.type?.value || 'HANGUP';
  const selectedForwardTypeLabel =
    forwardCallState?.type?.label || getConfigureForwardTypeLabel(selectedForwardType);
  const showForwardToForType = (type?: string) => type !== 'HANGUP';
  const shouldShowForwardTo = showForwardToForType(selectedForwardType);
  const committedForwardType = committedForwardState?.type?.value || 'HANGUP';
  const committedForwardTypeLabel =
    committedForwardState?.type?.label || getConfigureForwardTypeLabel(committedForwardType);
  const committedShouldShowForwardTo = showForwardToForType(committedForwardType);
  const committedForwardValueLabel = committedShouldShowForwardTo
    ? committedForwardType === 'VOICEMAIL' && committedForwardState?.personal
      ? 'My Voicemail'
      : committedForwardState?.value?.label ||
        getForwardDestinationValue(committedForwardState) ||
        '-'
    : '-';
  const selectedForwardValueLabel = shouldShowForwardTo
    ? selectedForwardType === 'VOICEMAIL' && forwardCallState?.personal
      ? 'My Voicemail'
      : forwardCallState?.value?.label || getForwardDestinationValue(forwardCallState) || '-'
    : '-';
  const forwardValueFieldLabel = getForwardValueFieldLabel(selectedForwardType);
  const committedForwardValueFieldLabel = getForwardValueFieldLabel(committedForwardType);
  const resolveForwardDestinationLabel = (forwardState?: ForwardCallState) => {
    const type = forwardState?.type?.value || '';
    const destinationId = getForwardDestinationValue(forwardState);
    if (!destinationId) return '-';

    if (type === 'QUEUE') {
      const matchedQueue = Array.isArray(queueOptions)
        ? queueOptions.find((q: any) =>
            [q?._id, q?.uuid, q?.id].map((id) => String(id || '')).includes(destinationId),
          )
        : null;
      return matchedQueue?.name || forwardState?.value?.label || destinationId;
    }

    return forwardState?.value?.label || destinationId;
  };
  const selectedForwardValueDisplay = resolveForwardDestinationLabel(forwardCallState);
  const committedForwardValueDisplay = resolveForwardDestinationLabel(committedForwardState);

  const openModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: true }));
  };

  const closeModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: false }));
  };

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentAudio, setCurrentAudio] = useState<string | null>(null);

  const handlePlayPause = (audioUrl: string) => {
    if (!audioUrl) return;
    if (currentAudio !== audioUrl) {
      audioRef.current?.pause();
      audioRef.current = new Audio(audioUrl);
      audioRef.current.play();
      setCurrentAudio(audioUrl);
      setIsPlaying(true);
      audioRef.current.onended = () => setIsPlaying(false);
    } else {
      if (isPlaying) {
        audioRef.current?.pause();
        setIsPlaying(false);
      } else {
        audioRef.current?.play();
        setIsPlaying(true);
      }
    }
  };

  console.log(handlePlayPause);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentAudio(null);
  };

  const { data: kbData = [] } = useQuery({
    queryKey: ['AIUserKnowledgeBase'],
    queryFn: () => AIUserKnowledgeBase({}),
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });

  const textKbItems = useMemo(() => kbData.filter((item: any) => item.type === 'text'), [kbData]);
  const urlKbItems = useMemo(() => kbData.filter((item: any) => item.type === 'url'), [kbData]);
  const pdfKbItems = useMemo(() => kbData.filter((item: any) => item.type === 'pdf'), [kbData]);

  const { data: sites = [] } = useQuery({
    queryKey: ['siteList'],
    queryFn: () => siteList({ page: 1, limit: 1000 }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });
  useEffect(() => {
    if (!selectedLocationId && sites.length > 0) {
      const defaultSite = sites.find((s: any) => s.is_default === '1');
      if (defaultSite) {
        setSelectedLocationId(defaultSite.uuid || defaultSite.id);
      } else {
        setSelectedLocationId(sites[0].uuid || sites[0].id);
      }
    }
  }, [sites, selectedLocationId]);

  useEffect(() => {
    if (aiAgentDraft) return;
    if (initialTopicId) {
      setSelectedTopicId(initialTopicId);
      const topic = dynamicTopics.find((t: any) => t.id === initialTopicId);
      if (topic) {
        setGreetingText(topic.description);
        setSystemPrompt(topic.systemPrompt || '');
      }
    }
  }, [aiAgentDraft, dynamicTopics, initialTopicId]);

  useEffect(() => {
    if (openConfigureAiAgent) {
      setCurrentStep(Number.isFinite(returnToStep) ? Number(returnToStep) : 1);
      navigate(location.pathname, {
        replace: true,
        state: {
          ...(location.state || {}),
          openConfigureAiAgent: false,
          returnToStep: undefined,
          preselectKnowledgeBase: undefined,
          aiAgentDraft: undefined,
        },
      });
    }
  }, [openConfigureAiAgent, returnToStep, navigate, location.pathname, location.state]);

  useEffect(() => {
    const preselectId = preselectKnowledgeBase?.ingestionId
      ? String(preselectKnowledgeBase.ingestionId)
      : '';
    const preselectType = preselectKnowledgeBase?.type;
    if (!preselectId || !preselectType) return;

    if (preselectType === 'text') {
      setSelectedCompanyDetailsKb((prev: string[]) =>
        prev.includes(preselectId) ? prev : [...prev, preselectId],
      );
    } else if (preselectType === 'url') {
      setSelectedWebsiteKb((prev: string[]) =>
        prev.includes(preselectId) ? prev : [...prev, preselectId],
      );
    } else if (preselectType === 'pdf') {
      setSelectedDocumentKb((prev: string[]) =>
        prev.includes(preselectId) ? prev : [...prev, preselectId],
      );
    }

    setStepErrors((prev: Record<string, string>) => ({ ...prev, companyDescription: '' }));
  }, [preselectKnowledgeBase]);

  useEffect(() => {
    if (preselectKnowledgeBase) return;
    const createdId = ingestionIdCreated ? String(ingestionIdCreated) : '';
    if (!createdId) return;

    let inferredType: 'text' | 'url' | 'pdf' | null = null;
    if (sourceType === 'custom-content') inferredType = 'text';
    else if (sourceType === 'pdf') inferredType = 'pdf';
    else if (sourceType === 'url') inferredType = 'url';
    else if (hasWebsite === true) inferredType = 'url';
    else if (hasPdf === true) inferredType = 'pdf';

    if (inferredType === 'text') {
      setSelectedCompanyDetailsKb((prev: string[]) =>
        prev.includes(createdId) ? prev : [...prev, createdId],
      );
    } else if (inferredType === 'url') {
      setSelectedWebsiteKb((prev: string[]) =>
        prev.includes(createdId) ? prev : [...prev, createdId],
      );
    } else if (inferredType === 'pdf') {
      setSelectedDocumentKb((prev: string[]) =>
        prev.includes(createdId) ? prev : [...prev, createdId],
      );
    } else {
      return;
    }

    setStepErrors((prev: Record<string, string>) => ({ ...prev, companyDescription: '' }));
  }, [ingestionIdCreated, sourceType, hasWebsite, hasPdf, preselectKnowledgeBase]);

  const handleOpenKnowledgeBasePage = () => {
    const nextDraft: AiAgentDraftState = {
      currentStep,
      agentName,
      greetingText,
      systemPrompt,
      enableTranscripts,
      enableCallMonitoring,
      temperature,
      maxSessionDuration,
      idleReminder,
      idleReminderRetry,
      detailsToCollect,
      isDataCollectionEnabled,
      selectedLanguage,
      selectedPersona,
      selectedCompanyDetailsKb,
      selectedWebsiteKb,
      selectedDocumentKb,
      selectedLocationId,
      selectedTopicId,
      enableHumanHandoff,
      enableCallbackScheduling,
      widgetColors,
      formValues: formInstance.getValues(),
    };

    navigate('/admin-settings/knowledge/all-knowledge-base', {
      state: {
        returnTo: '/admin-settings/knowledge/configure-ai-agent',
        returnToStep: currentStep,
        returnToState: {
          ...(location.state || {}),
          aiAgentDraft: nextDraft,
        },
      },
    });
  };
  const handleOpenForwardDestinationModal = () => {
    const currentForwardState = formInstance.getValues('callRules.forwardCall') as ForwardCallState;
    setForwardDestinationSnapshot(cloneForwardCallState(currentForwardState));
    setIsForwardDestinationModalOpen(true);
  };

  const handleCancelForwardDestinationEdit = () => {
    if (forwardDestinationSnapshot) {
      setValue('callRules.forwardCall', forwardDestinationSnapshot as any);
    }
    isForwardModalSavingRef.current = false;
    setIsForwardDestinationModalOpen(false);
  };

  const handleSaveForwardDestinationEdit = () => {
    const latestForwardState = formInstance.getValues('callRules.forwardCall') as ForwardCallState;
    setCommittedForwardState(cloneForwardCallState(latestForwardState));
    setStepErrors((prev: Record<string, string>) => ({ ...prev, forwardCall: '' }));
    isForwardModalSavingRef.current = true;
    setIsForwardDestinationModalOpen(false);
  };

  const handlePageBack = () => {
    navigate('/admin-settings/knowledge/ai-agent');
  };

  // useEffect(() => {
  //   if (!isEdit) {
  //     setAgentName(initialTemplateName || '');
  //   }
  // }, [initialTemplateName, isEdit]);

  const isAllDetailsSelected = useMemo(
    () => detailsToCollect.details_to_collect.length === 5,
    [detailsToCollect],
  );
  const validateStep = (stepIndex: number) => {
    const newErrors: Record<string, string> = {};

    if (stepIndex === 0) {
      if (!agentName.trim()) newErrors.agentName = 'AI Agent name is required.';
      if (!greetingText.trim()) newErrors.greetingText = 'Welcome greeting is required.';
    } else if (stepIndex === 1) {
      if (
        selectedCompanyDetailsKb.length === 0 &&
        selectedWebsiteKb.length === 0 &&
        selectedDocumentKb.length === 0
      ) {
        newErrors.companyDescription =
          'Please select at least one knowledge base (Company Details, Website, or Document).';
      }
    } else if (stepIndex === 2) {
      if (selectedLocationId !== 'none') {
        const regional = formInstance.getValues('settings.operational_hours.regional');
        if (!hasCompleteRegionalSettings(regional)) {
          newErrors.regionalSettings = 'Please configure Regional Settings before continuing.';
        }
      }
    } else if (stepIndex === 3) {
      if (!enableHumanHandoff) return newErrors;

      const forwardCall = watch('callRules.forwardCall');
      const forwardDestinationValue = getForwardDestinationValue(forwardCall);
      if (!forwardCall?.type?.value) newErrors.forwardCall = 'Please select a forwarding type.';
      const needsValue =
        forwardCall?.type?.value && !['HANGUP', 'VOICEMAIL'].includes(forwardCall.type.value);
      const voicemailPersonal = forwardCall?.personal === true;
      if (needsValue && !forwardDestinationValue)
        newErrors.forwardCall = 'Please select a forwarding destination.';
      if (
        forwardCall?.type?.value === 'VOICEMAIL' &&
        !voicemailPersonal &&
        !forwardDestinationValue
      ) {
        newErrors.forwardCall = 'Please select a voicemail destination.';
      }
      if (!selectedManagerId) {
        newErrors.manager = 'Please select a manager.';
      }
    }

    return newErrors;
  };

  const handleContinue = () => {
    const newErrors = validateStep(currentStep);
    if (Object.keys(newErrors).length > 0) {
      setStepErrors(newErrors);
      setInvalidStepIndexes([currentStep]);
      return;
    }
    stopAudio();
    setStepErrors({});
    setInvalidStepIndexes([]);
    setCurrentStep((prev) => Math.min(prev + 1, STEP_ITEMS.length - 1));
  };

  const handleBack = () => {
    setStepErrors({});
    setInvalidStepIndexes([]);
    setCurrentStep((prev) => Math.max(prev - 1, 0));
  };

  const handleStepClick = (targetStep: number) => {
    if (targetStep === currentStep) return;

    if (targetStep < currentStep) {
      stopAudio();
      setStepErrors({});
      setInvalidStepIndexes([]);
      setCurrentStep(targetStep);
      return;
    }

    const mergedErrors: Record<string, string> = {};
    const blockedSteps: number[] = [];

    for (let stepIndex = 0; stepIndex < targetStep; stepIndex += 1) {
      const stepValidationErrors = validateStep(stepIndex);
      if (Object.keys(stepValidationErrors).length > 0) {
        blockedSteps.push(stepIndex);
        Object.assign(mergedErrors, stepValidationErrors);
      }
    }

    if (blockedSteps.length > 0) {
      setStepErrors(mergedErrors);
      setInvalidStepIndexes(Array.from(new Set([...blockedSteps, targetStep])));
      return;
    }

    stopAudio();
    setStepErrors({});
    setInvalidStepIndexes([]);
    setCurrentStep(targetStep);
  };

  const buildPayload = () => {
    const formValues = formInstance.getValues();
    const operational_hours = formValues.settings?.operational_hours;
    const forwardCall = formValues.callRules?.forwardCall;
    const forwardDestinationValue = getForwardDestinationValue(forwardCall);
    const selectedManager = [...managerUserList, ...extensionList].find(
      (user: any) => getManagerUserId(user) === String(selectedManagerId),
    );

    return {
      ...(isEdit ? { agentId: initialData?.agent_uuid || initialData?.id } : {}),
      ...(isEdit ? { integration_uuid: initialData?.integration_uuid } : {}),
      agentName: agentName,
      agentType: dynamicTopics.find((t: any) => t.id === selectedTopicId)?.agentType ?? 'voice',
      firstMessage: greetingText,
      systemPrompt: systemPrompt,
      // widget_colors: widgetColors,
      widgetBubbleBackground: widgetColors.bubbleBackground,
      widgetBubbleTextColor: widgetColors.bubbleText,
      widgetHeaderColor: widgetColors.headerBackground,
      widgetIconColor: widgetColors.chatIcon,
      widgetLoaderColor: widgetColors.loader,
      widgetSendButtonColor: widgetColors.sendButton,
      language: selectedLanguage,
      agentVoice: selectedPersona,
      text_uuid: selectedCompanyDetailsKb,
      url_uuid: selectedWebsiteKb,
      pdf_uuid: selectedDocumentKb,
      site_uuid: selectedLocationId !== 'none' ? selectedLocationId : '',
      token: '',
      forward_call_actions: {
        condition: {
          operational_hours: {
            regional: operational_hours?.regional ?? {},
            type: operational_hours?.type ?? '24_hours',
            value: operational_hours?.value ?? {},
            holidays: operational_hours?.holidays ?? [],
            closed_hour_action: {
              type: operational_hours?.closed_hour_action?.type?.value,
              value: operational_hours?.closed_hour_action?.value?.value,
              enabled: operational_hours?.closed_hour_action?.enabled,
              personal: operational_hours?.closed_hour_action?.personal,
              type_label: operational_hours?.closed_hour_action?.type?.label,
              value_label: operational_hours?.closed_hour_action?.value?.label,
            },
          },
          recording: {
            on_demand: {
              enabled: true,
              recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3',
              recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3',
            },
            automatic: {
              enabled: true,
              label: 'All',
              value: 'all',
              recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
            },
          },
          display_number: {
            incoming: { label: 'Yes', value: true },
            masking: { type: 'N', value: '', label: 'None' },
            show_number_if_blocked: 'NO',
          },
          caller_id: [],
        },
        manager: selectedManagerId
          ? {
              id: selectedManager?.uuid || selectedManager?.id || selectedManagerId,
              name: `${selectedManager?.first_name || ''} ${selectedManager?.last_name || ''}`.trim(),
              extension: selectedManager?.extension || '',
              role: getManagerUserRole(selectedManager) || 'MANAGER',
            }
          : null,
        enableHumanHandoff,
        enableCallbackScheduling,
        call_handling: {
          business_hours: {
            type: forwardCall?.type?.value ?? '',
            value: forwardDestinationValue,
            label: '',
            // label: forwardCall?.value?.label ?? '',
          },
        },
        media: {
          welcome: { enabled: false, value: '' },
          hold: { enabled: false, value: '' },
          voicemail: { enabled: false, value: '' },
        },
        transcription: enableTranscripts,
        ai_call_monitoring: enableCallMonitoring,
        temperature: TEMPERATURE_MAP[temperature] ?? 'low',
        maxSessionDuration,
        idleReminder,
        idleReminderRetry,
        data_agent: {
          ...detailsToCollect,
          data_collection: isDataCollectionEnabled,
          details_to_collect: isDataCollectionEnabled
            ? ensureNameAndPhoneMandatory(detailsToCollect.details_to_collect as DetailField[])
            : ensureNameMandatory([]),
        },
      },
    };
  };

  const { mutate: submitAgent, isPending: isSubmitting } = useMutation({
    mutationFn: isEdit ? updateAIAgent : createAIAgent,
    onSuccess: () => {
      handleAlert({
        text: `AI Agent ${isEdit ? 'updated' : 'created'} successfully!`,
        type: 'success',
      });
      navigate('/admin-settings/knowledge/ai-agent');
    },
    onError: (err: any) => {
      console.error(`Failed to ${isEdit ? 'update' : 'create'} AI Agent:`, err);
    },
  });

  const { mutateAsync: fetchToken, isPending: isPendingToken } = useMutation({
    mutationFn: getAIAgentToken,
    mutationKey: ['getAIAgentToken'],
  });

  const handleFinish = async () => {
    const tokenResponse = await fetchToken();
    const tokenId = tokenResponse?.data?.data?.result?.tokenId;
    const payload = buildPayload();
    payload.token = tokenId ?? '';
    submitAgent(payload);
  };

  const toggleAllDetails = (checked: boolean) => {
    setDetailsToCollect((prev: { data_agent_uuid: string; details_to_collect: DetailField[] }) => ({
      ...prev,
      details_to_collect: checked
        ? ensureNameAndPhoneMandatory(['name', 'dob', 'phone', 'email', 'address'] as DetailField[])
        : ensureNameAndPhoneMandatory([]),
    }));
  };

  const toggleSingleDetail = (field: DetailField, checked: boolean) => {
    if (field === 'name' || field === 'phone') {
      setDetailsToCollect(
        (prev: { data_agent_uuid: string; details_to_collect: DetailField[] }) => ({
          ...prev,
          details_to_collect: ensureNameAndPhoneMandatory(prev.details_to_collect as DetailField[]),
        }),
      );
      return;
    }
    setDetailsToCollect((prev: { data_agent_uuid: string; details_to_collect: DetailField[] }) => {
      const next = checked
        ? [...prev.details_to_collect, field]
        : prev.details_to_collect.filter((f: DetailField) => f !== field);
      return { ...prev, details_to_collect: ensureNameAndPhoneMandatory(next as DetailField[]) };
    });
  };

  const renderStepFooter = () => {
    if (currentStep === 0) {
      return (
        <div className="mt-8 flex justify-center">
          <Button className="min-w-[128px]" onClick={handleContinue}>
            Continue
          </Button>
        </div>
      );
    }

    return (
      <div className="mt-8 flex items-center justify-center gap-3">
        <Button className="min-w-[128px]" variant="outline" onClick={handleBack}>
          Back
        </Button>
        <Button
          className="min-w-[128px]"
          disabled={currentStep === STEP_ITEMS.length - 1 && (isSubmitting || isPendingToken)}
          onClick={currentStep === STEP_ITEMS.length - 1 ? handleFinish : handleContinue}
        >
          {currentStep === STEP_ITEMS.length - 1
            ? isSubmitting || isPendingToken
              ? 'Saving...'
              : 'Finish'
            : 'Continue'}
        </Button>
      </div>
    );
  };

  const renderWelcomeGreetingStep = () => {
    const selectedTopic = dynamicTopics?.find((t: any) => t.id === selectedTopicId);

    return (
      <div className="mx-auto w-full max-w-[900px]">
        <div className="text-center">
          <h3 className="text-xl font-semibold text-[#091A3A]">
            {isEdit ? 'Update Welcome greeting' : 'Welcome greeting'}
          </h3>
          <p className="mt-2 text-sm text-[#667085]">
            {isEdit
              ? 'Update the initial message your AI Agent delivers when answering a call.'
              : 'Define the initial message your AI Agent should deliver when answering a call.'}
          </p>
        </div>

        <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">AI Agent Name</label>
          <input
            value={agentName}
            onChange={(e) => {
              setAgentName(e.target.value);
              setStepErrors((p) => ({ ...p, agentName: '' }));
            }}
            className={`mt-3 h-11 w-full rounded-xl border bg-white dark:bg-card px-4 text-sm text-[#091A3A] outline-none shadow-sm focus:border-primary dark:focus:border-primary ${
              stepErrors.agentName ? 'border-red-400' : 'border-gray-200 dark:border-border'
            }`}
            placeholder="Enter AI Agent name"
          />
          {stepErrors.agentName && (
            <p className="mt-1 text-xs text-red-500">{stepErrors.agentName}</p>
          )}
        </div>

        <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">Suggested Templates</label>
          <div className="relative mt-3">
            <div
              onClick={() => setIsTemplateDropdownOpen(!isTemplateDropdownOpen)}
              className="flex h-14 w-full cursor-pointer items-center justify-between rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card px-5 shadow-sm transition-all hover:border-primary/50 dark:hover:border-primary/50"
            >
              <div className="flex items-center gap-3">
                <Zap className="h-5 w-5 text-gray-400 dark:text-muted-foreground" />
                <span className="text-sm font-medium text-[#667085]">Topic:</span>
                <span className="rounded-lg bg-gray-100 dark:bg-muted px-3 py-1 text-sm font-semibold text-[#091A3A]">
                  {selectedTopic ? selectedTopic.title : 'Select a template'}
                </span>
              </div>
              <ChevronDown
                className={`h-5 w-5 text-gray-400 dark:text-muted-foreground transition-transform ${
                  isTemplateDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </div>

            {isTemplateDropdownOpen && (
              <div className="absolute top-full z-50 mt-2 w-full overflow-hidden rounded-2xl border border-gray-100 dark:border-border bg-white dark:bg-card shadow-xl">
                <div className="max-h-[320px] overflow-y-auto p-2 scrollbar-hide">
                  {dynamicTopics?.length
                    ? dynamicTopics?.map((topic: any) => {
                        const TopicIcon = topic.icon;
                        const isSelected = selectedTopicId === topic.id;

                        return (
                          <div
                            key={topic.id}
                            onClick={() => {
                              setSelectedTopicId(topic.id);
                              setGreetingText(topic.description);
                              setSystemPrompt(topic.systemPrompt || '');
                              setIsTemplateDropdownOpen(false);
                              // if (!isEdit) {
                              //   setAgentName(topic?.title || '');
                              // }
                            }}
                            className={`flex cursor-pointer items-start gap-4 rounded-xl p-4 transition-colors ${
                              isSelected ? 'bg-primary/5' : 'hover:bg-gray-50 dark:hover:bg-muted'
                            }`}
                          >
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                isSelected
                                  ? 'bg-white dark:bg-card text-primary shadow-sm'
                                  : 'bg-gray-100 dark:bg-muted text-gray-500 dark:text-muted-foreground'
                              }`}
                            >
                              <TopicIcon className="h-5 w-5" />
                            </div>
                            <div className="flex-1 overflow-hidden">
                              <h5
                                className={`text-sm font-bold ${
                                  isSelected ? 'text-primary' : 'text-[#091A3A]'
                                }`}
                              >
                                {topic.title}
                              </h5>
                              <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#667085]">
                                {topic.description}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    : null}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">Spoken Language</label>
          <div className="relative mt-3">
            <div
              onClick={() => setIsLanguageDropdownOpen(!isLanguageDropdownOpen)}
              className="flex h-14 w-full cursor-pointer items-center justify-between rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card px-5 shadow-sm transition-all hover:border-primary/50 dark:hover:border-primary/50"
            >
              <div className="flex items-center gap-3">
                <Globe className="h-5 w-5 text-gray-400 dark:text-muted-foreground" />
                <span className="text-sm font-medium text-[#667085]">Language:</span>
                <span className="rounded-lg bg-gray-100 dark:bg-muted px-3 py-1 text-sm font-semibold text-[#091A3A]">
                  {languageOptions.find((l) => l.value === selectedLanguage)?.label}
                </span>
              </div>
              <ChevronDown
                className={`h-5 w-5 text-gray-400 dark:text-muted-foreground transition-transform ${
                  isLanguageDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </div>

            {isLanguageDropdownOpen && (
              <div className="absolute top-full z-50 mt-2 w-full overflow-hidden rounded-2xl border border-gray-100 dark:border-border bg-white dark:bg-card shadow-xl">
                <div className="p-2">
                  {languageOptions.map((lang) => {
                    const isSelected = selectedLanguage === lang.value;
                    return (
                      <div
                        key={lang.value}
                        onClick={() => {
                          const newLang = lang.value;
                          setSelectedLanguage(newLang);
                          if (newLang === 'spanish') {
                            setSelectedPersona(spanishVoiceOptions[0].value);
                          } else if (newLang === 'hindi') {
                            setSelectedPersona(hindiVoiceOptions[0].value);
                          } else {
                            setSelectedPersona(voiceOptions[0].value);
                          }
                          setIsLanguageDropdownOpen(false);
                        }}
                        className={`flex cursor-pointer items-center justify-between rounded-xl p-3 px-4 transition-colors ${
                          isSelected
                            ? 'bg-primary/5 text-primary font-semibold'
                            : 'hover:bg-gray-50 dark:hover:bg-muted text-[#091A3A]'
                        }`}
                      >
                        <span className="text-sm uppercase tracking-wide">{lang.label}</span>
                        {isSelected && <Check className="h-4 w-4" />}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <p className="mt-3 text-xs text-[#667085] flex items-start gap-2 bg-gray-50 dark:bg-muted p-3 rounded-xl border border-gray-100 dark:border-border">
            <Info className="w-4 h-4 shrink-0 text-primary mt-0.5" />
            <span>
              <strong>Note:</strong> Selecting a primary language enables your AI Agent to
              understand and respond accurately in that language. This will also update the
              available voice personas in the next step.
            </span>
          </p>
        </div>

        <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">Welcome Greeting</label>
          <div
            className={`mt-3 overflow-hidden rounded-2xl border bg-white dark:bg-card ring-4 ring-primary/10 ${
              stepErrors.greetingText ? 'border-red-400' : 'border-primary'
            }`}
          >
            <textarea
              value={greetingText}
              onChange={(e) => {
                setGreetingText(e.target.value);
                setStepErrors((p) => ({ ...p, greetingText: '' }));
              }}
              className="min-h-[160px] w-full resize-none border-none p-5 text-sm leading-6 text-[#091A3A] outline-none"
            />
          </div>
          <p className="mt-3 text-xs text-[#667085] flex items-start gap-2 bg-gray-50 dark:bg-muted p-3 rounded-xl border border-gray-100 dark:border-border">
            <Info className="w-4 h-4 shrink-0 text-primary mt-0.5" />
            <span>
              <strong>Note:</strong> Please write the welcome message in the selected language only.
              Mixed or transliterated text may not work correctly.
            </span>
          </p>
          {stepErrors.greetingText && (
            <p className="mt-1 text-xs text-red-500">{stepErrors.greetingText}</p>
          )}
        </div>

        {/* <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">System Prompt</label>
          <p className="mt-1 text-xs text-[#667085]">
            Provide core behavioral instructions. This defines the AI's persona, operational boundaries, tone, and specific interaction rules.
          </p>
          <div
            className={`mt-3 overflow-hidden rounded-2xl border bg-white dark:bg-card ring-4 ring-primary/10 ${stepErrors.systemPrompt ? 'border-red-400' : 'border-primary'
              }`}
          >
            <textarea
              value={systemPrompt}
              onChange={(e) => {
                setSystemPrompt(e.target.value);
                setStepErrors((p) => ({ ...p, systemPrompt: '' }));
              }}
              rows={8}
              className="w-full resize-none border-none p-4 text-sm text-[#091A3A] outline-none placeholder:text-gray-400 dark:placeholder:text-muted-foreground scrollbar-hide"
              placeholder="Provide core behavioral instructions..."
            />
          </div>
          {stepErrors.systemPrompt && (
            <p className="mt-1 text-xs text-red-500">{stepErrors.systemPrompt}</p>
          )}
        </div> */}

        {renderStepFooter()}
      </div>
    );
  };

  const renderCompanyDescriptionStep = () => (
    <div className="mx-auto w-full max-w-[900px]">
      <div className="text-center">
        <h3 className="text-xl font-semibold text-[#091A3A]">Company description</h3>
        <p className="mt-2 text-sm text-[#667085]">
          Select the relevant knowledge base items for your company details, website, and documents.
        </p>
      </div>
      <div className="mt-5 flex justify-end">
        <Button
          type="button"
          variant="outline"
          className="h-10"
          onClick={handleOpenKnowledgeBasePage}
        >
          Add Knowledge Base
        </Button>
      </div>

      <div className="mt-10 space-y-6">
        {(() => {
          const hasKnowledgeBaseSelection =
            selectedCompanyDetailsKb.length > 0 ||
            selectedWebsiteKb.length > 0 ||
            selectedDocumentKb.length > 0;

          const renderKbSection = ({
            title,
            icon: Icon,
            items,
            selectedValues,
            setSelectedValues,
            emptyLabel,
          }: {
            title: string;
            icon: LucideIcon;
            items: any[];
            selectedValues: string[];
            setSelectedValues: Dispatch<SetStateAction<string[]>>;
            emptyLabel: string;
          }) => (
            <div
              className={`rounded-2xl border bg-[#F9FAFB] p-6 ${
                stepErrors.companyDescription && !hasKnowledgeBaseSelection
                  ? 'border-red-300'
                  : 'border-gray-100 dark:border-border'
              }`}
            >
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gray-100 dark:border-border bg-white dark:bg-card text-primary shadow-sm">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-base font-semibold text-[#091A3A]">{title}</h4>
                  <p className="text-xs text-[#667085]">Selected: {selectedValues.length}</p>
                </div>
              </div>

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-border bg-white dark:bg-card p-4 text-sm text-[#667085]">
                  <p>{emptyLabel}</p>
                </div>
              ) : (
                <CustomSelect
                  isMulti
                  placeholder="Search and select knowledge base"
                  options={items.map((item: any) => ({
                    label: item.name || item.title || 'Untitled knowledge base',
                    value: String(item.ingestionId || item.uuid || item.id || ''),
                  }))}
                  value={items
                    .map((item: any) => ({
                      label: item.name || item.title || 'Untitled knowledge base',
                      value: String(item.ingestionId || item.uuid || item.id || ''),
                    }))
                    .filter((option: any) => selectedValues.includes(String(option.value)))}
                  handleChange={(selectedOptions: any) => {
                    const nextValues = Array.isArray(selectedOptions)
                      ? selectedOptions.map((option: any) => String(option.value))
                      : [];
                    setSelectedValues(nextValues);
                    setStepErrors((p) => ({ ...p, companyDescription: '' }));
                  }}
                />
              )}
            </div>
          );

          return (
            <>
              {renderKbSection({
                title: 'Company Details (Text)',
                icon: FileText,
                items: textKbItems,
                selectedValues: selectedCompanyDetailsKb,
                setSelectedValues: setSelectedCompanyDetailsKb,
                emptyLabel: 'No company details knowledge base found for this section.',
              })}

              {renderKbSection({
                title: 'Website Link (URL)',
                icon: Globe,
                items: urlKbItems,
                selectedValues: selectedWebsiteKb,
                setSelectedValues: setSelectedWebsiteKb,
                emptyLabel: 'No website link knowledge base found for this section.',
              })}

              {renderKbSection({
                title: 'Document (PDF)',
                icon: Upload,
                items: pdfKbItems,
                selectedValues: selectedDocumentKb,
                setSelectedValues: setSelectedDocumentKb,
                emptyLabel: 'No document knowledge base found for this section.',
              })}
            </>
          );
        })()}
        {stepErrors.companyDescription && (
          <p className="mt-2 text-sm text-red-500 font-medium text-center">
            {stepErrors.companyDescription}
          </p>
        )}
      </div>

      {renderStepFooter()}
    </div>
  );

  const renderLocationAndHoursStep = () => {
    const selectedLocation =
      sites.find((loc: any) => (loc.uuid || loc.id) === selectedLocationId) ||
      (sites.length > 0 ? sites[0] : null);

    const timezone = (operational_hours?.regional?.timezone as any)?.value || '';

    const formatOperatingHours = (hoursValue: any, tz: string) => {
      if (!hoursValue || typeof hoursValue !== 'object') return [];

      const daysArr = [
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
        'sunday',
      ];
      const activeDays = daysArr.filter((d) => hoursValue[d]?.open);

      if (activeDays.length === 0) return [];

      const formatTime = (time: string) => moment(time, 'HH:mm').format('h:mm A');
      const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

      const groups: any[] = [];
      let currentGroup: any = null;

      activeDays.forEach((day) => {
        const data = hoursValue[day];
        const timeStr = `${formatTime(data.start)} - ${formatTime(data.end)}`;

        const dayIndex = daysArr.indexOf(day);
        const lastDayIndex = currentGroup ? daysArr.indexOf(currentGroup.lastDay) : -1;

        if (currentGroup && currentGroup.timeStr === timeStr && dayIndex === lastDayIndex + 1) {
          currentGroup.days.push(day);
          currentGroup.lastDay = day;
        } else {
          currentGroup = { days: [day], lastDay: day, timeStr };
          groups.push(currentGroup);
        }
      });

      return groups.map((g) => {
        const dayRange =
          g.days.length > 1
            ? `${capitalize(g.days[0])} - ${capitalize(g.days[g.days.length - 1])}`
            : capitalize(g.days[0]);
        return `${dayRange}: ${g.timeStr} ${tz ? `(${tz})` : ''}`;
      });
    };

    const displayHours =
      operational_hours?.type === '24_hours'
        ? [`Monday - Sunday: 24 Hours ${timezone ? `(${timezone})` : ''}`]
        : formatOperatingHours(operational_hours?.value, timezone);

    const finalHours =
      displayHours.length > 0
        ? displayHours
        : selectedLocation?.hours && Array.isArray(selectedLocation.hours)
          ? selectedLocation.hours.map((h: string) => `${h} ${timezone ? `(${timezone})` : ''}`)
          : [];

    return (
      <div className="mx-auto w-full max-w-[900px]">
        <div className="text-center">
          <h3 className="text-xl font-semibold text-[#091A3A]">Location and business hours</h3>
          <p className="mt-2 text-sm text-[#667085]">
            Set your operating hours and physical locations for the AI to reference.
          </p>
        </div>

        <div className="mt-8 rounded-2xl border border-[#FEE4E2] bg-[#FEF3F2] p-5">
          <div className="flex items-start gap-3 text-[#B42318]">
            <Info className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="text-sm leading-6">
              The AI Agent will use the information listed below to answer callers questions about
              your locations and business hours. By default, your primary account address is
              selected.
            </p>
          </div>
        </div>

        <div className="mt-8">
          <label className="block text-sm font-semibold text-[#091A3A]">Select location</label>
          <div className="relative mt-3">
            <select
              value={selectedLocationId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedLocationId(val);
                if (val === 'none') {
                  formInstance.setValue('settings.operational_hours.type', '24_hours');
                  formInstance.setValue('settings.operational_hours.value', {});
                  formInstance.setValue('settings.operational_hours.regional', {
                    country: { label: '', value: '' },
                    timezone: { label: '', value: '' },
                  });
                  setStepErrors((p) => ({ ...p, regionalSettings: '' }));
                }
              }}
              className="h-12 w-full appearance-none rounded-xl border border-primary bg-white dark:bg-card px-4 pr-10 text-sm text-[#091A3A] outline-none ring-4 ring-primary/10"
            >
              {sites.map((loc: any) => (
                <option key={loc.uuid || loc.id} value={loc.uuid || loc.id}>
                  {loc.name} {loc.is_default === '1' ? '(Main Site)' : ''}
                </option>
              ))}
              <option value="none">None (Skip this step)</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-muted-foreground" />
          </div>
        </div>

        {/* New Cards for Regional and Business Hours */}
        {selectedLocationId !== 'none' && (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Regional Settings Card */}

            <div className="flex flex-col bg-white dark:bg-card justify-between gap-3.5 w-full border border-gray-100 dark:border-border shadow-[1px_1px_2px_rgba(0,0,0,0.05)] p-4 rounded-xl">
              <div className="flex justify-between">
                <div className="flex flex-col gap-1.5 overflow-hidden">
                  <div className="flex items-center gap-1">
                    <Globe className="h-4 w-4 text-primary" />
                    <p className="font-semibold truncate text-md text-gray-900 dark:text-foreground leading-tight">
                      Regional Settings
                    </p>
                  </div>
                  <p className="text-gray-600 dark:text-muted-foreground truncate text-xs">
                    {(operational_hours?.regional?.country as any)?.value &&
                    (operational_hours?.regional?.timezone as any)?.value
                      ? `${(operational_hours.regional.timezone as any).value}, ${(operational_hours.regional.country as any).value}`
                      : 'Not configured'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 px-4 text-xs font-semibold shrink-0"
                  onClick={() => openModal('regionalModal')}
                >
                  Select
                </Button>
              </div>
              {stepErrors.regionalSettings && (
                <p className="text-[13px] text-red-500 ">{stepErrors.regionalSettings}</p>
              )}
            </div>

            {/* Business Hours Card */}
            <div className="flex bg-white dark:bg-card justify-between gap-3.5 w-full border border-gray-100 dark:border-border shadow-[1px_1px_2px_rgba(0,0,0,0.05)] p-4 rounded-xl">
              <div className="flex flex-col gap-1.5 overflow-hidden">
                <div className="flex items-center gap-1">
                  <Clock3 className="h-4 w-4 text-primary" />
                  <p className="font-semibold truncate text-md text-gray-900 dark:text-foreground leading-tight">
                    Business Hours
                  </p>
                </div>
                <p
                  className={`${bussinessHourError ? 'text-red-500 font-medium' : 'text-gray-600 dark:text-muted-foreground'} truncate text-xs`}
                >
                  {bussinessHourError
                    ? bussinessHourError
                    : operational_hours?.type === '24_hours'
                      ? '24 Hours, all times'
                      : getWeeklyScheduleName(operational_hours?.value) || 'Not configured'}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-9 px-4 text-xs font-semibold shrink-0"
                onClick={() => openModal('bussinessHoursModal')}
              >
                Select
              </Button>
            </div>
          </div>
        )}

        {selectedLocation && selectedLocationId !== 'none' && (
          <div className="mt-6 rounded-2xl border border-gray-100 dark:border-border bg-[#F9FAFB] p-6">
            <h4 className="text-lg font-bold text-[#091A3A] truncate">
              {selectedLocation.name}{' '}
              {selectedLocation.is_default === '1' ? '(Primary Account)' : ''}
            </h4>
            <p className="text-sm text-[#667085] mt-1 pr-4">
              {[
                selectedLocation.address,
                selectedLocation.city,
                selectedLocation.state,
                selectedLocation.postal_code,
                selectedLocation.country,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>

            <div className="mt-6 flex flex-col gap-3">
              {finalHours.length > 0 ? (
                finalHours.map((hour: string, index: number) => (
                  <div
                    key={index}
                    className="w-fit rounded-lg bg-primary/5 border border-primary/20 px-4 py-3 text-sm font-medium text-primary"
                  >
                    {hour}
                  </div>
                ))
              ) : (
                <div className="rounded-lg bg-gray-100/50 dark:bg-muted/50 p-4 border border-dashed border-gray-200 dark:border-border">
                  <p className="text-sm text-gray-500 dark:text-muted-foreground italic">
                    No active operating hours selected. The AI will handle inquiries based on
                    general knowledge.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {selectedLocationId === 'none' && (
          <div className="mt-6 rounded-2xl border border-gray-100 dark:border-border bg-[#F9FAFB] p-10 text-center">
            <p className="text-sm italic text-[#667085] leading-6">
              No location or business hours will be provided to the AI Agent. It will handle
              inquiries generally or state that this information is unavailable.
            </p>
          </div>
        )}

        {renderStepFooter()}
      </div>
    );
  };

  const renderHumanHandoffInfoCard = () => (
    <div className="rounded-2xl border border-primary/20 bg-ucass-active-bg p-5">
      <div className="flex items-start gap-3 text-primary">
        <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Zap className="h-4 w-4" />
        </span>
        <div>
          <h4 className="text-base font-semibold leading-6">When does the AI transfer a call?</h4>
          <p className="mt-2 text-sm leading-6 text-primary">
            The AI Agent will automatically route the active call to your designated destination
            under the following scenarios:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-primary">
            <li>
              When the caller explicitly asks to speak with a human agent, specific user, or
              department.
            </li>
            <li>
              When the AI encounters a complex issue or query outside of its provided knowledge
              base.
            </li>
            <li>
              When the conversational flow naturally concludes and requires a live person to
              finalize tasks (e.g., taking payment).
            </li>
            <li>
              Whenever a callback is scheduled, the corresponding task will be automatically
              assigned to the manager. The manager can then either handle the callback personally or
              reassign the task to any available agent as required.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );

  const renderCallRoutingStep = () => (
    <div className="mx-auto w-full max-w-[900px]">
      <div className="text-center">
        <h3 className="text-xl font-semibold text-[#091A3A]">Human Hand Off & Schedule Callback</h3>
        <p className="mt-2 text-sm text-[#667085]">
          Configure where the AI Agent should forward the call when a handoff is required.
        </p>
      </div>

      <div className="mt-6 rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h4 className="text-base font-semibold text-[#091A3A]">
              Do you want to enable Schedule Callback?
            </h4>
          </div>
          <Switch
            checked={enableCallbackScheduling}
            onCheckedChange={(checked) => setEnableCallbackScheduling(checked === true)}
          />
        </div>

        <div className="mt-5 flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-base font-semibold text-[#091A3A]">
                Do you want to enable Human Hand Off.
              </h4>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-full border border-gray-200 dark:border-border bg-white dark:bg-card text-gray-500 dark:text-muted-foreground hover:border-primary dark:hover:border-primary hover:text-primary dark:hover:text-primary"
                onClick={() => openModal('humanHandoffModal')}
                aria-label="Learn more about human handoff"
              >
                <HelpCircle className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <Switch
            checked={enableHumanHandoff}
            onCheckedChange={(checked) => {
              const nextValue = checked === true;
              setEnableHumanHandoff(nextValue);
              if (!nextValue) {
                setStepErrors((prev) => {
                  const nextErrors = { ...prev };
                  delete nextErrors.forwardCall;
                  delete nextErrors.manager;
                  return nextErrors;
                });
                setInvalidStepIndexes((prev) => prev.filter((index) => index !== 3));
              }
            }}
          />
        </div>

        {enableHumanHandoff && (
          <div className="mt-6 border-t border-gray-200 dark:border-border pt-6">
            <div className="space-y-4">
              <div className="rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card p-6">
                <h4 className="text-base font-semibold text-[#091A3A]">Forwarding Destination</h4>
                <p className="mt-1 text-sm text-[#667085]">
                  Select the queue where calls should be routed.
                </p>
                <div className="mt-4 rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className={`min-w-0 ${committedShouldShowForwardTo ? '' : 'flex-1'}`}>
                      <p className="text-xs text-gray-500 dark:text-muted-foreground">Forward Type</p>
                      <p className="truncate text-sm font-medium text-gray-900 dark:text-foreground">
                        {committedForwardTypeLabel}
                      </p>
                    </div>
                    {committedShouldShowForwardTo && (
                      <div className="min-w-0">
                        <p className="text-xs text-gray-500 dark:text-muted-foreground">{committedForwardValueFieldLabel}</p>
                        <p className="truncate text-sm font-medium text-gray-900 dark:text-foreground">
                          {committedForwardValueDisplay || committedForwardValueLabel}
                        </p>
                      </div>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 shrink-0"
                      onClick={handleOpenForwardDestinationModal}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card p-6">
                <h4 className="text-base font-semibold text-[#091A3A]">Manager Configuration</h4>
                <p className="mt-1 text-sm text-[#667085]">Select a manager</p>
                <div className="mt-4">
                  <CustomSelect
                    options={managerExtensions.map((ext: any) => ({
                      label:
                        `${ext.first_name || ''} ${ext.last_name || ''} (${ext.extension}) - ${getManagerUserRole(ext)}`.trim(),
                      value: getManagerUserId(ext),
                    }))}
                    value={selectedManagerId}
                    handleChange={(val: any) => {
                      setSelectedManagerId(val?.value || val);
                      if (val) setStepErrors((prev) => ({ ...prev, manager: '' }));
                    }}
                    placeholder="Select a manager"
                    error={stepErrors.manager}
                    menuPlacement="top"
                    isLoading={isLoadingManagerUsers || isFetchingNextManagerPage}
                    onInputChange={setManagerSearch}
                    onMenuScrollToBottom={() => {
                      if (hasNextManagerPage && !isFetchingNextManagerPage) {
                        void fetchNextManagerPage();
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {enableHumanHandoff && stepErrors.forwardCall && (
          <p className="mt-3 text-center text-sm text-red-500">{stepErrors.forwardCall}</p>
        )}
      </div>

      <Dialog
        open={modalState.humanHandoffModal}
        onOpenChange={(open) => {
          if (open) {
            openModal('humanHandoffModal');
            return;
          }
          closeModal('humanHandoffModal');
        }}
      >
        <DialogContent className="max-w-[760px] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>When does the AI transfer a call?</DialogTitle>
          </DialogHeader>
          <div className="pt-1">{renderHumanHandoffInfoCard()}</div>
        </DialogContent>
      </Dialog>

      {enableHumanHandoff && (
        <Dialog
          open={isForwardDestinationModalOpen}
          onOpenChange={(open) => {
            if (open) {
              setIsForwardDestinationModalOpen(true);
              return;
            }
            if (isForwardModalSavingRef.current) {
              isForwardModalSavingRef.current = false;
              setIsForwardDestinationModalOpen(false);
              return;
            }
            handleCancelForwardDestinationEdit();
          }}
        >
          <DialogContent className="max-w-[620px]">
            <DialogHeader>
              <DialogTitle>Edit Forwarding Destination</DialogTitle>
            </DialogHeader>
            <div className="pt-1">
              <ForwardingActions
                mode={'ai-agent'}
                setValue={setValue}
                watch={watch}
                errors={errors}
                optionsData={forwardingOptionsData}
                disableInternalFetch={true}
                forwardState="callRules.forwardCall"
                SITE_UUID={selectedLocationId !== 'none' ? selectedLocationId : null}
                mainClasses="w-full"
                mainGapClasses="gap-6"
                mainTypeDivClass="w-full"
                mainValueDivClass="w-full"
                selectTwoWidth="w-full"
                typeLabel="Forward to"
                valueLabel={forwardValueFieldLabel}
                isShowUpload={false}
              />
              <div className="mt-4 rounded-lg border border-gray-100 dark:border-border bg-gray-50 dark:bg-muted p-3">
                <p className="text-xs text-gray-500 dark:text-muted-foreground">Selected</p>
                <p className="text-sm font-medium text-gray-900 dark:text-foreground">
                  {shouldShowForwardTo
                    ? `${selectedForwardTypeLabel} - ${selectedForwardValueDisplay || selectedForwardValueLabel}`
                    : selectedForwardTypeLabel}
                </p>
              </div>
            </div>
            <DialogFooter className="sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                onClick={handleCancelForwardDestinationEdit}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleSaveForwardDestinationEdit}>
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {renderStepFooter()}
    </div>
  );

  const renderAdvancedConfigStep = () => (
    <div className="mx-auto w-full max-w-[900px]">
      <div className="text-center">
        <h3 className="text-xl font-semibold text-[#091A3A]">Advanced settings</h3>
        <p className="mt-2 text-sm text-[#667085]">
          Configure data collection, language preferences, and behavioral parameters.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        {/* <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Call Recording</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Automatically record all calls made through the AI Agent for quality and
                training purposes.
              </p>
            </div>
            <Switch checked={true} disabled />
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Enable Transcripts</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Enable this option to generate and save text transcripts for each call.
              </p>
            </div>
            <Switch checked={enableTranscripts} disabled onCheckedChange={setEnableTranscripts} />
          </div>
        </div> */}
        {/* <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Enable Call Monitoring</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Enable this option to generate and save text transcripts for each call.
              </p>
            </div>
            <Switch checked={enableCallMonitoring} disabled onCheckedChange={setEnableCallMonitoring} />
          </div>
        </div> */}

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Temperature</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Adjust how creative or consistent the bot&apos;s responses are during chats.
              </p>
            </div>
            <div className="relative w-full md:w-[280px]">
              <select
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
                className="h-11 w-full appearance-none rounded-xl border border-gray-300 dark:border-border bg-white dark:bg-card px-3 pr-10 text-sm text-[#091A3A] outline-none focus:border-primary dark:focus:border-primary"
              >
                {TEMPERATURE_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-muted-foreground" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-base font-semibold text-[#091A3A]">Data Collection</h4>
            <Switch
              checked={isDataCollectionEnabled}
              onCheckedChange={(checked) => setIsDataCollectionEnabled(checked === true)}
            />
          </div>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            Enable this to choose which caller details the AI should collect during a conversation.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-[#101828]">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={detailsToCollect.details_to_collect.includes('name')}
                disabled
                onCheckedChange={() => {}}
              />
              Name (Required)
            </label>

            {isDataCollectionEnabled && (
              <>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={isAllDetailsSelected}
                    onCheckedChange={(checked) => toggleAllDetails(checked === true)}
                  />
                  All
                </label>

                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={detailsToCollect.details_to_collect.includes('dob')}
                    onCheckedChange={(checked) => toggleSingleDetail('dob', checked === true)}
                  />
                  DOB
                </label>

                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={detailsToCollect.details_to_collect.includes('phone')}
                    disabled
                    onCheckedChange={() => {}}
                  />
                  Phone (Required)
                </label>

                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={detailsToCollect.details_to_collect.includes('email')}
                    onCheckedChange={(checked) => toggleSingleDetail('email', checked === true)}
                  />
                  Email
                </label>

                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={detailsToCollect.details_to_collect.includes('address')}
                    onCheckedChange={(checked) => toggleSingleDetail('address', checked === true)}
                  />
                  Address
                </label>
              </>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Max Session Duration</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Set the maximum session length before the AI ends the active conversation.
              </p>
            </div>
            <select
              value={maxSessionDuration}
              onChange={(e) => setMaxSessionDuration(Number(e.target.value))}
              className="h-10 rounded-md border border-gray-300 dark:border-border bg-white dark:bg-card px-3 text-sm text-[#091A3A] outline-none focus:border-primary dark:focus:border-primary"
            >
              {MAX_SESSION_DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {formatMaxSessionDuration(minutes)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Idle Reminder</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Set how long to wait before sending an idle reminder.
              </p>
            </div>
            <select
              value={idleReminder}
              onChange={(e) => setIdleReminder(Number(e.target.value))}
              className="h-10 rounded-md border border-gray-300 dark:border-border bg-white dark:bg-card px-3 text-sm text-[#091A3A] outline-none focus:border-primary dark:focus:border-primary"
            >
              {IDLE_REMINDER_OPTIONS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {formatIdleReminder(seconds)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-base font-semibold text-[#091A3A]">Idle Reminder Retry</h4>
              <p className="mt-1 text-sm leading-6 text-[#667085]">
                Set how many reminder retries should be attempted.
              </p>
            </div>
            <select
              value={idleReminderRetry}
              onChange={(e) => setIdleReminderRetry(Number(e.target.value))}
              className="h-10 rounded-md border border-gray-300 dark:border-border bg-white dark:bg-card px-3 text-sm text-[#091A3A] outline-none focus:border-primary dark:focus:border-primary"
            >
              {IDLE_REMINDER_RETRY_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {formatIdleReminderRetry(count)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {renderStepFooter()}
    </div>
  );

  const renderSimpleStep = () => (
    <div className="mx-auto flex min-h-[260px] w-full max-w-[900px] flex-col justify-end">
      {renderStepFooter()}
    </div>
  );

  const renderStepContent = () => {
    if (currentStep === 0) return renderWelcomeGreetingStep();
    // if (currentStep === 1) return renderToneAndPersonalityStep();
    if (currentStep === 1) return renderCompanyDescriptionStep();
    if (currentStep === 2) return renderLocationAndHoursStep();
    if (currentStep === 3) return renderCallRoutingStep();
    if (currentStep === 4) return renderAdvancedConfigStep();
    return renderSimpleStep();
  };

  return (
    <section className="w-full bg-gray-200/15 dark:bg-muted/15 flex flex-col overflow-x-auto overflow-y-hidden">
      <div className="flex flex-col sm:flex-row items-center justify-between p-3 border-b border-gray-200 dark:border-border min-h-[65px] bg-white dark:bg-card">
        <div className="text-gray-900 dark:text-foreground font-semibold text-lg flex items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => navigate('/admin-settings/knowledge/ai-agent')}
              className="text-slate-500 dark:text-muted-foreground transition-colors hover:text-primary dark:hover:text-primary"
            >
              AI Agents
            </button>
            <div className="-rotate-90 text-gray-800 dark:text-foreground">
              <Icon name="ChevronIcon" className="w-5 h-5" />
            </div>
            <span className="text-primary text-md">AI Chatbot Agents</span>
          </div>
          {isEdit && (
            <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary border border-primary/20 shadow-sm">
              Edit Mode
            </span>
          )}
        </div>
        <Button type="button" variant="outline" onClick={handlePageBack}>
          Back
        </Button>
      </div>

      <div className="w-full h-full p-3 pt-0 flex flex-col gap-2 overflow-auto mt-4">
        <FormProvider {...formInstance}>
          <div className="rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card p-4 md:p-6">
            <div className="grid grid-cols-2 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
              {STEP_ITEMS.map((step, index) => {
                const StepIcon = step.icon;
                const isActive = currentStep === index;
                const isInvalid = invalidStepIndexes.includes(index);

                return (
                  <button
                    key={step.title}
                    type="button"
                    onClick={() => handleStepClick(index)}
                    className="flex cursor-pointer flex-col items-center bg-transparent p-0 text-center px-1"
                  >
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-full border ${
                        isInvalid
                          ? 'border-red-400 text-red-500 bg-red-50'
                          : isActive
                            ? 'border-primary text-primary bg-ucass-active-bg'
                            : 'border-gray-300 dark:border-border text-gray-400 dark:text-muted-foreground'
                      }`}
                    >
                      <StepIcon className="h-4 w-4" />
                    </span>
                    <p
                      className={`mt-2 text-sm font-semibold leading-5 ${
                        isInvalid ? 'text-red-500' : isActive ? 'text-primary' : 'text-[#344054]'
                      }`}
                    >
                      {step.title}
                    </p>
                    <p className="mt-1 text-xs leading-4 text-[#667085]">{step.subtitle}</p>
                  </button>
                );
              })}
            </div>

            <div className="mt-8">{renderStepContent()}</div>
          </div>

          {modalState.regionalModal && (
            <RegionalModal
              modalState={modalState.regionalModal}
              setModalState={() => closeModal('regionalModal')}
              initialRegionalSettings={operational_hours?.regional}
              onSuccess={() => setStepErrors((prev) => ({ ...prev, regionalSettings: '' }))}
              data={{}}
            />
          )}
          {modalState.bussinessHoursModal && (
            <BussinessHoursModal
              modalState={modalState.bussinessHoursModal}
              setModalState={() => closeModal('bussinessHoursModal')}
              setError={(value) => setBussinessHourError(value)}
              data={{ settings: { operational_hours } }}
              aiMode={true}
            />
          )}
        </FormProvider>
      </div>
    </section>
  );
};

export default ConfigureAiAgent;
